import {requirementLabel} from '../reservations.js?v=reserve56';
import {helpDot} from './helpDot.js?v=drawer61';
import {materialLine,stepper} from './materialLine.js?v=drawer62';
import { icon } from '../icons.js';
import { businessDate } from '../dispatch.js?v=reserve56';
import { buildIndex, cleanLotTag, computeInventoryModel, escapeHtml, parseNum } from '../model.js?v=reserve56';
import { inStockLots, resolveDeductLotTag } from '../search.js?v=reserve56';
import { fixedLocations, resolveFixedLocation, scrapEnabled } from '../warehouse.js?v=scrap52';
import {renderInboundAttributes} from '../inboundAttributes.js?v=reserve56';
import {stockLotOptions} from '../stockLots.js?v=reserve56';

function todayStr() {
  return businessDate();
}

export function deductTagPlaceholder(data, itemId, location = '主仓库') {
  if (!itemId || !location) return '变体 / 批次（选填）';
  const lots = inStockLots(data, itemId, location);
  if (lots.length > 1) {
    const untagged = lots.find(l => !l.tag);
    return untagged
      ? `常规余 ${untagged.qty} · 可换批次`
      : `请选择批次 (${lots.length}项在库)`;
  }
  if (lots.length === 1) {
    return lots[0].tag
      ? `在库: ${lots[0].label||lots[0].tag}`
      : `常规可用 ${lots[0].qty} ${lots[0].unit}`;
  }
  return `变体 / 批次（选填）`;
}

export function renderParcelItemRow(data, row = {}, invMap = null, opts = {}) {
  const hasItem = Boolean(row.Item_ID);
  const isDeduct = Boolean(opts.deduct);
  const linkedLine=isDeduct&&row.Ref_Order_Line_ID&&data.Order_Line?.find(l=>l.Order_Line_ID===row.Ref_Order_Line_ID);
  const loc = opts.location ?? '主仓库';
  const resolvedTag = isDeduct && hasItem && loc
    ? resolveDeductLotTag(data, row.Item_ID, loc, row.Lot_Spec_Tag || '')
    : cleanLotTag(row.Lot_Spec_Tag);
  const tagPh = '入库备注（自由文本，选填）';
  const placeholderOpt = `<option value="" ${!hasItem ? 'selected' : ''}>— 请选择物料 —</option>`;
  const itemOpts = placeholderOpt + (data.Item_Master || []).filter(i=>i.Item_Type!=='KIT').map(i =>
    `<option value="${escapeHtml(i.Item_ID)}" ${row.Item_ID === i.Item_ID ? 'selected' : ''}>${escapeHtml(i.Item_ID)} · ${escapeHtml(i.Item_Name)}${i.Drawing_Number?' · '+escapeHtml(i.Drawing_Number):''}</option>`
  ).join('');
  const selectedItem=(data.Item_Master||[]).find(i=>i.Item_ID===row.Item_ID);
  const selectedLabel=selectedItem?[selectedItem.Item_ID,selectedItem.Item_Name,selectedItem.Drawing_Number].filter(Boolean).join(' · '):'';

  return `
    <div class="bom-edit-row parcel-item-row" data-material-line data-movable=""
         data-current-item="${escapeHtml(row.Item_ID || '')}" data-ref-order="${escapeHtml(row.Ref_Order_ID || '')}"
         data-ref-line="${escapeHtml(row.Ref_Order_Line_ID || '')}">
      ${materialLine({
        item: `<select aria-label="物料" data-lookup="item" class="pi-item ${!hasItem ? 'is-placeholder' : ''}" title="${escapeHtml(selectedLabel)}" required>${itemOpts}</select>`,
        lot: isDeduct
          ? `<select aria-label="扣减库存记录" class="pi-tag">${stockLotOptions(data,row.Item_ID,loc,row.Lot_Spec_Tag||'',{lineId:row.Ref_Order_Line_ID})}</select>`
          : `<input aria-label="入库备注" class="pi-tag" placeholder="${escapeHtml(tagPh)}" value="${escapeHtml(row.Receipt_Note||row.Lot_Spec_Tag||'')}">`,
        quantity: `<input aria-label="数量" class="pi-qty" type="number" min="1" step="1" value="${escapeHtml(row.Qty ?? 1)}" required title="数量">`,
        remove: `<button type="button" class="ghost-btn sm btn-del-parcel-row" title="从本包裹移除此行">${icon('close')}</button>`
      })}
      ${linkedLine?`<div class="parcel-config muted" style="grid-column:1/-1">${escapeHtml(requirementLabel(data,linkedLine)||'历史订单 · 不限配置')}
        ${linkedLine.Config_Mode==='PENDING'?'':`<button type="button" class="ghost-btn sm" data-split-stock>拆分批次</button>`}</div>`:''}
      ${!isDeduct?`<div class="inbound-attrs" ${hasItem?'':'hidden'}>${renderInboundAttributes(data,row)}</div>`:''}
    </div>
  `;
}

