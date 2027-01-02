import {sharedOrder,queueOrder,sortCaption} from '../sharedSort.js';
import {grip,sortedRows,localRowOrder} from '../rowMove.js?v=sort36';
import {thumb,photoButton} from '../photos.js';
import {sortBomChildren} from '../bomOrder.js?v=sort36';
import {placePicker,placeName,placeQty,stockMatrix} from '../warehouse.js?v=scrap52';
import {matches,itemText} from '../search.js';
import { icon } from '../icons.js';
import {
  buildIndex,
  computeInventoryModel,
  escapeHtml,
  ITEM_TYPE_META,
  matchesScope
} from '../model.js';

export const BOM_ORDER_KEY = 'allocation_bom_tree_order_v1';
export const BOM_COLLAPSED_KEY = 'allocation_bom_tree_collapsed_v1';

export function loadBomCollapsed() {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = localStorage.getItem(BOM_COLLAPSED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter(Boolean) : []);
  } catch (_) {
    return new Set();
  }
}

export function saveBomCollapsed(setOrIds) {
  try {
    if (typeof localStorage === 'undefined') return;
    const arr = Array.from(setOrIds || []).filter(Boolean);
    if (!arr.length) localStorage.removeItem(BOM_COLLAPSED_KEY);
    else localStorage.setItem(BOM_COLLAPSED_KEY, JSON.stringify(arr));
  } catch (_) {}
}

export function loadBomTreeOrder() {
  const cloud=sharedOrder('bom-roots');if(cloud)return cloud;
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(BOM_ORDER_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
  } catch (_) {
    return [];
  }
}

export function saveBomTreeOrder(ids) {
  queueOrder('bom-roots',ids);
  try {
    if (typeof localStorage === 'undefined') return;
    if (!ids || !ids.length) localStorage.removeItem(BOM_ORDER_KEY);
    else localStorage.setItem(BOM_ORDER_KEY, JSON.stringify(ids));
  } catch (_) {}
}

