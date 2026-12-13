import {
  buildIndex,
  classifyOrderAlert,
  escapeHtml,
  filterOrdersByScope,
  ORDER_CATEGORY_META,
  parseNum
} from '../model.js';

const STATUS_CN = {
  Open: '待执行',
  Partial: '部分交付',
  Done: '已完结',
  Cancelled: '已取消'
};

function renderDeliveryDateAlert(alert) {
  if (!alert.earliestPlanned) return '';
  if (alert.isClosed) {
    return `<div class="mono muted" style="font-size:11px;">计划 ${escapeHtml(alert.earliestPlanned)}</div>`;
  }
  if (alert.deliveryLevel === 'today') {
    return `<div class="mono alert-text" data-level="today">今日到期 · ${escapeHtml(alert.earliestPlanned)}</div>`;
  }
  if (alert.deliveryLevel === 'overdue') {
    return `<div class="mono alert-text" data-level="overdue">逾期 · 计划 ${escapeHtml(alert.earliestPlanned)}</div>`;
  }
  if (alert.deliveryLevel === 'stale_overdue') {
    return `<div style="margin-top:0.2rem;"><span class="alert-pill mono">逾期 ${alert.overdueDays} 天 · ${escapeHtml(alert.earliestPlanned)}</span></div>`;
  }
  return `<div class="mono muted" style="font-size:11px;">计划 ${escapeHtml(alert.earliestPlanned)}</div>`;
}