function resolveInitialParcelRows(data, prefill) {
  if (Array.isArray(prefill.Items) && prefill.Items.length > 0) {
    return prefill.Items;
  }
  return [{
    Item_ID: prefill.Item_ID || '',
    Lot_Spec_Tag: prefill.Lot_Spec_Tag || '',
    Qty: prefill.Qty || 1,
    Ref_Order_ID: prefill.Ref_Order_ID || '',
    Ref_Order_Line_ID: prefill.Ref_Order_Line_ID || ''
  }];
}

function renderKitExpandBar(data, selectedKitId = '') {
  const recipes = data.BOM_Recipe || [];
  const parentCounts = new Map();
  for (const r of recipes) {
    parentCounts.set(r.Parent_Item_ID, (parentCounts.get(r.Parent_Item_ID) || 0) + 1);
  }
  const kits = (data.Item_Master || []).filter(i => parentCounts.has(i.Item_ID));

  return `
    <details class="aux-kit-bar" ${selectedKitId ? 'open' : ''}>
      <summary>${icon('kit')} <span>${kits.length?'辅助：按材料包 / 套件导入，或清空重选':'辅助：清空明细重选'}</span></summary>
      <div class="aux-kit-controls">
        <select ${kits.length?'':'hidden disabled'} data-lookup="item" id="kit-expand-select" class="kit-select">
          <option value="">选择材料包 / 套件一键展开全部子料...</option>
          ${kits.map(k => `<option value="${escapeHtml(k.Item_ID)}" ${selectedKitId === k.Item_ID ? 'selected' : ''}>${escapeHtml(k.Item_Name)} (${parentCounts.get(k.Item_ID)} 项子料)</option>`).join('')}
        </select>
        <input ${kits.length?'':'hidden disabled'} id="kit-expand-sets" type="number" min="1" step="1" value="1" title="展开套数" style="width:62px;height:2.1rem;min-height:2.1rem;padding:0.2rem 0.45rem;line-height:1.3;font-size:12.5px;">
        <button type="button" class="sm" id="btn-expand-kit-rows" ${kits.length?'':'hidden disabled'}>追加展开</button>
        <button type="button" class="ghost-btn sm" id="btn-clear-drawer-rows" style="color:var(--terracotta);" title="清空全部明细行">${icon('trash')} 清空明细</button>
      </div>
    </details>
  `;
}

