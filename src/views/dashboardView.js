import {grip,sortedRows} from '../rowMove.js';
import {thumb} from '../photos.js';
import {matchesPlace as lotMatchesLocation} from '../warehouse.js';
import {matches} from '../search.js';
import { icon } from '../icons.js';
import {
  cleanLotTag, parseNum,
  classifyStockSeverity,
  buildPendingActionQueue,
  computeDashboardMetrics,
  escapeHtml,
  ITEM_TYPE_META
} from '../model.js';

function renderSeverityBadge(sev) {
  if (!sev || sev.level === 'normal') return '';
  if (sev.level === 'negative' || sev.level === 'stockout') {
    return `<span class="alert-pill">${escapeHtml(sev.label)}</span>`;
  }
  if (sev.level === 'low') {
    return `<span class="alert-text" data-level="low">${escapeHtml(sev.label)}</span>`;
  }
  if (sev.level === 'inbound_pending') {
    return `<span class="mono muted" style="font-size:11px;">· ${escapeHtml(sev.label)}</span>`;
  }
  if (sev.level === 'uninitialized') {
    return `<span class="mono muted" style="font-size:11px;">· 未建仓</span>`;
  }
  return '';
}

function stockQtyColor(sev) {
  if (!sev) return 'var(--ink-primary)';
  if (sev.level === 'negative' || sev.level === 'stockout') return 'var(--terracotta)';
  if (sev.level === 'low') return 'var(--amber)';
  if (sev.level === 'uninitialized' || sev.level === 'inbound_pending') return 'var(--ink-muted)';
  return 'var(--ink-primary)';
}

function renderAllocationStrip(entry) {
  if (!entry.inboundQty && !entry.reservedQty) return '';
  const pills = [];
  if (entry.reservedQty > 0) {
    if (entry.atpQty < 0) {
      pills.push(`<span class="supply-pill is-shortage mono">${icon('warn')} 缺口 ${entry.atpQty} · 待发占用 ${entry.reservedQty}</span>`);
    } else {
      pills.push(`<span class="supply-pill is-reserved mono">可分配 ${entry.atpQty} · 待发 -${entry.reservedQty}</span>`);
    }
  }
  if (entry.inboundQty > 0) {
    pills.push(`<span class="supply-pill is-inbound mono">${icon('outbound')} 采购在途 +${entry.inboundQty}</span>`);
  }
  return `<div class="supply-strip">${pills.join('')}</div>`;
}

