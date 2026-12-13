import { buildIndex, escapeHtml } from './model.js';

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

export function renderDrawerContent(tab, data, prefill = {}) {
  const { itemsById, partnersById, contactsById } = buildIndex(data);
  const itemOptions = (data.Item_Master || []).map(i =>
    `<option value="${escapeHtml(i.Item_ID)}" ${prefill.Item_ID === i.Item_ID ? 'selected' : ''}>${escapeHtml(i.Item_Name)} (${escapeHtml(i.Part_Number || i.Item_ID)})</option>`
  ).join('');
  const partnerOptions = `<option value="">-- 不指定 --</option>` + (data.Partner_Master || []).map(p =>
    `<option value="${escapeHtml(p.Partner_ID)}" ${prefill.Partner_ID === p.Partner_ID ? 'selected' : ''}>${escapeHtml(p.Partner_Name)}</option>`
  ).join('');

  if (tab === 'inbound') {
    const openPos = (data.Order_Line || []).filter(l => {
      const o = (data.Order_Master || []).find(x => x.Order_ID === l.Order_ID);
      return o && o.Order_Category === 'PO_SUPPLIER' && l.Line_Status !== 'Done';
    });
    const poOpts = `<option value="">-- 无关联采购单（零采/送样/退回） --</option>` + openPos.map(l => {
      const it = itemsById[l.Item_ID];
      return `<option value="${escapeHtml(l.Order_Line_ID)}" data-order="${escapeHtml(l.Order_ID)}" data-item="${escapeHtml(l.Item_ID)}" data-spec="${escapeHtml(l.Spec_Variant || '')}" data-rem="${Math.max(1, Number(l.Requested_Qty) - Number(l.Fulfilled_Qty))}" ${prefill.Ref_Order_Line_ID === l.Order_Line_ID ? 'selected' : ''}>${escapeHtml(l.Order_ID)} · ${escapeHtml(it?.Item_Name || l.Item_ID)} (待收 ${Number(l.Requested_Qty) - Number(l.Fulfilled_Qty)})</option>`;
    }).join('');

    return `
      <form id="drawer-form" data-action="recordInbound" class="form-stack">
        <label>
          <span>关联采购单行（可选）</span>
          <select name="Ref_Order_Line_ID" id="in-order-line">${poOpts}</select>
          <input type="hidden" name="Ref_Order_ID" id="in-order-id" value="${escapeHtml(prefill.Ref_Order_ID || '')}">
        </label>
        <div class="form-row">
          <label>
            <span>入库移动类型</span>
            <select name="Movement_Type">
              <option value="101_PO_IN">101 供应商采购入库</option>
              <option value="102_FREE_IN">102 淘宝零采/免费送样/打样</option>
              <option value="103_RETURN_IN">103 客户退回/急用调回</option>
            </select>
          </label>
          <label>
            <span>入库日期</span>
            <input type="date" name="Txn_Date" value="${todayStr()}" required>
          </label>
        </div>
        <label>
          <span>物料</span>
          <select name="Item_ID" id="in-item-id" required>${itemOptions}</select>
        </label>
        <div class="form-row">
          <label>
            <span>批次 / 微变体标签</span>
            <input name="Lot_Spec_Tag" id="in-spec-tag" value="${escapeHtml(prefill.Lot_Spec_Tag || '')}" placeholder="如 0x6c / IMU-56685 / 未AA">
          </label>
          <label>
            <span>入库数量</span>
            <input type="number" name="Qty" id="in-qty" min="1" step="1" value="${escapeHtml(prefill.Qty || 1)}" required>
          </label>
        </div>
        <div class="form-row">
          <label>
            <span>存放位置 / 保管人</span>
            <input name="Location_Holder" value="主仓库" list="loc-datalist" required>
          </label>
          <label>
            <span>来源渠道</span>
            <input name="Source_Channel" placeholder="大禾/淘宝/嘉立创免费/爱芯退回">
          </label>
        </div>
        <div class="form-row">
          <label>
            <span>关联供应商/伙伴</span>
            <select name="Partner_ID">${partnerOptions}</select>
          </label>
          <label>
            <span>来料快递单号（选填）</span>
            <input name="Tracking_No" placeholder="如 SF1574...">
          </label>
        </div>
        <label>
          <span>备注</span>
          <textarea name="Notes" placeholder="记录来料状态、质检情况等"></textarea>
        </label>
        <div class="form-actions">
          <button type="submit" class="btn success">确认收料入库</button>
        </div>
      </form>
      <datalist id="loc-datalist"><option value="主仓库"><option value="实验室"><option value="王奇致"><option value="夏工"><option value="胡舟文"></datalist>
    `;
  }

  if (tab === 'outbound') {
    const openDemands = (data.Order_Line || []).filter(l => {
      const o = (data.Order_Master || []).find(x => x.Order_ID === l.Order_ID);
      return o && (o.Order_Category === 'SO_FORMAL' || o.Order_Category === 'RD_SAMPLE') && l.Line_Status !== 'Done';
    });
    const demandOpts = `<option value="">-- 无关联订单（临时直发） --</option>` + openDemands.map(l => {
      const o = (data.Order_Master || []).find(x => x.Order_ID === l.Order_ID);
      const it = itemsById[l.Item_ID];
      const ptn = partnersById[o?.Partner_ID];
      const cnt = contactsById[o?.Contact_ID];
      const rem = Math.max(1, Number(l.Requested_Qty) - Number(l.Fulfilled_Qty));
      return `<option value="${escapeHtml(l.Order_Line_ID)}" data-order="${escapeHtml(l.Order_ID)}" data-item="${escapeHtml(l.Item_ID)}" data-spec="${escapeHtml(l.Spec_Variant || '')}" data-rem="${rem}" data-partner="${escapeHtml(o?.Partner_ID || '')}" data-contact="${escapeHtml(o?.Contact_ID || '')}" data-addr="${escapeHtml(cnt?.Shipping_Address || '')}" ${prefill.Ref_Order_Line_ID === l.Order_Line_ID ? 'selected' : ''}>[${escapeHtml(o?.Order_Category === 'SO_FORMAL' ? '正式单' : '研发需求')}] ${escapeHtml(ptn?.Partner_Name || '')} · ${escapeHtml(it?.Item_Name || l.Item_ID)} (待发 ${rem})</option>`;
    }).join('');

    return `
      <form id="drawer-form" data-action="recordOutbound" class="form-stack">
        <label>
          <span>选择待发需求 / 正式订单（自动带出收件信息）</span>
          <select name="Ref_Order_Line_ID" id="out-order-line">${demandOpts}</select>
          <input type="hidden" name="Ref_Order_ID" id="out-order-id" value="${escapeHtml(prefill.Ref_Order_ID || '')}">
        </label>
        <div class="form-row">
          <label>
            <span>发货物料</span>
            <select name="Item_ID" id="out-item-id" required>${itemOptions}</select>
          </label>
          <label>
            <span>发出数量</span>
            <input type="number" name="Qty" id="out-qty" min="1" step="1" value="${escapeHtml(prefill.Qty || 1)}" required>
          </label>
        </div>
        <div class="form-row">
          <label>
            <span>批次 / 微变体标签</span>
            <input name="Lot_Spec_Tag" id="out-spec-tag" value="${escapeHtml(prefill.Lot_Spec_Tag || '')}" placeholder="如 182°鱼眼 / 0x6c">
          </label>
          <label>
            <span>出库库位 / 保管人</span>
            <input name="Location_Holder" value="主仓库" list="loc-datalist" required>
          </label>
        </div>
        <div class="form-row">
          <label>
            <span>收件公司</span>
            <select name="Partner_ID" id="out-partner-id">${partnerOptions}</select>
          </label>
          <label>
            <span>发货日期</span>
            <input type="date" name="Txn_Date" value="${todayStr()}" required>
          </label>
        </div>
        <div class="form-row">
          <label>
            <span>物流方式</span>
            <select name="Carrier">
              <option value="顺丰">顺丰</option>
              <option value="闪送">闪送</option>
              <option value="自提/面交">自提/面交</option>
              <option value="京东/其他">京东/其他</option>
            </select>
          </label>
          <label>
            <span>快递单号</span>
            <input name="Tracking_No" placeholder="SF1574...">
          </label>
        </div>
        <label>
          <span>收件地址快照</span>
          <input name="Shipping_Address_Snapshot" id="out-addr" value="${escapeHtml(prefill.Shipping_Address_Snapshot || '')}" placeholder="自动带出或手动填写收件地址">
        </label>
        <label class="checkbox-row">
          <input type="checkbox" name="Auto_Zero_In" value="1">
          <span><strong>无源直发防呆</strong>：系统自动先补录一笔 102 零成本入库再出库，避免产生负库存</span>
        </label>
        <label>
          <span>备注</span>
          <textarea name="Notes" placeholder="寄送说明、签收要求等"></textarea>
        </label>
        <div class="form-actions">
          <button type="submit" class="btn primary">确认发货出库</button>
        </div>
      </form>
      <datalist id="loc-datalist"><option value="主仓库"><option value="实验室"><option value="王奇致"><option value="夏工"><option value="胡舟文"></datalist>
    `;
  }

  if (tab === 'assembly') {
    const fgItems = (data.Item_Master || []).filter(i => i.Item_Type === 'FG' || i.Item_Type === 'SEMI');
    const parentOpts = (fgItems.length ? fgItems : (data.Item_Master || [])).map(i =>
      `<option value="${escapeHtml(i.Item_ID)}">${escapeHtml(i.Item_Name)} (${escapeHtml(i.Part_Number || i.Item_ID)})</option>`
    ).join('');

    return `
      <form id="drawer-form" data-action="recordAssembly" class="form-stack">
        <p class="muted">提交后将自动生成同一组装批次号（Assembly_Batch_ID），成对写入 301 耗料与 302 成品入库流水。</p>
        <div class="form-row">
          <label>
            <span>目标成品 / 模组</span>
            <select name="Parent_Item_ID" id="assy-parent-id" required>${parentOpts}</select>
          </label>
          <label>
            <span>完工数量</span>
            <input type="number" name="Produce_Qty" id="assy-qty" min="1" step="1" value="1" required>
          </label>
        </div>
        <div class="form-row">
          <label>
            <span>成品微变体标签</span>
            <input name="Lot_Spec_Tag" placeholder="如 0x6c / IMU-56685">
          </label>
          <label>
            <span>操作日期</span>
            <input type="date" name="Txn_Date" value="${todayStr()}" required>
          </label>
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <strong style="font-size:13px;">消耗散料清单（自动按 BOM 带出，可现场微调）</strong>
            <button type="button" id="btn-add-bom-row" class="btn secondary sm">＋ 加一行散料</button>
          </div>
          <div id="assy-components-list"></div>
        </div>
        <label>
          <span>备注</span>
          <textarea name="Notes" placeholder="组装人员、版本差异说明"></textarea>
        </label>
        <div class="form-actions">
          <button type="submit" class="btn primary">确认组装入库</button>
        </div>
      </form>
    `;
  }

  // transfer / adjust
  return `
    <form id="drawer-form" data-action="recordTransferOrAdjust" class="form-stack">
      <div class="form-row">
        <label>
          <span>操作类型</span>
          <select name="Movement_Type" id="tr-type">
            <option value="202_INTERNAL_MOVE">202 内部领用 / 库位调拨</option>
            <option value="401_ADJUST">401 盘点盈亏修正</option>
          </select>
        </label>
        <label>
          <span>日期</span>
          <input type="date" name="Txn_Date" value="${todayStr()}" required>
        </label>
      </div>
      <label>
        <span>物料</span>
        <select name="Item_ID" required>${itemOptions}</select>
      </label>
      <div class="form-row">
        <label>
          <span>批次 / 微变体标签</span>
          <input name="Lot_Spec_Tag" placeholder="如 0x6c">
        </label>
        <label>
          <span>数量（盘点可填负数）</span>
          <input type="number" name="Qty" step="1" value="1" required>
        </label>
      </div>
      <div class="form-row" id="tr-move-fields">
        <label>
          <span>转出位置 / 保管人</span>
          <input name="From_Location" value="主仓库" list="loc-datalist">
        </label>
        <label>
          <span>接收位置 / 保管人</span>
          <input name="To_Location" value="实验室" list="loc-datalist">
        </label>
      </div>
      <label id="tr-adj-field" hidden>
        <span>盘点库位 / 保管人</span>
        <input name="Location_Holder" value="主仓库" list="loc-datalist">
      </label>
      <label>
        <span>原因 / 备注</span>
        <textarea name="Notes" placeholder="如：夏工拿走一片调试 / 月底盘点对齐"></textarea>
      </label>
      <div class="form-actions">
        <button type="submit" class="btn primary">提交记录</button>
      </div>
    </form>
    <datalist id="loc-datalist"><option value="主仓库"><option value="实验室"><option value="王奇致"><option value="夏工"><option value="胡舟文"></datalist>
  `;
}

export function renderBomComponentRow(data, comp = {}) {
  const opts = (data.Item_Master || []).map(i =>
    `<option value="${escapeHtml(i.Item_ID)}" ${comp.Item_ID === i.Item_ID ? 'selected' : ''}>${escapeHtml(i.Item_Name)}</option>`
  ).join('');
  return `
    <div class="bom-item-row">
      <select class="comp-item">${opts}</select>
      <input class="comp-tag" placeholder="版本标签" value="${escapeHtml(comp.Lot_Spec_Tag || '')}">
      <input class="comp-qty" type="number" min="1" step="1" value="${escapeHtml(comp.Qty || 1)}">
      <button type="button" class="icon-btn btn-del-bom-row" title="移除">✕</button>
    </div>
  `;
}
