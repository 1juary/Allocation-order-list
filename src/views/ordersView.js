import {
  buildIndex,
  escapeHtml,
  filterOrdersByScope,
  ORDER_CATEGORY_META,
  parseNum
} from '../model.js';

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

  const visibleOrders = scopedOrders.filter(o => {
    if (catFilter !== 'ALL' && o.Order_Category !== catFilter) return false;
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

      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>单据号 / 性质</th>
              <th>项目 / 往来对象</th>
              <th>明细行与分批执行进度</th>
              <th>背景用途 / 外部合同号</th>
              <th>商务开票与金额</th>
              <th>执行动作</th>
            </tr>
          </thead>
          <tbody>
            ${visibleOrders.length ? visibleOrders.map(o => {
              const meta = ORDER_CATEGORY_META[o.Order_Category] || { label: o.Order_Category, tone: 'carbon', dir: 'OUTBOUND' };
              const ptn = partnersById[o.Partner_ID];
              const cnt = contactsById[o.Contact_ID];
              const lines = linesByOrder[o.Order_ID] || [];
              const isInbound = meta.dir === 'INBOUND';
              const isInternal = meta.dir === 'INTERNAL';
              const statusTone = o.Status === 'Done' ? 'sage' : o.Status === 'Partial' ? 'amber' : 'cobalt';

              return `
                <tr class="clickable-row" data-inspect-kind="order" data-inspect-id="${escapeHtml(o.Order_ID)}">
                  <td>
                    <div class="mono"><strong>${escapeHtml(o.Order_ID)}</strong></div>
                    <div style="display:flex;gap:0.28rem;flex-wrap:wrap;margin-top:0.25rem;">
                      <span class="tag" data-tone="${meta.tone}">${escapeHtml(meta.label)}</span>
                      <span class="tag" data-tone="${statusTone}">${escapeHtml(o.Status || 'Open')}</span>
                    </div>
                  </td>
                  <td>
                    <div><strong>${escapeHtml(ptn?.Partner_Name || o.Partner_ID || '内部流转')}</strong></div>
                    <div class="mono muted" style="font-size:11.5px;">${escapeHtml(o.Project_ID || '—')} ${o.Stage ? '· ' + escapeHtml(o.Stage) : ''} · DRI: ${escapeHtml(o.Our_DRI || '—')}</div>
                    ${cnt ? `<div class="muted" style="font-size:11.5px;">对接: ${escapeHtml(cnt.Contact_Name)} (${escapeHtml(cnt.Phone || '')})</div>` : ''}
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
                            <div style="display:flex;justify-content:space-between;gap:0.5rem;font-size:12px;">
                              <span><strong>${escapeHtml(it?.Item_Name || l.Item_ID)}</strong> ${l.Spec_Variant ? `<span class="mono muted">[${escapeHtml(l.Spec_Variant)}]</span>` : ''}</span>
                              <span class="mono">${ful}/${req}</span>
                            </div>
                            <div class="fulfill-track"><div class="fulfill-fill ${pct >= 100 ? 'is-done' : ''}" style="width:${pct}%"></div></div>
                          </div>
                        `;
                      }).join('') : `<span class="muted">无明细行</span>`}
                    </div>
                  </td>
                  <td style="max-width:16rem;">
                    <div>${escapeHtml(o.Purpose_Background || '—')}</div>
                    ${o.External_Order_No ? `<div class="mono muted" style="font-size:11.5px;margin-top:0.2rem;">合同/PO: ${escapeHtml(o.External_Order_No)}</div>` : ''}
                  </td>
                  <td>
                    ${parseNum(o.Payment_Amount) > 0 ? `<div class="mono"><strong>¥${parseNum(o.Payment_Amount).toLocaleString('zh-CN')}</strong></div>` : '<span class="muted">—</span>'}
                    <div class="muted" style="font-size:11.5px;">${escapeHtml(o.Invoice_Status || 'Not_Required')} ${o.Invoice_No ? `(${escapeHtml(o.Invoice_No)})` : ''}</div>
                    ${o.Actual_Payment_Date
                      ? `<span class="tag" data-tone="sage">已结清 ${escapeHtml(o.Actual_Payment_Date)}</span>`
                      : (o.Expected_Payment_Date ? `<div class="mono muted" style="font-size:11px;">预计 ${escapeHtml(o.Expected_Payment_Date)}</div>` : '')}
                  </td>
                  <td>
                    ${lines.filter(l => l.Line_Status !== 'Done').slice(0, 1).map(l => {
                      if (isInternal) return `<button type="button" class="sm" data-exec-move="${escapeHtml(l.Order_Line_ID)}">登记调拨</button>`;
                      return isInbound
                        ? `<button type="button" class="sage sm" data-exec-in="${escapeHtml(l.Order_Line_ID)}">登记到货</button>`
                        : `<button type="button" class="cobalt sm" data-exec-out="${escapeHtml(l.Order_Line_ID)}">发起发货</button>`;
                    }).join('') || `<span class="tag" data-tone="sage">已交付</span>`}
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