function renderPendingQueuePanel(queue, byItemMap, cfg) {
  if (!queue.length) return '';
  const ordered = sortedRows(queue, 'dashboard-queue', x => x.orderLineId || `${x.orderId}:${x.itemId}`, cfg);
  const topItems = ordered.slice(0, 6);
  const today = new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  return `
    <section class="panel pending-queue-panel">
      <header class="panel-head" style="padding-block:0.6rem;">
        <div class="panel-title-wrap">
          <span class="section-chip">TODAY-QUEUE</span>
          <h2>待收发 <span class="queue-total">${queue.length}</span></h2>
          ${queue.length > 6 ? '<span class="muted">优先展示前 6 项</span>' : ''}
        </div>
        ${queue.length > 6 ? `<a href="#orders" class="mono muted" style="font-size:12px;display:inline-flex;align-items:center;gap:0.25rem;">查看订单 ${icon('arrowRight')}</a>` : ''}
      </header>
      <div class="pending-queue-grid">
        ${topItems.map(item => {
          const isOut = item.direction === 'OUTBOUND';
          const due = item.plannedDate;
          const late = due && due < today;
          const invEntry = byItemMap.get(item.itemId);
          const onHand = invEntry ? invEntry.localQty : 0;
          const stockHint = isOut
            ? (onHand >= item.remainingQty
                ? `<span style="color:var(--sage)">现货 ${onHand} 充足</span>`
                : (invEntry?.hasBom && invEntry.assemblableQty > 0
                    ? `<span style="color:var(--amber)">现存 ${onHand} · 可组 ${invEntry.assemblableQty}</span>`
                    : `<span style="color:var(--terracotta)">现存 ${onHand} 不足</span>`))
            : `<span class="muted">当前在库 ${onHand}</span>`;

          const moveId = item.orderLineId || `${item.orderId}:${item.itemId}`;
          return `
            <div class="pending-queue-item" data-inspect-kind="order" data-inspect-id="${escapeHtml(item.orderId)}" data-movable="dashboard-queue" data-move-id="${escapeHtml(moveId)}">
              ${grip('移动待收发事项')}
              <div class="pq-main">
                <div class="pq-meta">
                  <span class="pq-kind ${isOut?'':'receipt'}">${isOut?'待发':'待收'}</span>
                  <span class="pq-partner" title="${escapeHtml(item.partnerName)}">${escapeHtml(item.partnerName)}</span>
                  <span class="pq-date ${late?'late':''}">${late?'逾期':due===today?'今日':'计划'} ${escapeHtml(due||'未定')}</span>
                </div>
                <div class="pq-line">
                  <strong title="${escapeHtml(item.itemName)}">${escapeHtml(item.itemName)}</strong>
                  <span class="pq-qty">${item.remainingQty} <small>${escapeHtml(item.unit)}</small></span>
                </div>
                <div class="pq-notes">${stockHint}<span class="pq-spec" title="${escapeHtml(item.specVariant||item.itemId)}">${escapeHtml(item.specVariant||item.itemId)}</span></div>
              </div>
              <div class="pq-foot">
                <button type="button" class="title-link mono" data-inspect-kind="order" data-inspect-id="${escapeHtml(item.orderId)}">${escapeHtml(item.orderId)}</button>
                ${isOut
                  ? `<button type="button" class="row-action-btn" data-exec-out="${escapeHtml(item.orderLineId)}">${icon('outbound')} 发货</button>`
                  : `<button type="button" class="row-action-btn" data-exec-in="${escapeHtml(item.orderLineId)}">${icon('plus')} 收货</button>`}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </section>
  `;
}

const isPersonalHolder=loc=>loc==='个人借用仓';

export function renderDashboardView(data, state) {
  const scope = state.scope || 'ALL';
  const locationName = loc => loc.startsWith('委外仓·')
    ? '委外仓·' + (data.Partner_Master.find(p => p.Partner_ID === loc.slice(4))?.Partner_Name || loc.slice(4)) : loc;
  const m = computeDashboardMetrics(data, scope);
  const pendingQueue = buildPendingActionQueue(data, scope);
  let locFilter = state.filters.location || '主仓库';
  const stockScope = state.filters.stockScope || 'focus';
  const viewMode = state.filters.stockView || 'cards';
  const q = (state.filters.stockQuery || '').trim().toLowerCase();

  // D5: 按个人借用仓统计各领用人及其持有物料种数
  const personItemBalances = new Map();
  for (const r of (data.Inventory_Ledger || [])) {
    if (!isPersonalHolder(r.Location_Holder)) continue;
    const person = String(r.Holder_Person || '').trim();
    if (!person) continue;
    const byItem = personItemBalances.get(person) || new Map();
    const batches = byItem.get(r.Item_ID) || new Map();
    const tag = cleanLotTag(r.Lot_Spec_Tag);
    batches.set(tag,(batches.get(tag)||0)+parseNum(r.Qty_Delta));
    byItem.set(r.Item_ID,batches);
    personItemBalances.set(person, byItem);
  }
  const holderCounts = new Map();
  const holderActiveItems = new Map();
  for (const [person, byItem] of personItemBalances.entries()) {
    const itemSet = new Set([...byItem.entries()].filter(([, batches]) => [...batches.values()].some(q=>q!==0)).map(([id]) => id));
    if (itemSet.size > 0) {
      holderCounts.set(person, itemSet.size);
      holderActiveItems.set(person, itemSet);
    }
  }
  const personalHolders = Array.from(holderCounts.entries());
  const holder = locFilter.startsWith('holder:') ? locFilter.slice(7) : '';
  const isPersonSubFilter = holderActiveItems.has(holder);
  if(holder && !isPersonSubFilter) locFilter='PERSONAL';
  const isPersonalActive = locFilter === 'PERSONAL' || isPersonSubFilter;

  const scoped=m.inventory.items.map(entry=>{
    if (isPersonSubFilter && !holderActiveItems.get(holder).has(entry.Item_ID)) return null;
    const lots=isPersonSubFilter
      ? [...personItemBalances.get(holder).get(entry.Item_ID)].filter(([,qty])=>qty!==0).map(([tag,qty])=>({tag,qty,loc:'个人借用仓'}))
      : entry.lots.filter(l=>lotMatchesLocation(l.loc,locFilter));
    const displayed=lots.reduce((sum,l)=>sum+l.qty,0);
    let severity=locFilter==='主仓库'?entry.severity:
      classifyStockSeverity({totalQty:displayed,lots,isKey:false,safetyStock:0});
    if(locFilter==='ALL'&&!severity.isAlert&&entry.severity.isAlert){
      severity={...entry.severity,label:'主仓'+entry.severity.label};
    }
    return {...entry,lots,displayed,severity};
  }).filter(Boolean).filter(e=>['主仓库','ALL'].includes(locFilter)||e.lots.length);
  const inStock=e=>e.displayed>0||(['主仓库','ALL'].includes(locFilter)&&e.inboundQty>0);
  const visibleItems=sortedRows(scoped,"dashboard",e=>e.Item_ID,state.config).filter(entry=>{
    if(stockScope==='alert'&&!entry.severity.isAlert)return false;
    if(!q&&stockScope==='in_stock'&&!inStock(entry))return false;
    if(!q&&stockScope==='focus'&&!entry.isKey&&!entry.severity.isAlert)return false;
    if(!q)return true;
    const hay=[entry.item.Project_Code,entry.item.Item_ID,entry.item.Drawing_Number,entry.item.Item_Name,entry.item.Alias_Names,
      ...entry.lots.map(l=>[l.tag,locationName(l.loc),l.loc].join(' '))].join(' ');
    return matches(hay,q);
  });
  const stockScopePills = [
    ['focus', `重点关注 (${scoped.filter(e=>e.isKey||e.severity.isAlert).length})`],
    ['alert', `${locFilter==='主仓库'?'主仓预警':'仓位异常'} (${scoped.filter(e=>e.severity.isAlert).length})`],
    ['in_stock', `有货/在途 (${scoped.filter(inStock).length})`],
    ['all', `全量目录 (${scoped.length})`]
  ].map(([k,label])=>`<button type="button" data-stock-scope="${k}" aria-pressed="${stockScope===k}">${label}</button>`).join('');
  const locPills = [
    ['ALL', '全部位置'],
    ['主仓库', '主仓库'],
    ['实验室', '实验室'],
    ['PROD','产线仓'],
    ['SUB', '委外仓'],
    ['PERSONAL', personalHolders.length ? `个人借用仓 (${personalHolders.length}人)` : '个人借用仓']
  ].map(([val, label]) =>
    `<button type="button" data-loc-pill="${escapeHtml(val)}" aria-pressed="${val === 'PERSONAL' ? isPersonalActive : (locFilter === val)}">${escapeHtml(label)}</button>`
  ).join('');

  const holderSubBar = isPersonalActive && personalHolders.length ? `
    <div class="holder-subbar">
      <span class="micro-label muted">领用人</span>
      <button type="button" data-loc-pill="PERSONAL" aria-pressed="${locFilter === 'PERSONAL'}">全部个人借用</button>
      ${personalHolders.map(([name, cnt]) =>
        `<button type="button" data-loc-pill="holder:${escapeHtml(name)}" aria-pressed="${holder === name}">领用人：${escapeHtml(name)} (${cnt})</button>`
      ).join('')}
    </div>
  ` : '';

  return `
    <section class="metrics-row" aria-label="核心运营指标（点击可下钻筛选）">
      <button type="button" class="metric-tile is-interactive" data-kpi-action="focus" aria-pressed="${stockScope === 'focus' && locFilter === '主仓库'}">
        <span class="m-label"><span>重点物料</span><span class="micro-label muted" style="display:inline-flex;align-items:center;gap:2px;">FOCUS ${icon('chevronDown')}</span></span>
        <strong class="m-value">${m.keyCount}</strong>
        <span class="m-sub">目录共 ${m.inventory.items.length} 种物料</span>
      </button>
      <button type="button" class="metric-tile is-interactive ${m.criticalCount > 0 ? 'is-alert' : ''}" data-kpi-action="alert" aria-pressed="${stockScope === 'alert'}">
        <span class="m-label"><span>库存预警</span><span class="micro-label" style="display:inline-flex;align-items:center;gap:2px;">${m.criticalCount > 0 ? `CRITICAL ${icon('chevronDown')}` : (m.lowOnlyCount > 0 ? `WATCH ${icon('chevronDown')}` : 'HEALTHY')}</span></span>
        <strong class="m-value" style="color:${m.criticalCount > 0 ? 'var(--terracotta)' : (m.lowOnlyCount > 0 ? 'var(--amber)' : 'var(--ink-primary)')}">${m.lowCount}</strong>
        <span class="m-sub">缺料/负库 ${m.criticalCount} · 偏低 ${m.lowOnlyCount}</span>
      </button>
      <button type="button" class="metric-tile is-interactive" data-kpi-action="outbound">
        <span class="m-label"><span>待发货单据</span><span class="micro-label muted" style="display:inline-flex;align-items:center;gap:2px;">OUTBOUND ${icon('arrowRight')}</span></span>
        <strong class="m-value">${m.openOutboundCount}</strong>
        <span class="m-sub">${m.overdueOutboundCount > 0 ? `<span class="alert-text" data-level="overdue">含逾期 ${m.overdueOutboundCount} 笔 · 点击处理</span>` : '暂无逾期发货'}</span>
      </button>
      <button type="button" class="metric-tile is-interactive" data-kpi-action="inbound">
        <span class="m-label"><span>待收货单据</span><span class="micro-label muted" style="display:inline-flex;align-items:center;gap:2px;">INBOUND ${icon('arrowRight')}</span></span>
        <strong class="m-value">${m.openInboundCount}</strong>
        <span class="m-sub">采购与委外加工</span>
      </button>
      <button type="button" class="metric-tile is-interactive" data-kpi-action="receivable">
        <span class="m-label"><span>正式单待回款</span><span class="micro-label muted" style="display:inline-flex;align-items:center;gap:2px;">${m.orderCompletionPct}% DONE ${icon('arrowRight')}</span></span>
        <strong class="m-value">¥${m.pendingReceivable.toLocaleString('zh-CN')}</strong>
        <span class="m-sub">已完结 ${m.doneOrders}/${m.totalOrders} 笔</span>
      </button>
    </section>

    ${renderPendingQueuePanel(pendingQueue, m.inventory.byItemMap, state.config)}

    <section class="panel" id="live-stock-panel">
      <header class="panel-head">
        <div class="panel-title-wrap">
          <span class="section-chip">LIVE-STOCK</span><h2>实时库存 <span class="queue-total">${visibleItems.length}</span></h2></div>
        <div class="stock-filters">
          <div class="filter-group" role="group" aria-label="物料范围筛选">
            <span class="filter-group-label">目录</span>
            <div class="pill-bar">${stockScopePills}</div>
          </div>
          <div class="filter-group" data-accent="secondary" role="group" aria-label="库位筛选">
            <span class="filter-group-label">库位</span>
            <div class="pill-bar">${locPills}</div>
          </div>
        </div>
        <div class="panel-controls">
          <input data-suggest="" autocomplete="off" id="dash-stock-q" type="search" placeholder="料号、图号、别名、批次或保管人" value="${escapeHtml(state.filters.stockQuery || '')}">
          ${q||locFilter!=='主仓库'||stockScope!=='focus' ? '<button type="button" data-reset-page="dashboard">重置筛选</button>' : ''}
          <div class="filter-group" data-accent="secondary" role="group" aria-label="视图模式">
            <span class="filter-group-label">视图</span>
            <div class="pill-bar">
              <button type="button" data-stock-view="cards" aria-pressed="${viewMode === 'cards'}">卡片</button>
              <button type="button" data-stock-view="photos" aria-pressed="${viewMode === 'photos'}">图文</button>
              <button type="button" data-stock-view="table" aria-pressed="${viewMode === 'table'}">台账表</button>
            </div>
          </div>
          <button type="button" class="sm" data-open-new-item="dashboard">${icon('plus')} 新建料号 / BOM</button>
        </div>
      </header>

      ${holderSubBar}

      ${viewMode !== 'table' ? `
        <div class="panel-body">
          ${visibleItems.length ? `
            <div class="stock-matrix">
              ${visibleItems.map(entry => {
                const typeMeta = ITEM_TYPE_META[entry.item.Item_Type] || { label: entry.item.Item_Type };
                const isCritical = entry.severity.isCritical;
                const isUninit = entry.severity.level === 'uninitialized';
                const isSelected = state.inspected?.kind === 'item' && state.inspected?.id === entry.Item_ID;
                return `
                  <article class="stock-tile ${isCritical ? 'is-critical' : ''} ${isUninit ? 'is-uninit' : ''}"
                           data-inspect-kind="item"
                           data-inspect-id="${escapeHtml(entry.Item_ID)}" data-movable="dashboard" data-move-id="${escapeHtml(entry.Item_ID)}"
                           data-selected="${isSelected}">
                    ${grip("移动看板物料")}<div class="stock-meta-row">
                      <span class="stock-meta-type mono muted" title="${escapeHtml(typeMeta.label)}${entry.item.Project_Code ? ' · ' + escapeHtml(entry.item.Project_Code) : ''}">${escapeHtml(typeMeta.label)}${entry.item.Project_Code ? ' · ' + escapeHtml(entry.item.Project_Code) : ''}</span>
                      ${renderSeverityBadge(entry.severity)}
                    </div>

                    <div class="stock-tile-head">
                      ${viewMode==='photos'?thumb(entry.Item_ID,'tile'):''}
                      <div class="stock-title-col">
                        <h3 title="${escapeHtml(entry.item.Item_Name)}">${escapeHtml(entry.item.Item_Name)}</h3>
                        <div class="stock-part-no mono muted" title="${escapeHtml([entry.Item_ID,entry.item.Drawing_Number].filter(Boolean).join(' · '))}">${escapeHtml([entry.Item_ID,entry.item.Drawing_Number].filter(Boolean).join(' · '))}</div>
                      </div>
                      <div class="stock-num" style="color:${entry.displayed>=0&&entry.severity.level==='negative'?'var(--ink-primary)':stockQtyColor(entry.severity)}">
                        ${entry.displayed}
                        <small>${escapeHtml(entry.item.Unit || 'pcs')}</small>
                      </div>
                    </div>

                    <div class="stock-tile-body">
                      ${entry.totalQty!==entry.localQty||locFilter!=='主仓库' ? `<div class="custody-summary">主仓 <b>${entry.localQty}</b> · 总持有 <b>${entry.totalQty}</b></div>` : ''}
                      ${renderAllocationStrip(entry)}
                      ${entry.lots.length ? `
                        <div class="loc-ledger-list">
                          ${entry.lots.map(lot => {
                            const matched = lotMatchesLocation(lot.loc, locFilter);
                            const isMain = String(lot.loc || '').includes('主仓库');
                            return `
                              <div class="loc-ledger-row ${matched ? 'is-loc-match' : ''}">
                                <span class="loc-ledger-left">
                                  <i class="${isMain ? 'loc-dot-main' : 'loc-dot-person'}" aria-hidden="true"></i>
                                  <span class="loc-holder">${escapeHtml(locationName(lot.loc))}</span>
                                  <span class="loc-tag-inline mono">备注：${escapeHtml(lot.tag)}</span>
                                </span>
                                <span class="loc-qty mono">${lot.qty}</span>
                              </div>
                            `;
                          }).join('')}
                        </div>
                      ` : `<span class="muted" style="font-size:11.5px;">${isUninit ? '尚未发生出入库流水' : `当前无在库现货（主仓安全阈值 ${entry.safetyStock}）`}</span>`}
                    </div>

                    <div class="stock-tile-foot">
                      <span class="mono muted">
                        ${entry.hasBom
                          ? `可组 <strong>${entry.assemblableQty}</strong> ${escapeHtml(entry.item.Unit || '套')}`
                          : escapeHtml(entry.lastTxnDate || '—')}
                      </span>
                      <div style="display:flex;gap:0.28rem;">
                        ${entry.hasBom ? `<button type="button" class="row-action-btn" data-quick-assy-item="${escapeHtml(entry.Item_ID)}">${icon('assy')}组装</button>` : ''}
                        <button type="button" class="row-action-btn" data-quick-in-item="${escapeHtml(entry.Item_ID)}">${icon('plus')}收料</button>
                        <button type="button" class="row-action-btn" data-quick-out-item="${escapeHtml(entry.Item_ID)}" data-quick-out-tag="${escapeHtml(entry.lots.find(l=>l.loc==='主仓库')?.tag || '')}">${icon('outbound')}发货</button>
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
                <th>料号 / 图号</th>
                <th>物料名称</th>
                <th>形态 / 项目</th>
                <th>批次与库位分布</th>
                <th class="num-col">在库 / 分配指标 (ATP)</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              ${visibleItems.map(entry => {
                const typeMeta = ITEM_TYPE_META[entry.item.Item_Type] || { label: entry.item.Item_Type };
                const isSelected = state.inspected?.kind === 'item' && state.inspected?.id === entry.Item_ID;
                const isDeprecated = entry.item.Status === 'Deprecated' || entry.severity.level === 'uninitialized';
                return `
                  <tr class="clickable-row ${isDeprecated ? 'is-closed' : ''}"
                      data-inspect-kind="item"
                      data-inspect-id="${escapeHtml(entry.Item_ID)}" data-movable="dashboard" data-move-id="${escapeHtml(entry.Item_ID)}"
                      data-selected="${isSelected}">
                    <td class="mono muted">
                      ${grip("移动库存看板行")}<div style="color:var(--ink-primary)">${escapeHtml(entry.Item_ID)}</div>
                      <div class="muted" style="font-size:12px;white-space:pre-line">${escapeHtml(entry.item.Drawing_Number || '—')}</div>
                    </td>
                    <td>
                      <div class="item-cell">
                        <span class="item-thumb-slot" aria-hidden="true">${thumb(entry.Item_ID)}</span>
                        <div class="item-cell-text">
                          <button type="button" class="title-link" data-inspect-kind="item" data-inspect-id="${escapeHtml(entry.Item_ID)}">${escapeHtml(entry.item.Item_Name)}</button>
                          ${entry.item.Alias_Names ? `<div class="muted" style="font-size:11.5px;">${escapeHtml(entry.item.Alias_Names)}</div>` : ''}
                        </div>
                      </div>
                    </td>
                    <td class="mono muted" style="font-size:11.8px;">${escapeHtml(typeMeta.label)}<br>${escapeHtml(entry.item.Project_Code || 'Common')}</td>
                    <td>
                      ${entry.lots.length ? `
                        <div class="loc-ledger-list">
                          ${entry.lots.map(l => {
                            const isMain = String(l.loc || '').includes('主仓库');
                            return `
                              <div class="loc-ledger-row ${lotMatchesLocation(l.loc, locFilter) ? 'is-loc-match' : ''}">
                                <span class="loc-ledger-left">
                                  <i class="${isMain ? 'loc-dot-main' : 'loc-dot-person'}" aria-hidden="true"></i>
                                  <span class="loc-holder">${escapeHtml(locationName(l.loc))}</span>
                                  <span class="loc-tag-inline mono">批次：${escapeHtml(l.tag)}</span>
                                </span>
                                <span class="loc-qty mono">${l.qty}</span>
                              </div>
                            `;
                          }).join('')}
                        </div>
                      ` : '<span class="muted">—</span>'}
                    </td>
                    <td class="mono num-col">
                      <div>
                        <strong style="color:${entry.displayed>=0&&entry.severity.level==='negative'?'var(--ink-primary)':stockQtyColor(entry.severity)}">${entry.displayed}</strong> <span class="unit-dim">${escapeHtml(entry.item.Unit || 'pcs')} / 阈值 ${entry.safetyStock}</span>
                      </div>
                      ${entry.safetyStock > 0 ? `<div class="stock-meter-track" title="当前库存 ${entry.displayed} / 安全阈值 ${entry.safetyStock}"><div class="stock-meter-fill" data-level="${entry.displayed < 0 || entry.displayed === 0 ? 'critical' : (entry.displayed < entry.safetyStock ? 'low' : 'ok')}" style="width:${Math.max(0, Math.min(100, Math.round((entry.displayed / (entry.safetyStock * 1.5)) * 100)))}%"></div></div>` : ''}
                      ${renderSeverityBadge(entry.severity)}
                      ${entry.totalQty!==entry.localQty||locFilter!=='主仓库' ? `<div class="custody-summary">主仓 <b>${entry.localQty}</b> · 总持有 <b>${entry.totalQty}</b></div>` : ''}
                      ${renderAllocationStrip(entry)}
                    </td>
                    <td>
                      <div style="display:flex;gap:0.25rem;flex-wrap:wrap;">
                        ${entry.hasBom ? `<button type="button" class="row-action-btn" data-quick-assy-item="${escapeHtml(entry.Item_ID)}">组装(${entry.assemblableQty})</button>` : ''}
                        <button type="button" class="row-action-btn" data-quick-in-item="${escapeHtml(entry.Item_ID)}">收料</button>
                        <button type="button" class="row-action-btn" data-quick-out-item="${escapeHtml(entry.Item_ID)}">发货</button>
                      </div>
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
