import {requirementLabel,reservationPlan} from '../reservations.js?v=reserve56';
import {helpDot} from './helpDot.js?v=drawer61';
import {grip} from '../rowMove.js?v=sort36';
const scenario={
  RD_SAMPLE:'寄送测试样品，发货后扣减发出仓库存。',
  SO_FORMAL:'向客户交货，实际发货后扣库，打印不扣库。',
  PO_SUPPLIER:'按采购单收货，登记实收数量后入库。',
  PO_ADHOC:'临时零星采购，收货后登记入库。',
  PRODUCTION:'给产线组装用，领料后主仓减少、产线增加。',
  INTERNAL:'拿到实验室或交给个人，调拨后全仓总量不变。',
  SUBCONTRACT:'交外部供应商加工，发料转委外仓，合格收货时核销。'
};
const explain=(k,m)=>[scenario[k],m.hint,'建单仅登记需求，执行收发才改变库存。'].filter(Boolean).join(' ');
import { icon } from '../icons.js';
import { sortBomChildren } from '../bomOrder.js?v=sort36';
import { internalTargetLocations, fixedLocations } from '../warehouse.js';
import { businessDate } from '../dispatch.js?v=reserve56';
import {
  computeInventoryModel,
  escapeHtml,
  extractProjectScopes,
  findDuplicateActiveItemName,
  ORDER_CATEGORY_META,
  parseNum
} from '../model.js?v=reserve56';
import { lockFormOnce, withButtonLock } from '../submitLock.js';
import { bindItemFuzzySuggest } from './formEnhancers.js';
import { activePoLines, poAvailableForOrder, validateOrderAgainstPO, planQuotaTransfer } from '../customerPO.js?v=po53';
import { orderPolicy } from '../orderPolicies.js?v=r7cpo1';
import { subcontractEligibility,describeFrozenRecipe } from '../subcontractEligibility.js?v=r7cpo1';
import { productionPlanRequirements,compareProductionPlan } from '../productionPlan.js?v=r7cpo1';

// A field group is one UI module: hide it when every field inside is irrelevant.
// Editing still needs Status for inbound/internal categories, but production status
// is driven by production actions rather than this generic selector.
export function stageStatusVisibility(category, { hasStatus = false, production = false } = {}) {
  const showStage = Boolean(orderPolicy(category).showStage);
  const showStatus = Boolean(hasStatus) && !production;
  return { showStage, showStatus, visible: showStage || showStatus };
}

function offsetDateStr(days = 0) {
  const d = new Date(Date.now() + days * 86400000);
  return businessDate(d);
}

export function defaultPlannedDateFor(cat) {
  if (cat === 'SO_FORMAL' || cat === 'PO_SUPPLIER') return offsetDateStr(7);
  return offsetDateStr(2);
}

export function buildPartnerContactOptions(contacts = [], partnerId = '', selectedContactId = '') {
  const owned = contacts.filter(c => c.Partner_ID === partnerId);
  const others = contacts.filter(c => c.Partner_ID !== partnerId);

  let autoSelected = selectedContactId;
  if (!autoSelected || !contacts.some(c => c.Contact_ID === autoSelected)) {
    const def = owned.find(c => c.Is_Default === true || String(c.Is_Default).toUpperCase() === 'TRUE') || owned[0];
    autoSelected = def ? def.Contact_ID : '';
  }

  const renderOpt = c =>
    `<option value="${escapeHtml(c.Contact_ID)}" ${c.Contact_ID === autoSelected ? 'selected' : ''}>${escapeHtml(c.Contact_Name)}${c.Role_Title ? ' · ' + escapeHtml(c.Role_Title) : ''}${c.Phone ? ' (' + escapeHtml(c.Phone) + ')' : ''}</option>`;

  let html = `<option value="">— 选择联系人 —</option>`;
  if (owned.length) {
    html += `<optgroup label="当前所选伙伴联系人 (${owned.length})">${owned.map(renderOpt).join('')}</optgroup>`;
  }
  if (others.length) {
    html += `<optgroup label="其他伙伴地址簿 (${others.length})">${others.map(renderOpt).join('')}</optgroup>`;
  }
  return html;
}

const PROJECT_STAGES = ['Proto1.0', 'Proto1.1', 'EVT1.0', 'EVT1.1', 'DVT', 'PVT', 'MP'];
const DEFAULT_STAGE = 'EVT1.0';