export function renderActionDrawer(tab, data, prefill = {}) {
  const { itemsById, partnersById, contactsById, linesByOrder } = buildIndex(data);
  const invMap = computeInventoryModel(data, 'ALL').byItemMap;
  const realItems = (data.Item_Master || []).filter(i => i.Item_Type !== 'KIT');
  const stdLocs = fixedLocations(data);
  const renderLocOpts = (selected,transfer=false) => '<option value="">请选择仓位</option>' + stdLocs.filter(loc=>transfer||loc!=='个人借用仓').map(loc =>
    `<option value="${escapeHtml(loc)}" ${loc === selected ? 'selected' : ''}>${escapeHtml(loc)}</option>`
  ).join('');
  const extPartners = (data.Partner_Master || []).filter(p => p.Partner_Type !== 'Internal_Loc' || prefill.Partner_ID === p.Partner_ID);
  const partnerOptions = `<option value="">— 不指定来料方 —</option>` + extPartners.map(p =>
    `<option value="${escapeHtml(p.Partner_ID)}" ${prefill.Partner_ID === p.Partner_ID ? 'selected' : ''}>${escapeHtml(p.Partner_Name)}</option>`
  ).join('');

  if (tab === 'inbound') {
    const pending=l=>!['Done','Cancelled'].includes(l.Line_Status)&&Number(l.Requested_Qty)>Number(l.Fulfilled_Qty||0);
    const openPoOrders = (data.Order_Master || []).filter(o =>
      (o.Order_Category === 'PO_SUPPLIER' || o.Order_Category === 'PO_ADHOC') &&
      o.Status !== 'Done' && o.Status !== 'Cancelled' &&
      (linesByOrder[o.Order_ID] || []).some(pending)
    );
    const poOrderOpts = `<option value="">— 不关联采购单（无单 / 零采入库）—</option>` + openPoOrders.map(o => {
      const openLines = (linesByOrder[o.Order_ID] || []).filter(pending);
      const ptn = partnersById[o.Partner_ID];
      const summary = openLines.map(l => `${itemsById[l.Item_ID]?.Item_Name || l.Item_ID}×${Math.max(1, parseNum(l.Requested_Qty) - parseNum(l.Fulfilled_Qty))}`).join(' + ');
      return `<option value="${escapeHtml(o.Order_ID)}" ${prefill.Ref_Order_ID === o.Order_ID ? 'selected' : ''}>${escapeHtml(o.Order_ID)} · ${escapeHtml(ptn?.Partner_Name || (o.Order_Category === 'PO_ADHOC' ? '零采待到货' : '供应商采购'))} · ${escapeHtml(summary)}</option>`;
    }).join('');

    const parcelRows = resolveInitialParcelRows(data, prefill);

    return `
      <form id="action-drawer-form" data-action="recordInbound" class="form-stack">
        <div class="field order-link-field">
          <div class="order-link-head"><span>关联采购单 ${helpDot('整单带入会替换下方明细')}</span><span data-fill-slot></span></div>
          <select data-lookup="order" id="in-order-select">${poOrderOpts}</select>
        </div>
        <div class="callout preregister-adhoc"><span><strong>无采购单且已到货的零采</strong>直接登记 102 即可；<strong>还没到货</strong>才需要先做零采预登记，到货后再回来收货。</span><button type="button" id="btn-preregister-adhoc">先预登记待到货</button></div>

        <div class="drawer-primary-box">
          <div class="form-grid drawer-group"><h3><span>1. 入库与物料</span>${helpDot('支持采购单收料 / 退货回库')}</h3>
            <label class="field">
              <span>入库移动类型 *</span>
              <select name="Movement_Type" required>
                <option value="101_PO_IN">101 供应商采购入库</option>
                <option value="102_FREE_IN">102 自由零采 / 免费送样 / 打样</option>
                <option value="103_RETURN_IN">103 客户或伙伴退回入库</option>
              </select>
            </label>
            <label class="field">
              <span>入库日期 *</span>
              <input type="date" name="Txn_Date" value="${todayStr()}" required>
            </label>
          </div>

          <div class="field drawer-lines-section">
            <div class="drawer-lines-head">
              <span>入库物料与数量 *</span>
              <div class="drawer-lines-tools">
                <button type="button" class="ghost-btn sm" data-open-new-item="for-drawer">${icon('plus')} 新建未建档料号</button>
                <button type="button" class="sm" data-pick-many=".pi-item">批量选择</button>
              </div>
            </div>
            <div id="parcel-lines-wrap">
              ${parcelRows.map(r => renderParcelItemRow(data, r, invMap, { deduct: false, location: '主仓库' })).join('')}
            </div>
            <button type="button" class="action-add-line" id="btn-add-parcel-row">${icon('plus')} 添加物料</button>
            ${renderKitExpandBar(data, prefill.Kit_ID || '')}
          </div>
        </div>

        <div class="form-grid drawer-group"><h3>2. 入库去向与来料来源 ${helpDot('优先选择已建档来料方。未建档时可填写零采渠道。')}</h3>
          <label class="field wide">
            <span>物料入库目标仓位 *</span>
            <select name="Location_Holder" required>${renderLocOpts(prefill.Ref_Order_ID?'主仓库':'')}</select>
          </label>
          <label class="field">
            <span>已建档来料方<small class="optional">（选填）</small></span>
            <select data-lookup="partner" name="Partner_ID" id="in-partner-id">${partnerOptions}</select>
          </label>
          <label class="field source-alternative">
            <span>未建档零采渠道<small class="optional">（选填）</small></span>
            <input data-suggest="source" name="Source_Channel" placeholder="如淘宝、立创商城或免费样件">
          </label>
          <label class="field wide">
            <span>来料快递运单号<small class="optional">（选填）</small></span>
            <input name="Tracking_No" placeholder="同一包裹只填 1 个运单号">
          </label>
          <label class="field" style="grid-column:1/-1;">
            <span>验收备注<small class="optional">（选填）</small></span>
            <textarea name="Notes" placeholder="记录外观、版本差异或待检事项"></textarea>
          </label>
        </div>
        <div class="dialog-actions">
          <span class="footer-hint">提交前请核对来源、仓位与批次</span>
          <button type="button" data-close="action-drawer">取消</button>
          <button type="submit" class="sage">确认收料入库</button>
        </div>
      </form>
    `;
  }

  if (tab === 'outbound') {
    const hasPendingQty = l => !['Done', 'Cancelled'].includes(l.Line_Status) && Math.max(0, parseNum(l.Requested_Qty) - parseNum(l.Fulfilled_Qty)) > 0;
    const openOutOrders = (data.Order_Master || []).filter(o =>
      (o.Order_Category === 'SO_FORMAL' || o.Order_Category === 'RD_SAMPLE') &&
      o.Status !== 'Done' && o.Status !== 'Cancelled' &&
      (linesByOrder[o.Order_ID] || []).some(hasPendingQty)
    );
    const scopedOrders = prefill.PO_ID ? openOutOrders.filter(o => o.PO_ID === prefill.PO_ID) : openOutOrders;
    const orderPlaceholder = prefill.PO_ID ? '— 选择该客户 PO 下的待发 ORD —' : '— 不关联发货单（现场临时直发）—';
    const outOrderOpts = `<option value="">${orderPlaceholder}</option>` + scopedOrders.map(o => {
      const openLines = (linesByOrder[o.Order_ID] || []).filter(hasPendingQty);
      const ptn = partnersById[o.Partner_ID];
      const cnt = contactsById[o.Contact_ID];
      const summary = openLines.map(l => `${itemsById[l.Item_ID]?.Item_Name || l.Item_ID}×${Math.max(1, parseNum(l.Requested_Qty) - parseNum(l.Fulfilled_Qty))}`).join(' + ');
      return `<option value="${escapeHtml(o.Order_ID)}"
        data-partner="${escapeHtml(o.Partner_ID || '')}"
        data-contact="${escapeHtml(o.Contact_ID || '')}"
        data-addr="${escapeHtml(cnt?.Shipping_Address || '')}"
        ${prefill.Ref_Order_ID === o.Order_ID ? 'selected' : ''}>
        ${escapeHtml(o.Order_ID)} · [${escapeHtml(o.Order_Category === 'SO_FORMAL' ? '我司 → 客户 · 正式单' : '我司 → 客户/供应商 · 研发寄送')}] ${escapeHtml(ptn?.Partner_Name || o.Order_ID)} · ${escapeHtml(summary)}
      </option>`;
    }).join('');

    const outLoc = prefill.Ref_Order_ID ? '主仓库' : '';
    const holders=[...new Set(data.Inventory_Ledger.filter(r=>r.Location_Holder==='个人借用仓')
      .map(r=>String(r.Holder_Person||'').trim()).filter(Boolean))].sort();
    const parcelRows = resolveInitialParcelRows(data, prefill);
    const outPartnerOptions = `<option value="">— 不指定 —</option>` + extPartners.map(p =>
      `<option value="${escapeHtml(p.Partner_ID)}" ${prefill.Partner_ID === p.Partner_ID ? 'selected' : ''}>${escapeHtml(p.Partner_Name)}</option>`
    ).join('');

    return `
      <form id="action-drawer-form" data-action="recordOutbound" data-out-po-id="${escapeHtml(prefill.PO_ID || '')}" class="form-stack">
        <div class="field order-link-field">
          <div class="order-link-head"><span>关联发货单 ${helpDot('选填 · 自动带入收货资料与待发物料')}</span><span data-fill-slot></span></div>
          <select data-lookup="order" id="out-order-select" ${prefill.PO_ID ? 'required' : ''}>${outOrderOpts}</select>
          <div id="out-peer-wrap" class="out-peer-wrap" hidden><div class="out-peer-head"><strong>同交付对象合包</strong><small>可勾选其他 ORD；仍按各自订单行核销</small></div><div id="out-peer-orders" class="out-peer-options"></div></div>
        </div>

        <section class="drawer-primary-box outbound-main-card">
          <div class="form-grid drawer-group"><h3><span>1. 出库与物料</span>${helpDot('切换仓位实时重算可用库存')}</h3>
            <label class="field">
              <span class="field-label-line">物料发出仓位 * <button type="button" class="help-dot" data-out-policy aria-label="仓位规则">?</button></span>
              <select name="Location_Holder" required>${renderLocOpts('',true)}</select>
            </label>
            <label class="field">
              <span>发货日期 *</span>
              <input type="date" name="Txn_Date" value="${todayStr()}" required>
            </label>
            <label class="field" data-out-holder hidden>
              <span>保管人 *</span>
              <select name="Holder_Person" data-lookup="holder" disabled required><option value="">选择实际保管人</option>
                ${holders.map(person=>`<option value="${escapeHtml(person)}">${escapeHtml(person)}</option>`).join('')}
              </select>
            </label>
          </div>

          <div class="field drawer-lines-section">
            <div class="drawer-lines-head">
              <span>发货物料与数量 *</span>
              <div class="drawer-lines-tools">
                <button type="button" class="ghost-btn sm" data-open-new-item="for-drawer">${icon('plus')} 新建未建档料号</button>
                <button type="button" class="sm" data-pick-many=".pi-item">批量选择</button>
              </div>
            </div>
            <div id="parcel-lines-wrap">
              ${parcelRows.map(r => renderParcelItemRow(data, r, invMap, { deduct: true, location: outLoc })).join('')}
            </div>
          <div data-auto-slot><label class="check-banner"><input type="checkbox" name="Auto_Zero_In" value="1"><span><strong>整单先补入库，再发货</strong> ${helpDot('勾选后对本单全部物料生效。若发出的免费打样板/零散件此前未登记入库，勾选后系统自动先补录 102_FREE_IN 再执行 201_DIRECT_OUT，避免产生负库存。')}</span></label></div>
            <button type="button" class="action-add-line" id="btn-add-parcel-row">${icon('plus')} 添加物料</button>
            ${renderKitExpandBar(data, prefill.Kit_ID || '')}
          </div>
        </section>

        <section class="form-grid drawer-group out-receiver-group"><h3><span>2. 收货与物流 ${helpDot('关联订单后可修改收货人或选择跨公司代收。未关联订单时，选择收货伙伴或通讯录联系人即可带入实际收货资料。')}</span><button type="button" class="receiver-edit-toggle">修改 / 跨公司收货</button></h3>
          <div class="out-recipient-editor">
            <label class="field">
              <span id="partner-label">收货伙伴（可跨公司）</span>
              <select data-lookup="partner" name="Partner_ID" id="out-partner-id">${outPartnerOptions}</select>
            </label>
            <label class="field">
              <span>通讯录联系人<small class="optional">（选填）</small></span>
              <select data-contacts></select>
            </label>
          </div>
          <div id="ship-to" class="out-party-summary" style="grid-column:1/-1">
            <strong data-contract></strong>
            <input type="hidden" name="Ship_To_Company" value="${escapeHtml(prefill.Ship_To_Company||'')}">
            <input type="hidden" name="Ship_To_Name" value="${escapeHtml(prefill.Ship_To_Name||'')}">
            <input type="hidden" name="Ship_To_Phone" value="${escapeHtml(prefill.Ship_To_Phone||'')}">
            <input type="hidden" name="Shipping_Address_Snapshot" id="out-addr" value="${escapeHtml(prefill.Shipping_Address_Snapshot||'')}">
            <div class="receiver-snapshot" data-receiver-summary aria-live="polite"></div>
            <div data-different hidden role="status" class="receiver-warning">
              <span></span> <button type="button" class="sm" data-restore>恢复订单收货信息</button>
            </div>
          </div>
          <label class="field">
            <span>承运方式 *</span>
            <select name="Carrier" required>
              <option value="顺丰">顺丰速运</option>
              <option value="闪送">同城闪送</option>
              <option value="自提/面交">自提 / 当面移交</option>
              <option value="其他">其他物流</option>
            </select>
          </label>
          <label class="field">
            <span>快递运单号<small class="optional">（选填）</small></span>
            <input name="Tracking_No" placeholder="同一包裹只填 1 个运单号">
          </label>
          <div class="out-low-priority" data-out-low-priority style="grid-column:1/-1"></div>
          <label class="field wide"><span>发货备注<small class="optional">（选填）</small></span><textarea name="Notes" placeholder="包装清单或签收提醒"></textarea></label>
        </section>
        <div class="dialog-actions has-impact">
          <span class="footer-hint">提交前请核对仓位与批次</span>
          <button type="button" data-close="action-drawer">取消</button>
          <button type="submit" class="cobalt">确认发货并扣库</button>
        </div>
      </form>
    `;
  }

  if (tab === 'assembly') {
    const bomParentIds = new Set((data.BOM_Recipe || []).map(b => b.Parent_Item_ID));
    const targetParentId = prefill.Parent_Item_ID || '';
    const parents = (data.Item_Master || []).filter(i =>
      i.Item_Type === 'FG' || i.Item_Type === 'SEMI' ||
      (i.Item_Type !== 'KIT' && bomParentIds.has(i.Item_ID)) ||
      (targetParentId && i.Item_ID === targetParentId && i.Item_Type !== 'KIT')
    );
    const parentOpts = (parents.length ? parents : realItems).map(i =>
      `<option value="${escapeHtml(i.Item_ID)}" ${targetParentId === i.Item_ID ? 'selected' : ''}>${escapeHtml([i.Item_ID,i.Item_Name,i.Drawing_Number].filter(Boolean).join(' · '))}</option>`
    ).join('');

    return `
      <form id="action-drawer-form" data-action="recordAssembly" class="form-stack" data-prefill-comp="${escapeHtml(prefill.Component_Item_ID || '')}">
        <div class="field order-link-field">
          <div class="order-link-head"><span>套用成品 BOM ${helpDot('选择组装目标后自动带入我司必选子料，不关联生产单。')}</span></div>
          <input aria-label="套用成品 BOM" data-bom-source readonly value="— 选择成品后自动带入配方 —">
        </div>
        <div class="drawer-primary-box">
          <div class="form-grid drawer-group"><h3><span>1. 目标成品与耗料清单</span>${helpDot('默认带入我司必选件。修改产量只重算未手改的配方用量，请核对手填数量及选配件。')}</h3>
            <label class="field">
              <span>组装目标成品 / 模组 *</span>
              <select data-lookup="item" name="Parent_Item_ID" id="assy-parent-id" required><option value="">请选择组装目标</option>${parentOpts}</select>
            </label>
            <label class="field">
              <span>完工日期 *</span>
              <input type="date" name="Txn_Date" value="${todayStr()}" required>
            </label>
            <div class="field"><label for="assy-qty">本次完工数量 *</label>

              ${stepper(`<input type="number" name="Produce_Qty" id="assy-qty" min="1" step="1" value="1" required>`)}
            </div>
          </div>
          <div class="field drawer-lines-section">
            <div class="drawer-lines-head">
              <span>消耗子料清单 *</span>
              <div class="drawer-lines-tools">
                <button type="button" class="sm" data-pick-many=".comp-item">批量选择</button>
              </div>
            </div>
            <div id="assy-rows-wrap"></div>
            <button type="button" id="btn-add-assy-row" class="action-add-line">${icon('plus')} 添加子料</button>
            ${renderKitExpandBar(data, prefill.Kit_ID || '')}
          </div>
        </div>
        <div class="form-grid drawer-group assembly-output-fields"><h3>2. 入库仓位与备注 ${helpDot('子料扣减与成品入库使用同一仓位。')}</h3>
          <label class="field">
            <span>耗料扣减与成品入库仓位 *</span>
            <select name="Location_Holder" required>${renderLocOpts('')}</select>
          </label>
          <label class="field">
            <span>组装备注<small class="optional">（选填）</small></span>
            <textarea name="Notes" placeholder="记录改版配置（如寄存器改地址）、组装人等"></textarea>
          </label>
        </div>
        <div class="dialog-actions">
          <span class="footer-hint">提交前请核对产出与耗料批次</span>
          <button type="button" data-close="action-drawer">取消</button>
          <button type="submit" class="primary">确认组装入库</button>
        </div>
      </form>
    `;
  }

  const openInternalOrders = [];
  const openInternalLines = [];
  for (const o of (data.Order_Master || [])) {
    if (o.Order_Category !== 'INTERNAL' || o.Status === 'Done' || o.Status === 'Cancelled') continue;
    const ptn = partnersById[o.Partner_ID];
    const toLoc = resolveFixedLocation(data, ptn?.Partner_Name || o.Partner_ID, '实验室');
    const holder = String(o.Our_DRI || '').trim();
    const lines = (linesByOrder[o.Order_ID] || []).filter(l => {
      if (l.Line_Status === 'Done' || l.Line_Status === 'Cancelled') return false;
      return parseNum(l.Requested_Qty) - parseNum(l.Fulfilled_Qty) > 0;
    });
    if (!lines.length) continue;
    openInternalOrders.push({ o, ptn, toLoc, holder, lines });
    for (const l of lines) {
      const it = itemsById[l.Item_ID];
      const rem = Math.max(1, parseNum(l.Requested_Qty) - parseNum(l.Fulfilled_Qty));
      openInternalLines.push({ o, l, ptn, it, rem, toLoc, holder });
    }
  }
  const selectedOrderId = prefill.Ref_Order_ID || '';
  const selectedOrderEntry = selectedOrderId ? openInternalOrders.find(x => x.o.Order_ID === selectedOrderId) : null;
  const internalOrderOpts = `<option value="">— 不关联内部领用单（自由调拨 / 盘点）—</option>` + openInternalOrders.map(({ o, toLoc, holder, lines }) => {
    const summary = lines.map(l => {
      const rem = Math.max(1, parseNum(l.Requested_Qty) - parseNum(l.Fulfilled_Qty));
      return `${itemsById[l.Item_ID]?.Item_Name || l.Item_ID}×${rem}`;
    }).join(' + ');
    return `<option value="${escapeHtml(o.Order_ID)}"
      data-to="${escapeHtml(toLoc)}"
      data-holder="${escapeHtml(holder)}"
      data-purpose="${escapeHtml(o.Purpose_Background || '')}"
      ${selectedOrderId === o.Order_ID ? 'selected' : ''}>
      [${escapeHtml(o.Order_ID)}] ${escapeHtml(toLoc)}${holder ? ' · ' + escapeHtml(holder) : ''} · ${lines.length} 项 (${escapeHtml(summary)})
    </option>`;
  }).join('');

  const prefillTransferLines = Array.isArray(prefill.Items) && prefill.Items.length
    ? prefill.Items
    : (selectedOrderEntry && !prefill.Ref_Order_Line_ID
        ? selectedOrderEntry.lines.map(l => ({
            Item_ID: l.Item_ID,
            Lot_Spec_Tag:'',
            Qty: Math.max(1, parseNum(l.Requested_Qty) - parseNum(l.Fulfilled_Qty)),
            Max_Qty: Math.max(1, parseNum(l.Requested_Qty) - parseNum(l.Fulfilled_Qty)),
            Requested_Qty: parseNum(l.Requested_Qty),
            Fulfilled_Qty: parseNum(l.Fulfilled_Qty),
            Ref_Order_ID: selectedOrderEntry.o.Order_ID,
            Ref_Order_Line_ID: l.Order_Line_ID
          }))
        : (prefill.Ref_Order_Line_ID
            ? (() => {
                const hit = openInternalLines.find(x => x.l.Order_Line_ID === prefill.Ref_Order_Line_ID);
                return hit ? [{
                  Item_ID: hit.l.Item_ID,
                  Lot_Spec_Tag:'',
                  Qty: hit.rem,
                  Max_Qty: hit.rem,
                  Requested_Qty: parseNum(hit.l.Requested_Qty),
                  Fulfilled_Qty: parseNum(hit.l.Fulfilled_Qty),
                  Ref_Order_ID: hit.o.Order_ID,
                  Ref_Order_Line_ID: hit.l.Order_Line_ID
                }] : [];
              })()
            : []));

  const firstLinked = prefillTransferLines[0] || null;
  const initTrItemId = firstLinked?.Item_ID || prefill.Item_ID || '';
  const trItemOptions = `<option value="" ${!initTrItemId ? 'selected' : ''}>— 请选择目标物料 —</option>` + realItems.map(i =>
    `<option value="${escapeHtml(i.Item_ID)}" ${initTrItemId === i.Item_ID ? 'selected' : ''}>${escapeHtml([i.Item_ID,i.Item_Name,i.Drawing_Number].filter(Boolean).join(' · '))}</option>`
  ).join('');
  const initFromLoc = selectedOrderEntry ? '主仓库' : '';
  const initToLoc = selectedOrderEntry ? selectedOrderEntry.toLoc : '';
  const initHolder = selectedOrderEntry ? selectedOrderEntry.holder : (prefill.Holder_Person || '');
  const needHolder = initToLoc === '个人借用仓' || initFromLoc === '个人借用仓';
  const initTrTag = initFromLoc ? resolveDeductLotTag(data, initTrItemId, initFromLoc, firstLinked?.Lot_Spec_Tag ?? prefill.Lot_Spec_Tag ?? '') : '';
  const initTrOptions = initFromLoc ? stockLotOptions(data,initTrItemId,initFromLoc,initTrTag) : '<option value="__CHOOSE_LOC__">请先选择调出仓位</option>';
  const firstCap = firstLinked?.Max_Qty || '';
  const firstCapHint = firstLinked
    ? `上限 ${firstLinked.Max_Qty}`
    : '';
  const initNotes = selectedOrderEntry ? (selectedOrderEntry.o.Purpose_Background || '') : '';
  const initTxnDate = todayStr();
  const extraLinkedRows = prefillTransferLines.slice(1);

  return `
    <form id="action-drawer-form" data-action="recordTransferOrAdjust" class="form-stack"
          data-extra-transfer="${escapeHtml(extraLinkedRows.length ? JSON.stringify(extraLinkedRows) : '')}">
      <input type="hidden" name="Ref_Order_ID" id="tr-ref-order" value="${escapeHtml(firstLinked?.Ref_Order_ID || prefill.Ref_Order_ID || '')}">
      <input type="hidden" name="Ref_Order_Line_ID" id="tr-ref-line" value="${escapeHtml(firstLinked?.Ref_Order_Line_ID || prefill.Ref_Order_Line_ID || '')}">
      <div class="field order-link-field" id="tr-internal-order-wrap">
        <div class="order-link-head"><span>关联内部领用单 ${helpDot('选填 · 整单带入物料、去向与领用人')}</span><span data-fill-slot></span></div>
        <select data-lookup="order" id="tr-order-select">${internalOrderOpts}</select>
      </div>
      <div class="drawer-primary-box">
        <div class="form-grid drawer-group"><h3><span>1. 调拨 / 盘点业务与物料</span>${helpDot('切换凭证类型调整必填项')}</h3>
          <label class="field">
            <span>凭证类型 *</span>
            <select name="Movement_Type" required id="tr-type">
              <option value="202_INTERNAL_MOVE">202 内部领用 / 仓位调拨</option>
              <option value="401_ADJUST">401 盘点盈亏修正</option>
              <option value="403_CONFIG_CONVERT">403 同料同批配置转换</option>
            </select>
          </label>
          <div class="field tr-date">
            <label for="tr-date">发生日期 <span class="req-star" aria-hidden="true">*</span></label>
            <input type="date" id="tr-date" name="Txn_Date" value="${escapeHtml(initTxnDate)}" required>
          </div>
        </div>
        <div class="field drawer-lines-section">
          <div class="drawer-lines-head">
            <span>调拨 / 盘点物料 * ${helpDot('同一批共用仓位、领用人、发生日期与借用期限。盘点时盘盈填正数，盘亏填负数。')}</span>
            <div class="drawer-lines-tools"><button type="button" class="sm" data-pick-many=".tr-item">批量选择</button></div>
          </div>
          <div class="tr-extra">
            <div class="tr-extra-row tr-primary-row" data-material-line data-movable="">
      ${materialLine({
        item: `<select aria-label="目标物料" data-lookup="item" name="Item_ID" id="tr-item-id" class="tr-item ${!initTrItemId ? 'is-placeholder' : ''}" required title="${escapeHtml(itemsById[initTrItemId]?.Item_Name || '')}">${trItemOptions}</select>`,
        lot: `<label class="tr-lot-field"><select aria-label="扣减库存记录" name="Lot_Spec_Tag" id="tr-tag">${initTrOptions}</select></label>`,
        quantity: `<input aria-label="数量" type="number" name="Qty" id="tr-qty" step="1" min="1" ${firstCap ? `max="${firstCap}" data-order-max="${firstCap}" value="${escapeHtml(firstLinked.Qty)}"` : ''} autocomplete="off" placeholder="数量" required>`,
        remove: `<button type="button" class="line-remove" id="tr-remove-primary" title="隐藏此目标物料栏">移除</button>`,
        limits: `<span class="sr-only" id="tr-qty-label">变动数量 <span class="req-star">*</span></span><small id="tr-qty-note" hidden>盘亏填负数</small><small id="tr-qty-cap" class="mono" style="color:var(--cobalt);font-weight:600;" ${firstCapHint ? '' : 'hidden'}>${escapeHtml(firstCapHint)}</small>`
      })}
            </div>
          </div>
          <section id="tr-more">
            <button type="button" class="action-add-line" id="tr-add">＋ 添加物料</button>
            <button type="button" class="ghost-btn sm" id="tr-load-rest" hidden>载入同单其余待调拨明细</button>
            ${renderKitExpandBar(data)}
          </section>
        </div>
      </div>
      <section class="drawer-group transfer-details">
        <h3>2. 仓位流向与备注 ${helpDot('个人仓调拨需指定实际保管人。盘点只调整所选仓位。')}</h3>
        <div class="form-grid" id="tr-move-fields">
        <label class="field">
          <span>调出仓位（扣减库存） *</span>
          <select name="From_Location" required>${renderLocOpts(initFromLoc,true)}</select>
        </label>
        <label class="field">
          <span>调入仓位（接收库存） *</span>
          <select name="To_Location" id="tr-to-loc" required>${renderLocOpts(initToLoc,true)}${scrapEnabled(data)?'<option value="报废仓">报废仓（退出使用）</option>':''}</select>
        </label>
        <label class="field">
          <span id="tr-holder-label">领用人 / 保管责任人${needHolder ? ' <span class="req-star" aria-hidden="true">*</span>' : ' <small class="muted" style="font-weight:400;">（个人仓必填）</small>'}</span>
          <input data-suggest="holder" name="Holder_Person" id="tr-holder-person" value="${escapeHtml(initHolder)}" placeholder="实际领用人或保管人姓名" ${needHolder ? 'required' : ''}>
        </label>
        <label class="field" hidden data-return-holder><span>原保管人 *</span><select disabled></select></label>
        <label class="field" hidden data-return-lot><span>归还批次及可用量 *</span><select disabled></select></label>
        <label class="field" data-operator><span>本次经办人 <small class="muted" style="font-weight:400;">（选填）</small></span><input data-suggest="dri" name="Operator_Person" placeholder="本人经办可留空"></label>
      </div>
      <label class="field" id="tr-adj-field"  hidden>
        <span>盘点修正目标仓位 *</span>
        <select name="Location_Holder" disabled>${renderLocOpts('')}</select>
      </label>
      <div class="form-grid" id="tr-convert-fields" hidden>
        <label class="field">
          <span>转换所在仓位 *</span>
          <select name="Convert_Location" id="tr-conv-loc" disabled>
            <option value="主仓库">主仓库</option>
            <option value="实验室">实验室</option>
          </select>
        </label>
        <label class="field">
          <span>目标配置 *</span>
          <select name="Target_Variant_ID" id="tr-conv-target" disabled>
            <option value="">无配置（标准）</option>
          </select>
        </label>
        <label class="field">
          <span>操作人 *</span>
          <input data-suggest="dri" name="Convert_Operator" id="tr-conv-op" placeholder="实际执行配置调整人员" disabled>
        </label>
        <label class="field">
          <span>复核人 *</span>
          <input data-suggest="dri" name="Reviewer_Person" id="tr-conv-rev" placeholder="独立复核人员" disabled>
          <small class="muted">填表人（操作人）与复核人不能为同一人</small>
        </label>
      </div>
        <label class="field wide">
        <span data-transfer-notes>调拨用途 / 盘点原因<small class="optional">（选填）</small></span>
        <span data-scrap-info class="callout warn" hidden>退出正常使用，保留原批次及实物数量。实物销毁或回收后再从流水登记处置。</span>
        <textarea name="Notes" placeholder="如：移交实验室做可靠性测试 / 月末实物盘点对齐">${escapeHtml(initNotes)}</textarea>
        </label>
      </section>
      <div class="dialog-actions">
        <span class="footer-hint">提交前请核对流向与库存</span>
        <button type="button" id="tr-print">打印 / PDF</button>
        <button type="button" data-close="action-drawer">取消</button>
        <button type="submit" class="primary">确认调拨 / 盘点</button>
      </div>
    </form>
  `;
}

