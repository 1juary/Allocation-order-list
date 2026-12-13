import {
  buildProvenance,
  computeInventoryModel,
  escapeHtml,
  ITEM_TYPE_META,
  MOVEMENT_META,
  ORDER_CATEGORY_META,
  parseNum
} from '../model.js';

export function renderInspectorContent(data, kind, id) {
  const prov = buildProvenance(data, kind, id);
  if (!prov) {
    return { kicker: 'INSPECTOR', title: '未找到记录', html: `<p class="muted">目标记录不存在或已被归档 (${escapeHtml(kind)}: ${escapeHtml(id)})。</p>` };
  }

  const { idx } = prov;

  if (kind === 'item') {
    const { item, itemLedger, bomChildren, usedInParents } = prov;
    const inv = computeInventoryModel(data, 'ALL').byItemMap.get(item.Item_ID);
    const tm = ITEM_TYPE_META[item.Item_Type] || { label: item.Item_Type, tone: 'carbon' };

    return {
      kicker: `ITEM PROVENANCE · ${item.Item_ID}`,
      title: item.Item_Name,
      html: `
        <div class="insp-section">
          <div style="display:flex;gap:0.4rem;flex-wrap:wrap;align-items:center;">
            <span class="tag" data-tone="${tm.tone}">${escapeHtml(tm.label)}</span>
            <span class="mono tag">${escapeHtml(item.Part_Number || '无正式料号')}</span>
            <span class="mono muted">项目: ${escapeHtml(item.Project_Code || 'Common')}</span>
          </div>
          <dl class="kv-grid" style="margin-top:0.35rem;">
            <dt>当前总库存</dt>
            <dd class="mono"><strong>${inv ? inv.totalQty : 0} ${escapeHtml(item.Unit || 'pcs')}</strong> (安全阈值 ${escapeHtml(item.Safety_Stock ?? 0)})</dd>
            <dt>别名搜索词</dt>
            <dd>${escapeHtml(item.Alias_Names || '—')}</dd>
            <dt>备注说明</dt>
            <dd>${escapeHtml(item.Notes || '—')}</dd>
          </dl>
          <div style="display:flex;gap:0.45rem;flex-wrap:wrap;margin-top:0.35rem;">
            <button type="button" class="sage sm" data-quick-in-item="${escapeHtml(item.Item_ID)}">＋ 收此料入库</button>
            <button type="button" class="cobalt sm" data-quick-out-item="${escapeHtml(item.Item_ID)}">↗ 发此料出库</button>
            ${(item.Item_Type === 'FG' || bomChildren.length) ? `<button type="button" class="primary sm" data-quick-assy-item="${escapeHtml(item.Item_ID)}">⚙ 组装此成品</button>` : ''}
          </div>
        </div>

        <div class="insp-section">
          <span class="micro-label muted">LOT &amp; LOCATION BREAKDOWN</span>
          <div class="lot-breakdown">
            ${inv?.lots?.length ? inv.lots.map(l =>
              `<span class="lot-chip">${escapeHtml(l.tag)} · 📍${escapeHtml(l.loc)}: <strong>${l.qty}</strong></span>`
            ).join('') : `<span class="muted">当前各库位均无结余</span>`}
          </div>
        </div>

        ${(bomChildren.length || usedInParents.length) ? `
          <div class="insp-section">
            <span class="micro-label muted">BOM STRUCTURE</span>
            <ul class="trace-list">
              ${bomChildren.map(b => {
                const child = idx.itemsById[b.Child_Item_ID];
                return `<li class="trace-node" data-dir="assy">
                  <span>子件: <strong>${escapeHtml(child?.Item_Name || b.Child_Item_ID)}</strong> <span class="muted">×${escapeHtml(b.Qty_Per_Unit)}</span></span>
                  <button type="button" class="sm" data-inspect-kind="item" data-inspect-id="${escapeHtml(b.Child_Item_ID)}">查看</button>
                </li>`;
              }).join('')}
              ${usedInParents.map(b => {
                const parent = idx.itemsById[b.Parent_Item_ID];
                return `<li class="trace-node">
                  <span>用于组装父项: <strong>${escapeHtml(parent?.Item_Name || b.Parent_Item_ID)}</strong></span>
                  <button type="button" class="sm" data-inspect-kind="item" data-inspect-id="${escapeHtml(b.Parent_Item_ID)}">查看</button>
                </li>`;
              }).join('')}
            </ul>
          </div>
        ` : ''}

        <div class="insp-section">
          <span class="micro-label muted">LEDGER HISTORY (${itemLedger.length})</span>
          <ul class="trace-list">
            ${itemLedger.length ? itemLedger.map(r => {
              const mv = MOVEMENT_META[r.Movement_Type] || { short: r.Movement_Type };
              const d = parseNum(r.Qty_Delta);
              return `
                <li class="trace-node" data-dir="${d >= 0 ? 'in' : 'out'}">
                  <div>
                    <div class="mono"><strong>${escapeHtml(r.Txn_Date)}</strong> · ${escapeHtml(mv.short)} · <span class="lot-chip">${escapeHtml(r.Lot_Spec_Tag || '标准版')}</span></div>
                    <div class="muted" style="font-size:11.5px;">📍${escapeHtml(r.Location_Holder || '主仓库')} · ${escapeHtml(r.Notes || r.Source_Channel || '')}</div>
                  </div>
                  <div style="text-align:right;">
                    <strong class="mono" style="color:${d >= 0 ? 'var(--sage)' : 'var(--terracotta)'}">${d > 0 ? '+' + d : d}</strong>
                    ${r.Assembly_Batch_ID ? `<div><button type="button" class="ghost-btn sm mono" data-inspect-kind="assembly" data-inspect-id="${escapeHtml(r.Assembly_Batch_ID)}">${escapeHtml(r.Assembly_Batch_ID)}</button></div>` : ''}
                    ${r.Shipment_ID ? `<div><button type="button" class="ghost-btn sm mono" data-inspect-kind="shipment" data-inspect-id="${escapeHtml(r.Shipment_ID)}">${escapeHtml(r.Shipment_ID)}</button></div>` : ''}
                  </div>
                </li>
              `;
            }).join('') : `<li class="muted">暂无流水记录</li>`}
          </ul>
        </div>
      `
    };
  }

  if (kind === 'order') {
    const { order, lines, orderLedger, shipments } = prov;
    const cm = ORDER_CATEGORY_META[order.Order_Category] || { label: order.Order_Category, tone: 'carbon', dir: 'OUTBOUND' };
    const ptn = idx.partnersById[order.Partner_ID];
    const cnt = idx.contactsById[order.Contact_ID];
    const isInbound = cm.dir === 'INBOUND';

    return {
      kicker: `ORDER TRACE · ${order.Order_ID}`,
      title: `${cm.label} · ${ptn?.Partner_Name || order.Project_ID || order.Order_ID}`,
      html: `
        <div class="insp-section">
          <div style="display:flex;gap:0.35rem;flex-wrap:wrap;">
            <span class="tag" data-tone="${cm.tone}">${escapeHtml(cm.label)}</span>
            <span class="tag">${escapeHtml(order.Status || 'Open')}</span>
            ${order.Project_ID ? `<span class="mono tag">${escapeHtml(order.Project_ID)}</span>` : ''}
          </div>
          <dl class="kv-grid" style="margin-top:0.4rem;">
            <dt>往来对象</dt><dd>${escapeHtml(ptn?.Partner_Name || '—')} ${cnt ? `(${escapeHtml(cnt.Contact_Name)} ${escapeHtml(cnt.Phone || '')})` : ''}</dd>
            <dt>我司 DRI</dt><dd>${escapeHtml(order.Our_DRI || '—')} ${order.Stage ? `· 阶段 ${escapeHtml(order.Stage)}` : ''}</dd>
            <dt>外部单号</dt><dd class="mono">${escapeHtml(order.External_Order_No || '—')}</dd>
            <dt>背景与用途</dt><dd>${escapeHtml(order.Purpose_Background || '—')}</dd>
            <dt>商务与回款</dt><dd class="mono">¥${parseNum(order.Payment_Amount).toLocaleString('zh-CN')} · ${escapeHtml(order.Invoice_Status || 'Not_Required')}</dd>
          </dl>
        </div>

        <div class="insp-section">
          <span class="micro-label muted">ORDER LINES (${lines.length})</span>
          <ul class="trace-list">
            ${lines.map(l => {
              const it = idx.itemsById[l.Item_ID];
              const done = l.Line_Status === 'Done';
              return `
                <li class="trace-node" data-dir="${done ? 'in' : 'assy'}">
                  <div>
                    <div><strong>${escapeHtml(it?.Item_Name || l.Item_ID)}</strong> ${l.Spec_Variant ? `<span class="lot-chip">${escapeHtml(l.Spec_Variant)}</span>` : ''}</div>
                    <div class="mono muted" style="font-size:11.5px;">已执行 ${parseNum(l.Fulfilled_Qty)} / 需求 ${parseNum(l.Requested_Qty)} · 计划 ${escapeHtml(l.Planned_Date || '—')}</div>
                  </div>
                  ${!done ? (isInbound
                    ? `<button type="button" class="sage sm" data-exec-in="${escapeHtml(l.Order_Line_ID)}">登记到货</button>`
                    : `<button type="button" class="cobalt sm" data-exec-out="${escapeHtml(l.Order_Line_ID)}">继续发货</button>`
                  ) : `<span class="tag" data-tone="sage">已完结</span>`}
                </li>
              `;
            }).join('')}
          </ul>
        </div>

        <div class="insp-section">
          <span class="micro-label muted">BATCH FULFILLMENT &amp; PARCELS (${orderLedger.length})</span>
          <ul class="trace-list">
            ${orderLedger.length ? orderLedger.map(r => {
              const it = idx.itemsById[r.Item_ID];
              const shp = r.Shipment_ID ? idx.shipmentsById[r.Shipment_ID] : null;
              const d = parseNum(r.Qty_Delta);
              return `
                <li class="trace-node" data-dir="${d >= 0 ? 'in' : 'out'}">
                  <div>
                    <div class="mono"><strong>${escapeHtml(r.Txn_Date)}</strong> · ${escapeHtml(it?.Item_Name || r.Item_ID)} (${d > 0 ? '+' + d : d})</div>
                    <div class="mono muted" style="font-size:11.5px;">${shp ? `${escapeHtml(shp.Carrier)}: ${escapeHtml(shp.Tracking_No || shp.Shipment_ID)}` : escapeHtml(r.Notes || '')}</div>
                  </div>
                  ${r.Shipment_ID ? `<button type="button" class="sm mono" data-inspect-kind="shipment" data-inspect-id="${escapeHtml(r.Shipment_ID)}">查看包裹</button>` : ''}
                </li>
              `;
            }).join('') : `<li class="muted">尚无关联出入库流水（点击上方明细按钮发起首次执行）</li>`}
          </ul>
        </div>
      `
    };
  }

  if (kind === 'shipment') {
    const { shipment, packingRows } = prov;
    const ptn = idx.partnersById[shipment.Partner_ID];
    return {
      kicker: `PARCEL PACKING SLIP · ${shipment.Shipment_ID}`,
      title: `${shipment.Carrier || '物流'} · ${shipment.Tracking_No || shipment.Shipment_ID}`,
      html: `
        <div class="insp-section">
          <dl class="kv-grid">
            <dt>收发方向</dt><dd><span class="tag" data-tone="${shipment.Direction === 'INBOUND' ? 'sage' : 'cobalt'}">${escapeHtml(shipment.Direction)}</span> · ${escapeHtml(shipment.Logistics_Status || '')}</dd>
            <dt>寄件/签收日</dt><dd class="mono">${escapeHtml(shipment.Ship_Date || '—')}</dd>
            <dt>关联伙伴</dt><dd>${escapeHtml(ptn?.Partner_Name || shipment.Partner_ID || '—')}</dd>
            <dt>地址快照</dt><dd>${escapeHtml(shipment.Shipping_Address_Snapshot || '—')}</dd>
            <dt>包裹备注</dt><dd>${escapeHtml(shipment.Notes || '—')}</dd>
          </dl>
        </div>
        <div class="insp-section">
          <span class="micro-label muted">一票多料装箱明细 (${packingRows.length} 项流水)</span>
          <ul class="trace-list">
            ${packingRows.map(r => {
              const it = idx.itemsById[r.Item_ID];
              const d = parseNum(r.Qty_Delta);
              return `
                <li class="trace-node" data-dir="${d >= 0 ? 'in' : 'out'}">
                  <div>
                    <button type="button" class="ghost-btn sm" style="padding:0;font-weight:700;color:var(--ink-primary);" data-inspect-kind="item" data-inspect-id="${escapeHtml(r.Item_ID)}">${escapeHtml(it?.Item_Name || r.Item_ID)}</button>
                    <div class="mono muted" style="font-size:11.5px;">批次: ${escapeHtml(r.Lot_Spec_Tag || '标准版')} · 库位: ${escapeHtml(r.Location_Holder || '主仓库')}</div>
                  </div>
                  <strong class="mono">${d > 0 ? '+' + d : d} ${escapeHtml(it?.Unit || 'pcs')}</strong>
                </li>
              `;
            }).join('')}
          </ul>
        </div>
      `
    };
  }

  if (kind === 'assembly') {
    const { batchId, txnDate, consumed, produced } = prov;
    return {
      kicker: `ASSEMBLY GENEALOGY · ${txnDate}`,
      title: `组装批次 ${batchId}`,
      html: `
        <div class="insp-section">
          <span class="micro-label muted">302 完工产出成品 (${produced.length})</span>
          <ul class="trace-list">
            ${produced.map(r => {
              const it = idx.itemsById[r.Item_ID];
              return `
                <li class="trace-node" data-dir="in">
                  <div>
                    <strong>${escapeHtml(it?.Item_Name || r.Item_ID)}</strong>
                    <div class="mono muted" style="font-size:11.5px;">标签: ${escapeHtml(r.Lot_Spec_Tag || '标准版')} · 入库: ${escapeHtml(r.Location_Holder || '主仓库')}</div>
                  </div>
                  <strong class="mono" style="color:var(--sage)">+${parseNum(r.Qty_Delta)} ${escapeHtml(it?.Unit || '套')}</strong>
                </li>
              `;
            }).join('')}
          </ul>
        </div>
        <div class="insp-section">
          <span class="micro-label muted">301 对应消耗子料 (${consumed.length})</span>
          <ul class="trace-list">
            ${consumed.map(r => {
              const it = idx.itemsById[r.Item_ID];
              return `
                <li class="trace-node" data-dir="assy">
                  <div>
                    <button type="button" class="ghost-btn sm" style="padding:0;font-weight:700;color:var(--ink-primary);" data-inspect-kind="item" data-inspect-id="${escapeHtml(r.Item_ID)}">${escapeHtml(it?.Item_Name || r.Item_ID)}</button>
                    <div class="mono muted" style="font-size:11.5px;">消耗批次: ${escapeHtml(r.Lot_Spec_Tag || '标准版')}</div>
                  </div>
                  <strong class="mono" style="color:var(--terracotta)">${parseNum(r.Qty_Delta)} ${escapeHtml(it?.Unit || 'pcs')}</strong>
                </li>
              `;
            }).join('')}
          </ul>
        </div>
      `
    };
  }

  // partner
  const { partner, contacts, orders, shipments } = prov;
  return {
    kicker: `PARTNER DOSSIER · ${partner.Partner_ID}`,
    title: partner.Partner_Name,
    html: `
      <div class="insp-section">
        <dl class="kv-grid">
          <dt>角色与分类</dt><dd><span class="tag">${escapeHtml(partner.Partner_Type)}</span> · ${escapeHtml(partner.Category || '—')}</dd>
          <dt>我司对接人</dt><dd>${escapeHtml(partner.Our_Account_DRI || '—')}</dd>
          <dt>备注</dt><dd>${escapeHtml(partner.Notes || '—')}</dd>
        </dl>
      </div>
      <div class="insp-section">
        <span class="micro-label muted">CONTACTS (${contacts.length})</span>
        <ul class="trace-list">
          ${contacts.map(c => `
            <li class="trace-node">
              <div>
                <strong>${escapeHtml(c.Contact_Name)}</strong> <span class="muted">${escapeHtml(c.Role_Title || '')} · ${escapeHtml(c.Phone || '')}</span>
                <div class="muted" style="font-size:11.5px;">${escapeHtml(c.Shipping_Address || '')}</div>
              </div>
              <button type="button" class="sm" data-copy-text="${escapeHtml(`${c.Contact_Name} ${c.Phone || ''} ${c.Shipping_Address || ''}`)}">复制</button>
            </li>
          `).join('') || `<li class="muted">暂无联系人</li>`}
        </ul>
      </div>
      <div class="insp-section">
        <span class="micro-label muted">RELATED ORDERS (${orders.length}) &amp; PARCELS (${shipments.length})</span>
        <ul class="trace-list">
          ${orders.map(o => `
            <li class="trace-node">
              <div>
                <strong class="mono">${escapeHtml(o.Order_ID)}</strong> · <span class="muted">${escapeHtml(o.Order_Category)}</span>
                <div class="muted" style="font-size:11.5px;">${escapeHtml(o.Purpose_Background || '')}</div>
              </div>
              <button type="button" class="sm" data-inspect-kind="order" data-inspect-id="${escapeHtml(o.Order_ID)}">单据</button>
            </li>
          `).join('')}
          ${shipments.map(s => `
            <li class="trace-node" data-dir="${s.Direction === 'INBOUND' ? 'in' : 'out'}">
              <div class="mono"><strong>${escapeHtml(s.Ship_Date)}</strong> · ${escapeHtml(s.Tracking_No || s.Shipment_ID)}</div>
              <button type="button" class="sm" data-inspect-kind="shipment" data-inspect-id="${escapeHtml(s.Shipment_ID)}">包裹</button>
            </li>
          `).join('')}
        </ul>
      </div>
    `
  };
}