export function renderOrderModalHtml(data, initialCat = 'RD_SAMPLE', options = {}) {
  const editOrder = options.editOrder || null;
  const convertFrom = options.convertFrom || null;
  const srcOrd = editOrder?.order || convertFrom?.order || options.copy?.order || options.prefillOrder || null;
  const srcLines = (editOrder?.lines || convertFrom?.lines || options.copy?.lines || options.prefillLines || (options.prefillItemId ? [{ Item_ID: options.prefillItemId, Requested_Qty: 1 }] : [])).filter(l =>
    srcOrd?.Status === 'Cancelled' || l.Line_Status !== 'Cancelled'
  );

  const activeCat = editOrder
    ? (srcOrd.Order_Category || initialCat)
    : (convertFrom ? 'SO_FORMAL' : initialCat);
  const meta = ORDER_CATEGORY_META[activeCat] || ORDER_CATEGORY_META.RD_SAMPLE;
  const policy = orderPolicy(activeCat);
  const stageStatus = stageStatusVisibility(activeCat, { hasStatus: Boolean(editOrder), production: activeCat === 'PRODUCTION' });
  const newCategoryChoices=options.preregister?['PO_ADHOC']:Object.values(ORDER_CATEGORY_META).filter(m=>orderPolicy(m.code).portal||m.code===activeCat).map(m=>m.code);
  const legacyFormal=Boolean(editOrder&&srcOrd.Order_Category==='SO_FORMAL'&&!srcOrd.PO_ID);
  const selectedPoId = String(options.poId || srcOrd?.PO_ID || '').trim();
  const poChoices = (data.Customer_PO || []).filter(p => p.Status === 'Active' && String(p.Is_Archived).toLowerCase() !== 'true');
  const selectedPo = poChoices.find(p => p.PO_ID === selectedPoId) || null;

  const scopes = extractProjectScopes(data);
  const invMap = computeInventoryModel(data, 'ALL').byItemMap;
  const externalPartners = (data.Partner_Master || []).filter(p=>{
    if(!orderPolicy(activeCat).allowedPartnerRoles.includes(p.Partner_Type)&&activeCat!=='INTERNAL')return false;
    return p.Partner_Type !== 'Internal_Loc' || (activeCat !== 'INTERNAL' && srcOrd?.Partner_ID === p.Partner_ID);
  });
  const firstPartnerId = (activeCat !== 'INTERNAL' && (srcOrd?.Partner_ID || selectedPo?.Company_ID) && externalPartners.some(p => p.Partner_ID === (srcOrd?.Partner_ID || selectedPo?.Company_ID)))
    ? (srcOrd?.Partner_ID || selectedPo.Company_ID)
    : '';

  const partnerTypeLabel = t => ({ Customer: '客户', Supplier: '供应商', Both: '客户/供应商', Internal_Loc: '内部仓位' }[t] || t || '');
  const partnerOpts = '<option value="">请选择往来伙伴</option>' + externalPartners.map(p =>
    `<option value="${escapeHtml(p.Partner_ID)}" ${p.Partner_ID === firstPartnerId ? 'selected' : ''}>${escapeHtml(p.Partner_Name)}${p.Partner_Type ? ` (${escapeHtml(partnerTypeLabel(p.Partner_Type))})` : ''}</option>`
  ).join('');

  const internalLocs = internalTargetLocations(data);
  const legacyInternalName = srcOrd?.Partner_ID
    ? ((data.Partner_Master || []).find(p => p.Partner_ID === srcOrd.Partner_ID)?.Partner_Name || srcOrd.Partner_ID)
    : '';
  const selectedInternalLoc = editOrder && srcOrd.Order_Category==='INTERNAL'
    ? (['内部实验室','内部测试实验室'].includes(legacyInternalName)?'实验室':legacyInternalName) : '';
  const internalLocOpts = '<option value="">请选择内部目标仓位</option>' + internalLocs.map(loc =>
    `<option value="${escapeHtml(loc)}" ${loc === selectedInternalLoc ? 'selected' : ''}>${escapeHtml(loc)}</option>`
  ).join('');

  const contactOpts = buildPartnerContactOptions(
    data.Contact_Master || [],
    firstPartnerId,
    srcOrd?.Contact_ID || ''
  );

  const defaultPlanned = editOrder ? (srcLines[0]?.Planned_Date || '') : (options.prefillOrder ? (srcLines[0]?.Planned_Date || '') : '');
  const defaultPurpose = convertFrom
    ? `${srcOrd?.Purpose_Background || ''}（由研发需求 ${srcOrd?.Order_ID} 转化）`.trim()
    : (srcOrd?.Purpose_Background || '');

  const hideContact = activeCat === 'PO_ADHOC' || ['INTERNAL','PRODUCTION'].includes(activeCat);
  const activeSenderEmployees=(data.Employee_Master||[]).filter(e=>e.Status==='Active'&&String(e.Is_Archived).toLowerCase()!=='true');
  const storedSenderId=policy.showDefaultSender?String(srcOrd?.Default_Sender_Employee_ID||'').trim():'';
  const defaultSenderId=activeSenderEmployees.some(e=>e.Employee_ID===storedSenderId)?storedSenderId:(!editOrder&&activeSenderEmployees.length===1?activeSenderEmployees[0].Employee_ID:'');
  const defaultSender=activeSenderEmployees.find(e=>e.Employee_ID===defaultSenderId)||null;

  return `
    <form id="new-order-form" class="form-stack"
          data-edit-order-id="${escapeHtml(editOrder ? srcOrd.Order_ID : '')}"
          data-record-version="${escapeHtml(editOrder ? (srcOrd.Record_Version || 1) : '')}"
          data-convert-from="${escapeHtml(convertFrom ? srcOrd.Order_ID : '')}">
      ${convertFrom ? `<p class="callout">正在将研发寄送 <strong class="mono">${escapeHtml(srcOrd.Order_ID)}</strong> 转为正式客户订单：提交后原单将自动标记为「已取消」并保留关联记录。</p>` : ''}

      <div class="order-required-guide"><strong>单据信息</strong>${helpDot('蓝色底框为待填必填项')}</div>
      <div class="form-grid">
        <label class="field">
          <span>单据类型 * ${helpDot(explain(activeCat,meta))}</span>
          <select name="Order_Category" id="ord-cat-select" required>
            ${newCategoryChoices.map(code=>ORDER_CATEGORY_META[code]).map(m=>
              `<option value="${m.code}" ${m.code === activeCat ? 'selected' : ''}>${m.label}</option>`
            ).join('')}
          </select>
        </label>
        <label class="field">
          <span>归属项目 *</span>
          <input data-suggest="project" name="Project_ID" value="${escapeHtml(srcOrd?.Project_ID || selectedPo?.Project_ID || '')}" placeholder="请选择或输入归属项目..." required>
        </label>
      </div>

      <div class="form-grid" id="prod-fields" hidden>
        <label class="field"><span>目标产线 *</span><select name="Production_Location" ${activeCat==='PRODUCTION'?'required':'disabled'}>
          <option value="">请选择目标产线</option>
          ${fixedLocations(data,{includeProduction:true}).includes('产线仓')?'<option value="产线仓" '+(editOrder && srcOrd.Production_Location==='产线仓'?'selected':'')+'>产线仓</option>':''}
        </select></label>
        <label class="field">计划产出成品 *<select name="Output_Item_ID" data-lookup="item" ${activeCat==='PRODUCTION'?'required':''}><option value="">请选择要生产的成品</option>
        ${data.Item_Master.filter(i=>['SEMI','FG'].includes(i.Item_Type)&&i.Status!=='Deprecated').map(i=>`<option value="${escapeHtml(i.Item_ID)}" ${srcOrd?.Output_Item_ID===i.Item_ID?'selected':''}>${escapeHtml(i.Item_Name)}</option>`).join('')}</select></label>
        <label class="field" id="ord-production-plan-qty-wrap" ${editOrder?'hidden':''}><span>本次计划产出数量（用于生成用料计划）*</span><input id="ord-production-plan-qty" type="number" min="1" step="1" value="1" inputmode="numeric" required></label>
      </div>

      <div class="form-grid" id="ord-partner-row">
        <div class="field" id="ord-partner-field" ${activeCat === 'INTERNAL' ? 'hidden' : ''}>
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span id="ord-partner-label" style="font-weight:600;font-size:12.5px;">${escapeHtml(meta.partnerLabel)} *</span>
            <button type="button" class="ghost-btn sm" id="btn-toggle-inline-partner" style="padding:0.1rem 0.4rem;">${icon('plus')} 新伙伴</button>
          </div>
          <select data-lookup="partner" name="Partner_ID" id="ord-partner-select" ${activeCat === 'INTERNAL' ? 'disabled' : 'required'}>${partnerOpts}</select>
        </div>
        <label class="field" id="ord-internal-loc-wrap" ${activeCat !== 'INTERNAL' ? 'hidden' : ''}>
          <span>内部目标仓位 *</span>
          <select name="Internal_Location" id="ord-internal-loc-select" ${activeCat === 'INTERNAL' ? 'required' : 'disabled'}>${internalLocOpts}</select>
        </label>
        <div class="field" id="ord-contact-wrap" ${hideContact ? 'hidden' : ''}>
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span id="ord-contact-label" style="font-weight:600;font-size:12.5px;">收件 / 对接联系人 ${meta.requireContact ? '*' : ''}</span>
            <button type="button" class="ghost-btn sm" id="btn-toggle-inline-contact" style="padding:0.1rem 0.4rem;">${icon('plus')} 新收件人</button>
          </div>
          <select data-lookup="contact" name="Contact_ID" id="ord-contact-select" ${!hideContact && meta.requireContact ? 'required' : ''}>${contactOpts}</select>
        </div>
      </div>

      <!-- 建单弹窗内快捷新建客户/供应商档案 -->
      <div id="inline-partner-box" class="contact-box" hidden>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="micro-label">NEW PARTNER · 自动建档并绑定本单</span>
          <button type="button" class="ghost-btn sm" id="btn-cancel-inline-partner">使用已有伙伴 ${icon('close')}</button>
        </div>
        <div class="form-grid">
          <label class="field"><span>新公司 / 机构名称 *</span><input id="ip-name" placeholder="如 某智能科技 / 新加工厂"></label>
          <label class="field"><span>角色定位</span>
            <select id="ip-type">
              <option value="Customer">Customer 客户</option>
              <option value="Supplier" ${meta.dir === 'INBOUND' ? 'selected' : ''}>Supplier 供应商</option>
              <option value="Both">Both 双向商业伙伴</option>
            </select>
          </label>
        </div>
        <label class="field"><span>业务分类 / 备注</span><input data-suggest="category" id="ip-cat" placeholder="如 整机客户 / 电商打样 / 方案合作方"></label>
      </div>

      <!-- O6: 弹窗内快捷新建联系人面板（无需跳去 CRM 页重填） -->
      <div id="inline-contact-box" class="contact-box" hidden>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="micro-label">NEW RECIPIENT · 自动存入当前伙伴地址簿</span>
          <button type="button" class="ghost-btn sm" id="btn-cancel-inline-contact">使用已有联系人 ${icon('close')}</button>
        </div>
        <div class="form-grid">
          <label class="field"><span>新收件人姓名 *</span><input id="ic-name" placeholder="如 王工"></label>
          <label class="field"><span>岗位 / 联系电话</span><input id="ic-phone" placeholder="如 13800000000"></label>
        </div>
        <label class="field"><span>详细收件地址 *</span><input id="ic-addr" placeholder="省市区街道门牌号"></label>
      </div>

      <div class="form-grid">
        <label class="field">
          <span id="ord-dri-label">${activeCat === 'INTERNAL' ? '领用人 / 保管责任人 *' : '我司负责人 *'}</span>
          <input data-suggest="dri" name="Our_DRI" value="${escapeHtml(srcOrd?.Our_DRI || '')}" placeholder="填写负责人或领用人姓名" required>
        </label>
        <label class="field">
          <span>计划交付 / 期望到货日 *</span>
          <input type="date" name="Planned_Date" id="ord-planned-date" value="${escapeHtml(defaultPlanned)}" required autocomplete="off">
          ${editOrder?'':`<button type="button" id="ord-use-date" class="ghost-btn sm">采用建议日期 ${defaultPlannedDateFor(activeCat)}</button>`}
          <small id="ord-date-error" role="alert" hidden>请手动选择交期。</small>
        </label>
      </div>

      <details id="ord-default-sender" class="optional-group default-sender-order" ${policy.showDefaultSender?'':'hidden'} ${defaultSenderId?'':'open'}>
        <summary>默认发货人 · <span data-default-sender-summary>${defaultSender?escapeHtml([defaultSender.Employee_Name,defaultSender.Company].filter(Boolean).join(' · ')):'请选择默认发货人'}</span></summary>
        <div class="form-grid">
          <label class="field">
            <span>默认发货人 / 物流负责人 <span class="req-star" data-default-sender-star>${policy.showDefaultSender?'*':''}</span> ${helpDot('这里保存的是订单的默认发货人，与订单负责人 Our_DRI 分开。实际出库时按此默认值带入，仍可临时改成本次真实发货人；员工档案以后修改不会改写历史包裹快照。')}</span>
            <select name="Default_Sender_Employee_ID" id="ord-default-sender-select" ${!policy.showDefaultSender?'disabled':''} ${policy.showDefaultSender?'required':''}>
              <option value="">请选择员工档案</option>
              ${activeSenderEmployees.map(e=>`<option value="${escapeHtml(e.Employee_ID)}" ${e.Employee_ID===defaultSenderId?'selected':''}>${escapeHtml(e.Employee_Name)}${e.Company?' · '+escapeHtml(e.Company):''}</option>`).join('')}
            </select>
          </label>
          <div class="default-sender-preview" data-default-sender-preview>
            ${defaultSender?`<strong>${escapeHtml(defaultSender.Employee_Name)}</strong><span>${escapeHtml(defaultSender.Company||'未填写公司')}</span><span>${escapeHtml(defaultSender.Phone||'未填写电话')}</span><span>${escapeHtml(defaultSender.Sender_Address||'未填写寄件地址')}</span>`:'<span>尚无有效员工档案。请先到「客户与伙伴 → 我司员工」建立物流发货人的资料。</span>'}
          </div>
        </div>
      </details>

      <div class="form-grid" id="ord-stage-status-row" ${stageStatus.visible?'':'hidden'}>
        <label class="field" id="ord-stage-field" ${stageStatus.showStage?'':'hidden'}>
          <span id="ord-stage-label">${escapeHtml(policy.stageLabel||'研发阶段')}</span>
          <select name="Stage" ${stageStatus.showStage?'':'disabled'}>
            ${PROJECT_STAGES.map(st =>
              `<option value="${st}" ${(srcOrd?.Stage || DEFAULT_STAGE) === st ? 'selected' : ''}>${escapeHtml(st)}</option>`
            ).join('')}
          </select>
        </label>
        ${editOrder ? `
          <label class="field" ${stageStatus.showStatus ? '' : 'hidden'}>
            <span>单据状态 (Status)</span>
            <select name="Status" ${stageStatus.showStatus ? '' : 'disabled'}>
              ${['Open', 'Partial', 'Done'].map(st =>
                `<option value="${st}" ${(srcOrd?.Status || 'Open') === st ? 'selected' : ''}>${st}</option>`
              ).join('')}
            </select>
          </label>
        ` : ''}
      </div>

      <div class="form-grid" id="ord-po-wrap" ${activeCat !== 'SO_FORMAL' ? 'hidden' : ''}>
        <label class="field"><span>客户 PO / 临时订单 ${legacyFormal?'（历史单选填）':'*'}</span>
          <select name="PO_ID" id="ord-po-select" ${activeCat === 'SO_FORMAL'&&!legacyFormal ? 'required' : ''}>
            <option value="">${legacyFormal?'保留历史单据原有归属':'选择已经建立的正式 PO 或 TMP'}</option>
            ${poChoices.map(p => `<option value="${escapeHtml(p.PO_ID)}" ${p.PO_ID === selectedPoId ? 'selected' : ''}>${p.PO_Type === 'TEMP' ? '[TMP 待补签] ' : '[正式 PO] '}${escapeHtml(p.PO_No)} · ${escapeHtml((data.Partner_Master || []).find(c => c.Partner_ID === p.Company_ID)?.Partner_Name || p.Company_ID)}</option>`).join('')}
          </select><small id="ord-po-hint">选定后只可发白名单物料，并自动按已发和其他出货单占用计算可用量。</small>
        </label>
        <label class="field"><span>合同 / 附件链接（选填）</span><input name="Attachment_URL" type="url" value="${escapeHtml(srcOrd?.Attachment_URL || '')}" placeholder="https://..."></label>
      </div>

      <div class="form-grid" id="ord-extno-wrap" ${activeCat === 'SO_FORMAL' || (!meta.requireExtNo && !srcOrd?.External_Order_No) ? 'hidden' : ''}>
        <label class="field">
          <span>外部合同号 / 单号 ${meta.requireExtNo && activeCat !== 'SO_FORMAL' ? '*' : ''}</span>
          <input name="External_Order_No" id="ord-extno-input" value="${escapeHtml(srcOrd?.External_Order_No || '')}" placeholder="如 SO-202612-01" ${meta.requireExtNo && activeCat !== 'SO_FORMAL' ? 'required' : ''}>
        </label>
        <label class="field">
          <span>合同 / 附件链接（选填）</span>
          <input name="Attachment_URL" type="url" value="${escapeHtml(srcOrd?.Attachment_URL || '')}" placeholder="https://...">
        </label>
      </div>

      <details id="ord-commercial-wrap" class="optional-group" ${srcOrd?.Payment_Amount || srcOrd?.Invoice_No || srcOrd?.Expected_Payment_Date || srcOrd?.Actual_Payment_Date ? 'open' : ''} ${!meta.showCommercial ? 'hidden' : ''}>
        <summary>开票与结算</summary>
        <div class="form-grid"><label class="field">
          <span>单据金额（元）</span>
          <input type="number" name="Payment_Amount" min="0" step="0.01" value="${escapeHtml(srcOrd?.Payment_Amount ?? 0)}">
        </label>
        <label class="field">
          <span>开票 / 收票状态</span>
          <select name="Invoice_Status">
            ${['Pending', 'Invoiced', 'Paid', 'Not_Required'].map(st =>
              `<option value="${st}" ${(srcOrd?.Invoice_Status || 'Pending') === st ? 'selected' : ''}>${st}</option>`
            ).join('')}
          </select>
        </label>
        <label class="field">
          <span>预计回款 / 付款日期</span>
          <input type="date" name="Expected_Payment_Date" value="${escapeHtml(srcOrd?.Expected_Payment_Date || '')}">
        </label>
        <label class="field">
          <span>实际回款 / 结清日期</span>
          <input type="date" name="Actual_Payment_Date" value="${escapeHtml(srcOrd?.Actual_Payment_Date || '')}">
        </label>
        <label class="field" style="grid-column:1 / -1;">
          <span>发票号码（选填）</span>
          <input name="Invoice_No" value="${escapeHtml(srcOrd?.Invoice_No || '')}" placeholder="INV-...">
        </label></div>
      </details>

      <div class="field order-materials">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.4rem;flex-wrap:wrap;">
          <span>物料明细 *</span>
          <div style="display:flex;gap:0.35rem;flex-wrap:wrap;">
            <button type="button" id="btn-toggle-ord-kit" class="ghost-btn sm">${icon('kit')} 引入材料包</button>
            <button type="button" id="btn-toggle-inline-item" class="ghost-btn sm">${icon('plus')} 快速建新料号</button>
            <button type="button" class="sm" data-pick-many=".ol-item">批量选择</button> <button type="button" id="btn-add-order-line" class="sm">${icon('plus')} 添加一行物料</button>
            <button type="button" id="btn-clear-ord-lines" class="ghost-btn sm" style="color:var(--terracotta);" title="${editOrder ? '只清空本次新增且尚未保存的明细；已保存明细请在订单详情使用“取消未交数量”' : '清空尚未保存的物料明细行'}">${icon('trash')} ${editOrder ? '清空新增行' : '清空物料'}</button>
          </div>
        </div>
        <div id="ord-kit-box" class="contact-box" hidden style="margin-top:0.3rem;">
          <div style="display:flex;gap:0.4rem;align-items:center;flex-wrap:wrap;">
            <span class="micro-label muted" style="white-space:nowrap;display:inline-flex;align-items:center;gap:0.25rem;">${icon('kit')} 按材料包一键展开子料</span>
            <select data-lookup="item" id="ord-kit-select" class="kit-select">
              <option value="">选择材料包 / 套件...</option>
              ${(() => {
                const counts = new Map();
                for (const b of (data.BOM_Recipe || [])) counts.set(b.Parent_Item_ID, (counts.get(b.Parent_Item_ID) || 0) + 1);
                return (data.Item_Master || []).filter(i => counts.has(i.Item_ID))
                  .map(k => `<option value="${escapeHtml(k.Item_ID)}">${escapeHtml(k.Item_Name)} (${counts.get(k.Item_ID)} 项子料)</option>`).join('');
              })()}
            </select>
            <input id="ord-kit-sets" type="number" min="1" step="1" value="1" title="展开套数" style="width:62px;height:2rem;font-size:12px;">
            <button type="button" class="primary sm" id="btn-apply-ord-kit" style="height:2rem;">展开填入</button>
            <button type="button" class="ghost-btn sm" id="btn-cancel-ord-kit">收起 ${icon('close')}</button>
          </div>
        </div>
        <div id="inline-item-box" class="contact-box" hidden style="margin-top:0.3rem;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span class="micro-label">QUICK NEW ITEM · 立即写入物料主数据并加入明细行</span>
            <button type="button" class="ghost-btn sm" id="btn-cancel-inline-item">收起 ${icon('close')}</button>
          </div>
          <div class="form-grid">
            <label class="field"><span>新物料标准名称 * ${helpDot('配置或校准差异填在规格栏。PCB 不兼容或采购料号不同，请新建料号。')}</span><input id="ii-name" placeholder="如 新型测试转接板 V1"></label>
            <label class="field"><span>图号（选填）</span><textarea id="ii-partno" rows="2" placeholder="选填，每行一个"></textarea></label>
          </div>
          <div class="form-grid">
            <label class="field"><span>归属项目代号 *</span><input data-suggest="project" id="ii-project" value="" placeholder="请选择或输入归属项目..."></label>
            <label class="field"><span>形态分类</span>
              <select id="ii-type">
                <option value="RAW">散料 / 原材 (RAW)</option>
                <option value="SEMI" selected>半成品 / 模组 (SEMI)</option>
                <option value="FG">组装成品 (FG)</option>
                <option value="DEV_KIT">开发套件 (DEV_KIT)</option>
                <option value="KIT">虚拟材料包 / 套件模板 (KIT)</option>
              </select>
            </label>
          </div>
          <div style="display:flex;gap:0.45rem;align-items:flex-end;">
            <label class="field" style="flex:1;"><span>计量单位 *</span><input data-suggest="unit" id="ii-unit" value="pcs"></label>
            <button type="button" class="primary sm" id="btn-save-inline-item" style="height:2.2rem;">确认建料并填入</button>
          </div>
          <small id="ii-err" style="color:var(--terracotta)" hidden></small>
        </div>
        <div id="ord-lines-wrap" style="display:grid;gap:0.45rem;margin-top:0.35rem;">
          ${(srcLines && srcLines.length ? srcLines : [{}]).map(line =>
            renderOrderLineInputRow(data, editOrder ? line : { ...line, Spec_Variant:'', Planned_Date:options.prefillLines?line.Planned_Date:'', Order_Line_ID: '', Fulfilled_Qty: 0 }, invMap, defaultPlanned)
          ).join('')}
        </div>
        <small id="ord-item-policy-hint" class="callout" hidden></small>
      </div>

      <label class="field purpose-field">
        <span id="ord-purpose-label">${escapeHtml(policy.purposeLabel)} *</span>
        <textarea name="Purpose_Background" placeholder="${escapeHtml(policy.purposePlaceholder)}" required>${escapeHtml(defaultPurpose)}</textarea>
        <div id="purpose-quickfill" class="purpose-quickfill" aria-label="常用用途快捷填入"></div>
      </label>

      <div class="dialog-actions">
        <button type="submit" class="primary">${editOrder ? '保存单据修改' : (convertFrom ? '确认转化为正式订单' : '创建单据')}</button>
      </div>
    </form>
  `;
}

