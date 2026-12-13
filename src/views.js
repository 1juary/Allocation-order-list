import {
  buildIndex,
  computeKpis,
  escapeHtml,
  ITEM_TYPE_LABELS,
  MOVEMENT_LABELS,
  ORDER_CATEGORY_LABELS
} from './model.js';

export function renderDashboard(data, filters) {
  const { lowStockCount, openDemandCount, openPoCount, pendingPaymentAmount, stockSummary, itemTotals } = computeKpis(data);
  const locFilter = filters.location || 'ALL';
  const q = (filters.stockQuery || '').trim().toLowerCase();

  const locations = Array.from(new Set(stockSummary.map(s => s.Location_Holder))).filter(Boolean);
  const filteredStock = stockSummary.filter(s => {
    if (s.Qty === 0) return false;
    if (locFilter !== 'ALL') {
      if (locFilter === 'PERSONAL') {
        if (s.Location_Holder === '主仓库' || s.Location_Holder === '实验室') return false;
      } else if (s.Location_Holder !== locFilter) {
        return false;
      }
    }
    if (q) {
      const hay = `${s.item.Item_Name} ${s.item.Part_Number} ${s.item.Alias_Names || ''} ${s.Lot_Spec_Tag} ${s.Location_Holder}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return `
    <section class="kpi-grid">
      <div class="kpi-card">
        <span class="kpi-label">重点物料安全库存预警</span>
        <strong class="kpi-value" style="color:${lowStockCount > 0 ? 'var(--danger)' : 'var(--success)'}">${lowStockCount}</strong>
        <span class="kpi-sub">总余量 ≤ 安全库存的重点物料</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">待发货需求 / 订单</span>
        <strong class="kpi-value" style="color:var(--primary)">${openDemandCount}</strong>
        <span class="kpi-sub">未完结的研发送样与正式客户订单</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">在途采购 / 待收货</span>
        <strong class="kpi-value" style="color:var(--warning)">${openPoCount}</strong>
        <span class="kpi-sub">尚未全部入库的供应商采购单</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">正式订单待回款金额</span>
        <strong class="kpi-value">¥${pendingPaymentAmount.toLocaleString('zh-CN')}</strong>
        <span class="kpi-sub">已立项但尚未登记实际到款</span>
      </div>
    </section>

    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>重点物料实时库存看板</h2>
          <p class="muted">由 Inventory_Ledger 实时聚合，替代手工快照表（支持按库位/保管人筛选）</p>
        </div>
        <div class="filter-bar">
          <input id="dash-stock-q" type="search" placeholder="搜索料号 / 别名 / 0x6c..." value="${escapeHtml(filters.stockQuery || '')}">
          <select id="dash-loc-filter">
            <option value="ALL" ${locFilter === 'ALL' ? 'selected' : ''}>全部位置</option>
            <option value="主仓库" ${locFilter === '主仓库' ? 'selected' : ''}>主仓库</option>
            <option value="实验室" ${locFilter === '实验室' ? 'selected' : ''}>实验室</option>
            <option value="PERSONAL" ${locFilter === 'PERSONAL' ? 'selected' : ''}>个人保管</option>
            ${locations.filter(l => l !== '主仓库' && l !== '实验室').map(l =>
              `<option value="${escapeHtml(l)}" ${locFilter === l ? 'selected' : ''}>${escapeHtml(l)}</option>`
            ).join('')}
          </select>
        </div>
      </div>
      <div class="panel-body">
        ${filteredStock.length ? `
          <div class="stock-grid">
            ${filteredStock.map(s => {
              const total = itemTotals.get(s.Item_ID) || 0;
              const isLow = s.item.Is_Key_Focus && total <= Number(s.item.Safety_Stock || 0);
              return `
                <article class="stock-card ${isLow ? 'low' : ''}">
                  <div class="stock-card-top">
                    <div>
                      <strong>${escapeHtml(s.item.Item_Name)}</strong>
                      <div class="mono muted">${escapeHtml(s.item.Part_Number || s.Item_ID)}</div>
                    </div>
                    <div class="stock-qty" style="color:${s.Qty < 0 ? 'var(--danger)' : 'var(--text)'}">
                      ${s.Qty} <span class="muted" style="font-size:12px;">${escapeHtml(s.item.Unit || 'pcs')}</span>
                    </div>
                  </div>
                  <div class="stock-meta">
                    <span class="badge blue">${escapeHtml(s.Lot_Spec_Tag)}</span>
                    <span class="badge ${s.Location_Holder === '主仓库' ? 'gray' : 'amber'}">📍 ${escapeHtml(s.Location_Holder)}</span>
                    ${s.item.Is_Key_Focus ? '<span class="badge purple">重点关注</span>' : ''}
                    ${isLow ? '<span class="badge red">低于安全库存</span>' : ''}
                  </div>
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;">
                    <span class="muted" style="font-size:12px;">最近变动: ${escapeHtml(s.Last_Txn_Date || '-')}</span>
                    <button class="btn secondary sm" data-quick-out-item="${escapeHtml(s.Item_ID)}" data-quick-out-tag="${escapeHtml(s.Lot_Spec_Tag)}">发此料</button>
                  </div>
                </article>
              `;
            }).join('')}
          </div>
        ` : '<p class="muted">当前筛选条件下暂无在库物料。</p>'}
      </div>
    </section>
  `;
}

export function renderOrders(data, filters) {
  const tab = filters.orderTab || 'ALL';
  const { itemsById, partnersById, contactsById } = buildIndex(data);
  const linesByOrder = {};
  for (const l of (data.Order_Line || [])) {
    (linesByOrder[l.Order_ID] ||= []).push(l);
  }

  const orders = (data.Order_Master || []).filter(o => tab === 'ALL' || o.Order_Category === tab);

  return `
    <section class="panel">
      <div class="tabs" id="order-tabs">
        <button data-order-tab="ALL" class="${tab === 'ALL' ? 'active' : ''}">全部单据 (${(data.Order_Master || []).length})</button>
        <button data-order-tab="RD_SAMPLE" class="${tab === 'RD_SAMPLE' ? 'active' : ''}">研发寄送需求</button>
        <button data-order-tab="SO_FORMAL" class="${tab === 'SO_FORMAL' ? 'active' : ''}">正式客户订单</button>
        <button data-order-tab="PO_SUPPLIER" class="${tab === 'PO_SUPPLIER' ? 'active' : ''}">供应商采购单</button>
        <button data-order-tab="INTERNAL" class="${tab === 'INTERNAL' ? 'active' : ''}">内部领用</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>单据号 / 类型</th>
              <th>项目 / 客户或供应商</th>
              <th>物料明细与交付进度</th>
              <th>背景说明 / 外部单号</th>
              <th>商务 / 开票与回款</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            ${orders.length ? orders.map(o => {
              const cat = ORDER_CATEGORY_LABELS[o.Order_Category] || { label: o.Order_Category, color: 'gray' };
              const ptn = partnersById[o.Partner_ID];
              const cnt = contactsById[o.Contact_ID];
              const lines = linesByOrder[o.Order_ID] || [];
              const isPo = o.Order_Category === 'PO_SUPPLIER';
              return `
                <tr>
                  <td>
                    <div class="mono"><strong>${escapeHtml(o.Order_ID)}</strong></div>
                    <div style="margin-top:4px;display:flex;gap:4px;flex-wrap:wrap;">
                      <span class="badge ${cat.color}">${cat.label}</span>
                      <span class="badge ${o.Status === 'Done' ? 'green' : o.Status === 'Partial' ? 'amber' : 'gray'}">${escapeHtml(o.Status || 'Open')}</span>
                    </div>
                  </td>
                  <td>
                    <div><strong>${escapeHtml(ptn?.Partner_Name || o.Partner_ID || '-')}</strong></div>
                    <div class="muted">${escapeHtml(o.Project_ID || '-')} · ${escapeHtml(o.Stage || '')}</div>
                    ${cnt ? `<div class="muted">收件: ${escapeHtml(cnt.Contact_Name)} (${escapeHtml(cnt.Phone || '')})</div>` : ''}
                  </td>
                  <td style="min-width:230px;">
                    ${lines.map(l => {
                      const it = itemsById[l.Item_ID];
                      const req = Number(l.Requested_Qty || 0);
                      const ful = Number(l.Fulfilled_Qty || 0);
                      const pct = req > 0 ? Math.min(100, Math.round((ful / req) * 100)) : 0;
                      return `
                        <div style="margin-bottom:8px;">
                          <div style="display:flex;justify-content:space-between;gap:8px;">
                            <span><strong>${escapeHtml(it?.Item_Name || l.Item_ID)}</strong> <span class="muted">${escapeHtml(l.Spec_Variant || '')}</span></span>
                            <span class="mono">${ful}/${req}</span>
                          </div>
                          <div class="progress-track"><div class="progress-fill ${pct >= 100 ? 'done' : ''}" style="width:${pct}%"></div></div>
                        </div>
                      `;
                    }).join('') || '<span class="muted">无明细行</span>'}
                  </td>
                  <td style="max-width:240px;">
                    <div>${escapeHtml(o.Purpose_Background || '-')}</div>
                    ${o.External_Order_No ? `<div class="mono muted" style="margin-top:4px;">单号: ${escapeHtml(o.External_Order_No)}</div>` : ''}
                  </td>
                  <td>
                    ${Number(o.Payment_Amount || 0) > 0 ? `<div><strong>¥${Number(o.Payment_Amount).toLocaleString('zh-CN')}</strong></div>` : ''}
                    <div class="muted">${escapeHtml(o.Invoice_Status || '无需开票')} ${o.Invoice_No ? `(${escapeHtml(o.Invoice_No)})` : ''}</div>
                    ${o.Actual_Payment_Date ? `<span class="badge green">已回款 ${escapeHtml(o.Actual_Payment_Date)}</span>` : (o.Expected_Payment_Date ? `<div class="muted">预计回款: ${escapeHtml(o.Expected_Payment_Date)}</div>` : '')}
                  </td>
                  <td>
                    ${lines.filter(l => l.Line_Status !== 'Done').slice(0, 1).map(l => isPo
                      ? `<button class="btn success sm" data-exec-in="${escapeHtml(l.Order_Line_ID)}">登记收货</button>`
                      : `<button class="btn primary sm" data-exec-out="${escapeHtml(l.Order_Line_ID)}">发起发货</button>`
                    ).join('') || '<span class="badge green">已完结</span>'}
                  </td>
                </tr>
              `;
            }).join('') : `<tr><td colspan="6" class="muted">暂无该类型单据</td></tr>`}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

export function renderPartners(data) {
  const contactsByPartner = {};
  for (const c of (data.Contact_Master || [])) {
    (contactsByPartner[c.Partner_ID] ||= []).push(c);
  }
  const ordersByPartner = {};
  for (const o of (data.Order_Master || [])) {
    (ordersByPartner[o.Partner_ID] ||= []).push(o);
  }
  const shipmentsByPartner = {};
  for (const s of (data.Shipment_Header || [])) {
    (shipmentsByPartner[s.Partner_ID] ||= []).push(s);
  }

  return `
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <p class="muted">统一管理客户、供应商与双向伙伴（如大禾、爱芯），沉淀高频收件地址与往来历史。</p>
      <div style="display:flex;gap:8px;">
        <button id="btn-add-contact" class="btn secondary">＋ 添加联系人</button>
        <button id="btn-add-partner" class="btn primary">＋ 新建伙伴</button>
      </div>
    </div>
    <section class="crm-grid">
      ${(data.Partner_Master || []).map(p => {
        const contacts = contactsByPartner[p.Partner_ID] || [];
        const orders = ordersByPartner[p.Partner_ID] || [];
        const shipments = shipmentsByPartner[p.Partner_ID] || [];
        const typeColor = p.Partner_Type === 'Both' ? 'purple' : p.Partner_Type === 'Customer' ? 'blue' : 'amber';
        return `
          <article class="crm-card">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
              <div>
                <h3>${escapeHtml(p.Partner_Name)}</h3>
                <div class="muted">${escapeHtml(p.Category || '')} · 我司对接: ${escapeHtml(p.Our_Account_DRI || '-')}</div>
              </div>
              <span class="badge ${typeColor}">${escapeHtml(p.Partner_Type)}</span>
            </div>
            ${p.Notes ? `<p class="muted">${escapeHtml(p.Notes)}</p>` : ''}
            <div class="crm-contacts">
              <strong style="font-size:12px;">常用联系人与地址簿 (${contacts.length})</strong>
              ${contacts.length ? contacts.map(c => `
                <div style="font-size:12.5px;border-top:1px solid var(--border);padding-top:6px;">
                  <div><strong>${escapeHtml(c.Contact_Name)}</strong> <span class="muted">${escapeHtml(c.Role_Title || '')} · ${escapeHtml(c.Phone || '')}</span></div>
                  <div class="muted">${escapeHtml(c.Shipping_Address || '未填地址')}</div>
                </div>
              `).join('') : '<span class="muted">暂无联系人</span>'}
            </div>
            <div style="display:flex;justify-content:space-between;font-size:12.5px;color:var(--text-muted);border-top:1px solid var(--border);padding-top:8px;">
              <span>关联单据: <strong>${orders.length}</strong> 笔</span>
              <span>物流记录: <strong>${shipments.length}</strong> 票</span>
            </div>
          </article>
        `;
      }).join('')}
    </section>
  `;
}

export function renderLedger(data, filters) {
  const q = (filters.ledgerQuery || '').trim().toLowerCase();
  const { itemsById, shipmentsById } = buildIndex(data);
  const rows = [...(data.Inventory_Ledger || [])].reverse().filter(r => {
    if (!q) return true;
    const it = itemsById[r.Item_ID];
    const shp = shipmentsById[r.Shipment_ID];
    const hay = `${r.Ledger_ID} ${r.Txn_Date} ${r.Movement_Type} ${it?.Item_Name || ''} ${it?.Part_Number || ''} ${r.Lot_Spec_Tag} ${r.Location_Holder} ${r.Ref_Order_ID} ${shp?.Tracking_No || ''} ${r.Assembly_Batch_ID} ${r.Source_Channel} ${r.Notes}`.toLowerCase();
    return hay.includes(q);
  });

  return `
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>全链路追溯流水 (Inventory_Ledger)</h2>
          <p class="muted">按顺丰单号、料号、微变体标签（如 0x6c）或组装批次号（ASSY-...）秒查前因后果</p>
        </div>
        <div class="filter-bar">
          <input id="ledger-q" type="search" style="min-width:260px;" placeholder="搜索顺丰单号 / 料号 / ASSY批次 / 0x6c..." value="${escapeHtml(filters.ledgerQuery || '')}">
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>日期 / 凭证号</th>
              <th>移动类型</th>
              <th>物料与版本标签</th>
              <th>变动</th>
              <th>位置 / 保管人</th>
              <th>关联单据 / 顺丰 / 组装批次</th>
              <th>来源 / 备注</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(r => {
              const it = itemsById[r.Item_ID];
              const shp = shipmentsById[r.Shipment_ID];
              const mv = MOVEMENT_LABELS[r.Movement_Type] || { label: r.Movement_Type, color: 'gray' };
              const delta = Number(r.Qty_Delta || 0);
              return `
                <tr>
                  <td>
                    <div class="mono">${escapeHtml(r.Txn_Date)}</div>
                    <div class="mono muted">${escapeHtml(r.Ledger_ID)}</div>
                  </td>
                  <td><span class="badge ${mv.color}">${mv.label}</span></td>
                  <td>
                    <div><strong>${escapeHtml(it?.Item_Name || r.Item_ID)}</strong></div>
                    <div class="muted">${escapeHtml(it?.Part_Number || '')} · <span class="badge blue">${escapeHtml(r.Lot_Spec_Tag || '标准版')}</span></div>
                  </td>
                  <td class="mono" style="font-weight:700;color:${delta >= 0 ? 'var(--success)' : 'var(--danger)'}">${delta > 0 ? '+' + delta : delta}</td>
                  <td>${escapeHtml(r.Location_Holder || '-')}</td>
                  <td class="mono">
                    ${r.Ref_Order_ID ? `<div>单据: ${escapeHtml(r.Ref_Order_ID)}</div>` : ''}
                    ${shp?.Tracking_No ? `<div>${escapeHtml(shp.Carrier || '快递')}: ${escapeHtml(shp.Tracking_No)}</div>` : ''}
                    ${r.Assembly_Batch_ID ? `<div><span class="badge purple">${escapeHtml(r.Assembly_Batch_ID)}</span></div>` : ''}
                  </td>
                  <td style="max-width:220px;">
                    ${r.Source_Channel ? `<div><strong>${escapeHtml(r.Source_Channel)}</strong></div>` : ''}
                    <div class="muted">${escapeHtml(r.Notes || '-')}</div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

export function renderMaster(data) {
  const { itemsById } = buildIndex(data);
  return `
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>料号主数据 (Item_Master)</h2>
          <p class="muted">统一管理规范料号、别名搜索词、重点关注标记与安全库存阈值</p>
        </div>
        <button id="btn-add-item" class="btn primary">＋ 新增料号</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>料号 / ID</th>
              <th>物料名称与别名</th>
              <th>类型 / 单位</th>
              <th>项目</th>
              <th>重点看板 / 安全库存</th>
              <th>备注</th>
            </tr>
          </thead>
          <tbody>
            ${(data.Item_Master || []).map(i => `
              <tr>
                <td class="mono"><strong>${escapeHtml(i.Part_Number || '-')}</strong><div class="muted">${escapeHtml(i.Item_ID)}</div></td>
                <td>
                  <div><strong>${escapeHtml(i.Item_Name)}</strong></div>
                  ${i.Alias_Names ? `<div class="muted">别名: ${escapeHtml(i.Alias_Names)}</div>` : ''}
                </td>
                <td><span class="badge gray">${escapeHtml(ITEM_TYPE_LABELS[i.Item_Type] || i.Item_Type)}</span> ${escapeHtml(i.Unit || 'pcs')}</td>
                <td class="mono">${escapeHtml(i.Project_Code || '-')}</td>
                <td>${i.Is_Key_Focus ? '<span class="badge purple">重点</span>' : '<span class="muted">常规</span>'} · 阈值 ${escapeHtml(i.Safety_Stock ?? 0)}</td>
                <td class="muted">${escapeHtml(i.Notes || '-')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </section>

    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>轻量组装配方 (BOM_Recipe)</h2>
          <p class="muted">一键组装时自动带出推荐耗料清单，研发阶段可在组装抽屉中临时微调</p>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr><th>配方 ID</th><th>成品 (Parent)</th><th>消耗散料 (Child)</th><th>单套用量</th><th>备注</th></tr>
          </thead>
          <tbody>
            ${(data.BOM_Recipe || []).map(b => `
              <tr>
                <td class="mono">${escapeHtml(b.Recipe_ID)}</td>
                <td><strong>${escapeHtml(itemsById[b.Parent_Item_ID]?.Item_Name || b.Parent_Item_ID)}</strong></td>
                <td>${escapeHtml(itemsById[b.Child_Item_ID]?.Item_Name || b.Child_Item_ID)}</td>
                <td class="mono">${escapeHtml(b.Qty_Per_Unit)}</td>
                <td class="muted">${escapeHtml(b.Notes || '-')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;
}