function renderBomTree(recipes, itemsById, invMap, place, forceExpand = false) {
  if (!recipes.length) return `<p class="muted" style="padding:0.5rem 0;">当前项目范围下暂无组装配方。</p>`;
  const childrenByParent = new Map();
  const childIdSet = new Set();
  const parentIdSet = new Set();

  for (const r of recipes) {
    parentIdSet.add(r.Parent_Item_ID);
    childIdSet.add(r.Child_Item_ID);
    if (!childrenByParent.has(r.Parent_Item_ID)) childrenByParent.set(r.Parent_Item_ID, []);
    childrenByParent.get(r.Parent_Item_ID).push(r);
  }

  let roots = Array.from(parentIdSet).filter(pid => !childIdSet.has(pid));
  if (!roots.length) roots = Array.from(parentIdSet);

  const customOrder = loadBomTreeOrder();
  if (customOrder.length) {
    const rank = new Map(customOrder.map((id, i) => [id, i]));
    roots.sort((a, b) => (rank.has(a) ? rank.get(a) : 999999) - (rank.has(b) ? rank.get(b) : 999999));
  }

  const collapsedSet = forceExpand ? new Set() : loadBomCollapsed();

  const renderBranch = (itemId, edge, visited, pathKey) => {
    const it = itemsById[itemId] || {};
    const stock = invMap.get(itemId);
    const qtyOnHand = placeQty(stock,place);
    const subRecipes = sortBomChildren(itemId, childrenByParent.get(itemId) || []);
    const hasCycle = visited.has(itemId);
    const nextVisited = new Set(visited);
    nextVisited.add(itemId);

    const opt = edge && (edge.Is_Optional === true || String(edge.Is_Optional).toUpperCase() === 'TRUE');
    const typeCode = it.Item_Type || '';
    const isKit = typeCode === 'KIT';
    const isRoot = !edge;
    const hasChildren = subRecipes.length > 0 && !hasCycle;
    const isCollapsed = hasChildren && collapsedSet.has(pathKey);

    const toggleBtn = hasChildren
      ? `<button type="button" class="bom-toggle-btn mono" data-bom-toggle="${escapeHtml(pathKey)}" aria-expanded="${!isCollapsed}" title="${isCollapsed ? '展开子树' : '收起子树'}">${isCollapsed ? '▸' : '▾'} ${subRecipes.length} 项</button>`
      : '';

    const cardHtml = `
      <div class="bom-card ${isRoot ? 'is-root' : ''} ${isKit ? 'is-kit-card' : ''} ${isCollapsed ? 'is-collapsed' : ''}" data-type="${escapeHtml(typeCode)}">
        <div class="bom-card-top">
          <div style="display:flex;align-items:center;gap:0.25rem;min-width:0;flex-wrap:wrap;">
            ${isRoot ? `<span class="partner-drag-handle" title="按住拖动可交换 BOM 卡片位置" aria-hidden="true">${icon('grip')}</span>` : ''}
            ${typeCode ? `<span class="bom-type-pill mono" data-type="${escapeHtml(typeCode)}">${isKit ? `${icon('kit')} KIT` : escapeHtml(typeCode)}</span>` : ''}
            ${opt ? `<span class="bom-opt-tag">可选</span>` : ''}
            ${edge && edge.Supply_Mode === 'SUPPLIER' ? `<span class="bom-opt-tag">自备</span>` : ''}
          </div>
          ${edge
            ? `<div style="display:inline-flex;align-items:center;gap:0.25rem;flex-shrink:0;">
                ${toggleBtn}
                <span class="bom-qty-badge mono">×${escapeHtml(edge.Qty_Per_Unit)} ${escapeHtml(it.Unit || 'pcs')}</span>
              </div>`
            : `<div style="display:inline-flex;align-items:center;gap:0.22rem;flex-shrink:0;">
                ${toggleBtn}
                <button type="button" class="row-action-btn" data-clone-kit="${escapeHtml(itemId)}" title="复制此材料包/BOM 配方，修改后另存为新项" style="padding:0.08rem 0.36rem;font-size:11px;">复制</button>
                <button type="button" class="row-action-btn" data-kit="${escapeHtml(itemId)}" style="padding:0.08rem 0.36rem;font-size:11px;">编辑</button>
              </div>`}
        </div>
        <div class="bom-card-name">
          <button type="button" class="title-link" data-inspect-kind="item" data-inspect-id="${escapeHtml(itemId)}" title="${escapeHtml(it.Item_Name || itemId)}">${thumb(itemId)}
            ${escapeHtml(it.Item_Name || itemId)}
          </button>
        </div>
        <div class="bom-card-pn muted" title="${escapeHtml([itemId,it.Drawing_Number,it.Alias_Names].filter(Boolean).join(' · '))}">${escapeHtml([itemId,it.Drawing_Number,it.Alias_Names].filter(Boolean).join(' · '))}</div>
        <div class="bom-card-foot mono">
          ${hasCycle ? `<span style="color:var(--terracotta);">循环引用已截断</span>` : subRecipes.length ? `<button type="button" class="row-action-btn" data-print-bom="${escapeHtml(itemId)}" style="padding:0.06rem 0.38rem;font-size:11px;">打印 / PDF</button>` : `<span></span>`}
          ${isKit
            ? `<span class="bom-kit-badge">虚拟包 · 可展开</span>`
            : `<span class="bom-card-stock">${escapeHtml(placeName(place))} <strong>${qtyOnHand}</strong></span>`}
        </div>
      </div>
    `;

    if (hasChildren) {
      return `
        <div class="bom-vnode ${isRoot ? 'is-root-node' : ''} ${isCollapsed ? 'is-collapsed' : ''}">
          <div class="bom-vnode-self">${cardHtml}</div>
          ${isCollapsed ? '' : `<div class="bom-vnode-children">
            ${subRecipes.map(childEdge => renderBranch(childEdge.Child_Item_ID, childEdge, nextVisited, `${pathKey}>${childEdge.Child_Item_ID}`)).join('')}
          </div>`}
        </div>
      `;
    }
    return `<div class="bom-vnode is-leaf"><div class="bom-vnode-self">${cardHtml}</div></div>`;
  };

  return `<div class="bom-tree-wrap">${roots.map(rid => {
    const isKitRoot = itemsById[rid]?.Item_Type === 'KIT';
    const rootCollapsed = !forceExpand && collapsedSet.has(rid);
    return `
      <div class="bom-tree-canvas ${isKitRoot ? 'is-kit-canvas' : ''} ${rootCollapsed ? 'is-collapsed' : ''}" draggable="true" data-bom-root="${escapeHtml(rid)}">
        ${renderBranch(rid, null, new Set(), rid)}
      </div>
    `;
  }).join('')}</div>`;
}