export function renderOrderLineInputRow(data, line = {}, invMap = null, fallbackDate = '') {
  const map = invMap || computeInventoryModel(data, 'ALL').byItemMap;
  const hasItem = Boolean(line.Item_ID);
  const placeholderOpt = `<option value="" ${!hasItem ? 'selected' : ''}>— 请选择物料（未选不计入） —</option>`;
  const itemOpts = placeholderOpt + (data.Item_Master || []).map(i => {
    const entry = map.get(i.Item_ID);
    const onHand = entry ? entry.localQty : 0;
    const atp = entry ? entry.atpQty : 0;
    const stockTag = entry && entry.reservedQty > 0
      ? `在库 ${onHand} / 待发后结余 ${atp} ${i.Unit || 'pcs'}`
      : `在库 ${onHand} ${i.Unit || 'pcs'}`;
    return `<option value="${escapeHtml(i.Item_ID)}" ${line.Item_ID === i.Item_ID ? 'selected' : ''}>${escapeHtml(i.Item_Name)} (${escapeHtml([i.Item_ID,i.Drawing_Number].filter(Boolean).join(' · '))}) · ${escapeHtml(stockTag)}</option>`;
  }).join('');

  const hasFulfilled = parseNum(line.Fulfilled_Qty) > 0;
  const persisted = Boolean(line.Order_Line_ID);
  const removeLocked = hasFulfilled || persisted;
  const lineDate = line.Planned_Date || fallbackDate || '';
  return `
    <div class="bom-edit-row order-line-row" data-movable=""
         data-line-id="${escapeHtml(line.Order_Line_ID || '')}"
         data-fulfilled="${escapeHtml(line.Fulfilled_Qty ?? 0)}"
         data-legacy-spec="${escapeHtml(line.Spec_Variant || '')}">
      ${grip("移动订单物料")}<select data-lookup="item" data-initial-item="${escapeHtml(line.Item_ID||'')}" class="ol-item ${!hasItem ? 'is-placeholder' : ''}" required>${itemOpts}</select>
      <input class="ol-qty" type="number" min="${Math.max(1,parseNum(line.Fulfilled_Qty)||0)}" step="1" value="${escapeHtml(line.Requested_Qty || 1)}" required title="需求数量${hasFulfilled?'（已履约 '+parseNum(line.Fulfilled_Qty)+'，不可低于该数量）':''}">
      <input class="ol-date" type="date" required autocomplete="off" value="${escapeHtml(lineDate)}" title="本行计划交货日期（分批交货可逐行修改）">
      <button type="button" class="ghost-btn sm btn-del-ol-row" ${removeLocked ? `disabled title="${persisted ? '已保存明细不可直接删除，请在订单详情使用“取消未交数量”' : '已有收发流水，不可移除'}"` : 'title="移除未保存的新增行"'}>${icon('close')}</button>
      <label class="ol-requirement" hidden style="grid-column:1/-1;min-width:0">
        <span>配置要求</span>
        <select class="ol-config" aria-label="配置要求" style="max-width:100%" data-initial="${escapeHtml(line.Required_Variant_ID?'V:'+line.Required_Variant_ID:line.Config_Mode||(persisted?'LEGACY':'ANY'))}"></select>
        <small class="muted"></small>
      </label>
      ${line.Spec_Variant?`<small class="ol-legacy-note muted" style="grid-column:1/-1">历史规格备注只读：${escapeHtml(line.Spec_Variant)}。新订单不再填写或匹配旧备注。</small>`:''}
      ${hasFulfilled?`<small style="grid-column:1/-1" class="muted">已履约 ${parseNum(line.Fulfilled_Qty)}，需求请填含已履约数量的总数，不能更换物料。</small>`:''}
    </div>
  `;
}

