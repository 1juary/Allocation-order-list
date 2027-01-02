import { companyPoGroups, openShipmentOrdersForPo, poMetrics } from '../customerPO.js?v=r7cpo1';
import { escapeHtml, parseNum } from '../model.js?v=prep1';
import { icon } from '../icons.js';

function unitPending(metrics) {
  const grouped = new Map();
  for (const line of metrics.lines) {
    if (!line.remainingToShip) continue;
    const unit = line.Unit || '件';
    grouped.set(unit, (grouped.get(unit) || 0) + line.remainingToShip);
  }
  return [...grouped].map(([unit, qty]) => `${qty} ${unit}`).join(' · ');
}

function byUnit(metricsList, field) {
  const totals = new Map();
  for (const m of metricsList) for (const l of m.lines) {
    const qty = Number(l[field] || 0);
    if (!qty) continue;
    totals.set(l.Unit || '件', (totals.get(l.Unit || '件') || 0) + qty);
  }
  return [...totals].map(([unit, qty]) => `${qty} ${unit}`).join(' · ');
}

function rowItems(data, poId) {
  const items = new Map((data.Item_Master || []).map(i => [i.Item_ID, i]));
  return poMetrics(data, poId).lines.map(l => `${items.get(l.Item_ID)?.Item_Name || l.Item_ID} × ${l.Ordered_Qty}`);
}

function poStatus(p) {
  if (p.po.Status === 'Merged') return { label: '已合并', tone: 'muted' };
  if (p.po.PO_Type === 'TEMP') return { label: '待补签', tone: 'temp' };
  if (p.metrics.complete) return { label: '已履约', tone: 'done' };
  if (p.metrics.shipped > 0) return { label: '部分发货', tone: 'progress' };
  if (p.metrics.reserved > 0) return { label: '已排出货', tone: 'progress' };
  return { label: '待执行', tone: 'idle' };
}

function renderPoColumns() {
  return `<div class="po-row po-row-head" aria-hidden="true"><span>订单编号</span><span>白名单物料</span><span>履约进度</span><span>计划交期</span><span>状态</span><span>操作</span></div>`;
}

