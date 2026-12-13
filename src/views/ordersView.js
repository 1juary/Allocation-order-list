import {
  buildIndex,
  classifyOrderAlert,
  computeInventoryModel,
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

const STATUS_SORT_RANK = {
  Open: 0,
  Partial: 1,
  Done: 2,
  Cancelled: 3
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

function renderLineReadinessHint(line, isOutbound, invMap) {
  if (!isOutbound || line.Line_Status === 'Done' || line.Line_Status === 'Cancelled') return '';
  const rem = Math.max(0, parseNum(line.Requested_Qty) - parseNum(line.Fulfilled_Qty));
  if (rem <= 0) return '';
  const invEntry = invMap.get(line.Item_ID);
  const onHand = invEntry ? invEntry.totalQty : 0;
  if (onHand >= rem) {
    return `<span class="mono" style="font-size:11px;color:var(--sage);">现货充足(${onHand})</span>`;
  }
  if (invEntry?.hasBom && onHand + invEntry.assemblableQty >= rem) {
    return `<button type="button" class="title-link mono" style="font-size:11px;color:var(--amber);" data-quick-assy-item="${escapeHtml(line.Item_ID)}">现存${onHand}·可组${invEntry.assemblableQty}套</button>`;
  }
  const inboundNote = invEntry?.inboundQty > 0 ? ` 在途+${invEntry.inboundQty}` : '';
  return `<span class="mono" style="font-size:11px;color:var(--terracotta);">现存${onHand}·缺${rem - onHand}${inboundNote}</span>`;
}

function sortArrow(activeField, activeDir, field) {
  if (activeField !== field) return `<span class="sort-arrow is-idle" aria-hidden="true">↕</span>`;
  return `<span class="sort-arrow is-active" aria-hidden="true">${activeDir === 'asc' ? '↑' : '↓'}</span>`;
}

export function renderOrdersView(data, state) {
  const scope = state.scope || 'ALL';
  const catFilter = state.filters.orderCategory || 'ALL';
  const statusFilter = state.filters.orderStatus || 'ALL';
  const sortField = state.filters.orderSortField || 'smart';
  const sortDir = state.filters.orderSortDir || 'asc';
  const q = (state.filters.orderQuery || '').trim().toLowerCase();

  const { itemsById, partnersById, contactsById, linesByOrder } = buildIndex(data);
  const invMap = computeInventoryModel(data, 'ALL').byItemMap;

  const scopedOrders = filterOrdersByScope(data, scope).map(o => {
    const lines = linesByOrder[o.Order_ID] || [];
    const alert = classifyOrderAlert(o, lines);
    return { o, lines, alert };
  });

  const counts = { ALL: scopedOrders.length };
  for (const key of Object.keys(ORDER_CATEGORY_META)) {
    counts[key] = scopedOrders.filter(x => x.o.Order_Category === key).length;
  }

  const activeCount = scopedOrders.filter(x => !x.alert.isClosed).length;
  const commOpenCount = scopedOrders.filter(({ o }) =>
    (o.Order_Category === 'SO_FORMAL' || o.Order_Category === 'PO_SUPPLIER') &&
    o.Status !== 'Cancelled' &&
    (o.Invoice_Status === 'Pending' || (!o.Actual_Payment_Date && parseNum(o.Payment_Amount) > 0))
  ).length;
  const overdueCount = scopedOrders.filter(({ alert }) =>
    alert.deliveryLevel === 'overdue' || alert.deliveryLevel === 'stale_overdue' || alert.paymentOverdue
  ).length;

  const DRILLDOWN_LABELS = {
    OUTBOUND_OPEN: '驾驶舱下钻：待发货单据（正式单 + 研发寄送）',
    INBOUND_OPEN: '驾驶舱下钻：在途采购待收（供应商 PO + 自由零采）',
    RECEIVABLE_OPEN: '驾驶舱下钻：正式订单待回款'
  };

  const visibleEntries = scopedOrders.filter(({ o, lines, alert }) => {
    // 1) 类型或驾驶舱下钻过滤
    if (catFilter === 'OUTBOUND_OPEN') {
      if (!((o.Order_Category === 'SO_FORMAL' || o.Order_Category === 'RD_SAMPLE') && !alert.isClosed)) return false;
    } else if (catFilter === 'INBOUND_OPEN') {
      if (!((o.Order_Category === 'PO_SUPPLIER' || o.Order_Category === 'PO_ADHOC') && !alert.isClosed)) return false;
    } else if (catFilter === 'RECEIVABLE_OPEN') {
      if (!(o.Order_Category === 'SO_FORMAL' && o.Status !== 'Cancelled' && !o.Actual_Payment_Date && parseNum(o.Payment_Amount) > 0)) return false;
    } else if (catFilter !== 'ALL' && o.Order_Category !== catFilter) {
      return false;
    }

    // 2) O3: 执行状态二次过滤
    if (statusFilter === 'ACTIVE' && alert.isClosed) return false;
    if (statusFilter === 'COMMERCIAL_OPEN') {
      const isComm = (o.Order_Category === 'SO_FORMAL' || o.Order_Category === 'PO_SUPPLIER') &&
        o.Status !== 'Cancelled' &&
        (o.Invoice_Status === 'Pending' || (!o.Actual_Payment_Date && parseNum(o.Payment_Amount) > 0));
      if (!isComm) return false;
    }
    if (statusFilter === 'OVERDUE') {
      if (!(alert.deliveryLevel === 'overdue' || alert.deliveryLevel === 'stale_overdue' || alert.paymentOverdue)) return false;
    }

    // 3) 搜索关键词
    if (q) {
      const ptn = partnersById[o.Partner_ID];
      const cnt = contactsById[o.Contact_ID];
      const lineStr = lines.map(l => `${itemsById[l.Item_ID]?.Item_Name || ''} ${l.Spec_Variant || ''}`).join(' ');
      const hay = `${o.Order_ID} ${o.External_Order_No || ''} ${o.Project_ID || ''} ${o.Our_DRI || ''} ${o.Purpose_Background || ''} ${ptn?.Partner_Name || ''} ${cnt?.Contact_Name || ''} ${lineStr}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // O3: 表头排序（默认智能排序：未完结逾期优先 -> 计划日期升序 -> 已完结/已取消沉底）
  const mult = sortDir === 'desc' ? -1 : 1;
  visibleEntries.sort((a, b) => {
    if (sortField === 'id') {
      return mult * String(a.o.Order_ID).localeCompare(String(b.o.Order_ID));
    }
    if (sortField === 'status') {
      const diff = (STATUS_SORT_RANK[a.o.Status] ?? 9) - (STATUS_SORT_RANK[b.o.Status] ?? 9);
      return diff !== 0 ? mult * diff : String(b.o.Order_ID).localeCompare(String(a.o.Order_ID));
    }
    if (sortField === 'planned') {
      const da = a.alert.earliestPlanned || '9999-99-99';
      const db = b.alert.earliestPlanned || '9999-99-99';
      return mult * da.localeCompare(db);
    }
    if (sortField === 'amount') {
      return mult * (parseNum(a.o.Payment_Amount) - parseNum(b.o.Payment_Amount));
    }
    // 默认 smart 排序
    if (a.alert.isClosed !== b.alert.isClosed) return a.alert.isClosed ? 1 : -1;
    const aOver = a.alert.deliveryLevel === 'stale_overdue' || a.alert.deliveryLevel === 'overdue' ? 0 : 1;
    const bOver = b.alert.deliveryLevel === 'stale_overdue' || b.alert.deliveryLevel === 'overdue' ? 0 : 1;
    if (aOver !== bOver) return aOver - bOver;
    const da = a.alert.earliestPlanned || '9999-99-99';
    const db = b.alert.earliestPlanned || '9999-99-99';
    if (da !== db) return da.localeCompare(db);
    return String(b.o.Order_ID).localeCompare(String(a.o.Order_ID));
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

  const statusPills = [
    ['ALL', '全部状态'],
    ['ACTIVE', `待处理 (${activeCount})`],
    ['COMMERCIAL_OPEN', `待开票/回款 (${commOpenCount})`],
    ['OVERDUE', `已逾期 (${overdueCount})`]
  ].map(([k, label]) =>
    `<button type="button" data-order-status="${k}" aria-pressed="${statusFilter === k}">${label}</button>`
  ).join('');

  const hasActiveFilter = catFilter !== 'ALL' || statusFilter !== 'ALL' || Boolean(q) || sortField !== 'smart';

  const drillBanner = DRILLDOWN_LABELS[catFilter] ? `
    <div class="summary-strip" style="justify-content:space-between;">
      <span><strong>${escapeHtml(DRILLDOWN_LABELS[catFilter])}</strong> · 共 ${visibleEntries.length} 笔</span>
      <button type="button" class="ghost-btn sm" id="btn-reset-orders-filter">重置筛选 ✕</button>
    </div>
  ` : '';

  return `
    <section class="panel">
      <header class="panel-head">
        <div class="panel-title-wrap">
          <span class="section-chip">ORDERS &amp; DEMANDS</span>
          <div class="filter-group" role="group" aria-label="单据类型筛选">
            <span class="filter-group-label">类型</span>
            <div class="pill-bar">${catPills}</div>
          </div>
        </div>
        <div class="panel-controls">
          <div class="filter-group" data-accent="secondary" role="group" aria-label="执行状态筛选">
            <span class="filter-group-label">状态</span>
            <div class="pill-bar">${statusPills}</div>
          </div>
          <input id="orders-q" type="search" placeholder="检索单号 / 外部PO / 伙伴 / 物料..." value="${escapeHtml(state.filters.orderQuery || '')}">
          ${hasActiveFilter ? `<button type="button" class="ghost-btn sm" id="btn-reset-orders-filter">重置筛选</button>` : ''}
        </div>
      </header>
      ${drillBanner}

      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>
                <button type="button" class="th-sort-btn" data-order-sort="status">
                  <span>单据编号 / 状态</span>${sortArrow(sortField, sortDir, 'status')}
                </button>
              </th>
              <th>往来对象与项目</th>
              <th>
                <button type="button" class="th-sort-btn" data-order-sort="planned">
                  <span>物料明细、齐套与交付进度</span>${sortArrow(sortField, sortDir, 'planned')}
                </button>
              </th>
              <th>背景用途 / 外部单号</th>
              <th>
                <button type="button" class="th-sort-btn" data-order-sort="amount">
                  <span>商务与回款周期</span>${sortArrow(sortField, sortDir, 'amount')}
                </button>
              </th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            ${visibleEntries.length ? visibleEntries.map(({ o, lines, alert }) => {
              const meta = ORDER_CATEGORY_META[o.Order_Category] || { label: o.Order_Category, dir: 'OUTBOUND' };
              const ptn = partnersById[o.Partner_ID];
              const cnt = contactsById[o.Contact_ID];
              const isInbound = meta.dir === 'INBOUND';
              const isOutbound = meta.dir === 'OUTBOUND';
              const isInternal = meta.dir === 'INTERNAL';
              const statusRaw = String(o.Status || 'Open');
              const stateKey = statusRaw.toLowerCase();
              const isSelected = state.inspected?.kind === 'order' && state.inspected?.id === o.Order_ID;
              const displayLines = statusRaw === 'Cancelled'
                ? lines
                : lines.filter(l => l.Line_Status !== 'Cancelled');
              const openLines = displayLines.filter(l => l.Line_Status !== 'Done' && l.Line_Status !== 'Cancelled');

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
                      ${displayLines.length ? displayLines.map(l => {
                        const it = itemsById[l.Item_ID];
                        const req = parseNum(l.Requested_Qty);
                        const ful = parseNum(l.Fulfilled_Qty);
                        const pct = req > 0 ? Math.min(100, Math.round((ful / req) * 100)) : 0;
                        const lineOpen = !alert.isClosed && l.Line_Status !== 'Done' && l.Line_Status !== 'Cancelled';
                        const readinessHtml = renderLineReadinessHint(l, isOutbound, invMap);
                        return `
                          <div>
                            <div class="fulfill-head">
                              <span>
                                ${escapeHtml(it?.Item_Name || l.Item_ID)}
                                ${l.Spec_Variant ? `<span class="mono muted">[${escapeHtml(l.Spec_Variant)}]</span>` : ''}
                                ${readinessHtml ? ` ${readinessHtml}` : ''}
                              </span>
                              <span class="fulfill-nums">
                                ${ful}/${req} (${pct}%)
                                ${displayLines.length > 1 && lineOpen
                                  ? (isInbound
                                      ? `<button type="button" class="title-link mono" style="font-size:11px;margin-left:0.25rem;" data-exec-in="${escapeHtml(l.Order_Line_ID)}">收</button>`
                                      : (!isInternal ? `<button type="button" class="title-link mono" style="font-size:11px;margin-left:0.25rem;" data-exec-out="${escapeHtml(l.Order_Line_ID)}">发</button>` : ''))
                                  : ''}
                              </span>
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
                    <div style="display:flex;gap:0.28rem;flex-wrap:wrap;align-items:center;">
                      ${!alert.isClosed && openLines.length > 0
                        ? (openLines.length > 1
                            ? (isInbound
                                ? `<button type="button" class="row-action-btn" data-exec-order-in="${escapeHtml(o.Order_ID)}">批量到货(${openLines.length})</button>`
                                : (isInternal
                                    ? `<button type="button" class="row-action-btn" data-exec-move="${escapeHtml(openLines[0].Order_Line_ID)}">登记调拨</button>`
                                    : `<button type="button" class="row-action-btn" data-exec-order-out="${escapeHtml(o.Order_ID)}">批量发货(${openLines.length})</button>`))
                            : (isInternal
                                ? `<button type="button" class="row-action-btn" data-exec-move="${escapeHtml(openLines[0].Order_Line_ID)}">登记调拨</button>`
                                : (isInbound
                                    ? `<button type="button" class="row-action-btn" data-exec-in="${escapeHtml(openLines[0].Order_Line_ID)}">登记到货</button>`
                                    : `<button type="button" class="row-action-btn" data-exec-out="${escapeHtml(openLines[0].Order_Line_ID)}">发起发货</button>`)))
                        : ''}
                      <button type="button" class="row-action-btn" data-edit-order="${escapeHtml(o.Order_ID)}">编辑</button>
                      ${o.Order_Category === 'RD_SAMPLE' && statusRaw !== 'Cancelled'
                        ? `<button type="button" class="row-action-btn" data-convert-order="${escapeHtml(o.Order_ID)}" title="转化为正式商业订单">转正式</button>`
                        : ''}
                    </div>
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