export function bindDynamicOrderModal(modalBody, data, onSave, extraHandlers = {}) {
  const form = modalBody.querySelector('#new-order-form');
  if (!form) return;
  bindItemFuzzySuggest(modalBody, data, {
    nameInput: form.querySelector('#ii-name'),
    pnInput: form.querySelector('#ii-partno')
  });

  const isEdit = Boolean(form.dataset.editOrderId);
  const originalOrder=isEdit&&(data.Order_Master||[]).find(o=>o.Order_ID===form.dataset.editOrderId);
  const legacyFormal=originalOrder?.Order_Category==='SO_FORMAL'&&!originalOrder.PO_ID;
  const keepBlankSender=originalOrder&&!originalOrder.Default_Sender_Employee_ID;
  const catSel = form.querySelector('#ord-cat-select');
  const ptnSel = form.querySelector('#ord-partner-select');
  const hintEl = catSel.closest('label').querySelector('.help-dot');
  const ptnLabel = form.querySelector('#ord-partner-label');
  const cntWrap = form.querySelector('#ord-contact-wrap');
  const cntLabel = form.querySelector('#ord-contact-label');
  const cntSel = form.querySelector('#ord-contact-select');
  const plannedInput = form.querySelector('#ord-planned-date');
  const extWrap = form.querySelector('#ord-extno-wrap');
  const extInput = form.querySelector('#ord-extno-input');
  const poWrap = form.querySelector('#ord-po-wrap');
  const poSel = form.querySelector('#ord-po-select');
  const poHint = form.querySelector('#ord-po-hint');
  const commWrap = form.querySelector('#ord-commercial-wrap');
  const linesWrap = form.querySelector('#ord-lines-wrap');
  const defaultSenderBox=form.querySelector('#ord-default-sender');
  const defaultSenderSel=form.querySelector('#ord-default-sender-select');
  const defaultSenderSummary=form.querySelector('[data-default-sender-summary]');
  const defaultSenderPreview=form.querySelector('[data-default-sender-preview]');
  const defaultSenderStar=form.querySelector('[data-default-sender-star]');
  const activeSenderEmployees=(data.Employee_Master||[]).filter(e=>e.Status==='Active'&&String(e.Is_Archived).toLowerCase()!=='true');
  function syncDefaultSender(){
    const allow=Boolean(orderPolicy(catSel.value).showDefaultSender);
    if(defaultSenderBox)defaultSenderBox.hidden=!allow;
    if(defaultSenderSel)defaultSenderSel.disabled=!allow;
    if(defaultSenderSel)defaultSenderSel.required=allow&&!keepBlankSender;
    if(defaultSenderStar)defaultSenderStar.textContent=allow&&!keepBlankSender?'*':'';
    if(!allow)return;
    const employee=activeSenderEmployees.find(e=>e.Employee_ID===defaultSenderSel.value);
    if(defaultSenderSummary)defaultSenderSummary.textContent=employee?[employee.Employee_Name,employee.Company].filter(Boolean).join(' · '):'请选择默认发货人';
    if(defaultSenderPreview)defaultSenderPreview.innerHTML=employee?`<strong>${escapeHtml(employee.Employee_Name)}</strong><span>${escapeHtml(employee.Company||'未填写公司')}</span><span>${escapeHtml(employee.Phone||'未填写电话')}</span><span>${escapeHtml(employee.Sender_Address||'未填写寄件地址')}</span>`:'<span>尚无有效员工档案。请先到「客户与伙伴 → 我司员工」建立物流发货人的资料。</span>';
    if(!employee&&defaultSenderBox)defaultSenderBox.open=true;
  }
  defaultSenderSel?.addEventListener('change',syncDefaultSender);

  const useDate=form.querySelector('#ord-use-date');
  const dateError=form.querySelector('#ord-date-error');
  const syncDates=()=>{
    dateError.hidden=Boolean(plannedInput.value);
    for(const input of linesWrap.querySelectorAll('.ol-date')){
      if(!input.dataset.individual)input.value=plannedInput.value;
    }
  };
  for(const input of linesWrap.querySelectorAll('.ol-date')){
    if(input.value&&input.value!==plannedInput.value)input.dataset.individual='1';
  }
  linesWrap.addEventListener('input',e=>{
    if(e.target.matches('.ol-date'))e.target.dataset.individual='1';
  });
  plannedInput.addEventListener('input',syncDates);
  plannedInput.addEventListener('invalid',()=>{dateError.hidden=false});
  if(useDate)useDate.onclick=()=>{
    plannedInput.value=defaultPlannedDateFor(catSel.value);
    syncDates();
    plannedInput.focus();
  };

  const inlinePartnerBox = form.querySelector('#inline-partner-box');
  const ipName = form.querySelector('#ip-name');
  const ipType = form.querySelector('#ip-type');
  const ipCat = form.querySelector('#ip-cat');

  const inlineBox = form.querySelector('#inline-contact-box');
  const icName = form.querySelector('#ic-name');
  const icPhone = form.querySelector('#ic-phone');
  const icAddr = form.querySelector('#ic-addr');

  const inlineItemBox = form.querySelector('#inline-item-box');
  const iiName = form.querySelector('#ii-name');
  const iiPart = form.querySelector('#ii-partno');
  const iiProject = form.querySelector('#ii-project');
  const iiType = form.querySelector('#ii-type');
  const iiUnit = form.querySelector('#ii-unit');
  const iiErr = form.querySelector('#ii-err');

  // Do not carry a different contract's receipts into the next transaction.
  let previousCategory = catSel.value, previousPartner = ptnSel.value, previousPO = poSel.value;
  function syncCommercialFields(){
    for(const box of [extWrap,poWrap,commWrap]){
      for(const el of box.querySelectorAll('input,select')){
        if(el!==poSel)el.disabled=box.hidden;
      }
    }
  }
  function resetCommercial(message) {
    if(form.dataset.restoringDraft)return true;
    const fields=[extInput,...form.querySelectorAll('[name=Attachment_URL]'),...commWrap.querySelectorAll('input,select')];
    if(!fields.some(x=>x.value && x.value!=='Pending' && x.value!=='0'))return true;
    if(!confirm(message+'会清空原合同号、附件和开票结算信息，继续吗？'))return false;
    for(const el of fields)el.value=el.name==='Invoice_Status'?'Pending':'';
    return true;
  }
  syncCommercialFields();
  // O2: 切换客户/供应商自动联动过滤联系人并选中该公司默认收件人
  ptnSel.addEventListener('change', () => {
    if(previousPartner && previousPartner!==ptnSel.value && ['PO_SUPPLIER','SUBCONTRACT'].includes(catSel.value) &&
      !resetCommercial('更换供货商或加工商')){ptnSel.value=previousPartner;return;}
    previousPartner=ptnSel.value;
    cntSel.innerHTML = buildPartnerContactOptions(data.Contact_Master || [], ptnSel.value, '');
  });

  // 用途说明快捷填入：按单据类型切换常用场景；已有文字时追加，避免覆盖用户输入。
  const purposeInput = form.elements.Purpose_Background;
  const purposeQuickfill = form.querySelector('#purpose-quickfill');
  const purposePresets = {
    INTERNAL: [
      ['样机验证','用于样机装配、功能验证及阶段性测试，领用后由领用人负责保管。'],
      ['借用测试','因研发测试需要临时借用，测试结束后按实际情况办理退仓。'],
      ['实验室调试','用于实验室联调、问题复现与数据采集，物料仅限内部研发使用。'],
      ['临时领用','因项目临时验证需求领用，具体使用情况由领用人跟进。']
    ],
    PRODUCTION: [
      ['试产组装','用于试产阶段产品组装，按计划投产数量领料并跟踪实际消耗。'],
      ['EVT 验证','用于 EVT 阶段工程样机组装、功能验证及问题整改。'],
      ['工程样机','用于工程样机制作与装配验证，剩余可用物料按流程退仓。'],
      ['返修补料','用于产线返修及补料，按实际维修数量领用。']
    ],
    RD_SAMPLE: [
      ['客户送样','用于客户样机评估与功能验证，按计划数量寄送。'],
      ['方案验证','用于客户方案验证及关键功能测试，具体测试结果后续同步。'],
      ['联调测试','用于双方软硬件联调、问题复现及数据采集。'],
      ['阶段评估','用于项目阶段性评估与样品确认。']
    ],
    SO_FORMAL: [
      ['正式交付','根据客户订单要求安排正式产品交付，按实际出货数量执行出库。'],
      ['项目交付','用于项目阶段性交付，请按订单约定核对物料、数量及交期。'],
      ['补充交付','用于前序订单的补充交付，具体数量以本单明细为准。']
    ],
    PO_SUPPLIER: [
      ['项目备料','用于项目后续研发及试产备料，按采购计划收货入库。'],
      ['批量采购','根据项目需求进行批量采购，收货后核对实收数量及规格。'],
      ['样品采购','用于研发验证的样品采购，收货后登记入库并安排验证。']
    ],
    PO_ADHOC: [
      ['临时采购','因项目临时需求采购，收货后核对物料规格与数量并入库。'],
      ['研发急料','用于解决当前研发验证的紧急物料需求。']
    ],
    SUBCONTRACT: [
      ['委外加工','按确认的加工要求向供应商发料，完成加工后核对良品及余料。'],
      ['外协打样','用于供应商外协打样及工艺验证，需跟踪样品交付与质量结果。'],
      ['返工处理','针对异常物料安排供应商返工，收发数量及处理结果需闭环记录。']
    ]
  };
  function renderPurposeQuickfill(){
    if(!purposeQuickfill) return;
    const presets = purposePresets[catSel.value] || purposePresets.RD_SAMPLE;
    purposeQuickfill.innerHTML = '<span class="purpose-quickfill-label">快捷填入</span>' +
      presets.map(([label]) => '<button type="button" class="purpose-chip" data-purpose-preset="' +
        escapeHtml(label) + '">' + escapeHtml(label) + '</button>').join('');
  }
  purposeQuickfill?.addEventListener('click', e => {
    const btn = e.target.closest('[data-purpose-preset]');
    if(!btn) return;
    const preset = (purposePresets[catSel.value] || purposePresets.RD_SAMPLE)
      .find(([label]) => label === btn.dataset.purposePreset);
    if(!preset) return;
    const current = purposeInput.value.trim();
    purposeInput.value = current ? current + '\n' + preset[1] : preset[1];
    purposeInput.focus();
    purposeInput.setSelectionRange(purposeInput.value.length, purposeInput.value.length);
    purposeInput.dispatchEvent(new Event('input', { bubbles: true }));
  });
  renderPurposeQuickfill();

  function syncCategoryChoices(){
    const policy=orderPolicy(catSel.value);
    const keepPartner=ptnSel.value,keepContact=cntSel.value;
    const allowed=(data.Partner_Master||[]).filter(p=>p.Partner_Type!=='Internal_Loc'&&policy.allowedPartnerRoles.includes(p.Partner_Type));
    ptnSel.innerHTML='<option value="">请选择往来伙伴</option>'+allowed.map(p=>`<option value="${escapeHtml(p.Partner_ID)}">${escapeHtml(p.Partner_Name)} [${escapeHtml(p.Partner_Type)}]</option>`).join('');
    ptnSel.value=allowed.some(p=>p.Partner_ID===keepPartner)?keepPartner:'';
    cntSel.innerHTML=buildPartnerContactOptions(data.Contact_Master||[],ptnSel.value,keepContact);
    if(ipType){
      const roles=[['Customer','Customer 客户'],['Supplier','Supplier 供应商'],['Both','Both 双向商业伙伴']].filter(([role])=>policy.allowedPartnerRoles.includes(role));
      const keepRole=ipType.value;
      ipType.innerHTML=roles.map(([role,label])=>`<option value="${role}">${label}</option>`).join('');
      ipType.value=roles.some(([role])=>role===keepRole)?keepRole:(roles[0]?.[0]||'Supplier');
    }
  }

  // 行内新建伙伴联动
  function syncProduction(){
    const policy=orderPolicy(catSel.value);
    const prod=catSel.value==='PRODUCTION';
    const internal=catSel.value==='INTERNAL';
    form.elements.Purpose_Background.placeholder=policy.purposePlaceholder;
    const purposeLabel=form.querySelector('#ord-purpose-label'); if(purposeLabel)purposeLabel.textContent=policy.purposeLabel+' *';
    const status=form.querySelector('[name=Status]');
    const stageStatus=stageStatusVisibility(catSel.value,{hasStatus:Boolean(status),production:prod});
    const stageStatusRow=form.querySelector('#ord-stage-status-row'),stageWrap=form.querySelector('#ord-stage-field'),stageSel=form.elements.Stage,stageLabel=form.querySelector('#ord-stage-label');
    if(stageStatusRow)stageStatusRow.hidden=!stageStatus.visible; if(stageWrap)stageWrap.hidden=!stageStatus.showStage; if(stageSel)stageSel.disabled=!stageStatus.showStage; if(stageLabel&&policy.stageLabel)stageLabel.textContent=policy.stageLabel;
    if(status){status.closest('label').hidden=!stageStatus.showStatus;status.disabled=!stageStatus.showStatus;}
    form.querySelector('#prod-fields').hidden=!prod;
    const productionLoc=form.elements.Production_Location;
    productionLoc.disabled=!prod;
    productionLoc.required=prod;
    const outputSel=form.elements.Output_Item_ID;
    if(outputSel){outputSel.disabled=!prod;outputSel.required=prod;}
    const planQty=form.querySelector('#ord-production-plan-qty'),planQtyWrap=form.querySelector('#ord-production-plan-qty-wrap');
    if(planQtyWrap)planQtyWrap.hidden=!prod||isEdit;
    if(planQty){planQty.disabled=!prod||isEdit;planQty.required=prod&&!isEdit;}
    const ptnRow=form.querySelector('#ord-partner-row')||ptnSel.closest('.form-grid');
    ptnRow.hidden=prod;
    const ptnField=form.querySelector('#ord-partner-field');
    const intWrap=form.querySelector('#ord-internal-loc-wrap');
    const intSel=form.querySelector('#ord-internal-loc-select');
    if(ptnField)ptnField.hidden=internal;
    if(intWrap)intWrap.hidden=!internal;
    if(intSel){intSel.disabled=!internal;intSel.required=internal;}
    const driLabel=form.querySelector('#ord-dri-label');
    if(driLabel)driLabel.innerHTML=internal?'领用人 / 保管责任人 <span class="req-star" aria-hidden="true">*</span>':'我司负责人 <span class="req-star" aria-hidden="true">*</span>';
    if(prod||internal){
      inlinePartnerBox.hidden=true;
      inlineBox.hidden=true;
      icName.required=icAddr.required=false;
    }
    syncPartnerRequired();
  }
  const syncPartnerRequired = () => {
    const usingNewPartner = Boolean(inlinePartnerBox && !inlinePartnerBox.hidden);
    ptnSel.disabled = usingNewPartner || catSel.value==='PRODUCTION' || catSel.value==='INTERNAL';
    ptnSel.required = !ptnSel.disabled;
    if (ipName) ipName.required = usingNewPartner;
  };

  form.querySelector('#btn-toggle-inline-partner')?.addEventListener('click', () => {
    inlinePartnerBox.hidden = false;
    syncPartnerRequired();
    // 新伙伴尚无历史联系人，若需收件人自动同步展开新收件人输入框
    const m = ORDER_CATEGORY_META[catSel.value] || ORDER_CATEGORY_META.RD_SAMPLE;
    const hideContact = catSel.value === 'PO_ADHOC' || ['INTERNAL','PRODUCTION'].includes(catSel.value);
    if (!hideContact && m.requireContact && inlineBox.hidden) {
      inlineBox.hidden = false;
      syncContactRequired();
    }
    ipName?.focus();
  });

  form.querySelector('#btn-cancel-inline-partner')?.addEventListener('click', () => {
    inlinePartnerBox.hidden = true;
    syncPartnerRequired();
  });

  // 按材料包一键递归展开填入订单明细行
  const ordKitBox = form.querySelector('#ord-kit-box');
  form.querySelector('#btn-toggle-ord-kit')?.addEventListener('click', () => {
    if (ordKitBox) {
      ordKitBox.hidden = !ordKitBox.hidden;
      if(ordKitBox.hidden)form.querySelector('#ord-kit-sets').value='1';
    }
  });
  form.querySelector('#btn-cancel-ord-kit')?.addEventListener('click', () => {
    if (ordKitBox) ordKitBox.hidden = true;
    form.querySelector('#ord-kit-sets').value='1';
  });
  form.querySelector('#btn-apply-ord-kit')?.addEventListener('click', () => {
    const kitId = form.querySelector('#ord-kit-select')?.value || '';
    const field=form.querySelector('#ord-kit-sets');
    const sets=Number(field.value);
    if(!Number.isSafeInteger(sets)||sets<1){field.focus();field.required=true;field.reportValidity();return;}
    if (!kitId) return;
    const allRecipes = data.BOM_Recipe || [];
    const qtyByItem = new Map();
    const expandRecursive = (pid, mult, visited) => {
      if (visited.has(pid)) return;
      const nextVisited = new Set(visited);
      nextVisited.add(pid);
      const children = allRecipes.filter(b => b.Parent_Item_ID === pid);
      for (const ch of children) {
        const subQty = Math.max(1, parseNum(ch.Qty_Per_Unit || 1)) * mult;
        const hasSub = allRecipes.some(b => b.Parent_Item_ID === ch.Child_Item_ID);
        if (hasSub && !nextVisited.has(ch.Child_Item_ID)) {
          expandRecursive(ch.Child_Item_ID, subQty, nextVisited);
        } else {
          qtyByItem.set(ch.Child_Item_ID, (qtyByItem.get(ch.Child_Item_ID) || 0) + subQty);
        }
      }
    };
    expandRecursive(kitId, sets, new Set());
    if (!qtyByItem.size) return;
    if([...qtyByItem.keys()].some(id=>!form._allowItem(id))){alert('材料包包含当前单据不允许的物料，未添加任何行。请核对白名单或加工配方。');return;}
    const invMap = computeInventoryModel(data, 'ALL').byItemMap;
    const fallbackDate = plannedInput?.value || '';
    const html = Array.from(qtyByItem.entries()).map(([itemId, qty]) =>
      renderOrderLineInputRow(data, { Item_ID: itemId, Requested_Qty: qty, Planned_Date: fallbackDate }, invMap, fallbackDate)
    ).join('');
    // 移除空白占位行后追加（不覆盖已有真实物料，支持连续导入多个材料包！）
    linesWrap.querySelectorAll('.order-line-row').forEach(r => {
      if (!r.dataset.lineId && !r.querySelector('.ol-item')?.value) r.remove();
    });
    linesWrap.insertAdjacentHTML('beforeend', html);
    form._refreshOrderHints();
    if (ordKitBox) ordKitBox.hidden = true;
    form.querySelector('#ord-kit-sets').value='1';
  });

  // 只清除尚未保存的新增行。已保存明细必须走正式取消流程，不能在这里
  // 静默写成没有取消日志的 Cancelled 占位记录。
  form.querySelector('#btn-clear-ord-lines')?.addEventListener('click', () => {
    const entered=[...linesWrap.querySelectorAll('.order-line-row')].filter(row=>!row.dataset.lineId &&
      (row.querySelector('.ol-item').value||row.querySelector('.ol-qty').value!=='1'));
    if(entered.length&&!confirm('清空 '+entered.length+' 条新增物料及其数量、规格和日期？草稿也会同步更新。'))return;
    linesWrap.querySelectorAll('.order-line-row').forEach(row => {
      if (row.dataset.lineId || parseNum(row.dataset.fulfilled || 0) > 0) return;
      row.remove();
    });
    if (!linesWrap.querySelector('.order-line-row')) {
      linesWrap.innerHTML = renderOrderLineInputRow(data, {}, null, plannedInput?.value || '');
    }
    form._refreshOrderHints();
    form.dispatchEvent(new Event('input',{bubbles:true}));
  });

  linesWrap.addEventListener('change', e => {
    if (e.target.classList.contains('ol-item')) {
      const field=e.target, row=field.closest('.order-line-row');
      if(!form.dataset.restoringDraft && field.dataset.initialItem && field.dataset.initialItem!==field.value) {
        if(Number(row.dataset.fulfilled)>0){field.value=field.dataset.initialItem;alert('已有履约记录，不能替换原物料。请新增明细行。');return;}
      }
      field.dataset.initialItem=field.value;
      e.target.classList.toggle('is-placeholder', !e.target.value);
    }
  });

  // 行内快捷新建料号并自动注入当前单据明细下拉框
  form.querySelector('#btn-toggle-inline-item')?.addEventListener('click', () => {
    inlineItemBox.hidden = !inlineItemBox.hidden;
    if (!inlineItemBox.hidden) iiName?.focus();
  });
  form.querySelector('#btn-cancel-inline-item')?.addEventListener('click', () => {
    inlineItemBox.hidden = true;
    if (iiErr) iiErr.hidden = true;
  });
  const saveInlineItemBtn = form.querySelector('#btn-save-inline-item');
  saveInlineItemBtn?.addEventListener('click', () => {
    withButtonLock(saveInlineItemBtn, async reqId => {
      const name = (iiName?.value || '').trim();
      if (!name) {
        iiErr.textContent = '请填写新物料标准名称';
        iiErr.hidden = false;
        iiName?.focus();
        return;
      }
      const projVal = (iiProject?.value || '').trim();
      if (!projVal) {
        iiErr.textContent = '请选择或输入新物料的归属项目代号';
        iiErr.hidden = false;
        iiProject?.focus();
        return;
      }
      const dup = findDuplicateActiveItemName(data.Item_Master, name);
      if (dup) {
        iiErr.textContent = `已存在同名启用物料：${dup.Item_Name} (${dup.Item_ID})`;
        iiErr.hidden = false;
        return;
      }
      iiErr.hidden = true;
      if (typeof extraHandlers.onQuickCreateItem === 'function') {
        try {
          const created = await extraHandlers.onQuickCreateItem({
            Item_Name: name,
            Drawing_Number: (iiPart?.value || '').trim(),
            Item_Type: iiType?.value || 'SEMI',
            Unit: (iiUnit?.value || 'pcs').trim() || 'pcs',
            Project_Code: projVal,
            Is_Key_Focus: true,
            Safety_Stock: 5,
            Status: 'Active'
          }, reqId);
          if (created?.Item_ID) {
            const optLabel = `${created.Item_Name} (${[created.Item_ID,created.Drawing_Number].filter(Boolean).join(' · ')}) · 在库 0 ${created.Unit || 'pcs'}`;
            linesWrap.querySelectorAll('select.ol-item').forEach(sel => {
              if (!Array.from(sel.options).some(o => o.value === created.Item_ID)) {
                sel.add(new Option(optLabel, created.Item_ID));
              }
            });
            const lastSel = linesWrap.lastElementChild?.querySelector('select.ol-item');
            if (lastSel) {lastSel.value=created.Item_ID;syncConfigRows()}
            iiName.value = '';
            iiPart.value = '';
            if (iiProject) iiProject.value = '';
            inlineItemBox.hidden = true;
          }
        } catch (err) {
          iiErr.textContent = err.message || '新建物料失败';
          iiErr.hidden = false;
        }
      }
    }, '建料中...');
  });

  // O6: 弹窗内展开/收起「＋新收件人」
  const syncContactRequired = () => {
    const m = ORDER_CATEGORY_META[catSel.value] || ORDER_CATEGORY_META.RD_SAMPLE;
    const hideContact = catSel.value === 'PO_ADHOC' || ['INTERNAL','PRODUCTION'].includes(catSel.value);
    const usingInline = !hideContact && !inlineBox.hidden;
    cntSel.disabled = usingInline;
    cntSel.required = !hideContact && !usingInline && m.requireContact;
    icName.required = usingInline;
    icAddr.required = usingInline;
  };

  form.querySelector('#btn-toggle-inline-contact')?.addEventListener('click', () => {
    inlineBox.hidden = false;
    syncContactRequired();
    icName.focus();
  });

  form.querySelector('#btn-cancel-inline-contact')?.addEventListener('click', () => {
    inlineBox.hidden = true;
    syncContactRequired();
  });

  catSel.addEventListener('change', e => {
    if(catSel.value!==previousCategory&&!form.dataset.restoringDraft){
      const generated=previousCategory==='PRODUCTION' && !isEdit && linesWrap.querySelector('[data-plan-signature]');
      if((generated&&!confirm('切换类型将清除本次生产计划中的全部用料行，继续吗？'))||!resetCommercial('切换单据类型')){
        catSel.value=previousCategory; e.stopImmediatePropagation(); return;
      }
      if(generated)linesWrap.innerHTML=renderOrderLineInputRow(data,{},null,plannedInput.value);
      poSel.value='';previousPO='';
    }
    previousCategory=catSel.value;
    const m = ORDER_CATEGORY_META[catSel.value] || ORDER_CATEGORY_META.RD_SAMPLE;
    hintEl.dataset.tip = explain(catSel.value,m);
    hintEl.setAttribute('aria-label',hintEl.dataset.tip);
    ptnLabel.textContent = m.partnerLabel + ' *';

    const hideContact = catSel.value === 'PO_ADHOC' || ['INTERNAL','PRODUCTION'].includes(catSel.value);
    cntWrap.hidden = hideContact;
    if (hideContact) inlineBox.hidden = true;
    cntLabel.textContent = '收件 / 对接联系人' + (m.requireContact ? ' *' : '');

    if (useDate) {
      useDate.textContent='采用建议日期 '+defaultPlannedDateFor(catSel.value);
    }

    const customerPoMode = catSel.value === 'SO_FORMAL';
    poWrap.hidden = !customerPoMode;
    poSel.required = customerPoMode&&!legacyFormal;
    extWrap.hidden = customerPoMode || !m.requireExtNo;
    extInput.required = !customerPoMode && m.requireExtNo;
    commWrap.hidden = !m.showCommercial;
    syncCommercialFields();
    syncCategoryChoices();
    previousPartner=ptnSel.value;
    syncLineItemPolicy();
    syncPoWhitelist();
    syncContactRequired();
  });

  function syncPoWhitelist(){
    const formal=catSel.value==='SO_FORMAL';
    const po=(data.Customer_PO||[]).find(p=>p.PO_ID===poSel.value&&p.Status==='Active');
    if(formal&&!po)for(const option of linesWrap.querySelectorAll('.ol-item option')){option.hidden=false;option.disabled=false;}
    if(!formal||!po){if(poHint)poHint.textContent='选定后只可发白名单物料，并自动按已发和其他出货单占用计算可用量。';return;}
    const avail=poAvailableForOrder(data,po.PO_ID,form.dataset.editOrderId||'');
    if(poHint)poHint.textContent=`${po.PO_Type==='TEMP'?'TMP 独立配额':'正式 PO 白名单'} · ${[...avail.values()].map(x=>`${(data.Item_Master||[]).find(i=>i.Item_ID===x.Item_ID)?.Item_Name||x.Item_ID} 还可排 ${Math.max(0,x.available)}`).join(' · ')}`;
    for(const row of linesWrap.querySelectorAll('.order-line-row')){
      const sel=row.querySelector('.ol-item');if(!sel)continue;
      for(const opt of sel.options){
        if(!opt.value)continue;
        const ok=avail.has(opt.value);opt.hidden=!ok;opt.disabled=!ok;
      }
      if(sel.value&&!avail.has(sel.value)){
        sel.value='';sel.dataset.initialItem='';sel.classList.add('is-placeholder');
        row.querySelector('.ol-qty').value='1';
        row.querySelector('.ol-date').value=plannedInput.value;
      }
    }
  }

  let productionPlanSignature='';
  function productionPlanState(){
    const output=form.elements.Output_Item_ID?.value||'';
    const units=Number(form.querySelector('#ord-production-plan-qty')?.value||0);
    const validUnits=Number.isSafeInteger(units)&&units>0;
    const required=new Map(productionPlanRequirements(data,output,units).map(row=>[row.Item_ID,row.Qty]));
    return {output,units,validUnits,required};
  }
  function productionPlanHint(){
    const hint=form.querySelector('#ord-item-policy-hint'); if(!hint)return;
    const {output,units,validUnits,required}=productionPlanState();
    if(!output||!validUnits){hint.hidden=false;hint.textContent='请选择计划产出成品并填写正整数套数，系统会按我司必选配方生成领料计划。';return;}
    const items=new Map((data.Item_Master||[]).map(item=>[item.Item_ID,item]));
    const current=new Map();
    for(const row of linesWrap.querySelectorAll('.order-line-row')){
      const id=row.querySelector('.ol-item')?.value,qty=Number(row.querySelector('.ol-qty')?.value||0);
      if(id&&qty>0)current.set(id,(current.get(id)||0)+qty);
    }
    const check=compareProductionPlan(required,current);
    const missing=check.missing.map(row=>`${items.get(row.Item_ID)?.Item_Name||row.Item_ID} 需 ${row.required}，计划 ${row.planned}`);
    const over=check.over.map(row=>`${items.get(row.Item_ID)?.Item_Name||row.Item_ID} 配方 ${row.required}，计划 ${row.planned}`);
    const extras=check.extra.map(id=>`${items.get(id)?.Item_Name||id} × ${current.get(id)}`);
    const parts=[...required].map(([id,qty])=>`${items.get(id)?.Item_Name||id} × ${qty}`).join('、');
    hint.hidden=false;
    hint.textContent=`产出 ${items.get(output)?.Item_Name||output} × ${units} 套，配方必需：${parts||'无'}。`+(missing.length?` 当前计划未覆盖：${missing.join('、')}，可保存为部分计划并在生产管理补料。`:'')+(over.length?` 计划量高于配方：${over.join('、')}。`:'')+(extras.length?` 计划外物料：${extras.join('、')}。`:'');
  }
  form._restoreProductionPlan=records=>{
    if(isEdit||catSel.value!=='PRODUCTION')return;
    const {output,units,required}=productionPlanState();
    productionPlanSignature=JSON.stringify([output,units,[...required]]);
    const rows=[...linesWrap.querySelectorAll('.order-line-row')];
    for(const [i,row] of rows.entries()){
      const rec=records[i];
      const matches=rec && required.get(rec.Item_ID)===Number(rec.Requested_Qty);
      if(rec?.generated || (rec?.generated===undefined&&matches)){
        row.dataset.planSignature=productionPlanSignature;
        row.dataset.planEdited=rec.manualQty||!matches?'1':'0';
      }else delete row.dataset.planSignature;
    }
  };
  function updateProductionPlan(){
    if(isEdit||catSel.value!=='PRODUCTION'){productionPlanHint();return;}
    const {output,units,validUnits,required}=productionPlanState();
    if(!output||!validUnits){productionPlanHint();return;}
    const rows=[...linesWrap.querySelectorAll('.order-line-row')];
    const filled=rows.filter(row=>row.querySelector('.ol-item')?.value);
    const untouched=Boolean(productionPlanSignature)&&rows.every(row=>row.dataset.planSignature===productionPlanSignature&&row.dataset.planEdited!=='1');
    if(!filled.length||untouched){
      const signature=JSON.stringify([output,units,[...required]]);
      const prior=new Map(filled.map(row=>[row.querySelector('.ol-item').value,row]));
      if(filled.length===required.size && [...required.keys()].every(id=>prior.has(id))){
        for(const [id,qty] of required){
          const row=prior.get(id);
          row.querySelector('.ol-qty').value=String(qty);
          row.dataset.planSignature=signature;
        }
      }else linesWrap.innerHTML=[...required].map(([id,qty])=>renderOrderLineInputRow(data,{Item_ID:id,Requested_Qty:qty,Spec_Variant:''},null,plannedInput?.value||'')).join('')||renderOrderLineInputRow(data,{},null,plannedInput?.value||'');
      for(const row of linesWrap.querySelectorAll('.order-line-row'))row.dataset.planSignature=signature;
      productionPlanSignature=signature;
    }
    productionPlanHint();
  }
  form._allowItem=id=>{
    if(catSel.value==='SUBCONTRACT')return subcontractEligibility(data,id).ok;
    if(catSel.value==='SO_FORMAL'&&poSel.value)return poAvailableForOrder(data,poSel.value,form.dataset.editOrderId||'').has(id);
    return true;
  };
  function frozenHint(){
    const hint=form.querySelector('#ord-item-policy-hint');
    const descriptions=[];
    for(const row of linesWrap.querySelectorAll('.order-line-row')){
      const id=row.querySelector('.ol-item').value;
      if(!id)continue;
      const check=subcontractEligibility(data,id);
      const qty=Number(row.querySelector('.ol-qty').value);
      if(!check.ok){descriptions.push(check.message);continue;}
      const itemName = itemId => (data.Item_Master || []).find(i => i.Item_ID === itemId)?.Item_Name || itemId;
      const total=check.companyMandatory.map(r=>itemName(r.Child_Item_ID)+' × '+(r.Qty_Per_Unit*qty)).join('、');
      descriptions.push(itemName(id)+' 每套'+describeFrozenRecipe(check, data)+(Number.isSafeInteger(qty)&&qty>0?'；本批 '+qty+' 套我司必供：'+total:'；请核对数量'));
    }
    hint.hidden=false;
    hint.textContent=descriptions.join(' ｜ ')||'仅可选择有效 BOM 且含我司供料必选件的成品。';
  }
  function syncConfigRows(){
    const sales=['SO_FORMAL','RD_SAMPLE'].includes(catSel.value);
    const allocations=reservationPlan(data);
    for(const row of linesWrap.querySelectorAll('.order-line-row')){
      const field=row.querySelector('.ol-config');
      if(!field)continue;
      const id=row.querySelector('.ol-item').value,wrap=field.closest('label');
      wrap.hidden=!sales||!id;
      field.disabled=wrap.hidden||Number(row.dataset.fulfilled)>0;
      if(wrap.hidden)continue;
      if(field.dataset.item!==id){
        const old=(data.Order_Line||[]).find(l=>l.Order_Line_ID===row.dataset.lineId);
        const useSaved=old?.Item_ID===id;
        const desired=useSaved||!field.dataset.item?field.dataset.initial:'ANY';
        field.dataset.item=id;
        field.replaceChildren();
        if(useSaved&&!old.Config_Mode)field.add(new Option('历史订单 · 不限配置','LEGACY'));
        for(const [value,text] of [['ANY','不限配置'],['STANDARD','指定标准（无配置）'],['PENDING','待确认（暂停发货）']])
          field.add(new Option(text,value));
        const policy=data.Item_Lot_Policy?.find(p=>p.Item_ID===id);
        if(policy?.Enabled!==false&&policy?.Variant_Enabled!==false)
          for(const v of data.Item_Variant||[])if(v.Item_ID===id&&v.Enabled===true)
            field.add(new Option([v.Name,v.Parameter].filter(Boolean).join(' · '),'V:'+v.Variant_ID));
        if(useSaved&&old.Required_Variant_ID&&![...field.options].some(o=>o.value===desired))
          field.add(new Option(requirementLabel(data,old)+'（已停用）',desired));
        field.value=desired;
        if(!field.value)field.value='PENDING';
      }
      const key=field.value,x=allocations.items.get(id),own=allocations.lines.get(row.dataset.lineId);
      const variant=key==='STANDARD'?'':key.startsWith('V:')?key.slice(2):undefined;
      const p=x?.pools.get(variant);
      const n=variant===undefined?(x?.free||0):Math.max(0,(p?.physical||0)-(p?.reserved||0)+(own?.variant===variant?own.reserved:0));
      wrap.querySelector('small').textContent=key==='PENDING'?'确认配置后才能发货':variant===undefined?
        '主仓未锁定 '+n+'，不指定库存':'主仓可用 '+n+'，保存后按明细编号预留';
    }
  }
  form._refreshOrderHints=()=>{
    syncPoWhitelist();
    if(catSel.value==='PRODUCTION')productionPlanHint();
    if(catSel.value==='SUBCONTRACT')syncLineItemPolicy();
    syncConfigRows();
  };
  function syncLineItemPolicy(){
    const hint=form.querySelector('#ord-item-policy-hint'); if(!hint)return;
    const cat=catSel.value;
    if(cat==='SUBCONTRACT'){
      const eligible=new Map((data.Item_Master||[]).map(item=>[item.Item_ID,subcontractEligibility(data,item.Item_ID)]));
      for(const sel of linesWrap.querySelectorAll('.ol-item')){
        for(const option of sel.options){if(!option.value)continue;const ok=Boolean(eligible.get(option.value)?.ok);option.disabled=!ok;option.hidden=!ok;}
        if(sel.value&&!eligible.get(sel.value)?.ok){sel.value='';sel.classList.add('is-placeholder');}
      }
      frozenHint();
      return;
    }
    for(const sel of linesWrap.querySelectorAll('.ol-item'))for(const option of sel.options)if(option.value){option.disabled=false;option.hidden=false;}
    if(cat==='PRODUCTION'){updateProductionPlan();return;}
    hint.hidden=true;hint.textContent='';
  }

  catSel.addEventListener('change',()=>{
    renderPurposeQuickfill();
    // Keep the chosen destination when returning to the same type; hidden controls are disabled.
    syncProduction();
    syncDefaultSender();
  });
  syncCategoryChoices();
  syncProduction();
  syncDefaultSender();
  syncLineItemPolicy();
  if(isEdit&&form.dataset.editOrderId){const bound=(data.Order_Master||[]).find(o=>o.Order_ID===form.dataset.editOrderId)?.PO_ID;if(bound)poSel.disabled=true;}
  syncPoWhitelist();
  syncConfigRows();
  catSel.addEventListener('change',syncConfigRows);
  linesWrap.addEventListener('change',e=>{if(e.target.matches('.ol-item,.ol-config'))syncConfigRows()});
  form.elements.Output_Item_ID?.addEventListener('change',()=>{if(catSel.value==='PRODUCTION')updateProductionPlan();});
  form.querySelector('#ord-production-plan-qty')?.addEventListener('input',()=>{if(catSel.value==='PRODUCTION')updateProductionPlan();});
  linesWrap.addEventListener('change',e=>{
    if(catSel.value==='SUBCONTRACT'&&e.target.matches('.ol-item')){syncLineItemPolicy();return;}
    if(catSel.value==='PRODUCTION'&&e.target.matches('.ol-item,.ol-qty')){e.target.closest('.order-line-row').dataset.planEdited='1';productionPlanHint();}
  });
  linesWrap.addEventListener('input',e=>{
    if(catSel.value==='SUBCONTRACT'&&e.target.matches('.ol-qty'))frozenHint();
    if(catSel.value==='PRODUCTION'&&e.target.matches('.ol-item,.ol-qty')){e.target.closest('.order-line-row').dataset.planEdited='1';productionPlanHint();}
  });
  form.querySelector('#btn-add-order-line').addEventListener('click', () => {
    linesWrap.insertAdjacentHTML('beforeend', renderOrderLineInputRow(data, {}, null, plannedInput?.value || ''));
    if(catSel.value==='PRODUCTION'){linesWrap.lastElementChild.dataset.planEdited='1';productionPlanHint();}
    if(catSel.value==='SUBCONTRACT')syncLineItemPolicy();
    syncPoWhitelist();
  });

  linesWrap.addEventListener('click', e => {
    const delBtn = e.target.closest('.btn-del-ol-row');
    if (delBtn && !delBtn.disabled) {
      const row = delBtn.closest('.order-line-row');
      row.remove(); syncConfigRows();
      if (!linesWrap.querySelector('.order-line-row')) {
        linesWrap.innerHTML = renderOrderLineInputRow(data, {}, null, plannedInput?.value || '');
      }
      if(catSel.value==='PRODUCTION')productionPlanHint();
      syncPoWhitelist();
    }
  });
  poSel?.addEventListener('change',()=>{
    if(previousPO && poSel.value!==previousPO && !form.dataset.restoringDraft){
      if(!confirm('切换客户订单将清空原交付背景、附件和结算信息，并重置不在新白名单内的物料、数量和规格。继续吗？')){
        poSel.value=previousPO;return;
      }
      purposeInput.value='';
      for(const field of form.querySelectorAll('[name=Attachment_URL],#ord-commercial-wrap input,#ord-commercial-wrap select')){
        field.value=field.name==='Invoice_Status'?'Pending':'';
      }
    }
    previousPO=poSel.value;
    if(!isEdit&&inlinePartnerBox.hidden&&!ptnSel.value){
      const po=(data.Customer_PO||[]).find(p=>p.PO_ID===poSel.value);
      // Choosing a PO fixes the contracting company only. Keep a delivery
      // recipient the user already chose (it may intentionally differ), and
      // rebuild contacts when the default delivery company is filled in.
      if(po&&ptnSel.querySelector(`option[value="${CSS.escape(po.Company_ID)}"]`)){
        ptnSel.value=po.Company_ID;
        cntSel.innerHTML=buildPartnerContactOptions(data.Contact_Master||[],ptnSel.value,'');
      }
    }
    syncPoWhitelist();
  });

  lockFormOnce(form, async (_e, sessionReqId) => {
    syncConfigRows();
    if(!form.reportValidity())return false;
    const fd = new FormData(form);
    const d = Object.fromEntries(fd.entries());
    if(d.Order_Category==='PRODUCTION')d.Status='Open';
    const catMeta = ORDER_CATEGORY_META[d.Order_Category] || ORDER_CATEGORY_META.RD_SAMPLE;
    const activeLines = Array.from(linesWrap.querySelectorAll('.order-line-row'))
      .filter(row => Boolean(row.querySelector('.ol-item')?.value))
      .map(row => {
        const req = Math.max(1, parseNum(row.querySelector('.ol-qty').value));
        const ful = parseNum(row.dataset.fulfilled || 0);
        return {
          ...(row.dataset.lineId ? { Order_Line_ID: row.dataset.lineId } : {}),
          Item_ID: row.querySelector('.ol-item').value,
          ...(['SO_FORMAL','RD_SAMPLE'].includes(catSel.value)?(()=>{
            const selected=row.querySelector('.ol-config')?.value||'PENDING';
            return {Config_Mode:selected==='LEGACY'?'':selected.startsWith('V:')?'VARIANT':selected,
              Required_Variant_ID:selected.startsWith('V:')?selected.slice(2):''};
          })():{}),
          Spec_Variant: row.dataset.legacySpec || '',
          Requested_Qty: req,
          Fulfilled_Qty: ful,
          Planned_Date: row.querySelector('.ol-date').value,
          Line_Status: ful >= req ? 'Done' : (ful > 0 ? 'Partial' : 'Open')
        };
      });
    if (!activeLines.length) {
      linesWrap.querySelector('.ol-item')?.focus();
      return false;
    }
    const lines = activeLines;
    if(catSel.value==='SUBCONTRACT'){
      const bad=lines.map(line=>({line,check:subcontractEligibility(data,line.Item_ID)})).find(row=>!row.check.ok);
      if(bad){alert(bad.check.message);return false;}
    }
    if(catSel.value==='PRODUCTION'&&!isEdit){
      const {output,units,validUnits,required}=productionPlanState();
      if(!output||!validUnits){alert('请选择计划产出成品并填写正整数计划套数');return false;}
      const planned=new Map(); for(const line of lines)planned.set(line.Item_ID,(planned.get(line.Item_ID)||0)+Number(line.Requested_Qty||0));
      const check=compareProductionPlan(required,planned);
      if(!check.balanced&&!window.confirm('当前计划与产出配方的我司必选件存在偏差（缺项、超量或计划外物料）。可保存为部分计划，后续在生产管理补料；手工调整的物料也会保留。确定仍然创建吗？'))return false;
    }
    const chosenPo = catSel.value === 'SO_FORMAL' ? (data.Customer_PO || []).find(p => p.PO_ID === poSel.value) : null;
    if (catSel.value === 'SO_FORMAL'&&(!legacyFormal||poSel.value)) {
      if (!chosenPo) { poSel.focus(); return false; }
      const checked = validateOrderAgainstPO(data, { poId: chosenPo.PO_ID, companyId: chosenPo.Company_ID, orderId: form.dataset.editOrderId || '', lines });
      if (!checked.ok) {
        const sourceLine = lines.find(l => l.Item_ID === checked.itemId) || lines[0];
        const plan=checked.code==='PO_QUOTA_EXCEEDED'?planQuotaTransfer(data,{poId:chosenPo.PO_ID,orderId:form.dataset.editOrderId||'',lines}):null;
        const overflowLines=plan&&plan.overflow.length?plan.overflow:[{...sourceLine,Requested_Qty:Math.max(1,parseNum(sourceLine.Requested_Qty))}];
        const orderDraft={
          Order_Category:d.Order_Category,Status:'Open',Project_ID:(d.Project_ID||'').trim()||chosenPo.Project_ID||'',
          Partner_ID:d.Partner_ID||'',Contact_ID:d.Contact_ID||'',Our_DRI:(d.Our_DRI||'').trim(),Stage:d.Stage||DEFAULT_STAGE,
          Default_Sender_Employee_ID:d.Default_Sender_Employee_ID||'',Purpose_Background:(d.Purpose_Background||'').trim(),
          Attachment_URL:(d.Attachment_URL||'').trim()
        };
        const proposal = {
          companyId: chosenPo.Company_ID, projectId: (d.Project_ID || '').trim() || chosenPo.Project_ID || '',
          referencePoId: chosenPo.PO_ID, sourcePoId: chosenPo.PO_ID, poNo:chosenPo.PO_No, issue: checked,
          itemId: checked.itemId || sourceLine.Item_ID,
          qty: checked.code === 'PO_QUOTA_EXCEEDED' ? Math.max(1, checked.requested - Math.max(0, checked.available)) : Math.max(1, parseNum(sourceLine.Requested_Qty)),
          plannedDate: overflowLines[0].Planned_Date || '', purpose: orderDraft.Purpose_Background || `由 ${chosenPo.PO_No} 出货受阻转入`,
          originalLines:lines,withinLines:plan?.within||[],overflowLines,orderDraft,blockMessage:checked.message
        };
        if (typeof extraHandlers.onFulfillmentBlock === 'function' && await extraHandlers.onFulfillmentBlock(proposal)) return false;
        alert(checked.message); return false;
      }
    }

    const inlinePartner = d.Order_Category!=='INTERNAL' && (inlinePartnerBox && !inlinePartnerBox.hidden && ipName?.value.trim()) ? {
      Partner_Name: ipName.value.trim(),
      Partner_Type: ipType?.value || 'Customer',
      Category: (ipCat?.value || '').trim(),
      Our_Account_DRI: (d.Our_DRI || '').trim()
    } : null;

    const inlineContact = (!cntWrap.hidden && !inlineBox.hidden && icName.value.trim()) ? {
      Partner_ID: d.Partner_ID || '',
      Contact_Name: icName.value.trim(),
      Phone: icPhone.value.trim(),
      Shipping_Address: icAddr.value.trim(),
      Is_Default: inlinePartner ? true : !(data.Contact_Master || []).some(c => c.Partner_ID === d.Partner_ID)
    } : null;

    const projId = (d.Project_ID || '').trim();
    if (!projId) {
      const projInput = form.querySelector('[name="Project_ID"]');
      projInput?.reportValidity?.();
      projInput?.focus();
      return false;
    }

    const orderPayload = {
      ...(form.dataset.editOrderId ? {
        Order_ID: form.dataset.editOrderId,
        Record_Version: parseNum(form.dataset.recordVersion || 1)
      } : {}),
      Order_Category: d.Order_Category,
      ...(catSel.value === 'SO_FORMAL' ? { PO_ID: chosenPo?.PO_ID||'' } : {}),
      ...(d.Order_Category==='PRODUCTION'?{Production_Location:d.Production_Location,Output_Item_ID:d.Output_Item_ID,Production_Status:'待领料'}:{}),
      Project_ID: projId,
      Partner_ID: d.Order_Category === 'INTERNAL' ? d.Internal_Location : (d.Partner_ID || ''),
      Contact_ID: cntWrap.hidden ? '' : (d.Contact_ID || ''),
      Our_DRI: d.Our_DRI.trim(),
      Default_Sender_Employee_ID: orderPolicy(d.Order_Category).showDefaultSender?(d.Default_Sender_Employee_ID||'').trim():'',
      Stage: orderPolicy(d.Order_Category).showStage?(d.Stage||''):'',
      External_Order_No: catSel.value === 'SO_FORMAL' ? (chosenPo?.PO_No||originalOrder?.External_Order_No||'') : (extWrap.hidden ? '' : (d.External_Order_No || '').trim()),
      Attachment_URL: catSel.value === 'SO_FORMAL' ? String(poWrap.querySelector('[name="Attachment_URL"]')?.value || '').trim() : (extWrap.hidden ? '' : (d.Attachment_URL || '').trim()),
      Purpose_Background: d.Purpose_Background.trim(),
      Status: d.Status || 'Open',
      Invoice_Status: commWrap.hidden ? 'Not_Required' : (d.Invoice_Status || 'Pending'),
      Invoice_No: commWrap.hidden ? '' : (d.Invoice_No || '').trim(),
      Expected_Payment_Date: commWrap.hidden ? '' : (d.Expected_Payment_Date || ''),
      Actual_Payment_Date: commWrap.hidden ? '' : (d.Actual_Payment_Date || ''),
      Payment_Amount: commWrap.hidden ? 0 : parseNum(d.Payment_Amount)
    };

    return await onSave({
      order: orderPayload,
      lines,
      inlinePartner,
      inlineContact,
      convertFromOrderId: form.dataset.convertFrom || '',
      requestId: sessionReqId,
      label: isEdit ? `更新${catMeta.label}` : `创建${catMeta.label}`
    });
  }, { busyText: '正在写入台账...' });
}

