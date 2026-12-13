import {
  computeDashboardMetrics,
  escapeHtml,
  ITEM_TYPE_META
} from '../model.js';
import { renderPulseDeck } from './pulseDeck.js';

export function renderDashboardView(data, state) {
  const scope = state.scope || 'ALL';
  const m = computeDashboardMetrics(data, scope);
  const locFilter = state.filters.location || 'ALL';
  const viewMode = state.filters.stockView || 'cards';
  const q = (state.filters.stockQuery || '').trim().toLowerCase();

  // 收集所有出现过的库位/保管人
  const holderSet = new Set();
  for (const s of m.inventory.slices) {
    if (s.Qty !== 0 && s.Location_Holder) holderSet.add(s.Location_Holder);
  }
  const customHolders = Array.from(holderSet).filter(h => h !== '主仓库' && h !== '实验室');

  const visibleItems = m.inventory.items.filter(entry => {
    // 默认展示重点物料，若有搜索或非 ALL 库位筛选则展示匹配的全部在库物料
    if (!q && locFilter === 'ALL' && !entry.isKey && entry.totalQty === 0) return false;

    if (locFilter !== 'ALL') {
      const hasLoc = entry.lots.some(lot => {
        if (locFilter === 'PERSONAL') return lot.loc !== '主仓库' && !lot.loc.includes('实验室');
        if (locFilter === '实验室') return lot.loc.includes('实验室');
        return lot.loc === locFilter;
      });
      if (!hasLoc) return false;
    }

    if (q) {
      const hay = `${entry.item.Item_ID} ${entry.item.Part_Number || ''} ${entry.item.Item_Name} ${entry.item.Alias_Names || ''} ${entry.lots.map(l => l.tag + ' ' + l.loc).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const locPills = [
    ['ALL', '全部位置'],
    ['主仓库', '主仓库'],
    ['实验室', '实验室'],
    ['PERSONAL', `个人保管 (${customHolders.length})`]
  ].map(([val, label]) =>
    `<button type="button" data-loc-pill="${escapeHtml(val)}" aria-pressed="${locFilter === val}">${escapeHtml(label)}</button>`
  ).join('');

  return `
    <section class="metrics-row" aria-label="核心运营指标">
      <article class="metric-tile">
        <span class="m-label"><span>在册重点物料</span><span class="micro-label muted">FOCUS</span></span>
        <strong class="m-value">${m.keyCount}</strong>
        <span class="m-sub">参与安全水位实时监控</span>
      </article>
      <article class="metric-tile ${m.lowCount > 0 ? 'is-alert' : ''}">
        <span class="m-label"><span>安全库存预警</span><span class="micro-label">${m.lowCount > 0 ? 'ALERT' : 'HEALTHY'}</span></span>
        <strong class="m-value">${m.lowCount}</strong>
        <span class="m-sub">总余量 ≤ 安全库存阈值</span>
      </article>
      <article class="metric-tile">
        <span class="m-label"><span>待发货单据</span><span class="micro-label muted">OUTBOUND</span></span>
        <strong class="m-value">${m.openOutboundCount}</strong>
        <span class="m-sub">未完结正式订单与研发寄送</span>
      </article>
      <article class="metric-tile">
        <span class="m-label"><span>在途采购待收</span><span class="micro-label muted">INBOUND</span></span>
        <strong class="m-value">${m.openInboundCount}</strong>
        <span class="m-sub">供应商 PO 与零采待入库</span>
      </article>
      <article class="metric-tile">
        <span class="m-label"><span>正式单待回款</span><span class="micro-label muted">${m.orderCompletionPct}% DONE</span></span>
        <strong class="m-value">¥${m.pendingReceivable.toLocaleString('zh-CN')}</strong>
        <span class="m-sub">单据完结 ${m.doneOrders}/${m.totalOrders} 笔</span>
      </article>
    </section>

    ${renderPulseDeck(data, state)}

    <section class="panel">
      <header class="panel-head">
        <div class="panel-title-wrap">
          <span class="section-chip">LIVE-STOCK</span>
          <h2>实时库存与库位矩阵</h2>
          <div class="pill-bar" role="group" aria-label="库位筛选">${locPills}</div>
        </div>
        <div class="panel-controls">
          <input id="dash-stock-q" type="search" placeholder="检索料号 / 别名 / 批次标签 / 保管人..." value="${escapeHtml(state.filters.stockQuery || '')}">
          <div class="pill-bar" role="group" aria-label="视图模式">
            <button type="button" data-stock-view="cards" aria-pressed="${viewMode === 'cards'}">卡片</button>
            <button type="button" data-stock-view="table" aria-pressed="${viewMode === 'table'}">台账表</button>
          </div>
        </div>
      </header>

      ${viewMode === 'cards' ? `
        <div class="panel-body">
          ${visibleItems.length ? `
            <div class="stock-matrix">
              ${visibleItems.map(entry => {
                const typeMeta = ITEM_TYPE_META[entry.item.Item_Type] || { label: entry.item.Item_Type, tone: 'carbon' };
                return `
                  <article class="stock-tile ${entry.isLow ? 'is-low' : ''}" data-inspect-kind="item" data-inspect-id="${escapeHtml(entry.Item_ID)}">
                    <div class="stock-tile-head">
                      <div>
                        <div style="display:flex;gap:0.35rem;align-items:center;flex-wrap:wrap;margin-bottom:0.2rem;">
                          <span class="tag" data-tone="${typeMeta.tone}">${escapeHtml(typeMeta.label)}</span>
                          ${entry.item.Project_Code ? `<span class="mono muted" style="font-size:11px;">${escapeHtml(entry.item.Project_Code)}</span>` : ''}
                          ${entry.isLow ? `<span class="tag" data-tone="terracotta">水位预警 ≤${entry.safetyStock}</span>` : ''}
                        </div>
                        <h3>${escapeHtml(entry.item.Item_Name)}</h3>
                        <div class="mono muted" style="font-size:11.5px;">${escapeHtml(entry.item.Part_Number || entry.Item_ID)}</div>
                      </div>
                      <div class="stock-num" style="color:${entry.totalQty <= 0 ? 'var(--terracotta)' : 'var(--ink-primary)'}">
                        ${entry.totalQty}
                        <small>${escapeHtml(entry.item.Unit || 'pcs')}</small>
                      </div>
                    </div>
                    <div class="lot-breakdown">
                      ${entry.lots.length ? entry.lots.map(lot =>
                        `<span class="lot-chip">${escapeHtml(lot.tag)} · ${escapeHtml(lot.loc)}: <strong>${lot.qty}</strong></span>`
                      ).join('') : `<span class="muted" style="font-size:11.5px;">当前无在库余量（安全阈值 ${entry.safetyStock}）</span>`}
                    </div>
                    <div class="stock-tile-foot">
                      <span class="mono muted">更新 ${escapeHtml(entry.lastTxnDate || '—')}</span>
                      <div style="display:flex;gap:0.35rem;">
                        <button type="button" class="sm" data-quick-in-item="${escapeHtml(entry.Item_ID)}">＋收料</button>
                        <button type="button" class="sm" data-quick-out-item="${escapeHtml(entry.Item_ID)}" data-quick-out-tag="${escapeHtml(entry.lots[0]?.tag || '')}">↗发货</button>
                      </div>
                    </div>
                  </article>
                `;
              }).join('')}
            </div>
          ` : `<p class="muted">当前筛选条件下无匹配库存条目。</p>`}
        </div>
      ` : `
        <div class="table-scroll">
          <table>
            <thead>
              <tr>
                <th>ID / 规范料号</th>
                <th>物料名称</th>
                <th>类型 / 项目</th>
                <th>批次与库位分布</th>
                <th>总库存 / 安全水位</th>
                <th>快捷操作</th>
              </tr>
            </thead>
            <tbody>
              ${visibleItems.map(entry => {
                const typeMeta = ITEM_TYPE_META[entry.item.Item_Type] || { label: entry.item.Item_Type, tone: 'carbon' };
                return `
                  <tr class="clickable-row" data-inspect-kind="item" data-inspect-id="${escapeHtml(entry.Item_ID)}">
                    <td class="mono"><strong>${escapeHtml(entry.item.Part_Number || '无正式号')}</strong><div class="muted">${escapeHtml(entry.Item_ID)}</div></td>
                    <td><strong>${escapeHtml(entry.item.Item_Name)}</strong>${entry.item.Alias_Names ? `<div class="muted" style="font-size:11.5px;">${escapeHtml(entry.item.Alias_Names)}</div>` : ''}</td>
                    <td><span class="tag" data-tone="${typeMeta.tone}">${escapeHtml(typeMeta.label)}</span> <span class="mono muted">${escapeHtml(entry.item.Project_Code || '')}</span></td>
                    <td><div class="lot-breakdown">${entry.lots.map(l => `<span class="lot-chip">${escapeHtml(l.tag)}@${escapeHtml(l.loc)}:${l.qty}</span>`).join('') || '—'}</div></td>
                    <td class="mono"><strong style="color:${entry.isLow ? 'var(--terracotta)' : 'inherit'}">${entry.totalQty}</strong> ${escapeHtml(entry.item.Unit || 'pcs')} <span class="muted">/ 阈值 ${entry.safetyStock}</span></td>
                    <td>
                      <button type="button" class="sm" data-quick-in-item="${escapeHtml(entry.Item_ID)}">收料</button>
                      <button type="button" class="sm" data-quick-out-item="${escapeHtml(entry.Item_ID)}">发货</button>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `}
    </section>
  `;
}