function renderPoRow(data, p, opts = {}) {
  const m = p.metrics, status = poStatus(p);
  const shippableOrders = openShipmentOrdersForPo(data, p.po.PO_ID);
  const primaryAction = shippableOrders.length
    ? `<button type="button" class="po-primary-link" data-dispatch-po="${escapeHtml(p.po.PO_ID)}" title="该客户 PO 下有 ${shippableOrders.length} 张待发 ORD；在发货抽屉核对并选择">发起发货</button>`
    : `<button type="button" class="po-primary-link" data-new-ord-for-po="${escapeHtml(p.po.PO_ID)}">新建出货单</button>`;
  const menuId = `po-menu-${escapeHtml(String(p.po.PO_ID).replace(/[^a-zA-Z0-9_-]/g, '_'))}`;
  const menuItems = p.po.Status === 'Active'
    ? [
        shippableOrders.length ? `<button type="button" class="row-action-btn" data-new-ord-for-po="${escapeHtml(p.po.PO_ID)}">新建出货单</button>` : '',
        `<button type="button" class="row-action-btn" data-edit-cpo="${escapeHtml(p.po.PO_ID)}">编辑</button>`,
        p.po.PO_Type === 'TEMP' ? `<button type="button" class="row-action-btn" data-convert-cpo="${escapeHtml(p.po.PO_ID)}">转正 / 合并</button>` : ''
      ].filter(Boolean).join('')
    : `<button type="button" class="row-action-btn" data-show-po-history="1">查看历史</button>`;
  const ref = p.po.Reference_PO_ID ? (data.Customer_PO || []).find(x => x.PO_ID === p.po.Reference_PO_ID) : null;
  const itemsMap = new Map((data.Item_Master || []).map(i => [i.Item_ID, i]));
  const names = rowItems(data, p.po.PO_ID);
  const firstItemName = m.lines.length ? (itemsMap.get(m.lines[0].Item_ID)?.Item_Name || m.lines[0].Item_Name || m.lines[0].Item_ID) : '';
  const extraCount = Math.max(0, m.lines.length - 1);
  const expandable = m.lines.length >= 2;
  const compactPreview = expandable && m.lines.length <= 3;
  const autoExpandPo = Boolean(opts.autoExpandPoDefaults) && p.po.Status === 'Active' && !m.complete && compactPreview && m.overdueCount > 0;
  const expanded = expandable && (opts.expandedPoRows?.has?.(p.po.PO_ID) || autoExpandPo);
  const isTemp = p.po.PO_Type === 'TEMP';
  const earliest = m.lines.map(l => l.Planned_Date).filter(Boolean).sort()[0] || '';
  const dateText = earliest ? `${earliest}${m.overdueCount ? ` · 逾期 ${m.overdue.length} 项` : ''}` : '未定交期';
  const units = [...new Set(m.lines.map(l => l.Unit || '件'))];
  const mixed = units.length > 1;
  const completeLines = m.lines.filter(l => l.complete).length;
  const shippedText = byUnit([m], 'shipped') || '0';
  const pendingText = byUnit([m], 'remainingToShip') || '无';
  const progressMain = mixed ? `已发 ${shippedText}` : `${m.shipped} / ${m.ordered} ${units[0] || ''}`;
  const meterPct = m.ordered ? (mixed ? Math.round(completeLines / Math.max(1, m.lines.length) * 100) : Math.min(100, Math.round(m.shipped / m.ordered * 100))) : 0;
  const progressNote = m.shipped >= m.ordered && m.ordered > 0 ? (isTemp ? '已发清 · 待补签' : '已发清') : (mixed ? `待发 ${pendingText}` : (m.reserved ? `待发已占用 ${m.reserved}` : `待排 ${m.unallocated}`));
  const poTooltip = [p.po.PO_No, p.po.Project_ID ? `项目：${p.po.Project_ID}` : '', p.po.Purpose_Background || ''].filter(Boolean).join('\n');
  const poSubMeta = [
    opts.showProject && p.po.Project_ID ? p.po.Project_ID : '',
    ref ? `参考 ${ref.PO_No}` : ''
  ].filter(Boolean).join(' · ');
  const typeTag = isTemp
    ? `<span class="po-type-badge is-temp">临时</span>`
    : `<span class="po-type-badge is-formal">正式</span>`;
  const itemsSummary = expandable
    ? (expanded
      ? `<button type="button" class="po-items-toggle is-expanded" data-toggle-po-items="${escapeHtml(p.po.PO_ID)}" aria-expanded="true" aria-controls="po-lines-${escapeHtml(p.po.PO_ID)}" aria-label="收起 ${escapeHtml(p.po.PO_No)} 的 ${m.lines.length} 项白名单物料" title="收起全部白名单物料"><span>收起 ${m.lines.length} 项物料</span><i aria-hidden="true"></i></button>`
      : `<button type="button" class="po-items-toggle" data-toggle-po-items="${escapeHtml(p.po.PO_ID)}" aria-expanded="false" aria-controls="po-lines-${escapeHtml(p.po.PO_ID)}" aria-label="展开 ${escapeHtml(p.po.PO_No)} 的 ${m.lines.length} 项白名单物料" title="${escapeHtml(names.join('；'))}"><span class="po-first-item">${escapeHtml(firstItemName || '无有效物料')}</span><em class="po-count-pill">+${extraCount}<i aria-hidden="true"></i></em></button>`)
    : `<span class="po-first-item">${escapeHtml(firstItemName || '无有效物料')}</span>`;
  const main = `<div class="po-row ${isTemp ? 'is-temp' : ''} ${m.overdueCount ? 'is-risk' : ''} ${expanded ? 'is-expanded' : ''}" data-cpo-row="${escapeHtml(p.po.PO_ID)}">
    <div class="po-cell-po">
      <div class="po-id-line">${typeTag}<strong class="mono" title="${escapeHtml(poTooltip)}">${escapeHtml(p.po.PO_No)}</strong></div>
      ${poSubMeta ? `<small class="po-sub-meta" title="${escapeHtml(poSubMeta)}">${escapeHtml(poSubMeta)}</small>` : ''}
    </div>
    <div class="po-cell-items">${itemsSummary}</div>
    <div class="po-cell-progress" title="${escapeHtml(progressMain + ' · ' + progressNote)}"><strong>${escapeHtml(progressMain)}</strong>${meterPct > 0 && meterPct < 100 ? `<div class="po-meter"><i style="width:${meterPct}%"></i></div>` : ''}<small>${escapeHtml(progressNote)}</small></div>
    <div class="po-cell-date mono${m.overdueCount ? ' is-overdue' : ''}">${m.overdueCount ? icon('warn') : ''}<span>${escapeHtml(dateText)}</span></div>
    <div class="po-cell-status"><span class="po-status ${status.tone}">${status.label}</span></div>
    <div class="po-cell-actions">
      ${p.po.Status === 'Active' ? primaryAction : ''}<button type="button" class="order-more" popovertarget="${menuId}" aria-label="更多操作">⋯</button><div class="order-menu po-row-menu" id="${menuId}" popover="auto">${menuItems}</div>
    </div>
  </div>`;
  if (!expanded) return main;
  const overdueSet = new Set((m.overdue || []).map(x => `${x.Item_ID}|${x.Planned_Date || ''}`));
  const details = `<div class="po-expand-panel" id="po-lines-${escapeHtml(p.po.PO_ID)}" data-po-lines="${escapeHtml(p.po.PO_ID)}">
    <div class="po-expand-head"><strong>白名单物料明细</strong><span>共 ${m.lines.length} 项 · ${escapeHtml(p.po.PO_No)}</span></div>
    <div class="po-subtable">
      <div class="po-subtable-head" aria-hidden="true"><span>物料名称</span><span>物料编码</span><span>计划交期</span><span class="is-num">计划数量</span></div>
      <div class="po-expand-lines">${m.lines.map(l => {
        const meta = `${l.Item_ID}${l.Planned_Date ? ` · 计划 ${l.Planned_Date}` : ' · 未定交期'}`;
        const isLineOverdue = !l.complete && l.Planned_Date && overdueSet.has(`${l.Item_ID}|${l.Planned_Date}`);
        return `<div class="po-expand-line"><span><strong title="${escapeHtml(l.Item_Name)}">${escapeHtml(l.Item_Name)}</strong><em class="po-code-chip mono">${escapeHtml(l.Item_ID)}</em><small class="${isLineOverdue ? 'is-overdue' : ''}" title="${escapeHtml(meta)}">${isLineOverdue ? `<i class="po-due-dot" aria-hidden="true"></i>${escapeHtml(l.Planned_Date)}<span class="po-overdue-mini">逾期</span>` : escapeHtml(l.Planned_Date || '未定交期')}</small></span><b class="mono">${l.Ordered_Qty} <span class="po-unit">${escapeHtml(l.Unit || '件')}</span></b></div>`;
      }).join('')}</div>
    </div>
  </div>`;
  return main + details;
}