export function importedChild({Child_Item_ID,Qty_Per_Unit,Supply_Mode,Is_Optional,Notes}) {
  return {Child_Item_ID,Qty_Per_Unit,Supply_Mode,Is_Optional,Notes};
}

export function renderItemBomInputRow(data, bomRow = {}, excludeParentId = '') {
  const candidates = (data.Item_Master || []).filter(i => i.Item_ID !== excludeParentId);
  const opts = '<option value="">选择子料</option>' + candidates.map(i =>
    `<option value="${escapeHtml(i.Item_ID)}" ${bomRow.Child_Item_ID === i.Item_ID ? 'selected' : ''}>${escapeHtml(i.Item_Name)} (${escapeHtml([i.Item_ID,i.Drawing_Number].filter(Boolean).join(' · '))})</option>`
  ).join('');
  const isOpt = bomRow.Is_Optional === true || String(bomRow.Is_Optional).toUpperCase() === 'TRUE';
  return `
    <div class="item-bom-row" data-movable="" data-recipe-id="${escapeHtml(bomRow.Recipe_ID || '')}">${grip("移动子料")}
      <select data-lookup="item" class="ib-child" required>${opts}</select>
      <input class="ib-qty" type="number" min="1" step="1" value="${escapeHtml(bomRow.Qty_Per_Unit || 1)}" title="单套消耗定额" required>
      <select class="ib-opt" title="必选或选配">
        <option value="false" ${!isOpt ? 'selected' : ''}>必选件</option>
        <option value="true" ${isOpt ? 'selected' : ''}>可选配</option>
      </select>
      <select class="ib-supply" title="供料方式"><option value="COMPANY">我司供料</option><option value="SUPPLIER" ${bomRow.Supply_Mode === 'SUPPLIER' ? 'selected' : ''}>供应商自备</option></select>
      <input class="ib-notes" placeholder="配置备注 (选填)" value="${escapeHtml(bomRow.Notes || '')}">
      <button type="button" class="ghost-btn sm btn-del-item-bom-row" title="移除此子料">${icon('close')}</button>
    </div>
  `;
}