export function renderAssyComponentRow(data, comp = {}, location = '主仓库') {
  const hasItem = Boolean(comp.Item_ID);
  const resolvedTag = hasItem && location
    ? resolveDeductLotTag(data, comp.Item_ID, location, comp.Lot_Spec_Tag || '')
    : cleanLotTag(comp.Lot_Spec_Tag);
  const tagPh = deductTagPlaceholder(data, comp.Item_ID, location);
  const placeholderOpt = `<option value="" ${!hasItem ? 'selected' : ''}>— 请选择耗料 —</option>`;
  const opts = placeholderOpt + (data.Item_Master || []).filter(i=>i.Item_Type!=='KIT').map(i =>
    `<option value="${escapeHtml(i.Item_ID)}" ${comp.Item_ID === i.Item_ID ? 'selected' : ''}>${escapeHtml(i.Item_ID)} · ${escapeHtml(i.Item_Name)}</option>`
  ).join('');
  const selectedItem=(data.Item_Master||[]).find(i=>i.Item_ID===comp.Item_ID);
  const selectedLabel=selectedItem?[selectedItem.Item_ID,selectedItem.Item_Name,selectedItem.Drawing_Number].filter(Boolean).join(' · '):'';
  return `
    <div class="bom-edit-row" data-material-line data-movable="">
      ${materialLine({
        item: `<select aria-label="物料" data-lookup="item" required class="comp-item ${!hasItem ? 'is-placeholder' : ''}" title="${escapeHtml(selectedLabel)}">${opts}</select>`,
        lot: `<select aria-label="扣减库存记录" class="comp-tag">${stockLotOptions(data,comp.Item_ID,location,comp.Lot_Spec_Tag||'')}</select>`,
        quantity: `<input aria-label="数量" class="comp-qty" type="number" min="1" step="1" required value="${escapeHtml(comp.Qty || 1)}">`,
        remove: `<button type="button" class="ghost-btn sm btn-del-assy-row" title="移除此行">${icon('close')}</button>`
      })}
    </div>
  `;
}