export function masterSelection(data, state) {
  const scope = state.scope || 'ALL';
  const q = (state.filters.masterQuery || '').trim().toLowerCase();
  const inv = computeInventoryModel(data, 'ALL');

  const masterKind = state.filters.masterKind || 'ALL';
  const scopedItems = (data.Item_Master || []).filter(it => {
    if (scope !== 'ALL' && !matchesScope(it.Project_Code, scope)) return false;
    if (q) {
      const hay = `${it.Item_ID} ${it.Drawing_Number || ''} ${it.Item_Name} ${it.Alias_Names || ''} ${it.Project_Code || ''} ${it.Notes || ''}`.toLowerCase();
      if (!matches(hay,q)) return false;
    }
    return true;
  });
  const place=state.filters.masterPlace||'主仓库',matrix=state.filters.masterMatrix;
  const kitCount = scopedItems.filter(it => it.Item_Type === 'KIT').length;
  const realCount = scopedItems.length - kitCount;
  const isLowStock = (it) => {
    if (it.Item_Type === 'KIT' || it.Status === 'Deprecated') return false;
    const qty = placeQty(inv.byItemMap.get(it.Item_ID), place);
    const safety = Number(it.Safety_Stock || 0);
    return qty < 0 || (safety > 0 && qty < safety);
  };
  const isFocusItem = (it) => it.Is_Key_Focus === true || String(it.Is_Key_Focus).toUpperCase() === 'TRUE';
  const lowCount = scopedItems.filter(isLowStock).length;
  const focusCount = scopedItems.filter(isFocusItem).length;
  const items = scopedItems.filter(it => {
    if (masterKind === 'KIT') return it.Item_Type === 'KIT';
    if (masterKind === 'REAL') return it.Item_Type !== 'KIT';
    if (masterKind === 'LOW') return isLowStock(it);
    if (masterKind === 'FOCUS') return isFocusItem(it);
    return true;
  });

  return {scope,q,inv,masterKind,scopedItems,place,matrix,kitCount,realCount,lowCount,focusCount,items};
}