export function renderNewItemFormHtml(data, options = {}) {
  const editItem = options.editItem || null;
  const cloneSrc = !editItem ? (options.cloneFromItem || null) : null;
  const existingBom = editItem
    ? sortBomChildren(editItem.Item_ID, (data.BOM_Recipe || []).filter(b => b.Parent_Item_ID === editItem.Item_ID))
    : (options.initialBomLines || []);
  const scopes = extractProjectScopes(data);
  const activeType = editItem?.Item_Type || cloneSrc?.Item_Type || options.defaultType || 'SEMI';
  const isFocus = editItem
    ? (editItem.Is_Key_Focus === true || String(editItem.Is_Key_Focus).toUpperCase() === 'TRUE')
    : (activeType === 'KIT' ? false : true);
  const activeStatus = editItem?.Status || 'Active';
  const inboundPolicy=(data.Item_Lot_Policy||[]).find(r=>r.Item_ID===editItem?.Item_ID);
  const inboundOn=name=>!inboundPolicy||(inboundPolicy.Enabled!==false&&inboundPolicy[name]!==false);
  const inboundCounts={variants:(data.Item_Variant||[]).filter(r=>r.Item_ID===editItem?.Item_ID).length,sources:(data.Item_Approved_Source||[]).filter(r=>r.Item_ID===editItem?.Item_ID).length,lots:(data.Lot_Master||[]).filter(r=>r.Item_ID===editItem?.Item_ID).length};

  let canArchive = false;
  if (editItem) {
    const invEntry = computeInventoryModel(data, 'ALL').byItemMap.get(editItem.Item_ID);
    const netQty = invEntry ? invEntry.localQty : 0;
    const reserved = invEntry ? (invEntry.reservedQty + invEntry.inboundQty) : 0;
    canArchive = netQty === 0 && reserved === 0;
  }

  return `
    <form id="master-item-form" class="form-stack"
          data-edit-item-id="${escapeHtml(editItem?.Item_ID || '')}"
          data-record-version="${escapeHtml(editItem?.Record_Version || 1)}">
      <div class="form-grid" style="align-items:start;">
        <label class="field">
          <span>标准物料名称 (启用态唯一) *</span>
          <input name="Item_Name" id="new-item-name" value="${escapeHtml(editItem?.Item_Name || (cloneSrc ? `${cloneSrc.Item_Name} (副本)` : ''))}" placeholder="建议：系列 + 形态 + 世代" required>
          <small id="dup-name-warn" style="color:var(--terracotta)" hidden></small>
        </label>
        <label class="field">
          <span style="display:flex;justify-content:space-between;align-items:baseline;gap:0.4rem;">
            <span>图号（选填，多图号可换行）</span>
            <small class="muted" style="font-weight:400;">料号：${escapeHtml(editItem?.Item_ID||'保存自动生成')}</small>
          </span>
          <textarea name="Drawing_Number" rows="1" style="min-height:38px;height:38px;resize:vertical;line-height:1.4;" placeholder="如 PCBA-SOC-001-A01">${escapeHtml(editItem?.Drawing_Number || '')}</textarea>
        </label>
      </div>
      <label class="field">
        <span>别名搜索词 / 跨项目共用料号（斜杠分隔）</span>
        <input name="Alias_Names" value="${escapeHtml(editItem?.Alias_Names || cloneSrc?.Alias_Names || '')}" placeholder="用于支持多名称与跨项目旧料号秒搜">
      </label>
      <div class="form-grid">
        <label class="field">
          <span>形态分类 *</span>
          <select name="Item_Type" id="item-type-select">
            <option value="FG" ${activeType === 'FG' ? 'selected' : ''}>成品整机 / 组装成品 (FG)</option>
            <option value="SEMI" ${activeType === 'SEMI' ? 'selected' : ''}>半成品 / 核心模组 (SEMI)</option>
            <option value="RAW" ${activeType === 'RAW' ? 'selected' : ''}>原材料 / 散料辅料 (RAW)</option>
            <option value="DEV_KIT" ${activeType === 'DEV_KIT' ? 'selected' : ''}>开发板 / 测试套件 (DEV_KIT)</option>
            <option value="KIT" ${activeType === 'KIT' ? 'selected' : ''}>虚拟材料包 / 套件模板 (KIT · 仅用于 BOM 与展开)</option>
          </select>
        </label>
        <label class="field">
          <span>计量单位 *</span>
          <input data-suggest="unit" name="Unit" id="item-unit-input" value="${escapeHtml(editItem?.Unit || cloneSrc?.Unit || (activeType === 'FG' || activeType === 'KIT' ? '套' : 'pcs'))}" required>
        </label>
      </div>
      <div class="form-grid">
        <label class="field">
          <span>归属项目代号 *</span>
          <input data-suggest="project" name="Project_Code" value="${escapeHtml(editItem?.Project_Code || cloneSrc?.Project_Code || '')}" placeholder="请选择或输入归属项目（通用填 Common）..." required>
        </label>
        <label class="field">
          <span>安全库存预警阈值</span>
          <input type="number" name="Safety_Stock" min="0" step="1" value="${escapeHtml(editItem?.Safety_Stock ?? 5)}">
        </label>
      </div>
      ${editItem ? `
        <div class="form-grid">
          <label class="field">
            <span>生命周期状态 (Status)</span>
            <select name="Status">
              <option value="Active" ${activeStatus === 'Active' ? 'selected' : ''}>Active · 正常启用</option>
              <option value="Deprecated" ${activeStatus === 'Deprecated' ? 'selected' : ''}>Deprecated · 已停用（保留历史流水，退出重点预警）</option>
            </select>
          </label>
          <div class="field" style="justify-content:flex-end;">
            <small>提示：旧版板卡若有历史流水请设为「已停用」；仅误建且库存为 0 的物料可归档移除。</small>
          </div>
        </div>
      ` : ''}
      <div class="form-grid" style="gap:0.6rem;">
        <label class="check-banner" style="margin:0;padding:0.55rem 0.72rem;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;align-items:flex-start;">
          <input type="checkbox" id="item-is-kit-toggle" style="margin-top:0.15rem;" ${activeType === 'KIT' ? 'checked' : ''}>
          <span style="font-size:12.5px;line-height:1.45;"><strong style="color:var(--ink-primary);display:inline-flex;align-items:center;gap:0.25rem;">${icon('kit')} 登记为虚拟材料包 (KIT)</strong><br><small class="muted">仅用于 BOM 复用与一键展开，不计实际库存</small></span>
        </label>
        <label class="check-banner" style="margin:0;padding:0.55rem 0.72rem;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;align-items:flex-start;">
          <input type="checkbox" name="Is_Key_Focus" id="item-key-focus-cb" value="1" style="margin-top:0.15rem;" ${isFocus ? 'checked' : ''}>
          <span style="font-size:12.5px;line-height:1.45;"><strong style="color:var(--ink-primary);">纳入重点物料实时看板</strong> ${helpDot('在首页驾驶舱监控库存水位与缺料预警')}</span>
        </label>
      </div>

      ${activeType==='KIT'?'':`<div class="contact-box" id="item-inbound-section" style="background:#F8FAFC;border-color:#DCE5EF;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div><span class="micro-label">INBOUND FIELDS · 随物料入库的来料字段</span><div style="font-size:12px;color:#52657b;margin-top:3px;">默认全部启用；配置、来源、供应商批次在收料入库时只能从该料号的预设选项中选择。入库备注为本次入库的自由文本。</div></div>
          ${editItem?`<div style="display:flex;gap:6px;flex-wrap:wrap;"><button type="button" class="sm" data-lot-item="${escapeHtml(editItem.Item_ID)}">设置来料字段与选项</button><button type="button" class="sm" data-revise-item="${escapeHtml(editItem.Item_ID)}">设计换版 / 升级料号</button></div>`:'<small class="muted">保存物料后再次进入编辑即可设置具体选项</small>'}
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
          <span class="badge">配置 ${inboundOn('Variant_Enabled')?'启用':'停用'}${editItem?' · '+inboundCounts.variants+' 项':''}</span>
          <span class="badge">来源 ${inboundOn('Source_Enabled')?'启用':'停用'}${editItem?' · '+inboundCounts.sources+' 项':''}</span>
          <span class="badge">供应商批次 ${inboundOn('Lot_Enabled')?'启用':'停用'}${editItem?' · '+inboundCounts.lots+' 项':''}</span>
          <span class="badge">入库备注 ${inboundOn('Note_Enabled')?'启用':'停用'}</span>
        </div>
      </div>`}

      <!-- 一站式多物料组成配方 (BOM Builder) -->
      <div class="contact-box" id="item-bom-section" style="background:#FAFBFD;border-color:#E2E8F0;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;">
          <div>
            <span class="micro-label">BOM RECIPE · 组成该物料的子件配方（支持多物料组装） ${helpDot('独立采购件可留空。组装成品请点击「添加组成子料」，配置子件及每套用量。')}</span>
          </div>
          <div style="display:flex;gap:0.35rem;flex-wrap:wrap;align-items:center;">
            ${(() => {
              const counts = new Map();
              for (const b of (data.BOM_Recipe || [])) counts.set(b.Parent_Item_ID, (counts.get(b.Parent_Item_ID) || 0) + 1);
              const kits = (data.Item_Master || []).filter(i => counts.has(i.Item_ID) && i.Item_ID !== editItem?.Item_ID);
              if (!kits.length) return '';
              return `<span class="kit-select-wrap">${icon('kit')}<select data-lookup="item" id="item-bom-kit-select" class="kit-select"><option value="">选材料包追加...</option>${kits.map(k => `<option value="${escapeHtml(k.Item_ID)}">${k.Item_Type === 'KIT' ? '[材料包] ' : ''}${escapeHtml(k.Item_Name)} (${counts.get(k.Item_ID)}项)</option>`).join('')}</select></span><button type="button" class="sm" id="btn-item-bom-import-kit">追加</button>`;
            })()}
            <button type="button" class="sm" data-pick-many=".ib-child">批量选择</button>
            <button type="button" class="sm" id="btn-add-item-bom-row">${icon('plus')} 添加组成子料</button>
            <button type="button" class="ghost-btn sm" id="btn-clear-item-bom-rows" style="color:var(--terracotta);">${icon('trash')} 清空</button>
          </div>
        </div>
        <div id="item-bom-rows-wrap" style="display:grid;gap:0.42rem;margin-top:0.25rem;">
          ${existingBom.map(b => renderItemBomInputRow(data, b, editItem?.Item_ID || '')).join('')}
        </div>
        <small id="item-bom-empty-hint" class="muted" ${existingBom.length ? 'hidden' : ''}>当前未配置组装子料。</small>
        <small id="item-bom-warn" style="color:var(--terracotta)" hidden></small>
      </div>

      <label class="field">
        <span>备注说明</span>
        <textarea name="Notes" rows="2" style="min-height:56px;" placeholder="记录适用项目、芯片方案、推荐配置批次等">${escapeHtml(editItem?.Notes || cloneSrc?.Notes || '')}</textarea>
      </label>
      <div class="dialog-actions">
        ${editItem ? `
          <button type="button" class="ghost-btn sm" id="btn-archive-item"
            ${canArchive ? '' : 'disabled title="当前在库不为 0 或有未完结单据，请先清库或设为 Deprecated"'}
            style="color:${canArchive ? 'var(--terracotta)' : 'var(--ink-muted)'}">
            归档移除此料号
          </button>
          <span class="spacer"></span>
        ` : ''}
        <button type="submit" class="primary" id="btn-submit-item">${editItem ? '保存物料与 BOM 修改' : '保存物料主数据（含 BOM）'}</button>
      </div>
    </form>
  `;
}