export function renderCustomerPOView(data, state) {
  const f = state.filters || {};
  const scope = state.scope || 'ALL';
  const q = String(f.orderQuery || '').trim().toLowerCase();
  const autoExpandCompanies = !Array.isArray(f.expandedCompanies);
  const autoExpandPoDefaults = !Array.isArray(f.expandedPoRows);
  const expanded = new Set(Array.isArray(f.expandedCompanies) ? f.expandedCompanies : []);
  const expandedPoRows = new Set(Array.isArray(f.expandedPoRows) ? f.expandedPoRows : []);
  const showHistory = f.showCompletedPOs === true;
  const groups = companyPoGroups(data).filter(g => g.company.Partner_Name.toLowerCase().includes(q) || g.company.Partner_ID.toLowerCase().includes(q) || g.orders.some(x => [x.po.PO_No, x.po.Project_ID, x.po.Purpose_Background].filter(Boolean).join(' ').toLowerCase().includes(q) || rowItems(data, x.po.PO_ID).join(' ').toLowerCase().includes(q)));
  const legacy = (data.Order_Master || []).filter(o => o.Order_Category === 'SO_FORMAL' && !o.PO_ID && o.Status !== 'Cancelled' && (scope === 'ALL' || o.Project_ID === scope));
  const dimension = `<div class="po-scope-switch switch-set" role="group" aria-label="客户订单视图"><button type="button" data-order-dimension="company" aria-pressed="true">按公司</button><button type="button" data-order-dimension="flat" aria-pressed="false">按订单平铺</button><button type="button" data-order-dimension="ord" aria-pressed="false">按出货单 ORD</button></div>`;
  const companyHasOverdue = g => {
    const activeFormal = g.formal.filter(x => scope === 'ALL' || x.po.Project_ID === scope);
    const activeTemp = g.temp.filter(x => scope === 'ALL' || !x.po.Project_ID || x.po.Project_ID === scope);
    return [...activeFormal, ...activeTemp].reduce((n, x) => n + x.metrics.overdueCount, 0) > 0;
  };
  const anyRiskCompany = groups.some(companyHasOverdue);
  let fallbackAutoExpanded = false;
  let visibleCompanies = 0;
  const companies = groups.map(g => {
    const scopedFormalAll = g.formal.filter(x => scope === 'ALL' || x.po.Project_ID === scope);
    const hiddenComplete = scopedFormalAll.filter(x => x.metrics.complete).length;
    const formal = scopedFormalAll.filter(x => showHistory || !x.metrics.complete);
    const temp = g.temp.filter(x => scope === 'ALL' || !x.po.Project_ID || x.po.Project_ID === scope);
    const merged = g.merged.filter(x => scope === 'ALL' || !x.po.Project_ID || x.po.Project_ID === scope);
    if (!formal.length && !temp.length && !merged.length && (q || scope !== 'ALL')) return '';
    visibleCompanies++;
    const activeFormal = g.formal.filter(x => scope === 'ALL' || x.po.Project_ID === scope);
    const activeTemp = g.temp.filter(x => scope === 'ALL' || !x.po.Project_ID || x.po.Project_ID === scope);
    const formalPending = byUnit(activeFormal.map(x => x.metrics), 'remainingToShip');
    const tempPending = byUnit(activeTemp.map(x => x.metrics), 'remainingToShip');
    const overdue = [...activeFormal, ...activeTemp].reduce((n, x) => n + x.metrics.overdueCount, 0);
    const projects = [...new Set([...activeFormal, ...activeTemp].map(x => x.po.Project_ID).filter(Boolean))];
    const showProjectInRow = projects.length > 1;
    const formalActiveCount = activeFormal.filter(x => !x.metrics.complete).length;
    const tempActiveCount = activeTemp.length;
    const activeOrders = [...formal, ...temp];
    const shouldAutoOpen = autoExpandCompanies && (overdue > 0 || (!anyRiskCompany && !fallbackAutoExpanded && activeOrders.length > 0));
    if (shouldAutoOpen && !anyRiskCompany) fallbackAutoExpanded = true;
    const open = expanded.has(g.company.Partner_ID) || shouldAutoOpen;
    const summaryParts = [];
    summaryParts.push(`正式单 ${formalActiveCount}${formalPending ? `（待发 ${formalPending}）` : ''}`);
    summaryParts.push(`临时单 ${tempActiveCount}${tempPending ? `（待发 ${tempPending}）` : ''}`);
    const summaryText = summaryParts.join(' · ');
    return `<section class="po-company ${overdue ? 'has-risk' : ''}" data-company-id="${escapeHtml(g.company.Partner_ID)}">
      <header class="po-company-head">
        <button type="button" class="po-company-toggle" data-toggle-company="${escapeHtml(g.company.Partner_ID)}" aria-expanded="${open}">${icon(open ? 'chevronDown' : 'chevronRight')}<span class="po-company-name">${escapeHtml(g.company.Partner_Name)}</span>${projects.length ? `<small>${escapeHtml(projects.join(' · '))}</small>` : ''}</button>
        <div class="po-company-summary">
          <span class="po-summary-text">${escapeHtml(summaryText)}</span>
          ${overdue ? `<strong class="po-risk">${icon('warn')}${overdue} 项逾期</strong>` : ''}
        </div>
        ${merged.length || hiddenComplete ? `<button type="button" class="ghost-btn sm po-history-link" data-toggle-po-history="1">${showHistory ? '收起历史' : `历史 (${merged.length + hiddenComplete})`}</button>` : ''}
      </header>
      ${open ? `<div class="po-company-body">
        ${activeOrders.length ? activeOrders.map(x => renderPoRow(data, x, { expandedPoRows, autoExpandPoDefaults, showProject: showProjectInRow })).join('') : '<div class="po-empty-line">暂无进行中的订单</div>'}
        ${showHistory && merged.length ? `<div class="po-merged-history">${merged.map(x => renderPoRow(data, x, { expandedPoRows, autoExpandPoDefaults, showProject: showProjectInRow })).join('')}</div>` : ''}
      </div>` : ''}
    </section>`;
  }).join('');
  return `<section class="panel customer-po-register">
    <header class="po-head"><div class="orders-tools">${dimension}<div class="po-main-actions"><button type="button" class="ghost-btn sm" data-new-cpo="TEMP">${icon('plus')} 新建 TMP</button><button type="button" class="primary" data-new-cpo="FORMAL">${icon('plus')} 新建正式 PO</button></div></div>
      <div class="panel-controls po-controls"><input data-suggest="" autocomplete="off" aria-label="检索客户 PO" id="orders-q" type="search" placeholder="公司、PO / TMP 号、项目、物料、参考 PO" value="${escapeHtml(f.orderQuery || '')}"><button type="button" class="ghost-btn sm" data-toggle-po-history="1">${showHistory ? '只看进行中' : '显示已履约'}</button><span class="muted result-count">${visibleCompanies} 家公司</span></div>
    </header>
    ${legacy.length ? `<div class="po-legacy-note"><span>另有 <strong>${legacy.length}</strong> 张历史正式订单尚未绑定客户 PO，仍可在平铺视图核对；新出货单须绑定正式 PO 或 TMP。</span><button type="button" class="ghost-btn sm" data-order-dimension="flat">去平铺视图处理</button></div>` : ''}
    <div class="po-company-list">${companies ? `${renderPoColumns()}<div class="po-tree-groups">${companies}</div>` : '<div class="po-empty"><strong>当前范围没有可见的客户 PO 或临时订单</strong><p>请核对项目、关键词及已履约筛选，或创建新订单。</p><button type="button" class="primary" data-new-cpo="FORMAL">新建正式 PO</button></div>'}</div>
  </section>`;
}