export function renderOrdersView(data, state) {
  const scope = state.scope || 'ALL';
  const catFilter = state.filters.orderCategory || 'ALL';
  const q = (state.filters.orderQuery || '').trim().toLowerCase();
  const { itemsById, partnersById, contactsById, linesByOrder } = buildIndex(data);

  const scopedOrders = filterOrdersByScope(data, scope);

  const counts = { ALL: scopedOrders.length };
  for (const key of Object.keys(ORDER_CATEGORY_META)) {
    counts[key] = scopedOrders.filter(o => o.Order_Category === key).length;
  }

  const DRILLDOWN_LABELS = {
    OUTBOUND_OPEN: '驾驶舱下钻：待发货单据（正式单 + 研发寄送）',
    INBOUND_OPEN: '驾驶舱下钻：在途采购待收（供应商 PO + 自由零采）',
    RECEIVABLE_OPEN: '驾驶舱下钻：正式订单待回款'
  };

  const visibleOrders = scopedOrders.filter(o => {
    if (catFilter === 'OUTBOUND_OPEN') {
      if (!((o.Order_Category === 'SO_FORMAL' || o.Order_Category === 'RD_SAMPLE') && o.Status !== 'Done' && o.Status !== 'Cancelled')) return false;
    } else if (catFilter === 'INBOUND_OPEN') {
      if (!((o.Order_Category === 'PO_SUPPLIER' || o.Order_Category === 'PO_ADHOC') && o.Status !== 'Done' && o.Status !== 'Cancelled')) return false;
    } else if (catFilter === 'RECEIVABLE_OPEN') {
      if (!(o.Order_Category === 'SO_FORMAL' && o.Status !== 'Cancelled' && !o.Actual_Payment_Date && parseNum(o.Payment_Amount) > 0)) return false;
    } else if (catFilter !== 'ALL' && o.Order_Category !== catFilter) {
      return false;
    }
    if (q) {
      const ptn = partnersById[o.Partner_ID];
      const cnt = contactsById[o.Contact_ID];
      const lines = linesByOrder[o.Order_ID] || [];
      const lineStr = lines.map(l => `${itemsById[l.Item_ID]?.Item_Name || ''} ${l.Spec_Variant || ''}`).join(' ');
      const hay = `${o.Order_ID} ${o.External_Order_No || ''} ${o.Project_ID || ''} ${o.Our_DRI || ''} ${o.Purpose_Background || ''} ${ptn?.Partner_Name || ''} ${cnt?.Contact_Name || ''} ${lineStr}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const catPills = [
    ['ALL', `全部 (${counts.ALL})`],
    ['RD_SAMPLE', `研发寄送 (${counts.RD_SAMPLE || 0})`],
    ['SO_FORMAL', `正式订单 (${counts.SO_FORMAL || 0})`],
    ['PO_SUPPLIER', `供应商采购 (${counts.PO_SUPPLIER || 0})`],
    ['PO_ADHOC', `自由零采 (${counts.PO_ADHOC || 0})`],
    ['INTERNAL', `内部领用 (${counts.INTERNAL || 0})`]
  ].map(([k, label]) =>
    `<button type="button" data-order-cat="${k}" aria-pressed="${catFilter === k}">${label}</button>`
  ).join('');

  const drillBanner = DRILLDOWN_LABELS[catFilter] ? `
    <div class="summary-strip" style="justify-content:space-between;">
      <span><strong>${escapeHtml(DRILLDOWN_LABELS[catFilter])}</strong> · 共 ${visibleOrders.length} 笔</span>
      <button type="button" class="ghost-btn sm" data-order-cat="ALL">重置筛选 ✕</button>
    </div>
  ` : '';

  return `
    <section class="panel">
      <header class="panel-head">
        <div class="panel-title-wrap">
          <span class="section-chip">ORDERS &amp; DEMANDS</span>
          <div class="pill-bar" role="group" aria-label="单据类型筛选">${catPills}</div>
        </div>
        <div class="panel-controls">
          <input id="orders-q" type="search" placeholder="检索单号 / 外部PO / 伙伴 / 物料..." value="${escapeHtml(state.filters.orderQuery || '')}">
        </div>
      </header>
      ${drillBanner}

      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>单据编号 / 状态</th>
              <th>往来对象与项目</th>
              <th>物料明细与交付进度</th>
              <th>背景用途 / 外部单号</th>
              <th>商务与回款周期</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            ${visibleOrders.length ? visibleOrders.map(o => {
              const meta = ORDER_CATEGORY_META[o.Order_Category] || { label: o.Order_Category, dir: 'OUTBOUND' };
              const ptn = partnersById[o.Partner_ID];
              const cnt = contactsById[o.Contact_ID];
              const lines = linesByOrder[o.Order_ID] || [];
              const isInbound = meta.dir === 'INBOUND';
              const isInternal = meta.dir === 'INTERNAL';
              const statusRaw = String(o.Status || 'Open');
              const stateKey = statusRaw.toLowerCase();
              const alert = classifyOrderAlert(o, lines);
              const isSelected = state.inspected?.kind === 'order' && state.inspected?.id === o.Order_ID;

              return `
                <tr class="clickable-row ${alert.isClosed ? 'is-closed' : ''}"
                    data-inspect-kind="order"
                    data-inspect-id="${escapeHtml(o.Order_ID)}"
                    data-selected="${isSelected}">
                  <td>
                    <div class="mono muted" style="font-size:11.8px;">${escapeHtml(o.Order_ID)}</div>
                    <div style="display:flex;align-items:center;gap:0.5rem;margin-top:0.2rem;flex-wrap:wrap;">
                      <span class="status-inline" data-state="${escapeHtml(stateKey)}">
                        <span class="status-dot" aria-hidden="true"></span>
                        <span>${escapeHtml(STATUS_CN[statusRaw] || statusRaw)}</span>
                      </span>
                      <span class="muted" style="font-size:11.5px;">· ${escapeHtml(meta.label)}</span>
                    </div>
                  </td>
                  <td>
                    <button type="button" class="title-link" data-inspect-kind="order" data-inspect-id="${escapeHtml(o.Order_ID)}">
                      ${escapeHtml(ptn?.Partner_Name || o.Partner_ID || '内部流转')}
                    </button>
                    <div class="mono muted" style="font-size:11.5px;">${escapeHtml(o.Project_ID || '—')}${o.Stage ? ' · ' + escapeHtml(o.Stage) : ''} · ${escapeHtml(o.Our_DRI || '—')}</div>
                    ${cnt ? `<div class="muted" style="font-size:11.5px;">${escapeHtml(cnt.Contact_Name)} ${cnt.Phone ? `<span class="mono">${escapeHtml(cnt.Phone)}</span>` : ''}</div>` : ''}
                  </td>
                  <td>
                    <div class="fulfill-bar">
                      ${lines.length ? lines.map(l => {
                        const it = itemsById[l.Item_ID];
                        const req = parseNum(l.Requested_Qty);
                        const ful = parseNum(l.Fulfilled_Qty);
                        const pct = req > 0 ? Math.min(100, Math.round((ful / req) * 100)) : 0;
                        return `
                          <div>
                            <div class="fulfill-head">
                              <span>${escapeHtml(it?.Item_Name || l.Item_ID)}${l.Spec_Variant ? ` <span class="mono muted">[${escapeHtml(l.Spec_Variant)}]</span>` : ''}</span>
                              <span class="fulfill-nums">${ful}/${req} (${pct}%)</span>
                            </div>
                            <div class="fulfill-track"><div class="fulfill-fill ${pct === 0 ? 'is-zero' : ''} ${pct >= 100 ? 'is-done' : ''}" style="width:${pct}%"></div></div>
                          </div>
                        `;
                      }).join('') : `<span class="muted">无明细行</span>`}
                      ${renderDeliveryDateAlert(alert)}
                    </div>
                  </td>
                  <td style="max-width:16rem;">
                    <div>${escapeHtml(o.Purpose_Background || '—')}</div>
                    ${o.External_Order_No ? `<div class="mono muted" style="font-size:11.5px;margin-top:0.18rem;">PO: ${escapeHtml(o.External_Order_No)}</div>` : ''}
                  </td>
                  <td>
                    ${parseNum(o.Payment_Amount) > 0 ? `<div class="mono">¥${parseNum(o.Payment_Amount).toLocaleString('zh-CN')}</div>` : '<span class="muted">—</span>'}
                    <div class="muted" style="font-size:11.5px;">${escapeHtml(o.Invoice_Status || 'Not_Required')}${o.Invoice_No ? ` · ${escapeHtml(o.Invoice_No)}` : ''}</div>
                    ${o.Actual_Payment_Date
                      ? `<div class="mono muted" style="font-size:11px;">已结清 ${escapeHtml(o.Actual_Payment_Date)}</div>`
                      : (alert.paymentOverdue
                          ? `<div class="mono alert-text" data-level="overdue">回款逾期 · ${escapeHtml(o.Expected_Payment_Date)}</div>`
                          : (alert.paymentDueToday
                              ? `<div class="mono alert-text" data-level="today">今日回款 · ${escapeHtml(o.Expected_Payment_Date)}</div>`
                              : (o.Expected_Payment_Date && o.Status !== 'Cancelled'
                                  ? `<div class="mono muted" style="font-size:11px;">预计 ${escapeHtml(o.Expected_Payment_Date)}</div>`
                                  : '')))}
                  </td>
                  <td>
                    ${!alert.isClosed && lines.some(l => l.Line_Status !== 'Done' && l.Line_Status !== 'Cancelled') ? lines.filter(l => l.Line_Status !== 'Done' && l.Line_Status !== 'Cancelled').slice(0, 1).map(l => {
                      if (isInternal) return `<button type="button" class="row-action-btn" data-exec-move="${escapeHtml(l.Order_Line_ID)}">登记调拨</button>`;
                      return isInbound
                        ? `<button type="button" class="row-action-btn" data-exec-in="${escapeHtml(l.Order_Line_ID)}">登记到货</button>`
                        : `<button type="button" class="row-action-btn" data-exec-out="${escapeHtml(l.Order_Line_ID)}">发起发货</button>`;
                    }).join('') : `<span class="muted" style="font-size:12px;">${statusRaw === 'Cancelled' ? '已取消' : '已完结'}</span>`}
                  </td>
                </tr>
              `;
            }).join('') : `<tr><td colspan="6" class="muted">当前筛选条件下暂无单据记录。</td></tr>`}
          </tbody>
        </table>
      </div>
    </section>
  `;
}