export function bindItemDupGuard(modalBody, data, excludeItemId = '') {
  const input = modalBody.querySelector('#new-item-name');
  const warn = modalBody.querySelector('#dup-name-warn');
  const btn = modalBody.querySelector('#btn-submit-item');
  if (!input || !warn) return;
  input.addEventListener('input', () => {
    const dup = findDuplicateActiveItemName(data.Item_Master, input.value, excludeItemId);
    if (dup) {
      warn.textContent = `重名提示：已存在同名启用物料 ${dup.Item_Name} (${dup.Item_ID})，请区分世代或直接用批次标签`;
      warn.hidden = false;
      if (btn) btn.disabled = true;
    } else {
      warn.hidden = true;
      if (btn) btn.disabled = false;
    }
  });
}

export function bindItemModalForm(modalBody, data, options = {}, onSave) {
  const form = modalBody.querySelector('#master-item-form');
  if (!form) return;
  const editId = form.dataset.editItemId || '';
  bindItemDupGuard(modalBody, data, editId);
  bindItemFuzzySuggest(modalBody, data, {
    excludeItemId: editId,
    onEditExisting: typeof options.onEditExisting === 'function' ? options.onEditExisting : null
  });

  const typeSel = form.querySelector('#item-type-select');
  const unitInput = form.querySelector('#item-unit-input');
  const kitToggle = form.querySelector('#item-is-kit-toggle');
  const focusCb = form.querySelector('#item-key-focus-cb');
  const bomWrap = form.querySelector('#item-bom-rows-wrap');
  const emptyHint = form.querySelector('#item-bom-empty-hint');
  const bomWarn = form.querySelector('#item-bom-warn');

  if (kitToggle && typeSel) {
    kitToggle.addEventListener('change', () => {
      if (kitToggle.checked) {
        typeSel.value = 'KIT';
        if (unitInput && unitInput.value === 'pcs') unitInput.value = '套';
        if (focusCb) focusCb.checked = false;
      } else if (typeSel.value === 'KIT') {
        typeSel.value = 'SEMI';
      }
    });
    typeSel.addEventListener('change', () => {
      kitToggle.checked = typeSel.value === 'KIT';
      if (typeSel.value === 'KIT' && focusCb) focusCb.checked = false;
    });
  }

  const syncEmptyHint = () => {
    const count = bomWrap.querySelectorAll('.item-bom-row').length;
    if (emptyHint) emptyHint.hidden = count > 0;
    if (bomWarn) bomWarn.hidden = true;
  };

  if (!editId && typeSel && unitInput) {
    typeSel.addEventListener('change', () => {
      if (typeSel.value === 'FG' && unitInput.value === 'pcs') unitInput.value = '套';
      else if (typeSel.value !== 'FG' && unitInput.value === '套') unitInput.value = 'pcs';
    });
  }

  form.querySelector('#btn-item-bom-import-kit')?.addEventListener('click', () => {
    const kitId = form.querySelector('#item-bom-kit-select')?.value || '';
    if (!kitId) return;
    const kitLines = (data.BOM_Recipe || []).filter(b => b.Parent_Item_ID === kitId && b.Child_Item_ID !== editId);
    const existingChildren = new Set(Array.from(bomWrap.querySelectorAll('.ib-child')).map(s => s.value));
    for (const kl of kitLines) {
      if (existingChildren.has(kl.Child_Item_ID)) continue;
      bomWrap.insertAdjacentHTML('beforeend', renderItemBomInputRow(data, importedChild(kl), editId));
      existingChildren.add(kl.Child_Item_ID);
    }
    syncEmptyHint();
  });

  form.querySelector('#btn-clear-item-bom-rows')?.addEventListener('click', () => {
    bomWrap.innerHTML = '';
    syncEmptyHint();
  });

  form.querySelector('#btn-add-item-bom-row')?.addEventListener('click', () => {
    if (!(data.Item_Master || []).filter(i => i.Item_ID !== editId).length) {
      if (bomWarn) {
        bomWarn.textContent = '当前尚无可选子料，请先保存第一个基础散料';
        bomWarn.hidden = false;
      }
      return;
    }
    bomWrap.insertAdjacentHTML('beforeend', renderItemBomInputRow(data, {}, editId));
    syncEmptyHint();
  });

  bomWrap.addEventListener('click', e => {
    const del = e.target.closest('.btn-del-item-bom-row');
    if (del) {
      del.closest('.item-bom-row')?.remove();
      syncEmptyHint();
    }
  });

  const archiveBtn = form.querySelector('#btn-archive-item');
  archiveBtn?.addEventListener('click', () => {
    if (!editId || form.dataset.submitting === 'true' || form.dataset.committed === 'true') return;
    withButtonLock(archiveBtn, async reqId => {
      const ok = await onSave({
        item: { Item_ID: editId, Is_Archived: true },
        syncBom: true,
        bomLines: [],
        isArchive: true,
        requestId: reqId
      });
      if (ok !== false) form.dataset.committed = 'true';
    }, '正在归档...');
  });

  lockFormOnce(form, async (_e, sessionReqId) => {
    syncConfigRows();
    const d = Object.fromEntries(new FormData(form).entries());
    const bomRows = Array.from(bomWrap.querySelectorAll('.item-bom-row')).map(row => ({
      ...(row.dataset.recipeId ? { Recipe_ID: row.dataset.recipeId } : {}),
      Child_Item_ID: row.querySelector('.ib-child').value,
      Supply_Mode: row.querySelector('.ib-supply').value,
      Qty_Per_Unit: Math.max(1, parseNum(row.querySelector('.ib-qty').value)),
      Is_Optional: row.querySelector('.ib-opt').value === 'true',
      Notes: row.querySelector('.ib-notes').value.trim()
    }));

    const seen = new Set();
    for (const b of bomRows) {
      if (editId && b.Child_Item_ID === editId) {
        bomWarn.textContent = '校验提示：BOM 子料不能选择当前父项物料自身';
        bomWarn.hidden = false;
        return false;
      }
      if (seen.has(b.Child_Item_ID)) {
        bomWarn.textContent = '校验提示：同一物料的 BOM 中存在重复子料，请合并数量或移除重复行';
        bomWarn.hidden = false;
        return false;
      }
      seen.add(b.Child_Item_ID);
    }

    const projCode = (d.Project_Code || '').trim();
    if (!projCode) {
      const projInput = form.querySelector('[name="Project_Code"]');
      projInput?.reportValidity?.();
      projInput?.focus();
      return false;
    }

    const itemPayload = {
      ...(editId ? { Item_ID: editId, Record_Version: parseNum(form.dataset.recordVersion || 1) } : {}),
      Item_Name: (d.Item_Name || '').trim(),
      Drawing_Number: (d.Drawing_Number || '').trim(),
      Alias_Names: (d.Alias_Names || '').trim(),
      Item_Type: d.Item_Type || 'SEMI',
      Unit: (d.Unit || 'pcs').trim() || 'pcs',
      Project_Code: projCode,
      Safety_Stock: parseNum(d.Safety_Stock),
      Is_Key_Focus: Boolean(d.Is_Key_Focus),
      Status: d.Status || 'Active',
      Notes: (d.Notes || '').trim()
    };

    return await onSave({
      item: itemPayload,
      syncBom: true,
      bomLines: bomRows,
      isEdit: Boolean(editId),
      requestId: sessionReqId
    });
  }, { busyText: '正在保存...' });
}