export function renderMasterView(data, state) {
  const {scope,q,inv,masterKind,scopedItems,place,matrix,kitCount,realCount,lowCount,focusCount,items}=masterSelection(data,state);
  const {itemsById,bomByParent}=buildIndex(data);
  return `
    <section class="panel">
      <header class="panel-head">
        <div class="panel-title-wrap">
          <span class="section-chip">ITEM-MASTER</span>
          <h2>${matrix?'分仓库存':'物料目录'} (${matrix?items.filter(i=>i.Item_Type!=='KIT').length:items.length})</h2>
          <button type="button" data-matrix aria-pressed="${!!matrix}">${matrix?'返回物料目录':'分仓库存'}</button>
          <div class="pill-bar" ${matrix?'style="display:none"':''} role="group" aria-label="物料与材料包筛选" >
            <button type="button" data-master-kind="ALL" aria-pressed="${masterKind === 'ALL'}">全部 (${scopedItems.length})</button>
            <button type="button" data-master-kind="LOW" aria-pressed="${masterKind === 'LOW'}">缺料预警 (${lowCount})</button>
            <button type="button" data-master-kind="FOCUS" aria-pressed="${masterKind === 'FOCUS'}">重点关注 (${focusCount})</button>
            <button type="button" data-master-kind="REAL" aria-pressed="${masterKind === 'REAL'}">真实物料 (${realCount})</button>
            <button type="button" data-master-kind="KIT" aria-pressed="${masterKind === 'KIT'}">${icon('kit')} 虚拟材料包 (${kitCount})</button>
          </div>
        </div>
        <div class="panel-controls">
          ${matrix?'':placePicker(data,'masterPlace',place)}
          <input data-suggest="" autocomplete="off" id="master-q" type="search" placeholder="料号、图号、名称、别名或项目" value="${escapeHtml(state.filters.masterQuery || '')}">
          ${q||place!=='主仓库'||(!matrix&&masterKind!=='ALL') ? '<button type="button" data-reset-page="master">重置筛选</button>' : ''}
          <button type="button" class="ghost-btn sm" data-stock-export ${realCount&&masterKind!=='KIT'?'':'disabled title="当前没有可导出的实物物料"'}>导出库存 Excel</button>
          <button type="button" class="ghost-btn sm" id="btn-add-bom">配置 BOM</button>
          <button type="button" class="ghost-btn sm" id="btn-add-kit">${icon('kit')} 新建材料包</button>
          <button type="button" id="btn-add-item" class="primary">${icon('plus')} 新建料号</button>
        </div>
      </header>
      ${matrix?stockMatrix(items,inv.byItemMap):`      <div class="table-scroll">
        <table class="master-table">
          <thead>
            <tr>
              <th class="master-col-item">物料名称 / 料号</th>
              <th class="master-col-cat">分类 / 项目</th>
              <th class="num-col stock-status-head master-col-stock">${place==='主仓库'?'库存概况':escapeHtml(placeName(place))+'库存'}</th>
              <th class="master-col-bom">BOM 结构</th>
              <th class="master-col-note">状态 / 备注</th>
              <th class="master-col-actions">操作</th>
            </tr>
          </thead>
          <tbody>
            ${items.map(it => {
              const tm = ITEM_TYPE_META[it.Item_Type] || { label: it.Item_Type };
              const stock = inv.byItemMap.get(it.Item_ID);
              const qty = placeQty(stock, place);
              const safety = Number(it.Safety_Stock ?? 0);
              const bomCount = (bomByParent[it.Item_ID] || []).length;
              const isFocus = it.Is_Key_Focus === true || String(it.Is_Key_Focus).toUpperCase() === 'TRUE';
              const isDeprecated = it.Status === 'Deprecated';
              const isSelected = state.inspected?.kind === 'item' && state.inspected?.id === it.Item_ID;
              const isKit = it.Item_Type === 'KIT';
              const stockState = isKit || isDeprecated ? 'ok' : (qty < 0 ? 'critical' : (safety > 0 && qty < safety ? 'low' : 'ok'));
              const rowAlert = stockState === 'critical' ? 'critical' : (stockState === 'low' ? 'low' : '');
              const subMeta = [it.Item_ID, it.Drawing_Number].filter(Boolean).join(' · ');
              const menuId = `master-menu-${escapeHtml(String(it.Item_ID).replace(/[^a-zA-Z0-9_-]/g, '_'))}`;
              return `
                <tr class="clickable-row ${isDeprecated ? 'is-closed' : ''} ${isKit ? 'is-kit-row' : ''}"
                    data-inspect-kind="item"
                    data-inspect-id="${escapeHtml(it.Item_ID)}"
                    data-selected="${isSelected}"${rowAlert ? ` data-alert="${rowAlert}"` : ''}>
                  <td class="master-col-item">
                    <div class="item-cell">
                      <span class="item-thumb-slot" aria-hidden="true">${thumb(it.Item_ID)}</span>
                      <div class="item-cell-text">
                        <div class="master-item-head">
                          ${isKit ? `<span class="bom-type-pill mono" data-type="KIT">${icon('kit')} 材料包</span>` : ''}
                          <button type="button" class="title-link master-item-title" data-inspect-kind="item" data-inspect-id="${escapeHtml(it.Item_ID)}" title="${escapeHtml([it.Item_Name, it.Alias_Names ? '别名：' + it.Alias_Names : ''].filter(Boolean).join(' · '))}">${escapeHtml(it.Item_Name)}</button>
                          ${isFocus ? `<span class="focus-item-pill">重点</span>` : ''}
                        </div>
                        <div class="item-meta-codes mono muted" title="${escapeHtml(subMeta)}">
                          <span>${escapeHtml(subMeta)}</span>
                        </div>
                      </div>
                    </div>
                  </td>
                  <td class="mono muted master-col-cat">
                    <div>${escapeHtml(tm.label)}</div>
                    <div class="master-cat-proj">${escapeHtml(it.Project_Code || '通用')}</div>
                  </td>
                  <td class="num-col stock-status-cell master-col-stock">
                    ${isKit
                      ? `<span class="bom-kit-badge">虚拟包 · 不计库存</span>`
                      : (place==='主仓库'
                        ? `<div class="stock-compare">
                             <div class="stock-compare-metric is-current">
                               <span>现存</span>
                               <strong data-level="${stockState}">${qty}<small>${escapeHtml(it.Unit || 'pcs')}</small></strong>
                             </div>
                             <div class="stock-compare-divider" aria-hidden="true"></div>
                             <div class="stock-compare-metric is-safety">
                               <span>安全</span>
                               <strong>${safety > 0 ? safety : '—'}</strong>
                             </div>
                           </div>`
                        : `<div class="stock-place-qty"><strong>${qty}</strong><span>${escapeHtml(it.Unit || 'pcs')}</span></div>`)}
                  </td>
                  <td class="mono muted master-col-bom">
                    <button type="button" class="master-bom-link" data-kit="${escapeHtml(it.Item_ID)}">${bomCount ? `${bomCount} 项子件` : '—'}</button>
                  </td>
                  <td class="master-col-note" title="${escapeHtml([isDeprecated ? '已停用' : '启用', it.Notes || ''].filter(Boolean).join(' · '))}">
                    ${isDeprecated ? `<span class="status-inline" data-state="deprecated"><span class="status-dot" aria-hidden="true"></span><span>已停用</span></span>` : ''}
                    ${it.Notes ? `<span class="muted master-note-text">${escapeHtml(it.Notes)}</span>` : (isDeprecated ? '' : '<span class="muted">—</span>')}
                  </td>
                  <td class="master-col-actions">
                    <div class="master-actions-wrap">
                      <button type="button" class="order-more" popovertarget="${menuId}" aria-label="更多操作">⋯</button>
                      <div class="order-menu master-row-menu" id="${menuId}" popover="auto">
                        <button type="button" class="row-action-btn" data-edit-item="${escapeHtml(it.Item_ID)}">编辑资料</button>
                        <button type="button" class="row-action-btn" data-kit="${escapeHtml(it.Item_ID)}">${bomCount ? `查看 / 编辑 BOM (${bomCount})` : '配置 BOM'}</button>
                      </div>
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

export function renderBomView(data,state){
  const {scope,q,inv,place}=masterSelection(data,{...state,filters:{masterPlace:state.filters.bomPlace,masterQuery:state.filters.bomQuery}});
  const {itemsById}=buildIndex(data);
  const all=data.BOM_Recipe||[];
  // Scope selects assemblies. Follow all descendant links, including shared subassemblies.
  const parents=new Map(),children=new Map(),ids=new Set();
  for(const {Parent_Item_ID:p,Child_Item_ID:c} of all){
    if(!parents.has(c))parents.set(c,[]);
    if(!children.has(p))children.set(p,[]);
    parents.get(c).push(p);children.get(p).push(c);
    if(scope==='ALL'||matchesScope(itemsById[p]?.Project_Code,scope))ids.add(p);
  }
  if(q){
    const hits=new Set(Object.values(itemsById).filter(it=>matches(itemText(it),q)).map(it=>it.Item_ID));
    for(const id of hits)for(const p of parents.get(id)||[])hits.add(p);
    for(const id of ids)if(!hits.has(id))ids.delete(id);
  }
  for(const id of ids)for(const c of children.get(id)||[])ids.add(c);
  const rawRecipes=all.filter(r=>ids.has(r.Parent_Item_ID));
  const groupedByParent=new Map();
  for(const r of rawRecipes){
    if(!groupedByParent.has(r.Parent_Item_ID))groupedByParent.set(r.Parent_Item_ID,[]);
    groupedByParent.get(r.Parent_Item_ID).push(r);
  }
  const recipes=[];
  for(const [pid,list] of groupedByParent)recipes.push(...sortBomChildren(pid,list));

  const bomViewMode = state.filters.bomView || 'split';
  const parentIds = Array.from(groupedByParent.keys());
  const customOrder = loadBomTreeOrder();
  if (customOrder.length) {
    const rank = new Map(customOrder.map((id, i) => [id, i]));
    parentIds.sort((a, b) => (rank.has(a) ? rank.get(a) : 999999) - (rank.has(b) ? rank.get(b) : 999999));
  }
  const activeParentId = (state.filters.bomSelectedParent && groupedByParent.has(state.filters.bomSelectedParent))
    ? state.filters.bomSelectedParent
    : (parentIds[0] || '');
  const activeParent = activeParentId ? (itemsById[activeParentId] || {}) : null;
  const activeChildren = activeParentId ? sortBomChildren(activeParentId, groupedByParent.get(activeParentId) || []) : [];

  const renderSplitView = () => {
    if (!parentIds.length) {
      return `<div class="panel-body"><p class="muted" style="padding:0.5rem 0;">当前项目范围下暂无组装配方。</p></div>`;
    }
    const isParentKit = activeParent?.Item_Type === 'KIT';
    const parentStock = inv.byItemMap.get(activeParentId);
    const parentQty = placeQty(parentStock, place);
    const assemblableSets = parentStock?.assemblableQty ?? 0;

    return `
      <div class="bom-split">
        <aside class="bom-split-nav" aria-label="父件与材料包目录">
          ${parentIds.map(pid => {
            const p = itemsById[pid] || {};
            const isKit = p.Item_Type === 'KIT';
            const cnt = (groupedByParent.get(pid) || []).length;
            const active = pid === activeParentId;
            return `
              <div role="button" tabindex="0" class="bom-split-item ${active ? 'is-active' : ''}" data-movable="bom-roots" data-move-id="${escapeHtml(pid)}" data-bom-select-parent="${escapeHtml(pid)}" aria-current="${active ? 'true' : 'false'}">
                ${grip('移动父件或材料包')}
                <div class="bom-split-item-main">
                  <div class="bom-split-item-title">
                    ${isKit ? `<span class="bom-type-pill mono" data-type="KIT">KIT</span>` : (p.Item_Type ? `<span class="bom-type-pill mono" data-type="${escapeHtml(p.Item_Type)}">${escapeHtml(p.Item_Type)}</span>` : '')}
                    <span class="bom-parent-name" title="${escapeHtml(p.Item_Name || pid)}">${escapeHtml(p.Item_Name || pid)}</span>
                  </div>
                  <div class="mono muted" style="font-size:11px;">${escapeHtml(pid)}</div>
                </div>
                <span class="bom-split-count mono">${cnt}</span>
              </div>
            `;
          }).join('')}
        </aside>
        <div class="bom-split-detail">
          <div class="bom-split-head">
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;">
                ${isParentKit ? `<span class="bom-type-pill mono" data-type="KIT">${icon('kit')} 虚拟材料包</span>` : (activeParent?.Item_Type ? `<span class="bom-type-pill mono" data-type="${escapeHtml(activeParent.Item_Type)}">${escapeHtml(activeParent.Item_Type)}</span>` : '')}
                <button type="button" class="title-link" style="font-size:15px;" data-inspect-kind="item" data-inspect-id="${escapeHtml(activeParentId)}">${thumb(activeParentId)}${escapeHtml(activeParent?.Item_Name || activeParentId)}</button>
              </div>
              <div class="mono muted" style="font-size:12px;margin-top:0.2rem;">
                ${escapeHtml([activeParentId, activeParent?.Drawing_Number, activeParent?.Project_Code].filter(Boolean).join(' · '))}
                ${isParentKit ? ' · 虚拟包（可展开导入）' : ` · ${escapeHtml(placeName(place))}现存 ${parentQty}${place === '主仓库' ? ` · 齐套可组 ${assemblableSets} 套` : ''}`}
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:0.35rem;flex-wrap:wrap;">
              <button type="button" class="row-action-btn" data-print-bom="${escapeHtml(activeParentId)}">打印 / PDF</button>
              <button type="button" class="row-action-btn" data-clone-kit="${escapeHtml(activeParentId)}">复制配方</button>
              <button type="button" class="row-action-btn" data-kit="${escapeHtml(activeParentId)}">编辑子件</button>
            </div>
          </div>
          <div class="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>子料名称与料号</th>
                  <th class="num-col">单套定额</th>
                  <th class="num-col">${escapeHtml(placeName(place))}现存</th>
                  <th>齐套状态</th>
                  <th>备注</th>
                </tr>
              </thead>
              <tbody>
                ${activeChildren.map(b => {
                  const child = itemsById[b.Child_Item_ID] || {};
                  const opt = b.Is_Optional === true || String(b.Is_Optional).toUpperCase() === 'TRUE';
                  const isChildKit = child.Item_Type === 'KIT';
                  const cQty = placeQty(inv.byItemMap.get(b.Child_Item_ID), place);
                  const need = Number(b.Qty_Per_Unit || 0);
                  const canSets = need > 0 ? Math.floor(Math.max(0, cQty) / need) : 0;
                  const statusBadge = isChildKit
                    ? `<span class="bom-kit-badge">虚拟子包</span>`
                    : (opt
                        ? `<span class="muted">可选配</span>`
                        : (b.Supply_Mode === 'SUPPLIER'
                            ? `<span class="muted">供应商自备</span>`
                            : (canSets > 0
                                ? `<span class="mono" style="color:var(--sage);font-weight:600;">齐套 · 可配 ${canSets} 套</span>`
                                : `<span class="mono bom-shortage">缺料（需 ${need}）</span>`)));
                  return `
                    <tr data-movable="bom-children:${escapeHtml(activeParentId)}" data-move-id="${escapeHtml(b.Child_Item_ID)}">
                      <td>
                        ${grip('移动 BOM 子料')}
                        <div class="item-cell">
                          <span class="item-thumb-slot" aria-hidden="true">${thumb(b.Child_Item_ID)}</span>
                          <div class="item-cell-text">
                            <div style="display:flex;align-items:center;gap:0.35rem;flex-wrap:wrap;">
                              ${isChildKit ? `<span class="bom-type-pill mono" data-type="KIT">KIT</span>` : ''}
                              <button type="button" class="title-link" data-inspect-kind="item" data-inspect-id="${escapeHtml(b.Child_Item_ID)}">${escapeHtml(child.Item_Name || b.Child_Item_ID)}</button>
                              ${opt ? `<span class="bom-opt-tag">可选</span>` : ''}
                              ${b.Supply_Mode === 'SUPPLIER' ? `<span class="bom-opt-tag">自备</span>` : ''}
                            </div>
                            <div class="item-meta-codes mono muted">
                              <span class="item-code-slot">料号：${escapeHtml(b.Child_Item_ID)}</span>
                              <span class="item-draw-slot">图号：${escapeHtml(child.Drawing_Number || '—')}</span>
                            </div>
                            ${child.Alias_Names ? `<div class="item-meta-alias muted" title="别名：${escapeHtml(child.Alias_Names)}">别名：${escapeHtml(child.Alias_Names)}</div>` : ''}
                          </div>
                        </div>
                      </td>
                      <td class="mono num-col"><strong>${escapeHtml(b.Qty_Per_Unit)}</strong> <span class="unit-dim">${escapeHtml(child.Unit || 'pcs')}</span></td>
                      <td class="mono num-col">${isChildKit ? '<span class="muted">—</span>' : `<strong>${cQty}</strong> <span class="unit-dim">${escapeHtml(child.Unit || 'pcs')}</span>`}</td>
                      <td>${statusBadge}</td>
                      <td class="muted" style="font-size:12px;">${escapeHtml(child.Notes || b.Notes || '—')}</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  };

  return `
    <section class="panel">
      <div class="page-sticky-head">
        <header class="panel-head">
          <div class="panel-title-wrap">
            <span class="section-chip">BOM-RECIPE</span>
            <h2>BOM 配方 (${recipes.length})</h2>
            <div class="pill-bar" role="group" aria-label="BOM 配方展现方式">
              <button type="button" data-bom-view="split" aria-pressed="${bomViewMode === 'split'}">双栏结构</button>
              <button type="button" data-bom-view="tree" aria-pressed="${bomViewMode === 'tree'}">树状总览</button>
              <button type="button" data-bom-view="table" aria-pressed="${bomViewMode === 'table'}">明细表</button>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;">
            ${bomViewMode === 'tree' && recipes.length ? `
              <button type="button" class="ghost-btn sm" data-bom-collapse-all="1">全部收起</button>
              <button type="button" class="ghost-btn sm" data-bom-collapse-all="0">全部展开</button>
            ` : ''}
            ${((bomViewMode === 'tree' || bomViewMode === 'split') && loadBomTreeOrder().length) || (bomViewMode === 'table' && localRowOrder(state.config, 'bom-table').length)
              ? `<span class="sequence-inline">手动排序 · ${sortCaption(bomViewMode === 'table' ? 'bom-table' : 'bom-roots')} <button type="button" class="ghost-btn sm" id="btn-reset-bom-order">恢复默认排序</button></span>`
              : ''}
            <span class="muted" style="font-size:12px;">${bomViewMode === 'split' ? '左侧切换父件/材料包，右侧直览定额与齐套' : (bomViewMode === 'tree' ? '拖动卡片可交换位置，点击 ▾/▸ 自由收缩子树' : '编辑料号可批量维护子件')}</span>
          </div>
        </header>
        <div class="panel-controls" style="padding:10px 16px;flex-wrap:wrap;border-bottom:1px solid var(--border-hairline);">
          <input data-suggest="" autocomplete="off" id="bom-q" type="search" placeholder="搜索父件、子料、料号、图号或别名" value="${escapeHtml(state.filters.bomQuery||'')}">
          ${placePicker(data,'bomPlace',place)}
          ${q||place!=='主仓库'?'<button data-reset-page="bom">重置筛选</button>':''}
          <button id="btn-add-kit">${icon('kit')} 新建材料包</button>
          <button id="btn-add-bom" class="primary">${icon('plus')} 配置 BOM</button>
        </div>
      </div>
      ${bomViewMode === 'split' ? renderSplitView() : (bomViewMode === 'tree' ? `
        <div class="panel-body">
          ${renderBomTree(recipes, itemsById, inv.byItemMap, place, Boolean(q))}
        </div>
      ` : `
      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>配方 ID</th>
              <th>父项成品 / 模组 (Parent)</th>
              <th>消耗子料 (Child)</th>
              <th>单套定额</th>
              <th>选配属性</th>
              <th>推荐配置 / 备注</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            ${recipes.length ? sortedRows(recipes, 'bom-table', b => b.Recipe_ID, state.config).map(b => {
              const parent = itemsById[b.Parent_Item_ID];
              const child = itemsById[b.Child_Item_ID];
              const opt = b.Is_Optional === true || String(b.Is_Optional).toUpperCase() === 'TRUE';
              return `
                <tr data-movable="bom-table" data-move-id="${escapeHtml(b.Recipe_ID)}">
                  <td class="mono muted">${grip('移动 BOM 明细')}${escapeHtml(b.Recipe_ID)}</td>
                  <td>
                    <div class="item-cell">
                      <span class="item-thumb-slot" aria-hidden="true">${thumb(b.Parent_Item_ID)}</span>
                      <div class="item-cell-text">
                        <button type="button" class="title-link" data-inspect-kind="item" data-inspect-id="${escapeHtml(b.Parent_Item_ID)}">
                          ${escapeHtml(parent?.Item_Name || b.Parent_Item_ID)}
                        </button>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div class="item-cell">
                      <span class="item-thumb-slot" aria-hidden="true">${thumb(b.Child_Item_ID)}</span>
                      <div class="item-cell-text">
                        <button type="button" class="title-link" data-inspect-kind="item" data-inspect-id="${escapeHtml(b.Child_Item_ID)}">
                          ${escapeHtml(child?.Item_Name || b.Child_Item_ID)}
                        </button>
                        <div class="item-meta-codes mono muted">
                          <span class="item-code-slot">料号：${escapeHtml(b.Child_Item_ID)}</span>
                          <span class="item-draw-slot">图号：${escapeHtml(child?.Drawing_Number || '—')}</span>
                        </div>
                        ${child?.Alias_Names ? `<div class="item-meta-alias muted" title="别名：${escapeHtml(child.Alias_Names)}">别名：${escapeHtml(child.Alias_Names)}</div>` : ''}
                      </div>
                    </div>
                  </td>
                  <td class="mono">${b.Supply_Mode === 'SUPPLIER' ? '供应商自备 · ' : ''}${escapeHtml(b.Qty_Per_Unit)} ${escapeHtml(child?.Unit || 'pcs')}</td>
                  <td class="muted">${opt ? '可选配' : '必选件'}</td>
                  <td class="muted">${escapeHtml(child?.Notes || b.Notes || '—')}</td>
                  <td>
                    <div style="display:flex;gap:0.28rem;">
                      <button class="row-action-btn" data-print-bom="${escapeHtml(b.Parent_Item_ID)}">打印 / PDF</button>
                      <button type="button" class="row-action-btn" data-edit-bom="${escapeHtml(b.Recipe_ID)}">编辑整套</button>
                      <button type="button" class="row-action-btn" data-del-bom="${escapeHtml(b.Recipe_ID)}">移除</button>
                    </div>
                  </td>
                </tr>
              `;
            }).join('') : `<tr><td colspan="7" class="muted">当前项目范围下暂无组装配方。</td></tr>`}
          </tbody>
        </table>
      </div>
      `)}
    </section>
  `;
}
