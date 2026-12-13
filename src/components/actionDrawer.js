import { buildIndex, escapeHtml, parseNum } from '../model.js';

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

export function renderActionDrawer(tab, data, prefill = {}) {
  const { itemsById, partnersById, contactsById } = buildIndex(data);
  const itemOptions = (data.Item_Master || []).map(i =>
    `<option value="${escapeHtml(i.Item_ID)}" ${prefill.Item_ID === i.Item_ID ? 'selected' : ''}>${escapeHtml(i.Item_Name)} (${escapeHtml(i.Part_Number || i.Item_ID)})</option>`
  ).join('');
  const partnerOptions = `<option value="">— 不指定 —</option>` + (data.Partner_Master || []).map(p =>
    `<option value="${escapeHtml(p.Partner_ID)}" ${prefill.Partner_ID === p.Partner_ID ? 'selected' : ''}>${escapeHtml(p.Partner_Name)}</option>`
  ).join('');

  if (tab === 'inbound') {
    const openPoLines = (data.Order_Line || []).filter(l => {
      const o = (data.Order_Master || []).find(x => x.Order_ID === l.Order_ID);
      return o && (o.Order_Category === 'PO_SUPPLIER' || o.Order_Category === 'PO_ADHOC') && l.Line_Status !== 'Done';
    });
    const poOpts = `<option value="">— 无关联采购单（直接零采 / 免费样件 / 客户退回） —</option>` + openPoLines.map(l => {
      const o = (data.Order_Master || []).find(x => x.Order_ID === l.Order_ID);
      const it = itemsById[l.Item_ID];
      const rem = Math.max(1, parseNum(l.Requested_Qty) - parseNum(l.Fulfilled_Qty));
      return `<option value="${escapeHtml(l.Order_Line_ID)}"
        data-order="${escapeHtml(l.Order_ID)}"
        data-item="${escapeHtml(l.Item_ID)}"
        data-spec="${escapeHtml(l.Spec_Variant || '')}"
        data-partner="${escapeHtml(o?.Partner_ID || '')}"
        data-rem="${rem}"
        ${prefill.Ref_Order_Line_ID === l.Order_Line_ID ? 'selected' : ''}>
        [${escapeHtml(o?.Order_Category)}] ${escapeHtml(l.Order_ID)} · ${escapeHtml(it?.Item_Name || l.Item_ID)} (待收 ${rem})
      </option>`;
    }).join('');

    return `
      <form id="action-drawer-form" data-action="recordInbound" class="form-stack">
        <label class="field">
          <span>关联在途采购单行（选填，选中自动带出物料与待收数）</span>
          <select name="Ref_Order_Line_ID" id="in-order-line">${poOpts}</select>
          <input type="hidden" name="Ref_Order_ID" id="in-order-id" value="${escapeHtml(prefill.Ref_Order_ID || '')}">
        </label>
        <div class="form-grid">
          <label class="field">
            <span>入库移动类型</span>
            <select name="Movement_Type">
              <option value="101_PO_IN">101 供应商采购入库</option>
              <option value="102_FREE_IN">102 自由零采 / 免费送样 / 打样</option>
              <option value="103_RETURN_IN">103 客户或伙伴退回入库</option>
            </select>
          </label>
          <label class="field">
            <span>入库日期</span>
            <input type="date" name="Txn_Date" value="${todayStr()}" required>
          </label>
        </div>
        <label class="field">
          <span>入库物料</span>
          <select name="Item_ID" id="in-item-id" required>${itemOptions}</select>
        </label>
        <div class="form-grid">
          <label class="field">
            <span>批次 / 微变体标签 (Lot_Spec_Tag)</span>
            <input name="Lot_Spec_Tag" id="in-spec-tag" value="${escapeHtml(prefill.Lot_Spec_Tag || '')}" placeholder="如 标准版 / Addr-A / 已校准">
          </label>
          <label class="field">
            <span>实收数量</span>
            <input type="number" name="Qty" id="in-qty" min="1" step="1" value="${escapeHtml(prefill.Qty || 1)}" required>
          </label>
        </div>
        <div class="form-grid">
          <label class="field">
            <span>存放库位 / 保管人</span>
            <input name="Location_Holder" value="主仓库" list="holder-list" required>
          </label>
          <label class="field">
            <span>来源渠道备注</span>
            <input name="Source_Channel" placeholder="如 供应商到货 / 电商零采 / 免费样件">
          </label>
        </div>
        <div class="form-grid">
          <label class="field">
            <span>关联伙伴</span>
            <select name="Partner_ID" id="in-partner-id">${partnerOptions}</select>
          </label>
          <label class="field">
            <span>来料物流单号（选填）</span>
            <input name="Tracking_No" placeholder="无单号可留空">
          </label>
        </div>
        <label class="field">
          <span>验收备注</span>
          <textarea name="Notes" placeholder="记录外观、版本差异或待检事项"></textarea>
        </label>
        <div class="dialog-actions">
          <button type="submit" class="sage">确认收料入库</button>
        </div>
      </form>
      <datalist id="holder-list"><option value="主仓库"><option value="实验室"></datalist>
    `;
  }

  if (tab === 'outbound') {
    const openOutLines = (data.Order_Line || []).filter(l => {
      const o = (data.Order_Master || []).find(x => x.Order_ID === l.Order_ID);
      return o && (o.Order_Category === 'SO_FORMAL' || o.Order_Category === 'RD_SAMPLE') && l.Line_Status !== 'Done';
    });
    const demandOpts = `<option value="">— 无关联单据（现场临时直发） —</option>` + openOutLines.map(l => {
      const o = (data.Order_Master || []).find(x => x.Order_ID === l.Order_ID);
      const it = itemsById[l.Item_ID];
      const ptn = partnersById[o?.Partner_ID];
      const cnt = contactsById[o?.Contact_ID];
      const rem = Math.max(1, parseNum(l.Requested_Qty) - parseNum(l.Fulfilled_Qty));
      return `<option value="${escapeHtml(l.Order_Line_ID)}"
        data-order="${escapeHtml(l.Order_ID)}"
        data-item="${escapeHtml(l.Item_ID)}"
        data-spec="${escapeHtml(l.Spec_Variant || '')}"
        data-rem="${rem}"
        data-partner="${escapeHtml(o?.Partner_ID || '')}"
        data-contact="${escapeHtml(o?.Contact_ID || '')}"
        data-addr="${escapeHtml(cnt?.Shipping_Address || '')}"
        ${prefill.Ref_Order_Line_ID === l.Order_Line_ID ? 'selected' : ''}>
        [${escapeHtml(o?.Order_Category === 'SO_FORMAL' ? '正式单' : '研发寄送')}] ${escapeHtml(ptn?.Partner_Name || l.Order_ID)} · ${escapeHtml(it?.Item_Name || l.Item_ID)} (待发 ${rem})
      </option>`;
    }).join('');

    return `
      <form id="action-drawer-form" data-action="recordOutbound" class="form-stack">
        <label class="field">
          <span>关联待发需求 / 正式订单（自动填充收件方与地址快照）</span>
          <select name="Ref_Order_Line_ID" id="out-order-line">${demandOpts}</select>
          <input type="hidden" name="Ref_Order_ID" id="out-order-id" value="${escapeHtml(prefill.Ref_Order_ID || '')}">
        </label>
        <div class="form-grid">
          <label class="field">
            <span>发货物料</span>
            <select name="Item_ID" id="out-item-id" required>${itemOptions}</select>
          </label>
          <label class="field">
            <span>本次发出数量</span>
            <input type="number" name="Qty" id="out-qty" min="1" step="1" value="${escapeHtml(prefill.Qty || 1)}" required>
          </label>
        </div>
        <div class="form-grid">
          <label class="field">
            <span>扣减批次标签 (Lot_Spec_Tag)</span>
            <input name="Lot_Spec_Tag" id="out-spec-tag" value="${escapeHtml(prefill.Lot_Spec_Tag || '')}" placeholder="必须与在库批次标签一致">
          </label>
          <label class="field">
            <span>发出库位 / 保管人</span>
            <input name="Location_Holder" value="主仓库" list="holder-list" required>
          </label>
        </div>
        <div class="form-grid">
          <label class="field">
            <span>接收伙伴</span>
            <select name="Partner_ID" id="out-partner-id">${partnerOptions}</select>
          </label>
          <label class="field">
            <span>发货日期</span>
            <input type="date" name="Txn_Date" value="${todayStr()}" required>
          </label>
        </div>
        <div class="form-grid">
          <label class="field">
            <span>承运方式</span>
            <select name="Carrier">
              <option value="顺丰">顺丰速运</option>
              <option value="闪送">同城闪送</option>
              <option value="自提/面交">自提 / 当面移交</option>
              <option value="其他">其他物流</option>
            </select>
          </label>
          <label class="field">
            <span>快递单号</span>
            <input name="Tracking_No" placeholder="填写运单号生成包裹记录">
          </label>
        </div>
        <label class="field">
          <span>收件地址快照</span>
          <input name="Shipping_Address_Snapshot" id="out-addr" value="${escapeHtml(prefill.Shipping_Address_Snapshot || '')}" placeholder="保留本次发货时的真实地址快照">
        </label>
        <label class="check-banner">
          <input type="checkbox" name="Auto_Zero_In" value="1">
          <span><strong>无源直发防呆开关</strong>：若发出的免费打样板/零散件此前未登记入库，勾选后系统自动先补录一笔 <code>102_FREE_IN</code> 再执行 <code>201_DIRECT_OUT</code>，避免账面出现负库存。</span>
        </label>
        <label class="field">
          <span>发货备注</span>
          <textarea name="Notes" placeholder="包装清单或签收提醒"></textarea>
        </label>
        <div class="dialog-actions">
          <button type="submit" class="cobalt">确认发货并扣库</button>
        </div>
      </form>
      <datalist id="holder-list"><option value="主仓库"><option value="实验室"></datalist>
    `;
  }

  if (tab === 'assembly') {
    const parents = (data.Item_Master || []).filter(i => i.Item_Type === 'FG' || i.Item_Type === 'SEMI');
    const parentOpts = (parents.length ? parents : (data.Item_Master || [])).map(i =>
      `<option value="${escapeHtml(i.Item_ID)}" ${prefill.Parent_Item_ID === i.Item_ID ? 'selected' : ''}>${escapeHtml(i.Item_Name)} (${escapeHtml(i.Part_Number || i.Item_ID)})</option>`
    ).join('');

    return `
      <form id="action-drawer-form" data-action="recordAssembly" class="form-stack">
        <p class="callout">系统将自动分配同一 <code>Assembly_Batch_ID</code>，成对写入 <strong>301 散料扣减</strong> 与 <strong>302 成品产出</strong>，支持正反向溯源。</p>
        <div class="form-grid">
          <label class="field">
            <span>组装目标成品 / 模组</span>
            <select name="Parent_Item_ID" id="assy-parent-id" required>${parentOpts}</select>
          </label>
          <label class="field">
            <span>本次完工数量</span>
            <input type="number" name="Produce_Qty" id="assy-qty" min="1" step="1" value="1" required>
          </label>
        </div>
        <div class="form-grid">
          <label class="field">
            <span>产出成品批次标签</span>
            <input name="Lot_Spec_Tag" placeholder="如 标准组装版">
          </label>
          <label class="field">
            <span>完工日期</span>
            <input type="date" name="Txn_Date" value="${todayStr()}" required>
          </label>
        </div>
        <div class="field">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span>消耗子料清单（自动按 BOM 带出，可现场改批次或增减）</span>
            <button type="button" id="btn-add-assy-row" class="sm">＋ 增加子料</button>
          </div>
          <div id="assy-rows-wrap" style="margin-top:0.35rem;"></div>
        </div>
        <label class="field">
          <span>组装备注</span>
          <textarea name="Notes" placeholder="记录改版配置（如寄存器改地址）、组装人等"></textarea>
        </label>
        <div class="dialog-actions">
          <button type="submit" class="primary">确认组装完工入库</button>
        </div>
      </form>
    `;
  }

  // transfer / adjust
  return `
    <form id="action-drawer-form" data-action="recordTransferOrAdjust" class="form-stack">
      <div class="form-grid">
        <label class="field">
          <span>凭证类型</span>
          <select name="Movement_Type" id="tr-type">
            <option value="202_INTERNAL_MOVE">202 内部领用 / 库位保管人调拨</option>
            <option value="401_ADJUST">401 盘点盈亏修正</option>
          </select>
        </label>
        <label class="field">
          <span>发生日期</span>
          <input type="date" name="Txn_Date" value="${todayStr()}" required>
        </label>
      </div>
      <label class="field">
        <span>目标物料</span>
        <select name="Item_ID" required>${itemOptions}</select>
      </label>
      <div class="form-grid">
        <label class="field">
          <span>批次标签 (Lot_Spec_Tag)</span>
          <input name="Lot_Spec_Tag" value="${escapeHtml(prefill.Lot_Spec_Tag || '标准版')}">
        </label>
        <label class="field">
          <span>数量（401 盘亏填负数）</span>
          <input type="number" name="Qty" step="1" value="${escapeHtml(prefill.Qty || 1)}" required>
        </label>
      </div>
      <div class="form-grid" id="tr-move-fields">
        <label class="field">
          <span>调出位置 / 原保管人</span>
          <input name="From_Location" value="主仓库" list="holder-list">
        </label>
        <label class="field">
          <span>调入位置 / 新保管人</span>
          <input name="To_Location" value="实验室" list="holder-list">
        </label>
      </div>
      <label class="field" id="tr-adj-field" hidden>
        <span>盘点修正库位</span>
        <input name="Location_Holder" value="主仓库" list="holder-list">
      </label>
      <label class="field">
        <span>调拨用途 / 盘点原因</span>
        <textarea name="Notes" placeholder="如：移交实验室做可靠性测试 / 月末实物盘点对齐"></textarea>
      </label>
      <div class="dialog-actions">
        <button type="submit" class="primary">提交台账凭证</button>
      </div>
    </form>
    <datalist id="holder-list"><option value="主仓库"><option value="实验室"></datalist>
  `;
}

export function renderAssyComponentRow(data, comp = {}) {
  const opts = (data.Item_Master || []).map(i =>
    `<option value="${escapeHtml(i.Item_ID)}" ${comp.Item_ID === i.Item_ID ? 'selected' : ''}>${escapeHtml(i.Item_Name)}</option>`
  ).join('');
  return `
    <div class="bom-edit-row">
      <select class="comp-item">${opts}</select>
      <input class="comp-tag" placeholder="扣减批次标签" value="${escapeHtml(comp.Lot_Spec_Tag || '')}">
      <input class="comp-qty" type="number" min="1" step="1" value="${escapeHtml(comp.Qty || 1)}">
      <button type="button" class="ghost-btn sm btn-del-assy-row" title="移除此行">✕</button>
    </div>
  `;
}
