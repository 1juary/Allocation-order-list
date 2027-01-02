import {requirementLabel} from './reservations.js?v=reserve56';
import {stockLabel} from './stockDimensions.js?v=reserve56';
import {openLotCatalog} from './components/lotCatalog.js?v=lot62';
import {openRevisionModal} from './components/revisionModal.js?v=rev57';
import {helpDot} from './components/helpDot.js?v=drawer61';
import {installLoans} from './components/loanView.js?v=reserve56';
import {bindLoanForm} from './components/loanForm.js?v=reserve56';
import {bindTransfer,transferItems,checkTransfer} from './transfer.js?v=rev58';
import {syncSortState,installSharedSort,confirmReset} from './sharedSort.js';
import {employeeDirectory,senderFields,bindSender} from './components/employees.js?v=drawer61';
import './components/drawerHelp.js?v=drawer61';
import {bindDestination,bindReturn} from './routing.js?v=reserve56';
import {possibleRepeat} from './receiving.js?v=qa45';
import {rememberOutboundRows, composeOutboundRows} from './outboundDraft.js';
import {bindFormDraft, suspendFormDraft} from './draftUi.js?v=reserve56';
import {listDrafts, saveDraft, removeDraft} from './formDrafts.js?v=r3fix1';
import {bindReceiptLinks} from './components/receiptLinks.js?v=lot62';
import {bindInboundAttributes,readInboundAttributes} from './inboundAttributes.js?v=reserve56';
import {syncStockLotSelect} from './stockLots.js?v=reserve56';
import {holderStock} from './shipping.js?v=reserve56';
import {bindMoves,grip,lineView,rememberRows,hasLineOrder,sortedRows} from './rowMove.js?v=sort36';
import {bindOrderSequence,reorder} from './orderSequence.js?v=sort36';
import {openCancellation,openOrderCancellation} from './cancellation.js';
import {beginWrite,rememberForm,writeSource} from './writeFeedback.js?v=lot62';
import {installPhotos,thumb,photoButton,managePhotos,album} from './photos.js';
import {installAssist,copyDraft,remember,glossary} from './assist.js?v=reserve56';
import {watchImpact,drawerPayload,fillRemaining,deductionPreview} from './impact.js?v=reserve56';
import {openIssueNote,issueEligibility} from './components/issueNote.js?v=reserve56';
import {openProduction} from './components/productionModal.js?v=reserve56';
import {itemText, matches, resolveDeductLotTag, validateBatchDeductions, availableLots, inStockLots} from './search.js?v=reserve56';
import { icon } from './icons.js';
import { eligibleHandoverLine, openHandoverNote } from './components/handoverNote.js?v=drawer61';
import {pending,openReminder} from './components/reminder.js?v=prep1';
import { recipeLines } from './bom.js';
import { openRecipeEditor } from './components/bomEditor.js?v=scrap52';
import { businessDate, eligibleLine } from './dispatch.js?v=reserve56';
import { openDelivery, reprintShipment } from './components/deliveryNoteModal.js?v=reserve56';
import { initOrderSender, shipmentCorrections, missingSenderFields } from './senderInfo.js?v=drawer56';
import { installLookups, bindListKeys } from './components/lookup.js?v=prep1';
import { bindSubcontract } from './components/subcontractModal.js?v=reserve56';
import { callGas } from './api.js';
import { resolveFixedLocation, placeName, scrapRemaining } from './warehouse.js?v=scrap52';
import { deductTagPlaceholder, renderActionDrawer, renderAssyComponentRow, renderParcelItemRow } from './components/actionDrawer.js?v=conv56';
import { renderOrderPortalHtml } from './components/orderPortal.js?v=r7cpo1';
import { buildCommandEntries, renderCommandResults } from './components/commandPalette.js?v=cmd3';
import { renderInspectorContent } from './components/inspectorDrawer.js?v=reserve56';
import {
  bindDynamicOrderModal,
  bindItemDupGuard,
  bindItemModalForm,
  renderNewItemFormHtml,
  renderOrderModalHtml
} from './components/orderModal.js?v=reserve56';
import {
  cleanLotTag,
  computeDashboardMetrics,
  escapeHtml,
  extractProjectScopes,
  parseNum
} from './model.js?v=reserve56';
import { morphInnerHTML } from './morph.js';
import { createStore, queueMatches } from './store.js?v=rev57';
import { lockFormOnce, withButtonLock } from './submitLock.js';
import { renderDashboardView } from './views/dashboardView.js?v=reserve56';
import { renderLedgerView } from './views/ledgerView.js?v=reserve56';
import {openBomPrint} from './components/bomPrint.js?v=sort36';
import { loadBomCollapsed, loadBomTreeOrder, renderBomView, renderMasterView, saveBomCollapsed, saveBomTreeOrder } from './views/masterView.js?v=lot62';
import { renderOrdersView } from './views/ordersView.js?v=reserve56';
import { exportReport } from './shipmentReport.js?v=prep1';
import { loadPartnerOrder, renderPartnersView, savePartnerOrder } from './views/partnersView.js?v=sort36';
import { syncBadge } from './syncState.js?sync46';
import { createBackgroundSync, BACKGROUND_SYNC_INTERVAL_MS } from './backgroundSync.js?sync46';
import { popoverPosition } from './components/filterPopover.js?v=drawer61';
import { renderCustomerPOFormHtml, bindCustomerPOForm, renderConversionFormHtml, bindConversionForm } from './components/customerPOModal.js?v=prep1';
import { openShipmentOrdersForPo } from './customerPO.js?v=r7cpo1';

const ROUTES = {
  dashboard: ['EXECUTIVE & OPS', '总览驾驶舱', renderDashboardView],
  orders: ['EXECUTIVE & OPS', '需求与订单', renderOrdersView],
  partners: ['EXECUTIVE & OPS', '客户与伙伴', renderPartnersView],
  ledger: ['TRACE & MASTER', '库存流水', renderLedgerView],
  master: ['TRACE & MASTER', '料号管理', renderMasterView],
  bom: ['TRACE & MASTER','BOM 配方',renderBomView]
};

const PAINT_CACHE_KEY = 'allocation_workbench_dom_paint_v12';

let activeItemContext = { itemId: '', place: '' };
let suppressInspectorContextClear = false;
let backgroundSync = null;
let deferredBackgroundRender = false;

function hasProtectedEditor() {
  return Boolean(document.querySelector('#action-drawer[open], #modal-dialog[open], #settings-dialog[open]'));
}

function flushDeferredBackgroundRender() {
  if (!deferredBackgroundRender || hasProtectedEditor()) return;
  deferredBackgroundRender = false;
  renderShell();
  backgroundSync?.sync();
}

function currentInspectedItemId() {
  return store.state.inspected?.kind === 'item' ? (store.state.inspected.id || '') : '';
}

const store = createStore((_, meta = {}) => {
  if (meta.syncStatusOnly) {
    syncSortState();
    renderSyncStatusBar();
    backgroundSync?.sync();
    return;
  }
  // A silent poll may replace state.data, but never repaint beneath an unsaved form.
  if (meta.background && hasProtectedEditor()) {
    deferredBackgroundRender = true;
    renderSyncStatusBar();
    backgroundSync?.sync();
    return;
  }
  deferredBackgroundRender = false;
  renderShell();
  backgroundSync?.sync();
}, {
  beginWrite,writeSource,
  onSyncError: (err, label, rolledBack) => {
    if (rolledBack) {
      toast(`${label || '操作'}未通过云端校验，已自动回滚：${err?.message || '未知错误'}`, 'error');
    } else {
      toast(`${label || '操作'}已本地生效，但云端同步暂未完成（已加入待补传队列）`, 'info');
    }
  }
});

const paintLoans=installLoans(store,renderShell,openCenterModal,openActionDrawer,toast,lockFormOnce);
installSharedSort(store,toast);
installLookups(()=>store.state);

function toast(msg, kind = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  document.getElementById('toast-container')?.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

/* ==================== Shell & View Rendering ==================== */

function renderSyncStatusBar() {
  document.getElementById('action-drawer-form')?.dispatchEvent(new Event('shipment-schema'));
  const { state } = store;
  const modeBtn = document.getElementById('mode-btn');
  const modeLabel = document.getElementById('mode-label');
  const qBadge = document.getElementById('queue-badge');
  const badge = syncBadge(state);
  modeBtn.dataset.kind = badge.kind;
  modeBtn.title = deferredBackgroundRender ? '后台已取得新数据，关闭当前表单后更新视图' : badge.detail;
  modeBtn.setAttribute('aria-label', `同步状态：${badge.label}`);
  modeLabel.textContent = badge.label;
  qBadge.textContent = String(state.queue.length);
  qBadge.hidden = state.queue.length === 0;
  renderSyncPopover();
}

let paintSnapshotTimer = null;
function schedulePaintSnapshot() {
  if (paintSnapshotTimer) return;
  const run = () => {
    paintSnapshotTimer = null;
    savePaintSnapshot();
  };
  if (typeof window.requestIdleCallback === 'function') {
    paintSnapshotTimer = window.requestIdleCallback(run, { timeout: 400 });
  } else {
    paintSnapshotTimer = setTimeout(run, 200);
  }
}

function savePaintSnapshot() {
  const { state } = store;
  if (state.initialLoading) return;
  const snapshot=document.getElementById('app-main').cloneNode(true);
  snapshot.querySelectorAll('img[data-photo]').forEach(el=>el.removeAttribute('src'));
  try {
    sessionStorage.setItem(PAINT_CACHE_KEY, JSON.stringify({
      route: state.route,
      kicker: document.getElementById('route-kicker')?.textContent || '',
      title: document.getElementById('route-title')?.textContent || '',
      modeKind: state.mode === 'live' && !state.lastError ? 'live' : 'mock',
      modeLabel: state.mode === 'live' ? (state.lastError ? '同步异常 (显示缓存)' : state.schemaVersion ? `已连接 GAS ${state.schemaVersion}` : '待核对 GAS 版本') : '本地演示模式',
      openCount: Number(document.getElementById('nav-open-orders')?.textContent || 0),
      scopeHtml: document.getElementById('scope-pills')?.innerHTML || '',
      mainHtml: snapshot.innerHTML,
      scrollY: window.scrollY
    }));
  } catch (_) {}
}

function startDocument(kind){
  const f=store.state.filters;
  if(kind==='issue'&&f.orderView==='board')f.orderView='table';
  f.dnKind=kind;
  f.dnSelectMode=true;
  f.dnSelectedLines=[];
  f.dnScope=documentScope(f);
  renderShell();
  if(kind==='in'){
    const data=store.state.data;
    const query=f.orderQuery?.trim();
    const matched=new Set(query?(data.Item_Master||[]).filter(item=>matches(itemText(item),query)).map(item=>item.Item_ID):[]);
    const lines=new Map(data.Order_Line.map(l=>[l.Order_Line_ID,l]));
    const visible=Array.from(document.querySelectorAll('[data-dn-toggle-line]'),el=>el.dataset.dnToggleLine);
    const byItem=visible.filter(id=>matched.has(lines.get(id)?.Item_ID));
    f.dnSelectedLines=byItem.length?byItem:visible;
    if(!f.dnSelectedLines.length) toast('当前范围没有可列入催交单的采购、零采或委外明细','info');
    renderShell();
  }
}
document.addEventListener('change',e=>{
  if(e.target.dataset.shipping){
    const filters=store.state.filters;
    filters.shipping={...filters.shipping,[e.target.dataset.shipping]:e.target.value.trim()};
    renderShell();
    return;
  }
  if(e.target.id==='order-status-filter'){
    store.state.filters.orderStatus=e.target.value;
    renderShell();
    return;
  }
  if(e.target.id==='order-category-filter'){
    store.state.filters.orderCategory=e.target.value;
    store.state.filters.shipping={};
    renderShell();
    return;
  }
  if(e.target.id==='scope-select'){
    changeScope(e.target.value);
    return;
  }
  const key=e.target.dataset.warehouse;
  if(key==='drawer'&&store.state.inspected){
    store.state.inspected.place=e.target.value;
    renderShell();
  }else if(['ledgerPlace','masterPlace','bomPlace','orderPlace'].includes(key)){
    store.state.filters[key]=e.target.value;
    renderShell();
  }
  if(e.target.id==='dn-kind' && e.target.value) startDocument(e.target.value);
});

function changeScope(scope){
  if(store.state.scope!==scope && store.state.filters.dnSelectedLines?.length){
    store.state.filters.dnSelectedLines=[];
    toast('切换项目，已清空单据勾选','info');
  }
  store.state.scope=scope;
  renderShell();
}

document.addEventListener('beforetoggle',e=>{
  const pop=e.target;
  if(pop.matches?.('.filter-popover')&&e.newState==='open'){
    const trigger=document.querySelector(`[data-filter-trigger="${CSS.escape(pop.id)}"]`);
    placeFilterPopover(pop,trigger);
  }
},true);
document.addEventListener('toggle',e=>{
  const menu=e.target;
  if(menu.matches?.('.filter-popover')){
    const trigger=document.querySelector(`[data-filter-trigger="${CSS.escape(menu.id)}"]`);
    trigger?.setAttribute('aria-expanded',String(e.newState==='open'));
    if(e.newState==='open')placeFilterPopover(menu,trigger);
    return;
  }
  if(e.newState!=='open'||!menu.matches?.('.order-menu'))return;
  const rect=menu.previousElementSibling.getBoundingClientRect();
  menu.style.left=Math.max(8,rect.right-menu.offsetWidth)+'px';
  menu.style.top=(rect.bottom+menu.offsetHeight+10>innerHeight
    ? Math.max(8,rect.top-menu.offsetHeight-4) : rect.bottom+4)+'px';
},true);
function closeOrderMenu(){
  document.querySelector('.order-menu:popover-open')?.hidePopover();
}
window.addEventListener('resize',closeOrderMenu);
window.addEventListener('resize',()=>{
  document.querySelectorAll('.filter-popover:popover-open').forEach(pop=>{
    const trigger=document.querySelector(`[data-filter-trigger="${CSS.escape(pop.id)}"]`);
    placeFilterPopover(pop,trigger);
  });
});
document.addEventListener('scroll',e=>{
  if(e.target.matches?.('.order-register .table-scroll'))closeOrderMenu();
  if(e.target===document)document.querySelectorAll('.filter-popover:popover-open').forEach(pop=>pop.hidePopover?.());
},true);

function documentScope(f){
  const base=[store.state.route,store.state.scope,f.orderCategory,f.orderView];
  return JSON.stringify([...base,f.orderDimension]);
}
function placeFilterPopover(pop, trigger) {
  if (!pop || !trigger) return;
  const pos = popoverPosition(trigger.getBoundingClientRect(), {width:innerWidth,height:innerHeight}, 820);
  pop.style.left = pos.left + 'px';
  pop.style.top = pos.top + 'px';
  pop.style.width = pos.width + 'px';
  pop.style.maxHeight = pos.maxHeight + 'px';
}
function syncFilterPopoverState(root=document) {
  root.querySelectorAll('.filter-popover').forEach(pop => {
    const trigger = root.querySelector(`[data-filter-trigger="${CSS.escape(pop.id)}"]`);
    const open = pop.matches(':popover-open');
    trigger?.setAttribute('aria-expanded', String(open));
    if (open) placeFilterPopover(pop, trigger);
  });
}
function renderShell() {
  deferredBackgroundRender = false;
  syncSortState();
  store.state.data=lineView(store.state.data,store.state.config);
  const f=store.state.filters;
  const scope=documentScope(f);
  if(f.dnScope!==scope){
    f.dnScope=scope;
    f.dnSelectMode=false;
    f.dnSelectedLines=[];
  }
  document.body.dataset.page = store.state.route;
  const { state } = store;
  const [kicker, title, renderFn] = ROUTES[state.route] || ROUTES.dashboard;

  document.getElementById('route-kicker').textContent = kicker;
  document.getElementById('route-title').textContent = title;

  document.querySelectorAll('.sidebar nav a').forEach(a => {
    if (a.dataset.route === state.route) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  const scopes = extractProjectScopes(state.data);
  if (!state.initialLoading && state.scope !== 'ALL' && !scopes.some(s => s.toLowerCase() === state.scope.toLowerCase())) {
    state.scope = 'ALL';
  }
  const pillsEl = document.getElementById('scope-pills');
  const nextScopeHtml = scopes.length>4 || scopes.join('').length>36
    ? `<select id="scope-select" aria-label="项目范围"><option value="ALL">全部项目</option>${scopes.map(s=>`<option value="${escapeHtml(s)}" ${state.scope===s?'selected':''}>${escapeHtml(s)}</option>`).join('')}</select>`
    : [
    `<button type="button" data-scope="ALL" aria-pressed="${state.scope === 'ALL'}">全部项目</button>`,
    ...scopes.map(s =>
      `<button type="button" data-scope="${escapeHtml(s)}" aria-pressed="${state.scope === s}">${escapeHtml(s)}</button>`
    )
  ].join('');
  morphInnerHTML(pillsEl, nextScopeHtml);

  const metrics = computeDashboardMetrics(state.data, state.scope);
  const openTotal = metrics.openOutboundCount + metrics.openInboundCount;
  const navCount = document.getElementById('nav-open-orders');
  navCount.textContent = String(openTotal);
  navCount.hidden = openTotal === 0;

  renderSyncStatusBar();
  store.persistUiState();

  const prevWinY = window.scrollY;
  const prevTableScrolls = Array.from(document.querySelectorAll('.table-scroll')).map(el => el.scrollLeft);
  const activeId = document.activeElement?.id;
  const selStart = document.activeElement?.selectionStart;
  const selEnd = document.activeElement?.selectionEnd;

  const appMain = document.getElementById('app-main');
  const nextMainHtml = state.initialLoading
    ? appMain.innerHTML
    : renderFn(state.data, state);

  // S0: 使用原地 DOM 比对（morphInnerHTML）替代整页 innerHTML 重置，更新数字不销毁节点与布局
  if (!state.initialLoading) {
    const openLanes=[...appMain.querySelectorAll('.order-lane')].map(n=>n.open);
    morphInnerHTML(appMain, nextMainHtml);
    if(state.route==='orders')appMain.querySelectorAll('select[data-shipping]').forEach(el=>{
      const k=el.dataset.shipping;
      el.value=f.shipping?.[k]||(k==='group'?'receiver':'');
    });
    paintLoans();
    appMain.querySelectorAll('.order-lane').forEach((n,i)=>{if(i in openLanes && !(n.open && (f.orderQuery || !['ALL','ACTIVE'].includes(f.orderStatus))))n.open=openLanes[i]});
    syncFilterPopoverState(appMain);
  }

  document.querySelectorAll('.table-scroll').forEach((el, idx) => {
    if (prevTableScrolls[idx]) el.scrollLeft = prevTableScrolls[idx];
  });
  if (window.scrollY !== prevWinY) window.scrollTo(0, prevWinY);

  if (activeId) {
    const nextEl = document.getElementById(activeId);
    if (nextEl && typeof nextEl.focus === 'function' && document.activeElement !== nextEl) {
      nextEl.focus({ preventScroll: true });
      if (typeof selStart === 'number' && nextEl.setSelectionRange) {
        nextEl.setSelectionRange(selStart, typeof selEnd === 'number' ? selEnd : selStart);
      }
    }
  }

  // 若右侧检视抽屉处于打开状态，同步原地更新抽屉数据
  const inspDlg = document.getElementById('inspector-drawer');
  if (inspDlg?.open && state.inspected && !state.initialLoading && !inspDlg._draft?.protectEdits?.()) {
    if(inspDlg._draft)suspendFormDraft(inspDlg,{save:true});
    const res = renderInspectorContent(state.data, state.inspected.kind, state.inspected.id,state.inspected.place,state.config);
    document.getElementById('inspector-kicker').textContent = res.kicker;
    document.getElementById('inspector-title').textContent = res.title;
    const container = document.getElementById('inspector-body');
    const expanded = container.querySelector('.history-toggle[aria-expanded=true]');
    const activeTab = container.querySelector('[data-dossier-tab][aria-selected="true"]')?.dataset.dossierTab;
    morphInnerHTML(container, res.html);
    decorateInspectorHeader(container, state.inspected.kind, state.inspected.id);
    if (expanded) container.querySelector('.history-toggle')?.setAttribute('aria-expanded','true');
    if (activeTab) selectDossierTab(container, activeTab);
    if(state.inspected.kind==='shipment')guardUnsavedEdit(inspDlg,container.querySelector('[data-quick-ship-form]'));
    const comm=container.querySelector('[data-quick-comm-form]');
    if(state.inspected.kind==='order'&&comm)bindFormDraft({dialog:inspDlg,form:comm,state,kind:'inspector-comm',action:'inspector-comm',sourceKey:state.inspected.id,title:'商务开票与结算',toast});
  }

  schedulePaintSnapshot();
}

function renderSyncPopover() {
  const { state } = store;
  const badge = syncBadge(state);
  const pop = document.getElementById('sync-popover');
  if (!pop) return;
  pop.innerHTML = `
    <div style="display:grid;gap:0.55rem;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span class="micro-label muted">CONNECTION STATUS</span>
        <span class="tag" data-tone="${badge.kind === 'live' ? 'sage' : badge.kind === 'error' ? 'terracotta' : badge.kind === 'pending' || badge.kind === 'mock' ? 'amber' : 'cobalt'}">${escapeHtml(badge.label)}</span>
      </div>
      <div class="muted" style="font-size:12px;">
        ${state.mode === 'live'
          ? `GAS <strong class="mono">${escapeHtml(state.schemaVersion || '待核对')}</strong> · 最近同步时间: <strong class="mono">${escapeHtml(state.lastSyncAt || '尚未完成')}</strong>`
          : '当前数据仅保存在内存演示沙箱中，点击「连接配置」可绑定你的 Google Sheets。'}
      </div>
      <div class="muted" style="font-size:11.5px;">${escapeHtml(badge.detail)}${deferredBackgroundRender ? '。新数据已收到，关闭当前表单后会更新视图。' : ''}</div>
      ${state.lastError ? `<p class="callout warn">上次连接提示: ${escapeHtml(state.lastError)}</p>` : ''}
      ${state.queue.length ? `
        <div style="border-top:1px solid var(--border-hairline);padding-top:0.5rem;display:grid;gap:0.4rem;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-size:12px;">待同步写入队列 (${state.queue.length})</strong>
            <button type="button" class="primary sm" id="btn-flush-queue">立即重试同步</button>
          </div>
          ${state.queue.map(q => `
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;background:var(--bg-elevated);padding:0.35rem 0.5rem;border-radius:3px;">
              <span><strong>${escapeHtml(q.label)}</strong> <span class="muted">(${escapeHtml(q.createdAt)}) ${queueMatches(q,state.config)?'':q.spreadsheetId?'其他数据库 · 暂停':'来源未确认 · 请核账，已暂停'}</span></span>
              <button type="button" class="ghost-btn sm" data-drop-queue="${escapeHtml(q.id)}">移除</button>
            </div>
          `).join('')}
        </div>
      ` : ''}
    </div>
  `;
}

/* ==================== Inspector Drawer (Read / Provenance) ==================== */

function syncSelectedRowHighlight() {
  const cur = store.state.inspected;
  document.querySelectorAll('#app-main [data-selected]').forEach(el => {
    const k = el.dataset.inspectKind;
    const id = el.dataset.inspectId;
    const match = Boolean(cur && k && id && cur.kind === k && cur.id === id);
    el.dataset.selected = String(match);
  });
}

// Existing records may contain contact details. Guard edits without persisting a local copy.
function guardUnsavedEdit(dialog, form) {
  if (!form) return;
  dialog._draft?.dispose?.();
  const values = () => JSON.stringify(Array.from(form.elements)
    .filter(el=>el.matches('input,select,textarea'))
    .map(el=>[el.name,el.value,el.checked]));
  const original = values();
  const cancel = e => { e.preventDefault(); guard.requestClose(); };
  const guard = {
    dirty:()=>original!==values(),
    protectEdits:()=>guard.dirty(),
    allowDiscard:()=>!guard.dirty()||confirm('修改尚未保存，确定放弃本次填写并关闭？'),
    requestClose(){
      if (!guard.allowDiscard()) return;
      guard.dispose(); dialog.close();
    },
    dispose(){
      dialog.removeEventListener('cancel',cancel);
      if(dialog._draft===guard)delete dialog._draft;
    },
    commit(){guard.dispose()},
    saveSilently(){}
  };
  dialog._draft=guard;
  dialog.addEventListener('cancel',cancel);
}
function showDrawer(dlg) {
  if (dlg.open) return;
  if (dlg.id === 'inspector-drawer' && desktopDetails.matches) dlg.show();
  else dlg.showModal();
}

function decorateInspectorHeader(body, kind, id) {
  if(kind==='shipment'&&(store.state.mode!=='live'||Number(store.state.schemaVersion)>=3.5)){
    const form=body.querySelector('[data-quick-ship-form]');
    const s=store.state.data.Shipment_Header.find(x=>x.Shipment_ID===id);
    if(form&&s?.Direction==='OUTBOUND'){
      const fields={Ship_To_Company:'实际收货公司',Ship_To_Name:'收货人',Ship_To_Phone:'收货电话'};
      form.insertAdjacentHTML('afterbegin',`<details style="grid-column:1/-1"><summary>补录或更正收发信息（保存前请核实）</summary>
        ${senderFields(store.state.data,s)}
        ${Object.entries(fields).map(([k,label])=>`<label class="field">${label}<input name="${k}" maxlength="180" value="${escapeHtml(s[k]||'')}"></label>`).join('')}
      </details>`);
      bindSender(form,store.state.data);
    }
  }
  const data = store.state.data;
  const copyActions = [];
  if (kind === 'item') {
    copyActions.push(`<button type="button" class="sm assist-copy" data-clip="${escapeHtml(id)}" title="${escapeHtml(id)}">复制料号</button>`);
    const item = (data.Item_Master || []).find(i => i.Item_ID === id);
    if (item?.Drawing_Number) {
      copyActions.push(`<button type="button" class="sm assist-copy" data-clip="${escapeHtml(item.Drawing_Number)}" title="${escapeHtml(item.Drawing_Number)}">复制图号</button>`);
    }
  } else if (kind === 'order') {
    copyActions.push(`<button type="button" class="sm assist-copy" data-clip="${escapeHtml(id)}" title="${escapeHtml(id)}">复制单号</button>`);
  } else if (kind === 'shipment') {
    const trk = (data.Shipment_Header || []).find(x => x.Shipment_ID === id)?.Tracking_No;
    if (trk) copyActions.push(`<button type="button" class="sm assist-copy" data-clip="${escapeHtml(trk)}" title="${escapeHtml(trk)}">复制快递单号</button>`);
  }

  if (['item', 'order', 'partner'].includes(kind)) {
    const type = kind.toUpperCase();
    const rows = album(data, type, id);
    body.insertAdjacentHTML('afterbegin', `
      <div class="photo-strip">
        <div class="photo-strip-main">
          ${thumb(id, 'tile', type)}
          <div class="photo-strip-meta">
            <div class="photo-help-line">${photoButton(type, id, kind === 'item' ? '物料图册' : '辅助图片')} ${helpDot(rows.length ? '点击缩略图查看大图' : '暂无实拍图，点击可上传封面')}</div>
          </div>
        </div>
        ${copyActions.length ? `<div class="photo-strip-actions">${copyActions.join('')}</div>` : ''}
      </div>
    `);
  } else if (copyActions.length) {
    body.insertAdjacentHTML('afterbegin', `<div class="photo-strip-actions" style="margin:6px 0 10px;">${copyActions.join('')}</div>`);
  }

  if (kind === 'item') body.insertAdjacentHTML('afterbegin', fieldTips());
  const infoBtn = document.getElementById('inspector-info-btn');
  if (infoBtn) {
    infoBtn.hidden = kind !== 'item';
    infoBtn.setAttribute('aria-expanded', 'false');
  }
}

const dossierTabs = new Map([
  ['item', { key: 'allocation.lastItemTab', selected: 'stock' }],
  ['order', { key: 'allocation.lastOrderTab', selected: 'order-lines' }]
]);
for (const tab of dossierTabs.values()) {
  try { tab.selected = localStorage.getItem(tab.key) || tab.selected; } catch {}
}

function selectDossierTab(body, target) {
  const tabs = [...body.querySelectorAll('[data-dossier-tab]')];
  if (!tabs.some(btn => btn.dataset.dossierTab === target)) return;
  for (const btn of tabs) btn.setAttribute('aria-selected', String(btn.dataset.dossierTab === target));
  for (const pane of body.querySelectorAll('[data-dossier-pane]')) {
    pane.hidden = pane.dataset.dossierPane !== target;
    if (!pane.hidden) pane.querySelectorAll('details.insp-fold').forEach(d => { d.open = true; });
  }
}

function openInspector(kind, id, place) {
  const {filters:f,route}=store.state;
  const dlg=document.getElementById('inspector-drawer');
  if(dlg?.open && dlg._draft?.allowDiscard?.()===false)return;
  if(dlg?.open)suspendFormDraft(dlg,{save:true});
  place ||= ({dashboard:f.location,ledger:f.ledgerPlace,bom:f.bomPlace,master:f.masterPlace,orders:f.orderPlace})[route]||'主仓库';
  store.state.inspected = { kind, id, place };
  activeItemContext = kind === 'item' ? { itemId: id, place } : { itemId: '', place: '' };
  syncSelectedRowHighlight();

  const res = renderInspectorContent(store.state.data, kind, id,place,store.state.config);
  document.getElementById('inspector-kicker').textContent = res.kicker;
  document.getElementById('inspector-title').textContent = res.title;
  const body = document.getElementById('inspector-body');
  body.innerHTML = res.html;
  decorateInspectorHeader(body, kind, id);
  if (dossierTabs.has(kind)) selectDossierTab(body, dossierTabs.get(kind).selected);
  if(kind==='shipment')guardUnsavedEdit(dlg,body.querySelector('[data-quick-ship-form]'));
  const commForm=body.querySelector('[data-quick-comm-form]');
  if(kind==='order'&&commForm)bindFormDraft({dialog:dlg,form:commForm,state:store.state,kind:'inspector-comm',action:'inspector-comm',sourceKey:id,title:'商务开票与结算',toast});
  remember(kind,id);
  body.scrollTop = 0;

  const actionDlg = document.getElementById('action-drawer');
  const hadActionOpen = Boolean(actionDlg?.open);
  if (hadActionOpen) { suspendFormDraft(actionDlg,{save:true}); actionDlg.close(); }

  showDrawer(dlg);
}

/* ==================== Action Drawer (Write) ==================== */

function highlightRequiredStars(root) {
  if (!root) return;
  root.querySelectorAll('.field span, .field label, .form-stack label.field, .form-stack .micro-label, .form-stack strong').forEach(el => {
    if (el.classList.contains('req-star') || el.querySelector('.req-star')) return;
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType === 3 && /\*\s*$/.test(node.nodeValue)) {
        const prefix = node.nodeValue.replace(/\s*\*\s*$/, '');
        node.nodeValue = prefix;
        const star = document.createElement('span');
        star.className = 'req-star';
        star.setAttribute('aria-hidden', 'true');
        star.textContent = '*';
        node.after(star);
        break;
      }
    }
  });
}

function harvestOpenActionDrawerContext() {
  const dlg = document.getElementById('action-drawer');
  if (!dlg?.open) return null;
  const form = dlg.querySelector('#action-drawer-form');
  if (!form) return null;
  const action = form.dataset.action;
  if (action === 'recordInbound' || action === 'recordOutbound') {
    const items = Array.from(form.querySelectorAll('#parcel-lines-wrap .parcel-item-row')).map(row => ({
      Item_ID: row.querySelector('.pi-item')?.value || '',
      Lot_Spec_Tag: row.querySelector('.pi-tag')?.value?.trim() || '',
      Qty: Math.max(1, parseNum(row.querySelector('.pi-qty')?.value || 1))
    })).filter(r => r.Item_ID);
    const loc = String(form.querySelector('[name="Location_Holder"]')?.value || '').trim();
    if (items.length) return { Items: items, Item_ID: items[0].Item_ID, Location_Holder: loc };
  } else if (action === 'recordTransferOrAdjust') {
    const itemId = form.querySelector('#tr-item-id')?.value || '';
    const loc = String(form.querySelector('[name="From_Location"]')?.value || '').trim();
    const qty = Math.abs(parseNum(form.querySelector('#tr-qty')?.value)) || undefined;
    if (itemId) return { Item_ID: itemId, Qty: qty, Location_Holder: loc };
  } else if (action === 'recordAssembly') {
    const compPref = form.dataset.prefillComp || '';
    const parentId = form.querySelector('#assy-parent-id')?.value || '';
    const loc = String(form.querySelector('[name="Location_Holder"]')?.value || '').trim();
    const chosenId = compPref || activeItemContext.itemId || parentId;
    if (chosenId) return { Item_ID: chosenId, Location_Holder: loc };
  }
  return activeItemContext.itemId ? { Item_ID: activeItemContext.itemId, Location_Holder: activeItemContext.place } : null;
}

function normalizeActionDrawerPrefill(tab, prefill = {}) {
  const data = store.state.data;
  const hasExplicit = Boolean(
    prefill.Item_ID || prefill.Parent_Item_ID || prefill.Component_Item_ID ||
    (Array.isArray(prefill.Items) && prefill.Items.length) ||
    prefill.Ref_Order_ID || prefill.Ref_Order_Line_ID || prefill.PO_ID
  );
  let next = { ...prefill };
  if (!hasExplicit) {
    const harvested = harvestOpenActionDrawerContext();
    if (harvested) {
      next = { ...harvested, ...next };
    } else {
      const ctxId = currentInspectedItemId() || activeItemContext.itemId;
      if (ctxId) next.Item_ID = ctxId;
      const ctxPlace = store.state.inspected?.place || activeItemContext.place;
      if (ctxPlace === 'PERSONAL' || ctxPlace?.startsWith('holder:')) {
        if(tab==='transfer' && !next.Ref_Order_ID){
          next.From_Location ||= '个人借用仓';
          if(ctxPlace.startsWith('holder:')) next.Holder_Person ||= ctxPlace.slice(7);
        }
      } else if (ctxPlace && !['ALL', 'PROD', 'SUB', 'LAB', 'OUT'].includes(ctxPlace) && !ctxPlace.startsWith('exact:')) {
        next.Location_Holder ||= ctxPlace;
      } else if (ctxPlace?.startsWith('exact:')) {
        next.Location_Holder ||= ctxPlace.slice(6);
      }
    }
  }

  if(next.Location_Holder==='报废仓'||next.From_Location==='报废仓')return {...prefill};
  const primaryId = next.Item_ID || next.Parent_Item_ID || next.Component_Item_ID || next.Items?.[0]?.Item_ID || '';
  if (primaryId) {
    activeItemContext = {
      itemId: primaryId,
      place: next.Location_Holder || next.From_Location || activeItemContext.place || '主仓库'
    };
  }

  const item = primaryId ? (data.Item_Master || []).find(i => i.Item_ID === primaryId) : null;
  const allRecipes = data.BOM_Recipe || [];
  if (item?.Item_Type === 'KIT' && primaryId) {
    next.Kit_ID = primaryId;
    const children = allRecipes.filter(b => b.Parent_Item_ID === primaryId);
    if ((tab === 'inbound' || tab === 'outbound') && (!next.Items || !next.Items.length) && children.length) {
      next.Items = children.map(c => ({ Item_ID: c.Child_Item_ID, Qty: Math.max(1, parseNum(c.Qty_Per_Unit || 1)) }));
    }
  }

  if (tab === 'transfer') {
    if (!next.Item_ID && primaryId && item?.Item_Type !== 'KIT') next.Item_ID = primaryId;
    if (!next.From_Location && next.Location_Holder) next.From_Location = next.Location_Holder;
  } else if (tab === 'assembly') {
    if (!next.Parent_Item_ID && primaryId && item?.Item_Type !== 'KIT') {
      const hasOwnBom = allRecipes.some(b => b.Parent_Item_ID === primaryId);
      if (item?.Item_Type === 'FG' || item?.Item_Type === 'SEMI' || hasOwnBom) {
        next.Parent_Item_ID = primaryId;
      } else {
        const usedIn = [...new Set(allRecipes.filter(b => b.Child_Item_ID === primaryId).map(b => b.Parent_Item_ID))]
          .filter(pid => {
            const pIt = (data.Item_Master || []).find(x => x.Item_ID === pid);
            return pIt && pIt.Item_Type !== 'KIT' && pIt.Status !== 'Deprecated';
          });
        if (usedIn.length === 1) {
          next.Parent_Item_ID = usedIn[0];
        } else {
          next.Component_Item_ID = primaryId;
        }
      }
    }
  } else if (tab === 'inbound' || tab === 'outbound') {
    if (!next.Item_ID && primaryId && item?.Item_Type !== 'KIT') next.Item_ID = primaryId;
  }
  return next;
}

function openActionDrawer(tab = 'inbound', prefill = {}) {
  const resolvedPrefill = normalizeActionDrawerPrefill(tab, prefill);
  const dlg = document.getElementById('action-drawer');
  if(dlg?.open){ suspendFormDraft(dlg,{save:true}); dlg.close(); }
  document.querySelectorAll('#drawer-tabs button').forEach(btn => {
    btn.setAttribute('aria-selected', String(btn.dataset.actionTab === tab));
  });
  document.getElementById('drawer-title').textContent = {inbound:'收料入库',outbound:'发货出库',assembly:'组装完工',transfer:'调拨与盘点'}[tab];
  const body = document.getElementById('drawer-body');
  body.innerHTML = renderActionDrawer(tab, store.state.data, resolvedPrefill);
  body.scrollTop = 0;
  rememberForm(dlg,store.state.data);
  bindActionDrawerForm(tab, body, dlg);
  const form=body.querySelector('#action-drawer-form');
  if(form){
    form.insertAdjacentHTML('afterbegin',fieldTips());
    const tips=form.querySelector('.field-tips');
    if(tips)tips.open=false;
    document.getElementById('action-info-btn')?.setAttribute('aria-expanded','false');
  }
  if(form)fillRemaining(form,store.state.data,toast);
  if(form&&tab==='inbound')bindInboundAttributes(form,store.state.data);
  if(tab==='transfer'){
    bindTransfer(form,store,toast,openCenterModal);
    if(store.state.mode!=='live'||Number(store.state.schemaVersion)>=3.8)
      bindLoanForm(form,store.state.data,resolvedPrefill,transferItems);
  }
  if(form)watchImpact(form,store.state.data,()=>{
    if(form.querySelector('select:is([name=Location_Holder],[name=From_Location],[name=To_Location]):enabled:invalid'))return [];
    const p=drawerPayload(form);
    if(tab==='transfer'&&(p.Movement_Type||'202_INTERNAL_MOVE')==='202_INTERNAL_MOVE'){
      const items=transferItems(form,p);
      checkTransfer(store.state.data,p,items);
      if(items.length===1){
        return store.previewLedger('recordTransferOrAdjust',{...p,...items[0],Items:undefined});
      }
      return store.previewLedger('recordTransferBatch',{...p,Items:items});
    }
    if(tab==='transfer'&&p.Movement_Type==='403_CONFIG_CONVERT'){
      return store.previewLedger('recordConfigConvert',{
        ...p,
        Stock_Key:String(p.Lot_Spec_Tag||'').trim(),
        Location_Holder:String(p.Convert_Location||'主仓库').trim(),
        Operator_Person:String(p.Convert_Operator||'').trim(),
        Reviewer_Person:String(p.Reviewer_Person||'').trim(),
        Reason:String(p.Notes||'').trim()
      });
    }
    return store.previewLedger(form.dataset.action,p);
  });
  if(form)bindFormDraft({
    dialog:dlg,form,state:store.state,kind:'action',action:form.dataset.action,
    title:{recordInbound:'收料入库',recordOutbound:'发货出库',recordAssembly:'组装完工',recordTransferOrAdjust:'调拨与盘点'}[form.dataset.action]||'业务办理',
    toast
  });
  highlightRequiredStars(body);
  showDrawer(dlg);
  requestAnimationFrame(() => fitSecondaryDialog(dlg));
}

function bindActionDrawerForm(tab, container, dlg) {
  const form = container.querySelector('#action-drawer-form');
  if (!form) return;
  form.querySelector('#btn-preregister-adhoc')?.addEventListener('click',()=>{
    suspendFormDraft(dlg,{save:true}); dlg.close(); openNewOrderModal('PO_ADHOC',{preregister:true});
  });

  const currentDeductLoc = () => {
    if (tab === 'transfer') return String(form.querySelector('[name="From_Location"]')?.value || '').trim();
    return String(form.querySelector('[name="Location_Holder"]')?.value || '').trim();
  };

  const stockData=()=>{
    const holder=form.querySelector('[data-out-holder] select:enabled');
    return holder?holderStock(store.state.data,holder.value):store.state.data;
  };
  const autoSlot=form.querySelector('[data-auto-slot]');
  const autoLabel=autoSlot?.querySelector('label');
  function pending(pill,id,location){
    if(id&&location)return false;
    pill.hidden=false;
    pill.dataset.tone='pending';
    pill.textContent=!location?'选定仓位后校验库存':'请选择物料';
    return true;
  }
  const syncStockPills=()=>{
    const warehouse=form.elements.Location_Holder?.value;
    const gains=new Map();
    if(autoLabel&&!form.contains(autoLabel))autoSlot.append(autoLabel);
    for(const select of form.querySelectorAll('select'))select.classList.toggle('is-placeholder',!select.value);
    for(const row of form.querySelectorAll('[data-material-line]')){
      row.toggleAttribute('data-movable',!row.hidden);
    }
    const deduct=deductionPreview();
    const requireLot=pill=>{
      pill.hidden=false;
      pill.dataset.tone='danger';
      pill.textContent='多个批次 · 请选择批次';
    };
    const data=stockData(),loc=currentDeductLoc(),locLabel=placeName(loc)||loc;
    for(const row of form.querySelectorAll('.parcel-item-row,.bom-edit-row')){
      const pill=row.querySelector('[data-line-stock]'),field=row.querySelector('.pi-item,.comp-item'),qtyIn=row.querySelector('.pi-qty,.comp-qty');
      if(!pill||!field||!qtyIn)continue;
      const id=field.value;
      row.classList.remove('has-risk');
      if(pending(pill,id,warehouse))continue;
      const item=(store.state.data.Item_Master||[]).find(x=>x.Item_ID===id),unit=item?.Unit||'';
      if(item)field.title=[item.Item_ID,item.Item_Name,item.Drawing_Number].filter(Boolean).join(' · ');
      const qty=Math.max(0,parseNum(qtyIn.value||0));
      if(tab==='inbound'){
        const current=gains.get(id)??(data.Inventory_Ledger||[]).filter(r=>r.Item_ID===id&&!r.Custodian_Partner_ID&&String(r.Location_Holder||'主仓库')===loc).reduce((n,r)=>n+parseNum(r.Qty_Delta),0);
        gains.set(id,current+qty);
        pill.hidden=false;pill.dataset.tone='in';pill.textContent=`现有 ${current} → ${current+qty} ${unit}`;continue;
      }
      if(tab==='outbound'||tab==='assembly'){
        const lots=availableLots(data,id,loc,row.dataset.refLine),tag=String(row.querySelector('.pi-tag,.comp-tag')?.value||'').trim();
        if(tab==='outbound' && form.elements.Auto_Zero_In?.checked){
          pill.hidden=false;pill.dataset.tone='in';pill.textContent='先补入库 · 再发货';continue;
        }
        const preview=deduct(id,lots,tag,qty);
        if(!preview){requireLot(pill);continue;}
        const {current,after}=preview;
        pill.hidden=false;pill.dataset.tone=after<0?'danger':'stock';
        row.classList.toggle('has-risk',after<0);
        pill.textContent=after<0?`${locLabel}当前批次余 ${current} ${unit} · 将负库存`:`现有 ${current} → ${after} ${unit}`;
      }
    }
    if(autoLabel){
      const target=form.querySelector('.parcel-item-row.has-risk .line-feedback')||
        form.querySelector('.parcel-item-row .line-feedback')||autoSlot;
      if(autoLabel.parentElement!==target)target.append(autoLabel);
    }
    if(tab==='transfer'){
      const type=form.querySelector('#tr-type')?.value||'202_INTERNAL_MOVE';
      const adjustment=type==='401_ADJUST';
      const converting=type==='403_CONFIG_CONVERT';
      const loc=adjustment?String(form.elements.Location_Holder?.value||'').trim():converting?String(form.elements.Convert_Location?.value||'').trim():String(form.elements.From_Location?.value||'').trim();
      const holder=String(form.elements.Holder_Person?.value||'').trim();
      const source=!adjustment&&loc==='个人借用仓'?holderStock(store.state.data,holder):store.state.data;
      const label=placeName(loc)||loc;
      for(const row of form.querySelectorAll('.tr-extra-row')){
        const pill=row.querySelector('[data-line-stock]'),field=row.querySelector('select[data-lookup]'),qtyIn=row.querySelector('.qty-stepper input[type="number"]');
        if(!pill||!field||!qtyIn)continue;
        row.classList.remove('has-risk');
        const id=field.selectedOptions[0]?.dataset.itemId||field.value;
        if(row.hidden||pending(pill,id,loc))continue;
        const item=(store.state.data.Item_Master||[]).find(x=>x.Item_ID===id),unit=item?.Unit||'';
        const lots=adjustment?inStockLots(source,id,loc):availableLots(source,id,loc);
        const tag=String(row.querySelector('#tr-tag')?.value||row.querySelector('.tr-lot')?.selectedOptions?.[0]?.dataset.tag||'').trim();
        const qty=parseNum(qtyIn.value||0);
        const preview=adjustment?null:deduct(id,lots,tag,qty);
        if(!adjustment&&!preview){requireLot(pill);continue;}
        const current=adjustment
          ? (source.Inventory_Ledger||[]).filter(r=>r.Item_ID===id&&!r.Custodian_Partner_ID&&
              (r.Location_Holder||'主仓库')===loc&&cleanLotTag(r.Stock_Key??r.Lot_Spec_Tag)===cleanLotTag(tag))
              .reduce((n,r)=>n+parseNum(r.Qty_Delta),0)
          : preview.current;
        const after=adjustment?current+qty:preview.after,risk=after<0;
        pill.hidden=false;
        pill.dataset.tone=risk?'danger':(adjustment?'in':'stock');
        pill.textContent=risk?`${label}当前批次余 ${current} ${unit} · 将负库存`:`当前批次 ${current} → ${after} ${unit}`;
        row.classList.toggle('has-risk',risk);
      }
    }
  };
  form._syncStockPills=syncStockPills;
  form.addEventListener('rowsmoved',()=>form.dispatchEvent(new Event('change',{bubbles:true})));
  form.addEventListener('invalid',e=>e.target.classList.add('was-invalid'),true);
  let refreshQueued=false;
  function scheduleStockRefresh(){
    if(refreshQueued)return;
    refreshQueued=true;
    queueMicrotask(()=>{refreshQueued=false;syncStockPills()});
  }
  form.addEventListener('change',scheduleStockRefresh);
  form.addEventListener('click',e=>{
    const stepBtn=e.target.closest('[data-qty-step]');
    if(stepBtn){
      const input=stepBtn.closest('.qty-stepper')?.querySelector('input');
      if(input){
        if(input.disabled||input.readOnly)return;
        const step=Number(stepBtn.dataset.qtyStep);
        const signed=input.id==='tr-qty'&&form.elements.Movement_Type?.value==='401_ADJUST';
        const min=signed?-Infinity:Number(input.min||1),max=input.max!==''?Number(input.max):Infinity;
        const next=Number(input.value||0)+step;
        input.value=String(Math.min(max,Math.max(min,signed&&next===0?step:next)));
        input.dispatchEvent(new Event('input',{bubbles:true}));
        input.dispatchEvent(new Event('change',{bubbles:true}));
      }
      e.preventDefault();
    }
    scheduleStockRefresh();
  });
  form.addEventListener('input',scheduleStockRefresh);
  const syncRowDeductTag = (itemId, tagInput, preferred = '') => {
    if (!tagInput) return;
    const loc = currentDeductLoc();
    if(tagInput.tagName==='SELECT'){
      syncStockLotSelect(tagInput,stockData(),itemId,loc,preferred||tagInput.value||'',{lineId:tagInput.closest('.parcel-item-row')?.dataset.refLine});
      return;
    }
    tagInput.placeholder = deductTagPlaceholder(stockData(), itemId, loc);
    if (tab === 'outbound' && form.querySelector('[name="Auto_Zero_In"]')?.checked) return;
    if (tab === 'transfer' && form.querySelector('#tr-type')?.value === '401_ADJUST') return;
    tagInput.value = loc ? resolveDeductLotTag(stockData(), itemId, loc, preferred) : cleanLotTag(preferred);
  };

  form.addEventListener('change', e => {
    if (e.target.classList.contains('pi-item') || e.target.classList.contains('comp-item')) {
      e.target.classList.toggle('is-placeholder', !e.target.value);
      if (tab === 'outbound' && e.target.classList.contains('pi-item')) {
        const row = e.target.closest('.parcel-item-row');
        syncRowDeductTag(e.target.value, row?.querySelector('.pi-tag'));
      } else if (tab === 'assembly' && e.target.classList.contains('comp-item')) {
        const row = e.target.closest('.bom-edit-row');
        syncRowDeductTag(e.target.value, row?.querySelector('.comp-tag'));
      }
    }
    if ((tab === 'outbound' || tab === 'assembly') && e.target.name === 'Location_Holder') {
      const rowSel = tab === 'outbound' ? '.parcel-item-row' : '#assy-rows-wrap .bom-edit-row';
      const itemCls = tab === 'outbound' ? '.pi-item' : '.comp-item';
      const tagCls = tab === 'outbound' ? '.pi-tag' : '.comp-tag';
      form.querySelectorAll(rowSel).forEach(r => {
        syncRowDeductTag(r.querySelector(itemCls)?.value || '', r.querySelector(tagCls), r.querySelector(tagCls)?.value || '');
      });
    }
  });

  // O4: 收料与发货支持一票多料（动态增删包裹明细行 & 选单据整单自动带出未完结行）
  if (tab === 'inbound' || tab === 'outbound') {
    const parcelWrap = form.querySelector('#parcel-lines-wrap');
    const rowOpts = () => tab === 'outbound' ? { deduct: true, location: currentDeductLoc() } : {};
    form.querySelector('#btn-add-parcel-row')?.addEventListener('click', () => {
      parcelWrap?.insertAdjacentHTML('beforeend', renderParcelItemRow(store.state.data, {}, null, rowOpts()));
    });
    parcelWrap?.addEventListener('click', e => {
      if(tab==='outbound'&&e.target.closest('[data-split-stock]')){
        const row=e.target.closest('.parcel-item-row'),qty=row.querySelector('.pi-qty');
        const n=Number(qty.value);
        if(!Number.isSafeInteger(n)||n<2)return toast('本行数量至少为 2 才能拆分','info');
        const id=row.querySelector('.pi-item').value;
        const choices=availableLots(store.state.data,id,'主仓库',row.dataset.refLine);
        if(choices.length<2)return toast('没有其他符合要求的批次','info');
        const first=choices.find(l=>l.tag===row.querySelector('.pi-tag').value);
        const take=Math.min(n-1,first?.qty||1);
        qty.value=String(take);
        row.insertAdjacentHTML('afterend',renderParcelItemRow(store.state.data,{
          Item_ID:id,Qty:n-take,Ref_Order_ID:row.dataset.refOrder,Ref_Order_Line_ID:row.dataset.refLine,
          Lot_Spec_Tag:choices.find(l=>l!==first)?.tag||''
        },null,rowOpts()));
        qty.dispatchEvent(new Event('input',{bubbles:true}));
        return;
      }
      if (e.target.closest('.btn-del-parcel-row') && parcelWrap.querySelectorAll('.parcel-item-row').length > 1) {
        e.target.closest('.parcel-item-row').remove();
      }
    });

    const clearParcelReferences = () => {
      for (const name of ['Tracking_No','Notes','Source_Channel']) {
        const field = form.elements.namedItem(name);
        if (field) field.value = '';
      }
    };
    const ordSel = form.querySelector(tab === 'inbound' ? '#in-order-select' : '#out-order-select');
    if(tab==='outbound'){
      const location=form.elements.Location_Holder;
      const holder=form.elements.Holder_Person;
      const auto=form.elements.Auto_Zero_In;
      const policy=form.querySelector('[data-out-policy]');
      form.addEventListener('shipment-schema',()=>{
        if(form.dataset.shipSchema!==String(store.state.schemaVersion))syncSource();
      });
      function syncSource(event){
        form.dataset.shipSchema=String(store.state.schemaVersion);
        const canShip=store.state.mode!=='live'||Number(store.state.schemaVersion)>=3.1;
        const linked=Boolean(ordSel.value||parcelWrap.querySelector('[data-ref-line]:not([data-ref-line=""])'));
        if(linked)location.value='主仓库';
        for(const option of location.options){
          option.disabled=linked?option.value!=='主仓库':option.value==='个人借用仓'&&!canShip;
        }
        const personal=location.value==='个人借用仓';
        holder.disabled=!personal;
        holder.closest('label').hidden=!personal;
        auto.disabled=linked||personal;
        if(auto.disabled)auto.checked=false;
        auto.closest('label').hidden=auto.disabled;
        const policyText=linked?'关联订单由主仓库发货。个人保管的成品请先实际归还主仓。':
          personal?'无订单个人直发，按所选保管人和批次扣减库存。':canShip?'关联订单须从主仓库发货。':'个人直发需先升级到 GAS 3.1。';
        policy.dataset.tip=policyText;
        policy.setAttribute('aria-label',policyText);
        form.querySelector('[data-pick-many]').hidden=personal||linked;
        form.querySelector('[data-open-new-item]').hidden=personal||linked;
        form.querySelector('#btn-add-parcel-row').hidden=linked;
        const kit=form.querySelector('#btn-expand-kit-rows')?.closest('details');
        if(kit)kit.hidden=personal||linked;
        const balances=new Map();
        if(personal)for(const r of stockData().Inventory_Ledger){
          if(r.Location_Holder==='个人借用仓'&&!r.Custodian_Partner_ID)
            balances.set(r.Item_ID,(balances.get(r.Item_ID)||0)+Number(r.Qty_Delta));
        }
        for(const row of parcelWrap.querySelectorAll('.parcel-item-row')){
          const field=row.querySelector('.pi-item');
          if(!field)continue;
          for(const option of field.options){
            if(!option.value)continue;
            option.dataset.original??=option.textContent;
            const n=balances.get(option.value)||0;
            option.hidden=personal&&n<=0;
            option.textContent=personal?option.dataset.original.split(' · 主仓')[0]+' · 可发 '+n:option.dataset.original;
          }
          if(field.selectedOptions[0]?.hidden)field.value='';
          const tag=row.querySelector('.pi-tag');
          syncRowDeductTag(field.value,tag,event?'':tag.value);
        }
      }
      let lastOutbound = ordSel.value;
      const carrier = form.elements.Carrier;
      const syncTracking = () => {
        const field = form.elements.Tracking_No;
        if (!field) return;
        const handoff = carrier?.value === '自提/面交';
        if (handoff) field.value='';
        field.disabled = handoff;
      };
      let lastCarrier=carrier?.value;
      carrier?.addEventListener('change',()=>{
        if(carrier.value==='自提/面交' && form.elements.Tracking_No?.value && !form.dataset.restoringDraft &&
            !confirm('切换自提会清空快递单号，继续吗？')){
          carrier.value=lastCarrier;return;
        }
        syncTracking();lastCarrier=carrier.value;
      });
      form._syncTracking = syncTracking;
      ordSel.addEventListener('change',event=>{
        if (ordSel.value!==lastOutbound && !form.dataset.restoringDraft) {
          if ((form.elements.Tracking_No?.value||form.elements.Notes?.value) &&
              !confirm('切换发货单将清空本票运单号和发货备注，继续吗？')){
            ordSel.value=lastOutbound;
            event.stopImmediatePropagation();return;
          }
          clearParcelReferences();
        }
        lastOutbound=ordSel.value;
        if(!ordSel.value){
          captureOutboundRows();
          parcelWrap.innerHTML=renderParcelItemRow(store.state.data,{},null,{deduct:true,location:'主仓库'});
          form.querySelector('#out-partner-id').value='';
          form.querySelector('#out-addr').value='';
        }
        syncSource();
      });
      location.addEventListener('change',syncSource);
      holder.addEventListener('change',syncSource);
      form.querySelector('#btn-add-parcel-row').addEventListener('click',()=>{
        if(!holder.disabled)syncSource();
      });
      syncSource();
    }
    form.querySelector('#out-partner-id')?.addEventListener('change',()=>{
      form.querySelector('#out-addr').value='';
    });
    const outPeerWrap = tab==='outbound' ? form.querySelector('#out-peer-wrap') : null;
    const outboundRowCache = new Map();
    const readOutboundRows = () => parcelWrap ? Array.from(parcelWrap.querySelectorAll('.parcel-item-row')).map(row => ({
      Item_ID: row.querySelector('.pi-item')?.value || '',
      Lot_Spec_Tag: row.querySelector('.pi-tag')?.value ?? '',
      Qty: row.querySelector('.pi-qty')?.value ?? '',
      Ref_Order_ID: row.dataset.refOrder || '',
      Ref_Order_Line_ID: row.dataset.refLine || ''
    })) : [];
    const captureOutboundRows = () => rememberOutboundRows(outboundRowCache, readOutboundRows());
    const defaultRowsFor = oid => (store.state.data.Order_Line || [])
      .filter(l => l.Order_ID === oid && l.Line_Status !== 'Done' && l.Line_Status !== 'Cancelled' && Math.max(0, parseNum(l.Requested_Qty) - parseNum(l.Fulfilled_Qty)) > 0)
      .map(l => ({
        Item_ID: l.Item_ID,
        Lot_Spec_Tag:'',
        Qty: Math.max(1, parseNum(l.Requested_Qty) - parseNum(l.Fulfilled_Qty)),
        Ref_Order_ID: oid,
        Ref_Order_Line_ID: l.Order_Line_ID
      }));
    const renderOutboundRows = () => {
      if(tab!=='outbound'||!ordSel?.value)return;
      captureOutboundRows();
      const ids=[ordSel.value,...Array.from(form.querySelectorAll('[name="Extra_Order_ID"]:checked'),i=>i.value)];
      const rows=composeOutboundRows(outboundRowCache,ids,defaultRowsFor);
      if(rows.length&&parcelWrap)parcelWrap.innerHTML=rows.map(row=>renderParcelItemRow(store.state.data,{
        Item_ID:row.Item_ID,Lot_Spec_Tag:row.Lot_Spec_Tag,Qty:row.Qty,Ref_Order_ID:row.Ref_Order_ID,Ref_Order_Line_ID:row.Ref_Order_Line_ID
      },null,rowOpts())).join('');
      form.querySelector('[name="Location_Holder"]')?.dispatchEvent(new Event('change',{bubbles:true}));
    };
    const renderOutboundPeers = () => {
      if(!outPeerWrap)return;
      const primary=(store.state.data.Order_Master||[]).find(o=>o.Order_ID===ordSel.value);
      const peers=primary?(store.state.data.Order_Master||[]).filter(o=>o.Order_ID!==primary.Order_ID&&o.Partner_ID===primary.Partner_ID&&['SO_FORMAL','RD_SAMPLE'].includes(o.Order_Category)&&!['Done','Cancelled'].includes(o.Status)&&(!form.dataset.outPoId||o.PO_ID===form.dataset.outPoId)&&(store.state.data.Order_Line||[]).some(l=>l.Order_ID===o.Order_ID&&!['Done','Cancelled'].includes(l.Line_Status)&&Math.max(0,parseNum(l.Requested_Qty)-parseNum(l.Fulfilled_Qty))>0)):[];
      outPeerWrap.hidden=!peers.length;
      outPeerWrap.querySelector('#out-peer-orders').innerHTML=peers.map(o=>`<label class="out-peer-option"><input type="checkbox" name="Extra_Order_ID" value="${escapeHtml(o.Order_ID)}"><span class="out-peer-copy"><strong class="mono">${escapeHtml(o.Order_ID)}</strong><small>${escapeHtml((store.state.data.Customer_PO||[]).find(p=>p.PO_ID===o.PO_ID)?.PO_No||'未绑定 PO')}</small></span></label>`).join('');
    };
    outPeerWrap?.addEventListener('change',renderOutboundRows);
    ordSel?.addEventListener('change', event => {
      const oid = ordSel.value;
      if (!oid) return;
      const ord = (store.state.data.Order_Master || []).find(o => o.Order_ID === oid);
      if(tab==='inbound'&&ord){
        const rows=Array.from(parcelWrap?.querySelectorAll('.parcel-item-row')||[]);
        const previous=form.dataset.inboundOrder||rows.find(row=>row.dataset.refOrder)?.dataset.refOrder||'';
        const hasEntered=rows.some(row=>Boolean(row.querySelector('.pi-item')?.value));
        if(previous===oid&&hasEntered)return;
        if(!form.dataset.restoringDraft&&previous!==oid&&hasEntered&&!window.confirm(`切换采购单将替换当前已填明细并清空运单、渠道及验收备注（${previous||'未关联来料'} → ${oid}）。确定继续吗？`)){
          ordSel.value=previous;
          event.stopImmediatePropagation();return;
        }
        const lines=(store.state.data.Order_Line||[]).filter(l=>l.Order_ID===oid&&l.Line_Status!=='Done'&&l.Line_Status!=='Cancelled'&&Math.max(0,parseNum(l.Requested_Qty)-parseNum(l.Fulfilled_Qty))>0);
        if(lines.length&&parcelWrap){
          if(previous!==oid&&!form.dataset.restoringDraft)clearParcelReferences();
          parcelWrap.innerHTML=lines.map(l=>renderParcelItemRow(store.state.data,{
            Item_ID:l.Item_ID,Lot_Spec_Tag:'',
            Qty:Math.max(1,parseNum(l.Requested_Qty)-parseNum(l.Fulfilled_Qty)),
            Ref_Order_ID:oid,Ref_Order_Line_ID:l.Order_Line_ID
          },null,rowOpts())).join('');
          form.elements.Movement_Type.value=ord.Order_Category==='PO_ADHOC'?'102_FREE_IN':'101_PO_IN';
          if(!form.elements.Location_Holder.value)form.elements.Location_Holder.value='主仓库';
          form.dataset.inboundOrder=oid;
        }
      }
      renderOutboundPeers();
      renderOutboundRows();
      if (ord?.Partner_ID || tab==='inbound') {
        const ptnField = form.querySelector(tab === 'inbound' ? '#in-partner-id' : '#out-partner-id');
        if (ptnField) ptnField.value = ord?.Partner_ID||'';
      }
      if (tab === 'outbound') {
        const cnt = ord?.Contact_ID ? (store.state.data.Contact_Master || []).find(c => c.Contact_ID === ord.Contact_ID && c.Partner_ID === ord.Partner_ID) : null;
        const addrField = form.querySelector('#out-addr');
        if (addrField) addrField.value = cnt?.Partner_ID===ord?.Partner_ID ? (cnt?.Shipping_Address||'') : '';
      }
    });
    // Order-row shortcuts already select the primary order. Build the same
    // peer choices without re-rendering (and resetting) prefilled parcel rows,
    // and remember those rows before any peer checkbox changes them.
    if(tab==='outbound'&&ordSel?.value){captureOutboundRows();renderOutboundPeers()}
    if(tab==='inbound'&&ordSel?.value)form.dataset.inboundOrder=ordSel.value;
  }

  const upgraded=store.state.mode!=='live'||Number(store.state.schemaVersion)>=3.4;
  if(tab==='outbound'&&(store.state.mode!=='live'||Number(store.state.schemaVersion)>=3.5)){
    form.querySelector('[data-out-low-priority]').innerHTML=senderFields(store.state.data,{},{
      title:'本次实际发货信息',open:false,required:true,
      labels:{Sender_Company:'实际发货公司',Sender_Name:'实际发货人',Sender_Phone:'实际发货电话',Sender_Address:'实际发货地址'},
      note:'关联订单会按订单的默认发货人带入员工档案；修改只影响本次包裹，不回写员工档案或订单默认值。'
    });
    bindSender(form,store.state.data);
    initOrderSender(form,store.state.data);
  }
  const applyDestination=tab==='outbound'?bindDestination(form,store.state.data,upgraded):null;
  if(tab==='inbound')bindReceiptLinks(form,store.state.data,toast);

  // 材料包一键递归展开填入（收料/发货/组装三页统一支持，自动展平多层嵌套材料包为底层散料）
  const expandKitBtn = form.querySelector('#btn-expand-kit-rows');
  const expandTargetWrap = form.querySelector('#parcel-lines-wrap') || form.querySelector('#assy-rows-wrap');
  if (expandKitBtn && (expandTargetWrap||tab==='transfer')) {
    expandKitBtn.addEventListener('click', () => {
      const kitId = form.querySelector('#kit-expand-select')?.value || '';
      if (!kitId) {
        toast('请先选择一个材料包 / 套件', 'info');
        return;
      }
      const rawSets = String(form.querySelector('#kit-expand-sets')?.value ?? '').trim();
      const sets = Number(rawSets);
      if (!rawSets || !Number.isSafeInteger(sets) || sets < 1) {
        toast('展开套数须为正整数，明细未改动', 'error');
        form.querySelector('#kit-expand-sets')?.focus();
        return;
      }
      const allRecipes = store.state.data.BOM_Recipe || [];
      const qtyByItem = new Map();
      const expandRecursive = (pid, mult, visited) => {
        if (visited.has(pid)) return;
        const nextVisited = new Set(visited);
        nextVisited.add(pid);
        const children = allRecipes.filter(b => b.Parent_Item_ID === pid);
        for (const ch of children) {
          const subQty = Math.max(1, parseNum(ch.Qty_Per_Unit || 1)) * mult;
          const hasSub = allRecipes.some(b => b.Parent_Item_ID === ch.Child_Item_ID);
          if (hasSub && !nextVisited.has(ch.Child_Item_ID)) {
            expandRecursive(ch.Child_Item_ID, subQty, nextVisited);
          } else {
            qtyByItem.set(ch.Child_Item_ID, (qtyByItem.get(ch.Child_Item_ID) || 0) + subQty);
          }
        }
      };
      expandRecursive(kitId, sets, new Set());
      if (!qtyByItem.size) {
        toast('该材料包下暂无子物料配方', 'info');
        return;
      }
      if(tab==='transfer'){
        form._transferKit([...qtyByItem]);
        return;
      }
      const isAssy = tab === 'assembly';
      const loc = currentDeductLoc();
      const rowsHtml = Array.from(qtyByItem.entries()).map(([itemId, qty]) =>
        isAssy
          ? renderAssyComponentRow(store.state.data, { Item_ID: itemId, Lot_Spec_Tag: '', Qty: qty }, loc)
          : renderParcelItemRow(store.state.data, { Item_ID: itemId, Qty: qty }, null, tab === 'outbound' ? { deduct: true, location: loc } : {})
      ).join('');
      // 清除未选料的空白占位行后追加（支持连续导入多个材料包不覆盖！）
      expandTargetWrap.querySelectorAll('.parcel-item-row, .bom-edit-row').forEach(r => {
        const sel = r.querySelector('select');
        if (sel && !sel.value) r.remove();
      });
      expandTargetWrap.insertAdjacentHTML('beforeend', rowsHtml);
      const kitName = (store.state.data.Item_Master || []).find(i => i.Item_ID === kitId)?.Item_Name || kitId;
      toast(`已追加展开「${kitName}」×${sets}（${qtyByItem.size} 项子物料）`, 'success');
    });
  }
  const clearDrawerBtn = form.querySelector('#btn-clear-drawer-rows');
  if (clearDrawerBtn && (expandTargetWrap||tab==='transfer')) {
    clearDrawerBtn.addEventListener('click', () => {
      if(tab==='transfer'){
        const items=Array.from(form.querySelectorAll('.tr-extra-row')).filter(row=>!row.hidden&&row.querySelector('select.tr-item,.tr-extra select[data-lookup]')?.value);
        if(items.length&&!window.confirm(`将移除当前 ${items.length} 项调拨 / 盘点物料及其数量、批次和关联。仓位、备注与日期保留。确定清空吗？`))return;
        return form._transferKit([]);
      }
      const filled=Array.from(expandTargetWrap.querySelectorAll(tab==='assembly'?'.bom-edit-row':'.parcel-item-row')).filter(row=>(row.querySelector('.comp-item,.pi-item')?.value));
      if(filled.length){
        const items=filled.slice(0,4).map(row=>{
          const el=row.querySelector('.comp-item,.pi-item'),it=(store.state.data.Item_Master||[]).find(x=>x.Item_ID===el?.value);
          const qty=row.querySelector('.comp-qty,.pi-qty')?.value||'';
          return `${it?.Item_Name||el?.value||'未选物料'}${qty?' × '+qty:''}`;
        }).join('、')+(filled.length>4?` 等 ${filled.length} 行`:'');
        const effect=tab==='inbound'?'本次收料明细与采购核销关联将被移除；供应商、运单和备注保留。':tab==='outbound'?'发货物料、数量、批次与合包选择将被移除；收件人、运单和备注保留。':'耗料清单及数量、批次将被移除；目标成品、产出数量和备注保留。';
        if(!window.confirm(`即将清空 ${filled.length} 行：${items}。\n${effect}\n此操作不会删除已入账流水。仍要清空吗？`))return;
      }
      expandTargetWrap.innerHTML = tab === 'assembly'
        ? ''
        : renderParcelItemRow(store.state.data, { Qty: 1 }, null, tab === 'outbound' ? { deduct: true, location: currentDeductLoc() } : {});
      toast('已清空当前明细行', 'info');
    });
  }

  if (tab === 'assembly') {
    const parentSel = form.querySelector('#assy-parent-id');
    const qtyInput = form.querySelector('#assy-qty');
    const wrap = form.querySelector('#assy-rows-wrap');
    const syncBomRows = (isInitial = false) => {
      const pid = parentSel.value;
      const mult = Math.max(1, parseNum(qtyInput.value || 1));
      const loc = currentDeductLoc();
      const prefillComp = isInitial ? (form.dataset.prefillComp || '') : '';
      const recipes = (store.state.data.BOM_Recipe || []).filter(b => b.Parent_Item_ID === pid && b.Supply_Mode !== 'SUPPLIER' && String(b.Is_Optional).toLowerCase() !== 'true');
      form.querySelector('[data-bom-source]').value=!pid?'— 选择成品后自动带入配方 —':
        recipes.length?`${pid} · 已带入 ${recipes.length} 项必选子料`:`${pid} · 无必选子料，请手动添加`;
      if (prefillComp && !recipes.some(r => r.Child_Item_ID === prefillComp)) {
        const baseRows = recipes.map(r => renderAssyComponentRow(store.state.data, {
          Item_ID: r.Child_Item_ID,
          Lot_Spec_Tag: '',
          Qty: parseNum(r.Qty_Per_Unit || 1) * mult
        }, loc));
        baseRows.unshift(renderAssyComponentRow(store.state.data, { Item_ID: prefillComp, Lot_Spec_Tag: '', Qty: mult }, loc));
        wrap.innerHTML = baseRows.join('');
      } else if (recipes.length) {
        wrap.innerHTML = recipes.map(r => renderAssyComponentRow(store.state.data, {
          Item_ID: r.Child_Item_ID,
          Lot_Spec_Tag: '',
          Qty: parseNum(r.Qty_Per_Unit || 1) * mult
        }, loc)).join('');
      } else {
        wrap.innerHTML = renderAssyComponentRow(store.state.data, { Item_ID: prefillComp, Qty: mult }, loc);
      }
      // Keep manual rows, quantities, lots and drag order during output edits.
      const units=new Map(recipes.map(r=>[r.Child_Item_ID,Number(r.Qty_Per_Unit)]));
      for(const row of wrap.querySelectorAll('.bom-edit-row')){
        const unit=units.get(row.querySelector('.comp-item').value);
        if(unit>0)row.dataset.autoUnit=String(unit);
      }
    };
    syncBomRows(true);
    parentSel.addEventListener('change', () => {
      delete form.dataset.prefillComp;
      syncBomRows(false);
    });
    wrap.addEventListener('input',e=>{
      if(e.target.matches('.comp-item,.comp-qty'))delete e.target.closest('.bom-edit-row').dataset.autoUnit;
    });
    qtyInput.addEventListener('input',()=>{
      if(!qtyInput.validity.valid)return;
      for(const row of wrap.querySelectorAll('[data-auto-unit]')){
        row.querySelector('.comp-qty').value=Number(row.dataset.autoUnit)*qtyInput.valueAsNumber;
      }
    });
    form.querySelector('#btn-add-assy-row').addEventListener('click', () => {
      wrap.insertAdjacentHTML('beforeend', renderAssyComponentRow(store.state.data, { Qty: 1 }, currentDeductLoc()));
    });
    wrap.addEventListener('click', e => {
      if (e.target.closest('.btn-del-assy-row') && wrap.querySelectorAll('.bom-edit-row').length > 1) {
        e.target.closest('.bom-edit-row').remove();
      }
    });
  }

  if (tab === 'transfer') {
    const typeSel = form.querySelector('#tr-type');
    const qtyIn = form.querySelector('#tr-qty');
    const ordSel = form.querySelector('#tr-order-select');
    const refOrdInput = form.querySelector('#tr-ref-order');
    const refLineInput = form.querySelector('#tr-ref-line');

    const itemSel = form.querySelector('#tr-item-id');
    const tagIn = form.querySelector('#tr-tag');
    const fromLocIn = form.querySelector('[name="From_Location"]');
    const toLocIn = form.querySelector('#tr-to-loc');
    const holderIn = form.querySelector('#tr-holder-person');
    const holderLabel = form.querySelector('#tr-holder-label');
    const notesIn = form.querySelector('[name="Notes"]');
    const dateIn = form.elements.Txn_Date;
    form.querySelector('[data-operator]').hidden=!upgraded;
    const syncReturn=bindReturn(form,store.state.data);
    let orderNotes=ordSel?.selectedOptions[0]?.dataset.purpose||'';
    function syncOrderNotes(value=''){
      if(notesIn&&(!notesIn.value.trim()||notesIn.value===orderNotes))notesIn.value=value;
      orderNotes=value;
    }
    form.addEventListener('change',e=>{
      if(fromLocIn.value!=='个人借用仓'||(!itemSel.disabled&&e.target!==form))return;
      if(e.target===form||e.target.matches('.tr-extra select.tr-item'))syncReturn();
    });

    const restrictRoute = (autoSelect = false) => {
      const opt = ordSel?.selectedOptions?.[0];
      const linked = Boolean(opt?.value);
      for (const [field, expected] of [[fromLocIn, '主仓库'], [toLocIn, opt?.dataset.to]]) {
        for (const option of field.options) {
          option.disabled = Boolean(linked && option.value && option.value !== expected);
        }
        if (linked && expected) {
          field.value = expected;
        } else if (autoSelect) {
          field.value = '';
        }
      }
    };
    restrictRoute(false);
    const normalNotesLabel=form.querySelector('[data-transfer-notes]').innerHTML;
    const normalPlaceholder=notesIn.placeholder;
    const syncHolderRequired = () => {
      const scrapOption=toLocIn.querySelector('option[value="报废仓"]');
      if(scrapOption){
        scrapOption.disabled=!!ordSel?.value||fromLocIn.value==='个人借用仓';
        if(scrapOption.disabled&&toLocIn.value==='报废仓')toLocIn.value='';
      }
      const isMove = typeSel?.value === '202_INTERNAL_MOVE';
      const isConvert = typeSel?.value === '403_CONFIG_CONVERT';
      const isAdjust = typeSel?.value === '401_ADJUST';
      const scrap=isMove && toLocIn.value==='报废仓';
      form.querySelector('[data-scrap-info]').hidden=!scrap;
      form.querySelector('[data-transfer-notes]').innerHTML=scrap
        ?'报废原因 <span class="req-star" aria-hidden="true">*</span>'
        :isConvert
          ?'转换原因 <span class="req-star" aria-hidden="true">*</span>'
          :normalNotesLabel;
      notesIn.required=scrap||isConvert;
      notesIn.placeholder=scrap
        ?'例如：测试时接口断裂，确认不可修复'
        :isConvert
          ?'例如：客户要求拨码改 MIPI 地址至 0x20 / 历史未分类库存补录配置'
          :normalPlaceholder;
      form.querySelector('[type=submit]').textContent=scrap
        ?'确认报废调拨'
        :isConvert
          ?'确认配置转换'
          :isAdjust
            ?'确认盘点修正'
            :'确认调拨 / 盘点';
      const need = isMove && (fromLocIn?.value === '个人借用仓' || toLocIn?.value === '个人借用仓');
      form.elements.Operator_Person.disabled=!isMove||!upgraded;
      if (holderIn) { holderIn.required = Boolean(need&&fromLocIn.value!=='个人借用仓'); holderIn.disabled = !isMove; }
      syncReturn();
      if (holderLabel) {
        holderLabel.innerHTML = need
          ? '领用人 / 保管责任人 <span class="req-star" aria-hidden="true">*</span>'
          : '领用人 / 保管责任人 <small class="muted" style="font-weight:400;">（个人仓必填）</small>';
      }
    };
    syncHolderRequired();

    itemSel?.addEventListener('change', () => {
      itemSel.classList.toggle('is-placeholder', !itemSel.value);
      syncRowDeductTag(itemSel.value, tagIn);
      syncReturn();
    });
    fromLocIn?.addEventListener('change', () => {
      syncRowDeductTag(itemSel?.value || '', tagIn);
      syncHolderRequired();
    });
    toLocIn?.addEventListener('change', syncHolderRequired);

    typeSel?.addEventListener('change', () => {
      const isMove = typeSel.value === '202_INTERNAL_MOVE';
      const isAdjust = typeSel.value === '401_ADJUST';
      const isConvert = typeSel.value === '403_CONFIG_CONVERT';
      qtyIn.value='';
      qtyIn.min=isAdjust?'':'1';
      form.querySelector('#tr-move-fields').hidden = !isMove;
      form.querySelector('#tr-adj-field').hidden = !isAdjust;
      const convBox = form.querySelector('#tr-convert-fields');
      if (convBox) {
        convBox.hidden = !isConvert;
        for (const el of convBox.querySelectorAll('select, input')) {
          el.disabled = !isConvert;
          if (el.id !== 'tr-conv-target') el.required = isConvert;
        }
      }
      const notesEl = form.elements.Notes;
      const notesLabel = form.querySelector('[data-transfer-notes]');
      if (notesEl) notesEl.required = isConvert;
      if (notesLabel) {
        notesLabel.innerHTML = isConvert
          ? '转换原因 <span class="req-star" aria-hidden="true">*</span>'
          : '调拨用途 / 盘点原因<small class="optional">（选填）</small>';
      }
      const qtyNoteEl = form.querySelector('#tr-qty-note');
      if (qtyNoteEl) qtyNoteEl.hidden = !isAdjust;
      const linesTools = form.querySelector('.drawer-lines-tools');
      if (linesTools) linesTools.hidden = !isMove;
      const submitBtn = form.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.textContent = isConvert ? '确认配置转换' : isAdjust ? '确认盘点修正' : '确认调拨 / 盘点';
      const adjustment=form.elements.Location_Holder;
      adjustment.disabled=!isAdjust;
      adjustment.required=isAdjust;
      adjustment.value='';
      for(const field of [fromLocIn,toLocIn]){
        field.disabled=!isMove;
        field.value='';
      }
      if(holderIn)holderIn.value='';
      const wasLinked=!!ordSel?.value;
      if(ordSel)ordSel.value='';
      // Only unlinking an order should remove the order's material.
      if(wasLinked){form._populateTransferOrder('');syncOrderNotes()}
      else if(!isMove&&tagIn)tagIn.value='';
      restrictRoute(true);
      ordSel.disabled=!isMove;
      ordSel.options[0].textContent=isMove?'— 不关联内部领用单（自由调拨 / 盘点）—':isConvert?'— 配置转换不关联领用单 —':'— 盘点不关联领用单 —';
      if (!isMove) {
        if (refOrdInput) refOrdInput.value = '';
        if (refLineInput) refLineInput.value = '';
      } else {
        syncRowDeductTag(itemSel?.value || '', tagIn, tagIn?.value || '');
      }
      syncHolderRequired();
    });

    ordSel?.addEventListener('change', () => {
      const opt = ordSel.selectedOptions?.[0];
      syncOrderNotes(opt?.dataset.purpose);
      if (!opt || !opt.value) {
        restrictRoute(true);
        if (holderIn) holderIn.value = '';
        if (typeof form._populateTransferOrder === 'function') form._populateTransferOrder('');
        syncHolderRequired();
        return;
      }
      restrictRoute(true);
      if (dateIn && !dateIn.value) dateIn.value = businessDate();
      if (holderIn) holderIn.value = opt.dataset.holder || '';
      if (typeof form._populateTransferOrder === 'function') form._populateTransferOrder(opt.value);
      syncHolderRequired();
      form.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  syncStockPills();

  lockFormOnce(form, async (_e, sessionReqId) => {
    const action = form.dataset.action;
    const payload = Object.fromEntries(new FormData(form).entries());
    payload.Auto_Zero_In = Boolean(form.querySelector('[name="Auto_Zero_In"]')?.checked);

    if(action==='recordOutbound'){
      const selected=form.querySelector('#out-order-select')?.value||'';
      const order=store.state.data.Order_Master.find(o=>o.Order_ID===selected);
      const missing=missingSenderFields(payload,order,payload.Carrier||'顺丰');
      if(missing.length){
        const box=form.querySelector('[data-sender]');
        if(box)box.open=true;
        const labels={Sender_Company:'实际发货公司',Sender_Name:'实际发货人',Sender_Phone:'实际发货电话',Sender_Address:'实际发货地址'};
        toast('请补全：'+missing.map(k=>labels[k]).join('、'),'error');
        form.elements[missing[0]]?.focus();
        return false;
      }
    }
    if(!form.reportValidity())return false;

    if (action === 'recordInbound' || action === 'recordOutbound') {
      const isStrictOut = action === 'recordOutbound' && !payload.Auto_Zero_In;
      const rowEls = Array.from(form.querySelectorAll('#parcel-lines-wrap .parcel-item-row'));
      const items = rowEls.map(row => ({
        Item_ID: row.querySelector('.pi-item').value,
        Lot_Spec_Tag: isStrictOut
          ? row.querySelector('.pi-tag').value.trim()
          : '',
        Qty: Math.max(1, parseNum(row.querySelector('.pi-qty').value)),
        Location_Holder: payload.Location_Holder || '主仓库',
        Ref_Order_ID: row.dataset.refOrder || '',
        Ref_Order_Line_ID: row.dataset.refLine || '',
        ...(action === 'recordInbound' ? readInboundAttributes(row) : {})
      }));
      if (action === 'recordInbound' && !String(payload.Source_Channel || '').trim() && payload.Partner_ID) {
        const ptn = (store.state.data.Partner_Master || []).find(p => p.Partner_ID === payload.Partner_ID);
        if (ptn?.Partner_Name) payload.Source_Channel = ptn.Partner_Name;
      }
      if (isStrictOut) {
        const chk = validateBatchDeductions(stockData(), items, payload.Location_Holder || '主仓库');
        if (!chk.ok) {
          toast(chk.message, 'error');
          rowEls[chk.index]?.querySelector('.pi-tag')?.focus();
          return false;
        }
      }
      if(action==='recordOutbound'){
        const selected=form.querySelector('#out-order-select').value;
        const allowedOrders=new Set([selected,...Array.from(form.querySelectorAll('[name="Extra_Order_ID"]:checked'),i=>i.value)].filter(Boolean));
        applyDestination(payload);
        if(selected&&items.some(i=>!allowedOrders.has(i.Ref_Order_ID)||!i.Ref_Order_Line_ID)){
          toast('请重新选择订单并核对发货明细','error');
          return false;
        }
      }
      payload.Items = items;
      if(action==='recordInbound'&&['101_PO_IN','102_FREE_IN'].includes(payload.Movement_Type)){
        const repeat=possibleRepeat(store.state.data,payload);
        if(repeat&&!window.confirm(`${repeat.Item_ID} 已有同运单或当天同数量的入库记录。若是同一批实物，请取消并核对库存流水。确认是另一批到货并再次增加库存吗？`))return false;
      }
      if (items[0]) {
        payload.Item_ID = items[0].Item_ID;
        payload.Lot_Spec_Tag = items[0].Lot_Spec_Tag;
        payload.Qty = items[0].Qty;
        if(action==='recordOutbound'||items.length===1){
          payload.Ref_Order_ID = items[0].Ref_Order_ID;
          payload.Ref_Order_Line_ID = items[0].Ref_Order_Line_ID;
        }
      }
    }

    if (action === 'recordAssembly') {
      const rowEls = Array.from(form.querySelectorAll('#assy-rows-wrap .bom-edit-row'));
      payload.Components = rowEls.map(row => ({
        Item_ID: row.querySelector('.comp-item').value,
        Lot_Spec_Tag: row.querySelector('.comp-tag').value.trim(),
        Qty: row.querySelector('.comp-qty').valueAsNumber
      }));
      if(!payload.Components.length||payload.Components.some(c=>!c.Item_ID||c.Item_ID===payload.Parent_Item_ID)){
        toast('请添加有效耗料，产出物料不能作为自身耗料','error');return false;
      }
      const chk = validateBatchDeductions(store.state.data, payload.Components, payload.Location_Holder || '主仓库');
      if (!chk.ok) {
        toast(chk.message, 'error');
        rowEls[chk.index]?.querySelector('.comp-tag')?.focus();
        return false;
      }
    }

    if (action === 'recordTransferOrAdjust') {
      if (payload.Movement_Type === '202_INTERNAL_MOVE') {
        if (payload.From_Location === payload.To_Location) {
          toast('调出仓位与调入仓位不能相同', 'error');
          form.querySelector('#tr-to-loc')?.focus();
          return false;
        }
        if ((payload.From_Location === '个人借用仓' || payload.To_Location === '个人借用仓') && !String(payload.Holder_Person || '').trim()) {
          toast('调入或调出「个人借用仓」时请填写领用人姓名', 'error');
          form.querySelector('#tr-holder-person')?.focus();
          return false;
        }
        const items=transferItems(form,payload).map(({_isPrimary,_rowEl,...clean})=>clean);
        try{checkTransfer(store.state.data,payload,items)}
        catch(err){toast(err.message,'error');return false}
        payload.Item_ID=items[0].Item_ID;
        payload.Lot_Spec_Tag=items[0].Lot_Spec_Tag;
        payload.Qty=items[0].Qty;
        payload.Ref_Order_ID=items[0].Ref_Order_ID||payload.Ref_Order_ID||'';
        payload.Ref_Order_Line_ID=items[0].Ref_Order_Line_ID||'';
        if(items[0].Loan_Source_Ledger_ID)payload.Loan_Source_Ledger_ID=items[0].Loan_Source_Ledger_ID;
        if(items.length>1)payload.Items=items;
        if(payload.To_Location==='报废仓'&&!confirm('确认从'+payload.From_Location+'调入报废仓，共 '+items.length+' 行？物料将退出正常使用。'))return false;
        if(payload.From_Location==='个人借用仓'&&payload.To_Location!=='主仓库'&&!confirm('转至其他仓位将核销所选借用余额，记录为其他出库。确认继续？'))return false;
        if(payload.Expected_Return_Date&&payload.Expected_Return_Date<businessDate()&&!confirm('预计归还日已过，借出后将立即产生逾期提醒。确认继续？'))return false;
      } else if (payload.Movement_Type === '403_CONFIG_CONVERT') {
        payload.Stock_Key = String(payload.Lot_Spec_Tag || '').trim();
        payload.Location_Holder = String(payload.Convert_Location || '主仓库').trim();
        payload.Operator_Person = String(payload.Convert_Operator || '').trim();
        payload.Reviewer_Person = String(payload.Reviewer_Person || '').trim();
        payload.Reason = String(payload.Notes || '').trim();
        if (!payload.Operator_Person) { toast('请填写操作人', 'error'); form.querySelector('#tr-conv-op')?.focus(); return false; }
        if (!payload.Reviewer_Person) { toast('请填写复核人', 'error'); form.querySelector('#tr-conv-rev')?.focus(); return false; }
        if (payload.Operator_Person === payload.Reviewer_Person) { toast('填表人（操作人）与复核人不能为同一人', 'error'); form.querySelector('#tr-conv-rev')?.focus(); return false; }
        if (!payload.Reason) { toast('请填写转换原因', 'error'); form.elements.Notes?.focus(); return false; }
      } else {
        if(!Number.isSafeInteger(Number(payload.Qty))||Number(payload.Qty)===0){
          toast('请填写非零整数数量','error');
          form.elements.Qty?.focus();
          return false;
        }
        payload.Lot_Spec_Tag = cleanLotTag(payload.Lot_Spec_Tag);
      }
    }

    try {
      const effectiveAction = action === 'recordTransferOrAdjust'
        ? (payload.Movement_Type === '403_CONFIG_CONVERT' ? 'recordConfigConvert' : (payload.Items ? 'recordTransferBatch' : action))
        : action;
      const res = await store.mutate(effectiveAction, payload, dlgTitleFor(effectiveAction), { requestId: sessionReqId });
      dlg._draft?.commit();
      dlg.close();
      if (res.queued) toast('网络异常，已加入待同步队列并在本地生效', 'error');
      else toast(res.live ? '已写入 Google Sheets 并刷新' : '演示模式：台账流水已更新', 'success');
      return true;
    } catch (err) {
      toast(err.message, 'error');
      return false;
    }
  }, { busyText: '正在写入台账...' });
}

function dlgTitleFor(action) {
  return {
    recordInbound: '收料入库',
    recordOutbound: '发货出库',
    recordAssembly: '组装完工',
    recordTransferOrAdjust: '调拨/盘点',
    recordTransferBatch: '批量调拨',
    recordConfigConvert: '配置转换'
  }[action] || action;
}

/* ==================== Center Modals ==================== */

bindSubcontract(store, openCenterModal, toast);

function fieldTips(){
  return '<details class="field-tips"><summary>ⓘ 库存与字段说明</summary>'+glossary.map(([k,v])=>'<p><b>'+k+'</b> · '+v+'</p>').join('')+'</details>';
}

function openCenterModal(kicker, title, html, setupFn) {
  const dlg = document.getElementById('modal-dialog');
  if(dlg?.open)suspendFormDraft(dlg,{save:true});
  document.getElementById('modal-kicker').textContent = kicker;
  document.getElementById('modal-title').textContent = title;
  const body = document.getElementById('modal-body');
  body.innerHTML = html;
  body.scrollTop = 0;
  rememberForm(dlg,store.state.data);
  if (typeof setupFn === 'function') setupFn(body, dlg);
  if(body.querySelector('#ord-cat-select,#master-item-form,#production-form,#sub-form'))body.insertAdjacentHTML('afterbegin',fieldTips());
  const form=body.querySelector('#new-order-form,#master-item-form');
  if(form){
    const footer=form.querySelector('[type=submit]')?.parentElement;
    footer?.insertAdjacentHTML('afterbegin','<label class="photo-after"><input type="checkbox" data-after-photo> 登记成功后，顺手添加图片资料</label>');
  }
  highlightRequiredStars(body);
  if (!dlg.open) dlg.showModal();
  requestAnimationFrame(() => fitSecondaryDialog(dlg));
}

// Test the actual open content, including sticky footers, before keeping extra space.
const tallWorkspace = matchMedia('(min-width:960px) and (min-height:900px)');
function fitSectionSpacing(dlg) {
  const scroller = dlg.querySelector('.modal-scroll, .drawer-scroll');
  const roomy = dlg.open && tallWorkspace.matches && !document.body.classList.contains('density-compact')
    && scroller?.clientWidth >= 600;
  if (roomy && !dlg.hasAttribute('data-roomy') && scroller.scrollHeight > scroller.clientHeight + 1) return;
  dlg.toggleAttribute('data-roomy', Boolean(roomy));
  if (roomy && scroller.scrollHeight > scroller.clientHeight + 1) dlg.removeAttribute('data-roomy');
}

for (const dlg of document.querySelectorAll('dialog.side-drawer, dialog.center-modal')) {
  let frame;
  function scheduleSpacing() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      fitSectionSpacing(dlg);
    });
  }
  new MutationObserver(scheduleSpacing).observe(dlg, {
    subtree:true, childList:true, attributes:true, attributeFilter:['open','hidden']
  });
  dlg.addEventListener('load', scheduleSpacing, true);
  dlg.addEventListener('pointerup', e => { if (e.target.matches('textarea')) scheduleSpacing(); });
  window.addEventListener('resize', scheduleSpacing);
}

function fitSecondaryDialog(dlg) {
  if (!dlg?.open) return;
  const scroller = dlg.querySelector('.modal-scroll, .drawer-scroll');
  if (!scroller) return;
  dlg.removeAttribute('data-roomy');
  const collapsible = Array.from(scroller.querySelectorAll('details.field-tips[open], details.aux-kit-bar[open], details.optional-group[open]'));
  for (const d of collapsible) {
    if (scroller.scrollHeight <= scroller.clientHeight + 2) break;
    d.open = false;
  }
  fitSectionSpacing(dlg);
}
window.addEventListener('resize', () => {
  fitSecondaryDialog(document.getElementById('modal-dialog'));
  fitSecondaryDialog(document.getElementById('action-drawer'));
});

function openNewOrderModal(initialCat = 'RD_SAMPLE', options = {}) {
  const nextOpts = (!options.editOrder && !options.convertFrom && !options.copy && !options.prefillItemId && !options.preregister && currentInspectedItemId())
    ? { ...options, prefillItemId: currentInspectedItemId() }
    : options;
  const modalTitle = nextOpts.preregister
    ? '零采待到货预登记（尚未到货）'
    : nextOpts.editOrder
    ? `编辑单据 ${nextOpts.editOrder.order.Order_ID}`
    : (nextOpts.convertFrom
        ? `研发需求转化为正式订单 (${nextOpts.convertFrom.order.Order_ID})`
        : nextOpts.copy ? '复制为新单 · 请核对数量、交期和收件信息' : '新建单据');

  openCenterModal(
    'ORDER & DEMAND DISPATCH',
    modalTitle,
    renderOrderModalHtml(store.state.data, initialCat, nextOpts),
    (body, dlg) => {
      bindDynamicOrderModal(
        body,
        store.state.data,
        async ({ order, lines, inlinePartner, inlineContact, convertFromOrderId, requestId, label }) => {
          try {
            // 复合建单事务：单次请求内原子完成新伙伴 + 新收件人 + 订单及多行明细 + 源研发单转化关闭
            const moved=body.querySelector('#ord-lines-wrap')?.dataset.moved==='true';
            const cfg=store.state.config;
            const pictures=body.querySelector('[data-after-photo]')?.checked;
            const res = await store.mutate(
              'saveOrder',
              {
                order,
                lines,
                ...(inlinePartner ? { inlinePartner } : {}),
                ...(inlineContact ? { inlineContact } : {}),
                ...(convertFromOrderId ? { convertFromOrderId } : {})
              },
              label,
              { requestId, ...((pictures||moved)?{optimistic:false}:{}) }
            );
            if(moved && res.ok && res.result?.lines?.length){
              const ids=res.result.lines.map(l=>l.Order_Line_ID);
              if(!rememberRows(cfg,'lines:'+res.result.order.Order_ID,ids))
                toast('单据已保存，浏览器无法记住物料顺序','info');
              renderShell();
            }
            dlg._draft?.commit();
            dlg.close();
            if(pictures&&res.ok&&res.result?.order?.Order_ID)managePhotos('ORDER',res.result.order.Order_ID);
            const savedId=res.result?.order?.Order_ID||'';
            toast(res.live ? (res.optimistic ? `${label}${savedId?' '+savedId:''}已提交，后台同步中` : `单据${savedId?' '+savedId:''}已同步至 Google Sheets`) : `${label}${savedId?'已完成：'+savedId:''}`, 'success');
            return true;
          } catch (err) {
            toast(err.message, 'error');
            return false;
          }
        },
        {
          onFulfillmentBlock: async proposal => {
            const items=new Map((store.state.data.Item_Master||[]).map(item=>[item.Item_ID,item]));
            const overflow=Array.isArray(proposal.overflowLines)&&proposal.overflowLines.length?proposal.overflowLines:[{Item_ID:proposal.itemId,Requested_Qty:proposal.qty,Planned_Date:proposal.plannedDate}];
            const within=Array.isArray(proposal.withinLines)?proposal.withinLines:[];
            const fmt=lines=>lines.map(line=>[line.Item_ID,items.get(line.Item_ID)?.Item_Name||line.Item_ID,requirementLabel(store.state.data,line)||line.Spec_Variant||'',`× ${line.Requested_Qty} ${items.get(line.Item_ID)?.Unit||'件'}`,line.Planned_Date||''].filter(Boolean).join(' · ')).join('\n  ');
            const signature=lines=>{const map=new Map();for(const line of lines||[]){const key=JSON.stringify([line.Item_ID,line.Config_Mode,line.Required_Variant_ID,line.Spec_Variant||'',line.Planned_Date||'']);map.set(key,(map.get(key)||0)+parseNum(line.Requested_Qty));}return map};
            const source=signature(proposal.originalLines||[]),split=signature([...within,...overflow]);
            const balanced=source.size>0&&source.size===split.size&&[...source].every(([key,qty])=>split.get(key)===qty);
            if(!balanced){alert('拆分前后逐行数量或物料不一致，已取消转单，请返回核对。');return false}
            if (!window.confirm(`${proposal.issue.message}\n\n拆分预览（按物料与输入行逐项核对，每行拆分前后数量相等）：\n【留在 ${proposal.poNo||'原正式 PO'} 安排】\n  ${within.length?fmt(within):'无，可返回调整数量'}\n【转入同公司临时订单 TMP 待补签】\n  ${fmt(overflow)}\n\n原单不会自动提交，接受后会保留完整原单草稿，并继续办理 TMP 与临时单出货单。`)) return false;
            dlg._draft?.saveSilently();
            dlg.close();
            openCustomerPOModal({
              type: 'TEMP', companyId: proposal.companyId, projectId: proposal.projectId,
              referencePoId: proposal.referencePoId, prefillItemId: overflow[0].Item_ID,
              prefillQty: overflow[0].Requested_Qty, prefillDate: overflow[0].Planned_Date, purpose: proposal.orderDraft?.Purpose_Background||proposal.purpose,
              prefillLines:overflow.map(line=>({Item_ID:line.Item_ID,Ordered_Qty:line.Requested_Qty,Planned_Date:line.Planned_Date||''})),
              startOrderAfter: overflow, carryOrder: proposal.orderDraft||null, withinLines:within, sourceDraftPoId:proposal.sourcePoId, sourcePoNo:proposal.poNo
            });
            return true;
          },
          onQuickCreateItem: async (itemDraft, reqId) => {
            const iRes = await store.mutate('saveItem', itemDraft, '建单快捷新增料号', { requestId: reqId });
            const created = iRes.result?.item ||
              store.state.data.Item_Master[store.state.data.Item_Master.length - 1];
            toast(`已新建料号 ${created?.Item_Name || ''} (${created?.Item_ID || ''})`, 'success');
            return created;
          }
        }
      );
      const newOrderForm=body.querySelector('#new-order-form');
      if(nextOpts.editOrder||nextOpts.copy||nextOpts.convertFrom)guardUnsavedEdit(dlg,newOrderForm);
      if(newOrderForm&&!nextOpts.editOrder&&!nextOpts.convertFrom&&!nextOpts.copy){
        const forceDirty=Boolean(nextOpts.prefillOrder);
        const controller=bindFormDraft({dialog:dlg,form:newOrderForm,state:store.state,kind:'order',action:nextOpts.preregister?'adhoc-preregister':'new-order',title:nextOpts.preregister?'零采待到货预登记':'新建单据',toast,forceDirty});
        if(forceDirty)controller.saveSilently();
      }
    }
  );
}

function openNewOrderPortal(){
  openCenterModal('CREATE DOCUMENT · CHOOSE DIRECTION','新建单据 · 先选择业务方向',renderOrderPortalHtml());
}

function keepOnlyWithinQuotaInOriginalDraft(options){
  try{
    const storage=globalThis.localStorage,state=store.state;
    const draft=listDrafts(storage,state,'new-order',options.sourceDraftPoId||'')[0];
    if(!draft)return;
    const within=Array.isArray(options.withinLines)?options.withinLines:[];
    if(!within.length){removeDraft(storage,state,draft.id);return}
    const snapshot=structuredClone(draft.snapshot);
    snapshot.orderLines=within.map(line=>({Item_ID:line.Item_ID,configuration:line.Required_Variant_ID?'V:'+line.Required_Variant_ID:line.Config_Mode,Spec_Variant:line.Spec_Variant||'',Requested_Qty:String(line.Requested_Qty),Planned_Date:line.Planned_Date||''}));
    const planned=snapshot.scalars?.find(record=>record.key==='i:ord-planned-date');
    if(planned&&within[0].Planned_Date)planned.value=within[0].Planned_Date;
    const kind=String(draft.title||'').split('·')[0].trim()||'客户订单';
    const title=`${kind} · ${within[0].Item_ID} ×${within[0].Requested_Qty}${within.length>1?' 等':''}`;
    saveDraft(storage,state,{...draft,title,snapshot});
  }catch(_){}
}

function openCustomerPOModal(options = {}) {
  const type = options.type === 'TEMP' ? 'TEMP' : 'FORMAL';
  const edit = options.editPo || null;
  openCenterModal('CUSTOMER PO · ' + (type === 'TEMP' ? '待补签临时订单' : '正式承诺'), edit ? `编辑 ${edit.PO_No}` : `新建${type === 'TEMP' ? '临时订单' : '正式 PO'}`, renderCustomerPOFormHtml(store.state.data, options), (body, dlg) => {
    const form=body.querySelector('#customer-po-form');
    bindCustomerPOForm(form, store.state.data, { onSave: async payload => {
      try {
        const res = await store.mutate('saveCustomerPO', payload, edit ? '保存客户 PO 修改' : `创建${type === 'TEMP' ? '临时订单' : '正式 PO'}`, { optimistic: false });
        dlg._draft?.commit();
        dlg.close(); renderShell();
        const savedNo=res.result?.po?.PO_No||'';
        if(options.startOrderAfter?.length&&options.carryOrder)keepOnlyWithinQuotaInOriginalDraft(options);
        toast(options.startOrderAfter?.length?`临时订单 ${savedNo} 已新建；请继续核对并保存出货单（${options.sourcePoNo||'原正式 PO'} 可安排部分已留在草稿）`:`${type === 'FORMAL' ? '正式 PO' : '临时订单'} ${savedNo} 已保存`, 'success');
        if (options.startOrderAfter?.length && res.result?.po?.PO_ID) openNewOrderModal('SO_FORMAL', { poId: res.result.po.PO_ID, prefillLines: options.startOrderAfter, prefillOrder: options.carryOrder||null });
        return true;
      } catch (err) { toast(err.message, 'error'); return false; }
    }});
    if(form)bindFormDraft({dialog:dlg,form,state:store.state,kind:'cpo',action:edit?'customer-po-edit':'customer-po-new',sourceKey:edit?edit.PO_ID:'',title:'客户 PO',toast,forceDirty:Boolean(options.startOrderAfter?.length)});
  });
}

function openCustomerPOConvert(sourcePoId) {
  openCenterModal('CUSTOMER PO · 转正与合并', '临时订单转正 / 合并', renderConversionFormHtml(store.state.data, sourcePoId), body => {
    bindConversionForm(body.querySelector('#customer-po-convert-form'), store.state.data, { onSave: async payload => {
      try {
        const res = await store.mutate('convertCustomerPO', payload, '临时订单转正 / 合并', { optimistic: false });
        document.getElementById('modal-dialog')?.close(); renderShell();
        toast(`已处理，目标正式 PO：${res.result?.po?.PO_No || ''}`, 'success'); return true;
      } catch (err) { toast(err.message, 'error'); return false; }
    }});
  });
}

function openItemModal(options = {}) {
  const editItem = options.editItem || null;
  const baseline = editItem ? recipeLines(store.state.data,editItem.Item_ID) : null;
  const title = editItem
    ? `编辑物料与 BOM 配方 · ${editItem.Item_ID}`
    : '新增物料主数据（支持同弹窗配置多行组装 BOM）';

  openCenterModal(
    'MASTER DATA · ITEM & BOM',
    title,
    renderNewItemFormHtml(store.state.data, options),
    (body, dlg) => {
      const originDrawer=document.querySelector('#action-drawer[open]');
      bindItemModalForm(body, store.state.data, {
        ...options,
        onEditExisting: existingItem => openItemModal({ editItem: existingItem })
      }, async ({ item, syncBom, bomLines, isEdit, isArchive, requestId }) => {
        try {
          const pictures=body.querySelector('[data-after-photo]')?.checked;
          const res = await store.mutate(
            'saveItem',
            { item, syncBom, bomLines, ...(baseline && !isArchive ? {bomBaseline:baseline} : {}) },
            isArchive ? '归档料号' : (isEdit ? '更新料号与BOM' : '新增料号与BOM'),
            { requestId, ...(pictures?{optimistic:false}:{}) }
          );
          dlg._draft?.commit();
          dlg.close();
          if(pictures&&!isArchive&&res.ok&&res.result?.item?.Item_ID)managePhotos('ITEM',res.result.item.Item_ID);
          if (isArchive) {
            if (store.state.inspected?.kind === 'item' && store.state.inspected?.id === item.Item_ID) {
              document.getElementById('inspector-drawer')?.close();
            }
            toast(`已归档移除物料 ${item.Item_ID}`, 'info');
            return true;
          }
          const saved = res.result?.item ||
            store.state.data.Item_Master[store.state.data.Item_Master.length - 1];

          // 若从出入库抽屉唤起新建物料，保存后自动注入并选中当前抽屉最后一行
          const actionDlg = document.getElementById('action-drawer');
          if (actionDlg?.open && actionDlg===originDrawer && saved?.Item_ID) {
            const label = `${saved.Item_Name} (${[saved.Item_ID,saved.Drawing_Number].filter(Boolean).join(' · ')}) · 在库0`;
            actionDlg.querySelectorAll('select.pi-item, #tr-item-id, #assy-parent-id').forEach(sel => {
              if (!Array.from(sel.options).some(o => o.value === saved.Item_ID)) {
                sel.add(new Option(label, saved.Item_ID));
              }
            });
            const lastParcelSel = actionDlg.querySelector('#parcel-lines-wrap .parcel-item-row:last-child select.pi-item');
            if(lastParcelSel){
              lastParcelSel.value=saved.Item_ID;
              lastParcelSel.dispatchEvent(new Event('change',{bubbles:true}));
            }
          }
          toast(isEdit ? '物料主数据与 BOM 配方已更新' : `已保存物料 ${saved?.Item_ID || ''}`, 'success');
          return true;
        } catch (err) {
          toast(err.message, 'error');
          return false;
        }
      });
      const itemForm=body.querySelector('#master-item-form');
      if(itemForm)bindFormDraft({dialog:dlg,form:itemForm,state:store.state,kind:'item',action:editItem?'item-edit':'item-new',sourceKey:editItem?.Item_ID||'',title,toast});
    }
  );
}

function openPartnerModal(editPartner = null) {
  const hasOpenOrd = editPartner && (store.state.data.Order_Master || []).some(o =>
    o.Partner_ID === editPartner.Partner_ID && o.Status !== 'Done' && o.Status !== 'Cancelled'
  );
  openCenterModal(
    'CRM · PARTNER',
    editPartner ? `编辑伙伴档案 · ${editPartner.Partner_ID}` : '新建客户 / 供应商档案',
    `
    <form id="partner-form" class="form-stack">
      <label class="field"><span>公司 / 机构名称 *</span><input name="Partner_Name" value="${escapeHtml(editPartner?.Partner_Name || '')}" required></label>
      <div class="form-grid">
        <label class="field"><span>商业角色定位 *</span>
          <select name="Partner_Type">
            ${[
              ['Customer', 'Customer 客户'],
              ['Supplier', 'Supplier 供应商（仍可双向寄送研发料）'],
              ['Both', 'Both 双向商业伙伴']
            ].map(([v, lbl]) => `<option value="${v}" ${(editPartner?.Partner_Type || 'Customer') === v ? 'selected' : ''}>${lbl}</option>`).join('')}
          </select>
        </label>
        <label class="field"><span>业务分类</span><input data-suggest="category" name="Category" value="${escapeHtml(editPartner?.Category || '')}" placeholder="如 整机客户 / 模组代工厂 / 研发方案商"></label>
      </div>
      <label class="field"><span>我司对接负责人 (DRI)</span><input data-suggest="dri" name="Our_Account_DRI" value="${escapeHtml(editPartner?.Our_Account_DRI || '')}" placeholder="姓名"></label>
      <label class="field"><span>合作背景与往来备注</span><textarea name="Notes">${escapeHtml(editPartner?.Notes || '')}</textarea></label>
      <div class="dialog-actions">
        ${editPartner ? `
          <button type="button" class="ghost-btn sm" id="btn-archive-partner"
            ${hasOpenOrd ? 'disabled title="该伙伴仍有未完结单据，请先完结或取消单据"' : ''}
            style="color:${hasOpenOrd ? 'var(--ink-muted)' : 'var(--terracotta)'}">
            归档此伙伴
          </button>
          <span class="spacer"></span>
        ` : ''}
        <button type="submit" class="primary">${editPartner ? '保存伙伴修改' : '保存伙伴档案'}</button>
      </div>
    </form>
  `,
    (body, dlg) => {
      const form = body.querySelector('form');
      const archBtn = body.querySelector('#btn-archive-partner');
      archBtn?.addEventListener('click', () => {
        if (form.dataset.submitting === 'true' || form.dataset.committed === 'true') return;
        withButtonLock(archBtn, async reqId => {
          try {
            await store.mutate('savePartner', { Partner_ID: editPartner.Partner_ID, Is_Archived: true }, '归档伙伴', { requestId: reqId });
            form.dataset.committed = 'true';
            dlg._draft?.commit();
            dlg.close();
            if (store.state.inspected?.kind === 'partner' && store.state.inspected?.id === editPartner.Partner_ID) {
              document.getElementById('inspector-drawer')?.close();
            }
            toast(`伙伴 ${editPartner.Partner_Name} 已归档`, 'info');
          } catch (err) {
            toast(err.message, 'error');
          }
        }, '正在归档...');
      });
      lockFormOnce(form, async (_e, reqId) => {
        try {
          await store.mutate('savePartner', {
            ...(editPartner ? { Partner_ID: editPartner.Partner_ID, Record_Version: parseNum(editPartner.Record_Version || 1) } : {}),
            ...Object.fromEntries(new FormData(form).entries())
          }, editPartner ? '更新伙伴档案' : '新建伙伴', { requestId: reqId });
          dlg._draft?.commit();
          dlg.close();
          toast('伙伴档案已保存', 'success');
          return true;
        } catch (err) {
          toast(err.message, 'error');
          return false;
        }
      }, { busyText: '正在保存...' });
      bindFormDraft({dialog:dlg,form,state:store.state,kind:'partner',action:editPartner?'partner-edit':'partner-new',sourceKey:editPartner?.Partner_ID||'',title:editPartner?'编辑伙伴':'新建伙伴',toast});
    }
  );
}

function openContactModal(defaultPartnerId = '', editContact = null) {
  const activePartnerId = editContact?.Partner_ID || defaultPartnerId || store.state.data.Partner_Master?.[0]?.Partner_ID || '';
  const partnerOpts = (store.state.data.Partner_Master || []).map(p =>
    `<option value="${escapeHtml(p.Partner_ID)}" ${p.Partner_ID === activePartnerId ? 'selected' : ''}>${escapeHtml(p.Partner_Name)}</option>`
  ).join('');
  const isDef = editContact
    ? (editContact.Is_Default === true || String(editContact.Is_Default).toUpperCase() === 'TRUE')
    : !(store.state.data.Contact_Master || []).some(c => c.Partner_ID === activePartnerId);

  openCenterModal(
    'CRM · CONTACT',
    editContact ? `编辑联系人地址簿 · ${editContact.Contact_Name}` : '添加联系人与常用收件地址',
    `
    <form id="contact-form" class="form-stack">
      <label class="field"><span>所属伙伴公司 *</span><select data-lookup="partner" name="Partner_ID" required>${partnerOpts}</select></label>
      <div class="form-grid">
        <label class="field"><span>联系人姓名 *</span><input name="Contact_Name" value="${escapeHtml(editContact?.Contact_Name || '')}" required></label>
        <label class="field"><span>部门与岗位</span><input data-suggest="role" name="Role_Title" value="${escapeHtml(editContact?.Role_Title || '')}" placeholder="如 硬件研发组"></label>
      </div>
      <label class="field"><span>联系电话</span><input name="Phone" value="${escapeHtml(editContact?.Phone || '')}" placeholder="手机或座机"></label>
      <label class="field"><span>详细收件地址 *</span><textarea name="Shipping_Address" required>${escapeHtml(editContact?.Shipping_Address || '')}</textarea></label>
      <label class="check-banner">
        <input type="checkbox" name="Is_Default" value="1" ${isDef ? 'checked' : ''}>
        <span><strong>设为该公司默认收件人</strong> ${helpDot('新建该公司的订单或寄送需求时自动优先带出此联系人与地址。')}</span>
      </label>
      <div class="dialog-actions">
        ${editContact ? `<button type="button" class="ghost-btn sm" id="btn-archive-contact" style="color:var(--terracotta)">归档移除联系人</button><span class="spacer"></span>` : ''}
        <button type="submit" class="primary">${editContact ? '保存联系人修改' : '保存地址簿'}</button>
      </div>
    </form>
  `,
    (body, dlg) => {
      const form = body.querySelector('form');
      const archBtn = body.querySelector('#btn-archive-contact');
      archBtn?.addEventListener('click', () => {
        if (form.dataset.submitting === 'true' || form.dataset.committed === 'true') return;
        withButtonLock(archBtn, async reqId => {
          try {
            await store.mutate('saveContact', { Contact_ID: editContact.Contact_ID, Is_Archived: true }, '归档联系人', { requestId: reqId });
            form.dataset.committed = 'true';
            dlg._draft?.commit();
            dlg.close();
            toast(`已归档联系人 ${editContact.Contact_Name}`, 'info');
          } catch (err) {
            toast(err.message, 'error');
          }
        }, '正在归档...');
      });
      lockFormOnce(form, async (_e, reqId) => {
        const d = Object.fromEntries(new FormData(form).entries());
        try {
          await store.mutate('saveContact', {
            ...(editContact ? { Contact_ID: editContact.Contact_ID, Record_Version: parseNum(editContact.Record_Version || 1) } : {}),
            ...d,
            Is_Default: Boolean(d.Is_Default)
          }, editContact ? '更新联系人' : '新增联系人', { requestId: reqId });
          dlg._draft?.commit();
          dlg.close();
          toast('联系人地址已保存', 'success');
          return true;
        } catch (err) {
          toast(err.message, 'error');
          return false;
        }
      }, { busyText: '正在保存...' });
      bindFormDraft({dialog:dlg,form,state:store.state,kind:'contact',action:editContact?'contact-edit':'contact-new',sourceKey:editContact?.Contact_ID||'',title:editContact?'编辑联系人':'新增联系人',toast});
    }
  );
}

function openEditLedgerMetaModal(row) {
  const it = (store.state.data.Item_Master || []).find(i => i.Item_ID === row.Item_ID);
  openCenterModal(
    'LEDGER AUDIT · META FIX',
    `修正流水来源与说明 · ${row.Ledger_ID}`,
    `
    <form class="form-stack">
      <p class="callout">本窗口只修正<strong>来源渠道与说明文字</strong>。历史规格备注、库存分类、保管人或领用人都在入库或对应业务发生时写入，不能在这里修改；数量或物料录错请使用「红字冲销」。</p>
      <div class="muted mono" style="font-size:12px;">${escapeHtml(row.Txn_Date)} · ${escapeHtml(it?.Item_Name || row.Item_ID)} · 数量变动: <strong>${parseNum(row.Qty_Delta) > 0 ? '+' + parseNum(row.Qty_Delta) : parseNum(row.Qty_Delta)}</strong></div>
      <label class="field"><span>来源渠道 (Source_Channel)</span><input data-suggest="source" name="Source_Channel" value="${escapeHtml(row.Source_Channel || '')}"></label>
      <label class="field"><span>备注说明 (Notes)</span><textarea name="Notes">${escapeHtml(row.Notes || '')}</textarea></label>
      <div class="dialog-actions"><button type="submit" class="primary">保存凭证备注修正</button></div>
    </form>
  `,
    (body, dlg) => {
      const form = body.querySelector('form');
      lockFormOnce(form, async (_e, reqId) => {
        const d = Object.fromEntries(new FormData(form).entries());
        try {
          await store.mutate('updateLedgerMeta', {
            Ledger_ID: row.Ledger_ID,
            Source_Channel: d.Source_Channel,
            Notes: d.Notes
          }, '修正流水备注', { requestId: reqId });
          dlg.close();
          toast(`已更新凭证 ${row.Ledger_ID} 来源与说明`, 'success');
          return true;
        } catch (err) {
          toast(err.message, 'error');
          return false;
        }
      }, { busyText: '正在保存...' });
    }
  );
}

function openScrapDisposal(row){
  const left=scrapRemaining(store.state.data.Inventory_Ledger,row);
  const item=store.state.data.Item_Master.find(i=>i.Item_ID===row.Item_ID);
  openCenterModal('报废仓 · '+row.Ledger_ID,'登记实物处置',`
    <form class="form-stack">
      <strong>${escapeHtml(item?.Item_Name||row.Item_ID)} · ${escapeHtml(stockLabel(store.state.data,row.Stock_Key??row.Lot_Spec_Tag))}</strong>
      <p class="callout warn">仅在实物已销毁或交付回收后登记。处置将扣减报废仓及实物总数，原报废调拨不可再冲销。</p>
      <label class="field">处置数量（剩余 ${left}）<input name="Qty" type="number" min="1" max="${left}" step="1" required></label>
      <label class="field">处置方式及经办人<input name="Reason" required maxlength="300" placeholder="例如：交回收商，经办人及回收单号"></label>
      <div class="dialog-actions"><button type="submit" class="primary">确认实物已处置</button></div>
    </form>`,(body,dlg)=>{
      const form=body.querySelector('form');
      lockFormOnce(form,async(_e,requestId)=>{
        const Reason=form.elements.Reason.value.trim(),Qty=Number(form.elements.Qty.value);
        if(!Reason){toast('请填写处置说明','error');return false}
        if(!confirm('确认已处置 '+Qty+' 件实物？此操作不可冲销。'))return false;
        try{
          await store.mutate('disposeScrap',{Ledger_ID:row.Ledger_ID,Qty,Reason},'报废处置',{requestId});
          dlg.close();toast('已登记报废处置','success');return true;
        }catch(err){toast(err.message,'error');return false}
      });
    });
}

function openReverseLedgerModal(row) {
  const it = (store.state.data.Item_Master || []).find(i => i.Item_ID === row.Item_ID);
  const delta = parseNum(row.Qty_Delta);
  const isAssy = Boolean(row.Assembly_Batch_ID);
  openCenterModal(
    'LEDGER AUDIT · REVERSAL',
    `确认红字冲销 · ${isAssy ? row.Assembly_Batch_ID : row.Ledger_ID}`,
    `
    <form class="form-stack">
      <p class="callout warn">
        ${row.Business_Type==='SCRAP_MOVE'?'将成组冲销两笔报废调拨，恢复原仓位、原批次余额。':isAssy
          ? `该流水属于组装批次 <strong>${escapeHtml(row.Assembly_Batch_ID)}</strong>：确认后系统将<strong>整批成对冲销</strong>该批次的全部散料扣减与成品产出，确保子母件库存严格平衡。`
          : `系统将按 SAP 红字冲销规范自动追加一笔反向凭证（<strong>${delta > 0 ? -delta : '+' + Math.abs(delta)}</strong>），并在原凭证标注 <code>[已冲销]</code>${row.Ref_Order_Line_ID ? '，同时自动回退关联单据的已交付进度' : ''}。`}
      </p>
      <div class="mono muted" style="font-size:12px;">原凭证: ${escapeHtml(row.Ledger_ID)} · ${escapeHtml(row.Txn_Date)} · ${escapeHtml(it?.Item_Name || row.Item_ID)} (${delta > 0 ? '+' + delta : delta})</div>
      <label class="field">
        <span>冲销原因说明（写入审计备注） *</span>
        <input name="Reason" value="" placeholder="例如：手误录错，冲销重录" autocomplete="off" required maxlength="300">
      </label>
      <div class="dialog-actions">
        <button type="submit" class="primary">确认执行红字冲销</button>
      </div>
    </form>
  `,
    (body, dlg) => {
      const form = body.querySelector('form');
      form.querySelector('[name="Reason"]')?.addEventListener('input',e=>e.currentTarget.setCustomValidity(''));
      watchImpact(form,store.state.data,()=>store.previewLedger('reverseLedgerEntry',{Ledger_ID:row.Ledger_ID}));
      lockFormOnce(form, async (_e, reqId) => {
        const reason = new FormData(form).get('Reason');
        const cleanReason=String(reason||'').trim();
        const reasonInput=form.querySelector('[name="Reason"]');
        reasonInput?.setCustomValidity(cleanReason?'':'请填写具体冲销原因');
        if(!cleanReason){reasonInput?.reportValidity();return false}
        try {
          const res = await store.mutate('reverseLedgerEntry', {
            Ledger_ID: row.Ledger_ID,
            Reason: cleanReason
          }, '红字冲销流水', { requestId: reqId });
          dlg.close();
          toast(`已完成红字冲销（生成 ${res.result?.reversedCount || 1} 笔对冲流水）`, 'success');
          return true;
        } catch (err) {
          toast(err.message, 'error');
          return false;
        }
      }, { busyText: '正在冲销...' });
    }
  );
}

/* ==================== Ctrl+K Command Palette ==================== */

function revealCommandItem(id) {
  const state=store.state, f=state.filters;
  const findRow=()=>document.querySelector(`#app-main tr[data-inspect-kind="item"][data-inspect-id="${CSS.escape(id)}"]`);
  if(state.route!=='master'){
    history.pushState(null,'','#master');
    state.route='master';
    renderShell();
  }
  if(!findRow()){
    Object.assign(f,{masterMatrix:false,masterKind:'ALL',masterQuery:''});
    renderShell();
    if(!findRow() && state.scope!=='ALL')changeScope('ALL');
  }
  // Center before the split drawer records its scroll anchor.
  const row=findRow();
  row?.cells[0]?.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
  openInspector('item',id);
}

function openCommandPalette() {
  const dlg = document.getElementById('command-dialog');
  const input = document.getElementById('cmd-input');
  const results = document.getElementById('cmd-results');
  const entries = buildCommandEntries(store.state.data);
  input.value = '';
  results.innerHTML = renderCommandResults(entries, '');
  input.oninput = () => {
    results.innerHTML = renderCommandResults(entries, input.value);
  };
  bindListKeys(input,results,'[data-cmd-kind]');
  if (!dlg.open) dlg.showModal();
  input.focus();
}

/* ==================== Global Event Delegation & Init ==================== */

const desktopDetails = matchMedia('(min-width:1180px)');
// Both drawers occupy the same right edge, even when an action overlays a detail.
function watchDrawerLayout(inspector) {
  const workspace = document.querySelector('.workspace');
  let unlock = () => {};
  function sync() {
    const action = document.getElementById('action-drawer');
    const wide = desktopDetails.matches;
    const split = wide && (inspector.open || !!action?.open);
    const editing = wide && !!action?.open;
    const classes = document.body.classList;
    if (classes.contains('split-open') === split && classes.contains('action-open') === editing) return;
    unlock();
    const main = document.getElementById('app-main');
    const selected = main.querySelector('tbody tr[data-selected="true"]');
    const scroller = selected?.closest('.table-scroll') || main.querySelector('.table-scroll') || main;
    const edge = scroller.getBoundingClientRect();
    const visible = row => {
      const rect = row.getBoundingClientRect();
      return rect.bottom > edge.top + 36 && rect.top < edge.bottom;
    };
    const anchor = selected && visible(selected) ? selected :
      Array.from(scroller.querySelectorAll('tbody tr')).find(visible);
    const top = anchor?.getBoundingClientRect().top;
    classes.toggle('split-open', split);
    classes.toggle('action-open', editing);
    if (!anchor) return;
    // Column wrapping can change row heights several times during a slide.
    const align = () => {
      if (!anchor.isConnected) return;
      const delta = anchor.getBoundingClientRect().top - top;
      if (Math.abs(delta) > 0.5) scroller.scrollTop += delta;
    };
    const observer = new ResizeObserver(align);
    observer.observe(workspace);
    const stop = () => {
      observer.disconnect();
      clearTimeout(timer);
      scroller.removeEventListener('wheel', stop);
      scroller.removeEventListener('touchstart', stop);
    };
    const timer = setTimeout(stop, 320);
    unlock = stop;
    scroller.addEventListener('wheel', stop, {passive:true});
    scroller.addEventListener('touchstart', stop, {passive:true});
    align();
  }
  // Saving replaces the action dialog with a fresh node. Observe its replacement too.
  const changes = new MutationObserver(sync);
  changes.observe(document.body, {attributes:true, attributeFilter:['open'], subtree:true});
  function adapt() {
    if (inspector.open && !document.querySelector('dialog:modal:not(#inspector-drawer)') &&
        inspector.matches(':modal') === desktopDetails.matches) {
      inspector.close();
      showDrawer(inspector);
    }
    sync();
  }
  desktopDetails.addEventListener('change', adapt);
  document.addEventListener('close', e => {
    if (e.target instanceof HTMLDialogElement) adapt();
  }, true);
  sync();
}
function init() {
  const toolbarEl = document.querySelector('.toolbar');
  if (toolbarEl && typeof ResizeObserver !== 'undefined') {
    const syncToolbarH = () => {
      const h = toolbarEl.offsetHeight;
      if (h > 0) document.documentElement.style.setProperty('--toolbar-h', h + 'px');
    };
    syncToolbarH();
    new ResizeObserver(syncToolbarH).observe(toolbarEl);
  }
  installPhotos(store,toast);
  installAssist(store,(key,kind,id)=>{
    if(kind)return openInspector(kind,id);
    if(['orders','dashboard','partners','master','ledger','bom'].includes(key))location.hash=key;
    else if(['assembly','transfer','inbound'].includes(key))openActionDrawer(key);
    else openNewOrderModal(key);
  });
  document.addEventListener('click',async e=>{
    const btn=e.target.closest('[data-duplicate],[data-chase],[data-pay-jump],[data-clip]');
    if(!btn)return;
    const d=store.state.data;
    if(btn.dataset.clip){
      try{await navigator.clipboard.writeText(btn.dataset.clip);toast('已复制 '+btn.dataset.clip)}
      catch{toast('浏览器未允许复制，请手动选择文本','error')}
    }else if(btn.dataset.duplicate){
      const o=d.Order_Master.find(o=>o.Order_ID===btn.dataset.duplicate);
      if(o?.Order_Category==='PO_ADHOC')return toast('历史零采单仅作兼容；已到货请从收料入库登记102，未到货请新建零采预登记','info');
      if(o)openNewOrderModal(o.Order_Category,{copy:copyDraft(o,d.Order_Line)});
    }else if(btn.dataset.chase){
      const o=d.Order_Master.find(o=>o.Order_ID===btn.dataset.chase);
      const ids=d.Order_Line.filter(l=>l.Order_ID===btn.dataset.chase&&pending(o,l)).map(l=>l.Order_Line_ID);
      if(!ids.length)return toast('没有待交明细');
      try{openReminder(store,openCenterModal,toast,ids,true)}catch(err){toast(err.message,'error')}
    }else document.querySelector('#inspector-body [name=Payment_Amount]')?.focus();
  });
  const inspector = document.getElementById('inspector-drawer');
  const rail = document.getElementById('rail-toggle');
  function setRail(compact) {
    document.body.classList.toggle('rail-mini',compact);
    rail.innerHTML = compact ? icon('chevronRight') : icon('chevronLeft');
    rail.title = compact ? '展开导航' : '收起导航';
    rail.setAttribute('aria-label',rail.title);
    rail.setAttribute('aria-expanded',String(!compact));
  }
  try { setRail(localStorage.getItem('allocation_rail') === 'mini'); } catch { setRail(false); }
  rail.onclick = () => {
    setRail(!document.body.classList.contains('rail-mini'));
    try { localStorage.setItem('allocation_rail',document.body.classList.contains('rail-mini')?'mini':'full'); } catch {}
  };
  document.querySelectorAll('.sidebar nav a,.sidebar-ops button').forEach(el => {
    const label = el.querySelector('span').textContent.trim();
    el.title ||= label;
    el.setAttribute('aria-label',label);
  });
  watchDrawerLayout(inspector);
  bindOrderSequence(store,renderShell,toast);
  bindMoves(store,renderShell,toast);
  document.addEventListener('keydown',e=>{
    if (e.key === 'Escape' && inspector.open && !document.querySelector('dialog:modal,:popover-open')) {
      e.preventDefault(); e.stopImmediatePropagation();
      if(inspector._draft)inspector._draft.requestClose();else inspector.close();
    }
    if (!e.target.matches('[data-action-tab]') || !['ArrowLeft','ArrowRight'].includes(e.key)) return;
    const tabs = [...document.querySelectorAll('[data-action-tab]')];
    const next = tabs[(tabs.indexOf(e.target)+(e.key === 'ArrowRight'?1:tabs.length-1))%tabs.length];
    e.preventDefault(); next.click(); next.focus();
  });
  // Hash routing
  const syncRoute = () => {
    const h = location.hash.replace('#', '') || 'dashboard';
    if (ROUTES[h]) {
      if (inspector.open && h !== store.state.route) {
        if(inspector._draft?.allowDiscard?.()===false){history.replaceState(null,'','#'+store.state.route);return;}
        suspendFormDraft(inspector,{save:true}); inspector.close();
      }
      if(h!==store.state.route){store.state.filters.expandedOrders=undefined;store.state.filters.expandedCompanies=[];store.state.filters.expandedPoRows=[];}
      store.state.route = h;
      document.getElementById('sidebar').dataset.open = 'false';
      document.getElementById('toggle-nav').setAttribute('aria-expanded','false');
      renderShell();
    }
  };
  window.addEventListener('hashchange', syncRoute);

  // Mobile nav
  document.getElementById('toggle-nav').addEventListener('click', () => {
    const sb = document.getElementById('sidebar');
    sb.dataset.open = sb.dataset.open === 'true' ? 'false' : 'true';
    document.getElementById('toggle-nav').setAttribute('aria-expanded',sb.dataset.open);
  });

  // Static buttons
  document.getElementById('btn-quick-in').addEventListener('click', () => openActionDrawer('inbound'));
  document.getElementById('btn-quick-out').addEventListener('click', () => openActionDrawer('outbound'));
  document.getElementById('btn-quick-move').addEventListener('click',()=>openActionDrawer('transfer'));
  document.getElementById('btn-quick-assy').addEventListener('click', () => openActionDrawer('assembly'));
  document.getElementById('btn-command').addEventListener('click', openCommandPalette);
  const bindDrawerTips = (buttonId, bodyId) => {
    const button = document.getElementById(buttonId);
    if (!button) return;
    button.addEventListener('click', () => {
      const body = document.getElementById(bodyId);
      const tips = body?.querySelector('.field-tips');
      if (!tips) return;
      tips.open = !tips.open;
      button.setAttribute('aria-expanded', String(tips.open));
      if (tips.open) tips.scrollIntoView({ block: 'nearest' });
    });
  };
  bindDrawerTips('action-info-btn', 'drawer-body');
  bindDrawerTips('inspector-info-btn', 'inspector-body');
  document.getElementById('btn-new-order').addEventListener('click', () => openNewOrderPortal());
  const densityBtn = document.getElementById('btn-density-toggle');
  if (densityBtn) {
    const applyDensity = compact => {
      document.body.classList.toggle('density-compact', compact);
      densityBtn.setAttribute('aria-pressed', String(compact));
      densityBtn.innerHTML = `<span>${compact ? '舒适视图' : '紧凑视图'}</span>`;
      try { localStorage.setItem('allocation_ui_density_v1', compact ? 'compact' : 'comfortable'); } catch (_) {}
    };
    applyDensity(localStorage.getItem('allocation_ui_density_v1') === 'compact');
    densityBtn.addEventListener('click', () => {
      applyDensity(!document.body.classList.contains('density-compact'));
    });
  }
  document.getElementById('btn-refresh').addEventListener('click', async () => {
    const r = await store.refresh();
    if (r.mode === 'live') {
      if(r.busy)return toast('后台保存中，完成后会自动更新','info');
      toast(r.unchanged ? '数据已是最新（无变动）' : '已从 Google Sheets 同步最新变动', r.ok ? 'success' : 'error');
    } else {
      toast(r.error ? '连接失败: ' + r.error : '已刷新本地演示视图', r.ok ? 'success' : 'error');
    }
  });

  // Action drawer tabs
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-action-tab]');
    if (btn) openActionDrawer(btn.dataset.actionTab);
  });

  // 关闭检视抽屉时原地清除选中高亮，不触发整表重建跳动
  document.getElementById('inspector-drawer').addEventListener('close', () => {
    if (inspector.open) return;
    store.state.inspected = null;
    if (!suppressInspectorContextClear) {
      activeItemContext = { itemId: '', place: '' };
    }
    syncSelectedRowHighlight();
  });

  document.addEventListener('close', e => {
    if (e.target?.id === 'action-drawer' && !e.target.dataset.saving && !document.getElementById('inspector-drawer')?.open) {
      activeItemContext = { itemId: '', place: '' };
    }
    setTimeout(flushDeferredBackgroundRender, 0);
  }, true);

  // ③ 点击侧边抽屉或弹窗外侧空白遮罩区即可关闭（校验 pointerdown 起点防止表单内拖拽选字误关）
  let backdropDownDialog = null;
  document.addEventListener('pointerdown', e => {
    const dlg = e.target.tagName === 'DIALOG' ? e.target : null;
    if (!dlg || !dlg.open) {
      backdropDownDialog = null;
      return;
    }
    const r = dlg.getBoundingClientRect();
    const isOutside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    backdropDownDialog = isOutside ? dlg : null;
  });

  document.addEventListener('click', e => {
    const dlg = e.target.tagName === 'DIALOG' ? e.target : null;
    if (dlg && dlg.open && backdropDownDialog === dlg) {
      const r = dlg.getBoundingClientRect();
      const isOutside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      backdropDownDialog = null;
      if (isOutside) {
        if(dlg.querySelector('#bom-kit'))dlg.requestClose();
        else if(dlg._draft)dlg._draft.requestClose();
        else dlg.close();
        return;
      }
    }
    const sb = document.getElementById('sidebar');
    if (sb?.dataset.open === 'true' && !e.target.closest('#sidebar') && !e.target.closest('#toggle-nav')) {
      sb.dataset.open = 'false';
      document.getElementById('toggle-nav').setAttribute('aria-expanded','false');
    }
  });

  // Ctrl+K / Meta+K shortcut
  window.addEventListener('keydown', e => {
    if(e.key==='Escape'){
      const pop=document.querySelector('.filter-popover:popover-open');
      if(pop){
        e.preventDefault();
        const trigger=document.querySelector(`[data-filter-trigger="${CSS.escape(pop.id)}"]`);
        pop.hidePopover();
        trigger?.focus({preventScroll:true});
        return;
      }
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openCommandPalette();
    }
  });

  // Settings dialog
  const settingsDlg = document.getElementById('settings-dialog');
  document.getElementById('btn-settings').addEventListener('click', () => {
    document.getElementById('cfg-sheet-id').value = store.state.config?.spreadsheetId || '';
    document.getElementById('cfg-gas-url').value = store.state.config?.gasUrl || '';
    document.getElementById('cfg-token').value = store.state.config?.token || '';
    settingsDlg.showModal();
  });

  document.getElementById('settings-form').addEventListener('submit', async e => {
    e.preventDefault();
    const cfg = Object.fromEntries(new FormData(e.target).entries());
    if (!cfg.gasUrl || !cfg.token) {
      toast('请填写 GAS Web App 地址与 API Token', 'error');
      return;
    }
    try { store.updateConfig(cfg); } catch(e) { toast(e.message,'error');return; }
    settingsDlg.close();
    const r = await store.refresh();
    toast(r.ok && r.mode === 'live' ? '已成功连接 Google Sheets' : ('连接失败: ' + (r.error || '')), r.ok ? 'success' : 'error');
  });

  document.getElementById('btn-use-demo').addEventListener('click', () => {
    try { store.updateConfig(null); } catch(e) { toast(e.message,'error');return; }
    settingsDlg.close();
    toast('已切换至本地抽象演示模式', 'info');
  });

  document.getElementById('btn-init-schema').addEventListener('click', async () => {
    const cfg = {
      spreadsheetId: document.getElementById('cfg-sheet-id').value.trim(),
      gasUrl: document.getElementById('cfg-gas-url').value.trim(),
      token: document.getElementById('cfg-token').value.trim()
    };
    if (!cfg.gasUrl || !cfg.token) {
      toast('请先填写 GAS 地址与 Token', 'error');
      return;
    }
    const init=document.getElementById('btn-init-schema');
    if(init.disabled||store.state.syncing)return toast('正在同步，请稍后建表','info');
    init.disabled=true;
    try {
      const res = await callGas(cfg, 'initSchema');
      toast('建表完成: ' + (res.createdSheets?.join(', ') || '全部表已就绪'), 'success');
    } catch (err) {
      toast('初始化失败: ' + err.message, 'error');
    }finally{init.disabled=false}
  });

  // Delegated click handling across main canvas, drawers, popovers, command palette
  document.addEventListener('click', async e => {
    const filterClose = e.target.closest('[data-filter-close]');
    if (filterClose) {
      const pop = filterClose.closest('.filter-popover');
      const trigger = pop && document.querySelector(`[data-filter-trigger="${CSS.escape(pop.id)}"]`);
      pop?.hidePopover?.();
      trigger?.focus({preventScroll:true});
      return;
    }
    if(e.target.closest('.order-more,[data-order-grip]'))return;
    if(e.target.closest('.order-menu')){
      if(!e.target.closest('button'))return;
      closeOrderMenu();
      if(e.target.closest('[data-duplicate]'))return;
    }
    const historyToggle = e.target.closest('.history-toggle');
    if (historyToggle) {
      const expanded = historyToggle.getAttribute('aria-expanded') !== 'true';
      historyToggle.setAttribute('aria-expanded',String(expanded));
      return;
    }
    const closeBtn = e.target.closest('[data-close]');
    if (closeBtn) {
      const target=document.getElementById(closeBtn.dataset.close);
      if(target?.querySelector('#bom-kit'))target.requestClose();
      else if(target?._draft)target._draft.requestClose();
      else target?.close();
      return;
    }

    const scopeBtn = e.target.closest('[data-scope]');
    if (scopeBtn) {
      changeScope(scopeBtn.dataset.scope);
      return;
    }

    // D1: 顶部 5 张 KPI 指标卡点击下钻与联动过滤
    const kpiBtn = e.target.closest('[data-kpi-action]');
    if (kpiBtn) {
      const act = kpiBtn.dataset.kpiAction;
      if (act === 'focus') {
        store.state.filters.stockScope = 'focus';
        store.state.filters.location = '主仓库';
        store.state.filters.stockQuery = '';
        renderShell();
      } else if (act === 'alert') {
        store.state.filters.stockScope = store.state.filters.stockScope === 'alert' ? 'focus' : 'alert';
        renderShell();
      } else if (act === 'outbound') {
        store.state.filters.orderCategory = 'OUTBOUND_OPEN';
        store.state.route = 'orders';
        location.hash = '#orders';
        renderShell();
      } else if (act === 'inbound') {
        store.state.filters.orderCategory = 'INBOUND_OPEN';
        store.state.route = 'orders';
        location.hash = '#orders';
        renderShell();
      } else if (act === 'receivable') {
        store.state.filters.orderCategory = 'RECEIVABLE_OPEN';
        store.state.route = 'orders';
        location.hash = '#orders';
        renderShell();
      }
      return;
    }

    // D3: 库存矩阵范围胶囊（重点关注 / 仅看预警 / 全部有货 / 全量目录）
    const stockScopeBtn = e.target.closest('[data-stock-scope]');
    if (stockScopeBtn) {
      store.state.filters.stockScope = stockScopeBtn.dataset.stockScope;
      renderShell();
      return;
    }

    if(e.target.closest('[data-stock-export]')){
      import('./stockExport.js?v=scrap52').then(({openStockExport})=>openStockExport(store.state))
        .catch(err=>toast('无法打开库存导出，请刷新后重试 · '+err.message,'error'));
      return;
    }
    if(e.target.closest('[data-matrix]')){
      const f=store.state.filters;
      f.masterMatrix=!f.masterMatrix;
      if(f.masterMatrix){f.masterPreviousKind=f.masterKind;f.masterKind='REAL';f.masterPlace='主仓库'}
      else f.masterKind=f.masterPreviousKind||'ALL';
      renderShell();return;
    }
    const locPill = e.target.closest('[data-loc-pill]');
    if (locPill) {
      store.state.filters.location = locPill.dataset.locPill;
      store.state.filters.stockScope='all';
      renderShell();
      return;
    }

    const stockViewBtn = e.target.closest('[data-stock-view]');
    if (stockViewBtn) {
      store.state.filters.stockView = stockViewBtn.dataset.stockView;
      renderShell();
      return;
    }

    const newCpoBtn=e.target.closest('[data-new-cpo]');
    if(newCpoBtn){openCustomerPOModal({type:newCpoBtn.dataset.newCpo,companyId:newCpoBtn.dataset.companyId||''});return;}
    const editCpoBtn=e.target.closest('[data-edit-cpo]');
    if(editCpoBtn){const po=(store.state.data.Customer_PO||[]).find(p=>p.PO_ID===editCpoBtn.dataset.editCpo);if(po)openCustomerPOModal({type:po.PO_Type,editPo:po});return;}
    const dispatchPo=e.target.closest('[data-dispatch-po]');
    if(dispatchPo){
      const poId=dispatchPo.dataset.dispatchPo;
      const orders=openShipmentOrdersForPo(store.state.data,poId);
      if(!orders.length){toast('该客户 PO 暂无待发 ORD，请先新建出货单','info');return;}
      if(orders.length===1){
        const {order,lines}=orders[0];
        const contact=(store.state.data.Contact_Master||[]).find(c=>c.Contact_ID===order.Contact_ID&&c.Partner_ID===order.Partner_ID);
        openActionDrawer('outbound',{
          PO_ID:poId,Ref_Order_ID:order.Order_ID,Partner_ID:order.Partner_ID||'',
          Shipping_Address_Snapshot:contact?.Shipping_Address||'',
          Items:lines.map(line=>({Item_ID:line.Item_ID,Lot_Spec_Tag:'',Qty:Math.max(1,parseNum(line.Requested_Qty)-parseNum(line.Fulfilled_Qty)),Ref_Order_ID:order.Order_ID,Ref_Order_Line_ID:line.Order_Line_ID}))
        });
      }else{
        openActionDrawer('outbound',{PO_ID:poId});
      }
      return;
    }
    const newOrdForPo=e.target.closest('[data-new-ord-for-po]');
    if(newOrdForPo){openNewOrderModal('SO_FORMAL',{poId:newOrdForPo.dataset.newOrdForPo});return;}
    const convertCpo=e.target.closest('[data-convert-cpo]');
    if(convertCpo){openCustomerPOConvert(convertCpo.dataset.convertCpo);return;}
    const toggleCompany=e.target.closest('[data-toggle-company]');
    if(toggleCompany){const ids=new Set(store.state.filters.expandedCompanies||[]);const id=toggleCompany.dataset.toggleCompany;if(ids.has(id))ids.delete(id);else ids.add(id);store.state.filters.expandedCompanies=[...ids];renderShell();return;}
    const togglePoItems=e.target.closest('[data-toggle-po-items]');
    if(togglePoItems){const ids=new Set(store.state.filters.expandedPoRows||[]);const id=togglePoItems.dataset.togglePoItems;if(ids.has(id))ids.delete(id);else ids.add(id);store.state.filters.expandedPoRows=[...ids];renderShell();return;}
    const dimensionBtn=e.target.closest('[data-order-dimension]');
    if(dimensionBtn){const next=dimensionBtn.dataset.orderDimension;if(store.state.filters.orderDimension!==next){
      const filters=store.state.filters;
      if (next==='ord' && filters.orderDimension!=='ord') {
        filters.flatStatus=filters.orderStatus;
        if(/^state:.*(到货|调拨|领料|生产|加工|入库|收货)/.test(filters.orderStatus))filters.orderStatus='ACTIVE';
      } else if(filters.orderDimension==='ord' && filters.flatStatus) {
        filters.orderStatus=filters.flatStatus; delete filters.flatStatus;
      }
      store.state.filters.expandedOrders=undefined;store.state.filters.expandedCompanies=[];store.state.filters.expandedPoRows=[];}store.state.filters.orderDimension=next;renderShell();return;}
    if(e.target.closest('[data-toggle-po-history]')){store.state.filters.showCompletedPOs=!store.state.filters.showCompletedPOs;renderShell();return;}
    const portalChoice=e.target.closest('[data-create-portal-cat]');
    if(portalChoice){openNewOrderModal(portalChoice.dataset.createPortalCat);return;}
    if (e.target.closest('[data-create-order]')) { openNewOrderPortal(); return; }
    if(e.target.closest('[data-shipping-clear]')){
      store.state.filters.shipping={};
      renderShell();
      return;
    }
    if(e.target.dataset.shipExport){
      exportReport(store.state,e.target.dataset.shipExport);
      return;
    }
    const choice = e.target.closest('[data-order-view]');
    if (choice) {
      const inspector=document.getElementById('inspector-drawer'); suspendFormDraft(inspector,{save:true}); inspector.close();
      store.state.filters.orderView = choice.dataset.orderView;
      renderShell();
      return;
    }
    const orderCatBtn = e.target.closest('[data-order-cat]');
    if (orderCatBtn) {
      store.state.filters.orderCategory = orderCatBtn.dataset.orderCat;
      store.state.filters.shipping={};
      renderShell();
      return;
    }

    const dossierTabBtn = e.target.closest('[data-dossier-tab]');
    if (dossierTabBtn) {
      const target = dossierTabBtn.dataset.dossierTab;
      const body = document.getElementById('inspector-body');
      if (body) selectDossierTab(body, target);
      const tab = dossierTabs.get(store.state.inspected?.kind);
      if (tab) {
        tab.selected = target;
        try { localStorage.setItem(tab.key, target); } catch {}
      }
      return;
    }

    const ledgerGroupToggleBtn = e.target.closest('[data-toggle-ledger-group]');
    if (ledgerGroupToggleBtn) {
      e.stopPropagation();
      const gk = ledgerGroupToggleBtn.dataset.toggleLedgerGroup;
      const list = Array.isArray(store.state.filters.expandedLedgerGroups) ? [...store.state.filters.expandedLedgerGroups] : [];
      const idx = list.indexOf(gk);
      if (idx >= 0) list.splice(idx, 1);
      else list.push(gk);
      store.state.filters.expandedLedgerGroups = list;
      renderShell();
      return;
    }

    const partnerSelectEl = e.target.closest('[data-partner-select]');
    if (partnerSelectEl && !e.target.closest('.partner-drag-handle')) {
      store.state.filters.partnerSelectedId = partnerSelectEl.dataset.partnerSelect;
      renderShell();
      return;
    }

    const bomSelectParentBtn = e.target.closest('[data-bom-select-parent]');
    if (bomSelectParentBtn) {
      store.state.filters.bomSelectedParent = bomSelectParentBtn.dataset.bomSelectParent;
      renderShell();
      return;
    }

    const bulk=e.target.closest('[data-expand-visible]');
    if(bulk){
      const ids=new Set(store.state.filters.expandedOrders||[]);
      for(const btn of document.querySelectorAll('.orders-table [data-toggle-order-expand]')){
        const id=btn.dataset.toggleOrderExpand;
        if(bulk.dataset.expandVisible==='1')ids.add(id);else ids.delete(id);
      }
      store.state.filters.expandedOrders=[...ids];renderShell();return;
    }
    const orderExpandBtn = e.target.closest('[data-toggle-order-expand]');
    if (orderExpandBtn) {
      e.stopPropagation();
      const oid = orderExpandBtn.dataset.toggleOrderExpand;
      const list = Array.isArray(store.state.filters.expandedOrders)
        ? [...store.state.filters.expandedOrders]
        : [...document.querySelectorAll('.orders-table [data-toggle-order-expand][aria-expanded="true"]')].map(btn => btn.dataset.toggleOrderExpand);
      const idx = list.indexOf(oid);
      if (idx >= 0) list.splice(idx, 1);
      else list.push(oid);
      store.state.filters.expandedOrders = list;
      renderShell();
      return;
    }

    if(e.target.closest('[data-show-all-status]')){store.state.filters.orderStatus='ALL';renderShell();return;}
    const orderSortBtn = e.target.closest('[data-order-sort]');
    if (orderSortBtn) {
      const f = orderSortBtn.dataset.orderSort;
      if (store.state.filters.orderSortField === f) {
        store.state.filters.orderSortDir = store.state.filters.orderSortDir === 'asc' ? 'desc' : 'asc';
      } else {
        store.state.filters.orderSortField = f;
        store.state.filters.orderSortDir = f === 'amount' ? 'desc' : 'asc';
      }
      renderShell();
      return;
    }

    const reset=e.target.closest('[data-reset-page]');
    if(reset){
      const defaults={
        orders:{shipping:{},orderPlace:'主仓库',orderCategory:'ALL',orderStatus:'ACTIVE',orderSortField:'smart',orderSortDir:'asc',orderQuery:'',expandedOrders:undefined,expandedCompanies:[],expandedPoRows:[],showCompletedPOs:false},
        dashboard:{stockQuery:'',stockScope:'focus',location:'主仓库'},
        ledger:{ledgerPlace:'主仓库',ledgerQuery:'',ledgerGroup:'all'},
        partners:{partnerQuery:'',partnerType:'ALL'},
        bom:{bomPlace:'主仓库',bomQuery:''},master:{masterPlace:'主仓库',masterQuery:'',masterKind:'ALL'}
      };
      clearTimeout(searchDebounceTimer);
      const search=document.querySelector('#app-main input[data-suggest]');
      if(search)search.value='';
      Object.assign(store.state.filters,defaults[reset.dataset.resetPage]);
      renderShell();
      return;
    }

    // O1: 编辑单据 / 研发需求转正式单 / 取消剩余明细 / 一键记今日回款结清
    const noteBtn=e.target.closest('[data-issue-note]');
    if(noteBtn){
      e.stopPropagation();
      openIssueNote(store.state.data,openCenterModal,[noteBtn.dataset.issueNote]);
      return;
    }
    const production=e.target.closest('[data-production]');
    if(production){openProduction(store,openCenterModal,toast,production.dataset.production);return}
    const editOrdBtn = e.target.closest('[data-edit-order]');
    if (editOrdBtn) {
      e.stopPropagation();
      const oid = editOrdBtn.dataset.editOrder;
      const inspector = document.getElementById('inspector-drawer');
      if (inspector.open && inspector.querySelector('[data-quick-comm-form]')?.dataset.quickCommForm===oid && inspector._draft?.dirty?.()) {
        selectDossierTab(inspector.querySelector('#inspector-body'),'order-comm');
        inspector.querySelector('[data-quick-comm-form] button[type=submit]')?.focus();
        toast('本单有未提交的结算填写，请先保存商务信息，或关闭详情并放弃本次填写后再编辑','info');
        return;
      }
      const ord = (store.state.data.Order_Master || []).find(o => o.Order_ID === oid);
      if(ord?.Order_Category==='PRODUCTION'&&ord.Status!=='Open'){openProduction(store,openCenterModal,toast,oid);return}
      if (ord) {
        const lines = (store.state.data.Order_Line || []).filter(l => l.Order_ID === oid);
        openNewOrderModal(ord.Order_Category, { editOrder: { order: ord, lines } });
      }
      return;
    }

    const convOrdBtn = e.target.closest('[data-convert-order]');
    if (convOrdBtn) {
      e.stopPropagation();
      const oid = convOrdBtn.dataset.convertOrder;
      const ord = (store.state.data.Order_Master || []).find(o => o.Order_ID === oid);
      if(ord?.Order_Category==='PRODUCTION'&&ord.Status!=='Open'){openProduction(store,openCenterModal,toast,oid);return}
      if (ord) {
        const lines = (store.state.data.Order_Line || []).filter(l => l.Order_ID === oid);
        openNewOrderModal('SO_FORMAL', { convertFrom: { order: ord, lines } });
      }
      return;
    }

    const cancelLine=e.target.closest('[data-cancel-delivery]');
    if(cancelLine){
      e.stopPropagation();
      openCancellation(store,openCenterModal,toast,cancelLine.dataset.cancelDelivery,renderShell);
      return;
    }

    const cancelOrdBtn = e.target.closest('[data-cancel-order]');
    if (cancelOrdBtn) {
      e.stopPropagation();
      openOrderCancellation(store,openCenterModal,toast,cancelOrdBtn.dataset.cancelOrder,renderShell);
      return;
    }

    const archiveOrdBtn = e.target.closest('[data-archive-order]');
    if (archiveOrdBtn) {
      e.stopPropagation();
      await withButtonLock(archiveOrdBtn, async reqId => {
        const oid = archiveOrdBtn.dataset.archiveOrder;
        await store.mutate('saveOrder', { order: { Order_ID: oid, Is_Archived: true } }, '归档已取消单据', { requestId: reqId });
        if (store.state.inspected?.kind === 'order' && store.state.inspected?.id === oid) {
          document.getElementById('inspector-drawer')?.close();
        }
        toast(`已归档隐藏单据 ${oid}`, 'info');
      }, '归档中...');
      return;
    }

    const deliverShpBtn = e.target.closest('[data-deliver-shipment]');
    if (deliverShpBtn) {
      e.stopPropagation();
      await withButtonLock(deliverShpBtn, async reqId => {
        const sid = deliverShpBtn.dataset.deliverShipment;
        const shp = (store.state.data.Shipment_Header || []).find(s => s.Shipment_ID === sid);
        if (shp) {
          await store.mutate('saveShipment', { ...shp, Logistics_Status: 'Delivered' }, '标记包裹已签收', { requestId: reqId });
          toast(`包裹 ${shp.Tracking_No || sid} 已标记为签收完结`, 'success');
        }
      }, '签收中...');
      return;
    }

    const archiveShpBtn = e.target.closest('[data-archive-shipment]');
    if (archiveShpBtn) {
      e.stopPropagation();
      await withButtonLock(archiveShpBtn, async reqId => {
        const sid = archiveShpBtn.dataset.archiveShipment;
        await store.mutate('saveShipment', { Shipment_ID: sid, Is_Archived: true }, '归档空包裹', { requestId: reqId });
        if (store.state.inspected?.kind === 'shipment' && store.state.inspected?.id === sid) {
          document.getElementById('inspector-drawer')?.close();
        }
        toast(`已归档空包裹 ${sid}`, 'info');
      }, '归档中...');
      return;
    }

    const settleBtn = e.target.closest('[data-settle-today]');
    if (settleBtn) {
      e.stopPropagation();
      const oid = settleBtn.dataset.settleToday;
      const commForm = Array.from(document.querySelectorAll('[data-quick-comm-form]'))
        .find(form => form.dataset.quickCommForm === oid);
      if (!commForm) {
        toast('未找到当前商务表单，请重新打开详情','error');
        return;
      }
      // This shortcut only fills the draft. Invoice number and amount already
      // typed by the user stay intact; the single bottom save persists them
      // together with the status and date.
      const status = commForm.elements.Invoice_Status;
      const paidOn = commForm.elements.Actual_Payment_Date;
      if (status) status.value = 'Paid';
      if (paidOn) paidOn.value = businessDate();
      commForm.dispatchEvent(new Event('input', { bubbles: true }));
      commForm.querySelector('button[type="submit"]')?.focus();
      toast('已填入今日结清，请核对发票号与金额后点击保存','info');
      return;
    }

    if (e.target.closest('#btn-reset-bom-order')) {
      e.stopPropagation();
      if(!confirmReset())return;
      if ((store.state.filters.bomView || 'split') === 'table') {
        rememberRows(store.state.config, 'bom-table', []);
      } else {
        saveBomTreeOrder([]);
        rememberRows(store.state.config, 'bom-roots', []);
      }
      renderShell();
      toast('已恢复 BOM 默认排序', 'info');
      return;
    }

    const bomToggleBtn = e.target.closest('[data-bom-toggle]');
    if (bomToggleBtn) {
      e.stopPropagation();
      const key = bomToggleBtn.dataset.bomToggle;
      const collapsed = loadBomCollapsed();
      if (collapsed.has(key)) collapsed.delete(key);
      else collapsed.add(key);
      saveBomCollapsed(collapsed);
      renderShell();
      return;
    }

    const bomCollapseAllBtn = e.target.closest('[data-bom-collapse-all]');
    if (bomCollapseAllBtn) {
      e.stopPropagation();
      if (bomCollapseAllBtn.dataset.bomCollapseAll === '1') {
        const allKeys = Array.from(document.querySelectorAll('.bom-tree-canvas[data-bom-root]'))
          .map(el => el.dataset.bomRoot)
          .filter(Boolean);
        const collapsed = loadBomCollapsed();
        for (const k of allKeys) collapsed.add(k);
        saveBomCollapsed(collapsed);
      } else {
        saveBomCollapsed([]);
      }
      renderShell();
      return;
    }

    const printBom=e.target.closest('[data-print-bom]');
    if(printBom){
      openBomPrint(store.state.data,printBom.dataset.printBom,openCenterModal);
      return;
    }
    const cloneKitBtn = e.target.closest('[data-clone-kit]');
    if (cloneKitBtn) {
      e.stopPropagation();
      const srcId = cloneKitBtn.dataset.cloneKit;
      const srcItem = (store.state.data.Item_Master || []).find(i => i.Item_ID === srcId);
      if (srcItem) {
        const srcBom = (store.state.data.BOM_Recipe || [])
          .filter(b => b.Parent_Item_ID === srcId)
          .map(({ Recipe_ID: _r, Parent_Item_ID: _p, ...rest }) => rest);
        openItemModal({
          cloneFromItem: srcItem,
          defaultType: srcItem.Item_Type || 'KIT',
          initialBomLines: srcBom
        });
      }
      return;
    }

    const masterKindBtn = e.target.closest('[data-master-kind]');
    if (masterKindBtn) {
      store.state.filters.masterKind = masterKindBtn.dataset.masterKind;
      renderShell();
      return;
    }

    const bomViewBtn = e.target.closest('[data-bom-view]');
    if (bomViewBtn) {
      store.state.filters.bomView = bomViewBtn.dataset.bomView;
      renderShell();
      return;
    }

    if (e.target.closest('#btn-reset-partner-order')) {
      e.stopPropagation();
      if(!confirmReset())return;
      savePartnerOrder([],store.state.config);
      renderShell();
      toast('已恢复伙伴默认排序', 'info');
      return;
    }

    if(e.target.closest('#dn-all-visible')){
      const f=store.state.filters;
      f.dnSelectedLines=[...new Set([...f.dnSelectedLines,...Array.from(document.querySelectorAll('[data-dn-toggle-line]'),el=>el.dataset.dnToggleLine)])];
      renderShell();return;
    }
    if(e.target.closest('#dn-clean')){
      const shown=new Set([...document.querySelectorAll('[data-dn-toggle-line]')].map(el=>el.dataset.dnToggleLine));
      store.state.filters.dnSelectedLines=store.state.filters.dnSelectedLines.filter(k=>shown.has(k));
      renderShell();return;
    }
    if(e.target.closest('#dn-history')){
      const list=[...(store.state.data.Delivery_Note||[])].reverse();
      const rows=list.map(n=>{
        let doc={};
        try{doc=JSON.parse(n.Document_JSON)||{}}catch{/* Keep older entries accessible by ID. */}
        const company=doc.company||store.state.data.Partner_Master.find(p=>p.Partner_ID===n.Partner_ID)?.Partner_Name||n.Partner_ID;
        const label=[doc.templateType==='formal'?'正式送货单':'内部出货准备单',company,doc.deliveryDate||doc.date,doc.po].filter(Boolean).join(' · ');
        const text=[n.Note_ID,label,doc.recipient,...(Array.isArray(doc.rows)?doc.rows:[]).map(r=>[r?.order,r?.name,r?.part].join(' '))].join(' ');
        return {id:n.Note_ID,label,text};
      });
      openCenterModal('HISTORY','出货单归档',rows.length?
        '<input type="search" aria-label="搜索出货单" placeholder="单号、公司、日期、PO、收件人或物料"><div class="history-results"></div>':
        '<p>暂无归档。正式取号需连接 GAS 2.2。已发货包裹可从库存流水补打。</p>',body=>{
        if(!rows.length)return;
        const search=body.querySelector('input'), results=body.querySelector('.history-results');
        search.oninput=()=>{
          const ordered=sortedRows(rows,'dn-history',r=>r.id,store.state.config);
          results.innerHTML=ordered.filter(r=>matches(r.text,search.value)).map(r=>
            `<div class="history-row" data-movable="dn-history" data-move-id="${escapeHtml(r.id)}">${grip('移动归档出货单')}<button data-dn-saved="${escapeHtml(r.id)}">${escapeHtml(r.id)}</button> · ${escapeHtml(r.label)}</div>`).join('')||'<p>未找到匹配的出货单</p>';
        };
        bindListKeys(search,results,'[data-dn-saved]');
        search.oninput();
      });
      return;
    }
    const savedNote=e.target.closest('[data-dn-saved],[data-reprint-shipment]');
    if(savedNote){
      try{
        const data=store.state.data;
        const doc=savedNote.dataset.dnSaved ? JSON.parse(data.Delivery_Note.find(n=>n.Note_ID===savedNote.dataset.dnSaved).Document_JSON)
          : reprintShipment(data,savedNote.dataset.reprintShipment);
        openDelivery(store,openCenterModal,toast,[],doc,false,savedNote.hasAttribute('data-formal-reprint'));
      }catch(err){toast(err.message,'error')}
      return;
    }
    // 出货单跨单勾选模式与预览弹窗
    if (e.target.closest('#btn-dn-toggle-mode,#btn-formal-delivery')) {
      e.stopPropagation();
      if(!store.state.filters.dnSelectMode) return startDocument(e.target.closest('button').dataset.kind||'out');
      store.state.filters.dnSelectMode = false;
      store.state.filters.dnSelectedLines = [];
      renderShell();
      return;
    }

    if (e.target.closest('#btn-dn-clear')) {
      e.stopPropagation();
      store.state.filters.dnSelectedLines = [];
      renderShell();
      return;
    }

    if (e.target.closest('#btn-dn-preview')) {
      e.stopPropagation();
      const ids = Array.isArray(store.state.filters.dnSelectedLines) ? store.state.filters.dnSelectedLines : [];
      if (!ids.length) {
        toast('请先勾选至少一条物料明细', 'info');
        return;
      }
      try {
        const k = store.state.filters.dnKind;
        if(k==='issue'){
          const selected=new Set(ids);
          const orderIds=[...new Set(store.state.data.Order_Line.filter(l=>selected.has(l.Order_Line_ID)).map(l=>l.Order_ID))];
          openIssueNote(store.state.data,openCenterModal,orderIds,selected);
          return;
        }
        if(k==='in'){
          const selected = new Set(ids);
          const ordered = Array.from(document.querySelectorAll('.orders-table [data-dn-toggle-line]'),
            input => input.dataset.dnToggleLine).filter(id => selected.has(id));
          if(ordered.length !== selected.size) throw new Error('勾选明细已变化，请重新选择');
          openReminder(store,openCenterModal,toast,ordered,true);
          return;
        }
        if(k==='move'){
          const ordered=hasLineOrder(store.state.config,store.state.data,ids)
            ? Array.from(document.querySelectorAll('.orders-table [data-dn-toggle-line]'),el=>el.dataset.dnToggleLine).filter(id=>ids.includes(id))
            : ids;
          openHandoverNote(store,openCenterModal,toast,ordered,ordered!==ids);
          return;
        }
        const opener = openDelivery;
        if(opener===openDelivery && (document.querySelector('.orders-table .sequence-caption')||hasLineOrder(store.state.config,store.state.data,ids))){
          const rank=new Map([...document.querySelectorAll('[data-dn-toggle-line]')].map((el,i)=>[el.dataset.dnToggleLine,i]));
          const ordered=[...ids].sort((a,b)=>rank.get(a)-rank.get(b));
          openDelivery(store,openCenterModal,toast,ordered,null,true,k==='formal');
        }else if(k==='formal')openDelivery(store,openCenterModal,toast,ids,null,false,true);
        else opener(store, openCenterModal, toast, ids);
      }
      catch(err){ toast(err.message,'error'); }
      return;
    }

    const dnLineCheck = e.target.closest('[data-dn-toggle-line]');
    if (dnLineCheck) {
      e.stopPropagation();
      const lid = dnLineCheck.dataset.dnToggleLine;
      const set = new Set(Array.isArray(store.state.filters.dnSelectedLines) ? store.state.filters.dnSelectedLines : []);
      if (dnLineCheck.checked) set.add(lid);
      else set.delete(lid);
      store.state.filters.dnSelectedLines = Array.from(set);
      renderShell();
      return;
    }

    const dnOrderCheck = e.target.closest('[data-dn-toggle-order]');
    if (dnOrderCheck) {
      e.stopPropagation();
      const oid = dnOrderCheck.dataset.dnToggleOrder;
      const k = store.state.filters.dnKind;
      const checkFn = k==='issue'?issueEligibility(store.state.data):k === 'in' ? pending : (k === 'move' ? eligibleHandoverLine : eligibleLine);
      const lines = (store.state.data.Order_Line || []).filter(l => l.Order_ID === oid && checkFn(store.state.data.Order_Master.find(o=>o.Order_ID===oid),l));
      const set = new Set(Array.isArray(store.state.filters.dnSelectedLines) ? store.state.filters.dnSelectedLines : []);
      if (dnOrderCheck.checked) lines.forEach(l => set.add(l.Order_Line_ID));
      else lines.forEach(l => set.delete(l.Order_Line_ID));
      store.state.filters.dnSelectedLines = Array.from(set);
      renderShell();
      return;
    }

    // O4: 整单多物料一键批量发货 / 批量到货（一票多料）
    const batchOutBtn = e.target.closest('[data-exec-order-out]');
    if (batchOutBtn) {
      e.stopPropagation();
      const oid = batchOutBtn.dataset.execOrderOut;
      const ord = (store.state.data.Order_Master || []).find(o => o.Order_ID === oid);
      const cnt = ord ? (store.state.data.Contact_Master || []).find(c => c.Contact_ID === ord.Contact_ID && c.Partner_ID === ord.Partner_ID) : null;
      const openLines = (store.state.data.Order_Line || []).filter(l => l.Order_ID === oid && l.Line_Status !== 'Done' && l.Line_Status !== 'Cancelled');
      openActionDrawer('outbound', {
        Ref_Order_ID: oid,
        Partner_ID: ord?.Partner_ID || '',
        Shipping_Address_Snapshot: cnt?.Shipping_Address || '',
        Items: openLines.map(l => ({
          Item_ID: l.Item_ID,
          Lot_Spec_Tag:'',
          Qty: Math.max(1, parseNum(l.Requested_Qty) - parseNum(l.Fulfilled_Qty)),
          Ref_Order_ID: oid,
          Ref_Order_Line_ID: l.Order_Line_ID
        }))
      });
      return;
    }

    const batchInBtn = e.target.closest('[data-exec-order-in]');
    if (batchInBtn) {
      e.stopPropagation();
      const oid = batchInBtn.dataset.execOrderIn;
      const ord = (store.state.data.Order_Master || []).find(o => o.Order_ID === oid);
      const openLines = (store.state.data.Order_Line || []).filter(l => l.Order_ID === oid && l.Line_Status !== 'Done' && l.Line_Status !== 'Cancelled');
      openActionDrawer('inbound', {
        Ref_Order_ID: oid,
        Partner_ID: ord?.Partner_ID || '',
        Items: openLines.map(l => ({
          Item_ID: l.Item_ID,
          Lot_Spec_Tag:'',
          Qty: Math.max(1, parseNum(l.Requested_Qty) - parseNum(l.Fulfilled_Qty)),
          Ref_Order_ID: oid,
          Ref_Order_Line_ID: l.Order_Line_ID
        }))
      });
      return;
    }

    const ptnTypeBtn = e.target.closest('[data-partner-type]');
    if (ptnTypeBtn) {
      store.state.filters.partnerType = ptnTypeBtn.dataset.partnerType;
      renderShell();
      return;
    }

    const ldgGrpBtn = e.target.closest('[data-ledger-group]');
    if (ldgGrpBtn) {
      store.state.filters.ledgerGroup = ldgGrpBtn.dataset.ledgerGroup;
      renderShell();
      return;
    }

    // Quick row / card operational buttons (stop bubbling into inspector)
    const quickIn = e.target.closest('[data-quick-in-item]');
    if (quickIn) {
      e.stopPropagation();
      openActionDrawer('inbound', { Item_ID: quickIn.dataset.quickInItem });
      return;
    }

    const quickOut = e.target.closest('[data-quick-out-item]');
    if (quickOut) {
      e.stopPropagation();
      openActionDrawer('outbound', {
        Item_ID: quickOut.dataset.quickOutItem,
        Lot_Spec_Tag: quickOut.dataset.quickOutTag || ''
      });
      return;
    }

    const quickAssy = e.target.closest('[data-quick-assy-item]');
    if (quickAssy) {
      e.stopPropagation();
      openActionDrawer('assembly', { Item_ID: quickAssy.dataset.quickAssyItem });
      return;
    }

    const quickMove = e.target.closest('[data-quick-move-item]');
    if (quickMove) {
      e.stopPropagation();
      openActionDrawer('transfer', { Item_ID: quickMove.dataset.quickMoveItem });
      return;
    }

    const execOut = e.target.closest('[data-exec-out]');
    if (execOut) {
      e.stopPropagation();
      const line = (store.state.data.Order_Line || []).find(l => l.Order_Line_ID === execOut.dataset.execOut);
      const ord = line ? (store.state.data.Order_Master || []).find(o => o.Order_ID === line.Order_ID) : null;
      const cnt = ord ? (store.state.data.Contact_Master || []).find(c => c.Contact_ID === ord.Contact_ID && c.Partner_ID === ord.Partner_ID) : null;
      openActionDrawer('outbound', {
        Ref_Order_Line_ID: line?.Order_Line_ID || '',
        Ref_Order_ID: line?.Order_ID || '',
        Item_ID: line?.Item_ID || '',
        Lot_Spec_Tag:'',
        Qty: line ? Math.max(1, parseNum(line.Requested_Qty) - parseNum(line.Fulfilled_Qty)) : 1,
        Partner_ID: ord?.Partner_ID || '',
        Shipping_Address_Snapshot: cnt?.Shipping_Address || ''
      });
      return;
    }

    const execIn = e.target.closest('[data-exec-in]');
    if (execIn) {
      e.stopPropagation();
      const line = (store.state.data.Order_Line || []).find(l => l.Order_Line_ID === execIn.dataset.execIn);
      const ord = line ? (store.state.data.Order_Master || []).find(o => o.Order_ID === line.Order_ID) : null;
      openActionDrawer('inbound', {
        Ref_Order_Line_ID: line?.Order_Line_ID || '',
        Ref_Order_ID: line?.Order_ID || '',
        Item_ID: line?.Item_ID || '',
        Lot_Spec_Tag:'',
        Qty: line ? Math.max(1, parseNum(line.Requested_Qty) - parseNum(line.Fulfilled_Qty)) : 1,
        Partner_ID: ord?.Partner_ID || ''
      });
      return;
    }

    const batchMoveBtn = e.target.closest('[data-exec-order-move]');
    if (batchMoveBtn) {
      e.stopPropagation();
      const oid = batchMoveBtn.dataset.execOrderMove;
      const ord = (store.state.data.Order_Master || []).find(o => o.Order_ID === oid);
      const ptn = ord ? (store.state.data.Partner_Master || []).find(p => p.Partner_ID === ord.Partner_ID) : null;
      const toLoc = resolveFixedLocation(store.state.data, ptn?.Partner_Name || ord?.Partner_ID, '实验室');
      openActionDrawer('transfer', {
        Ref_Order_ID: oid,
        To_Location: toLoc,
        Holder_Person: ord?.Our_DRI || ''
      });
      return;
    }

    const execMove = e.target.closest('[data-exec-move]');
    if (execMove) {
      e.stopPropagation();
      const line = (store.state.data.Order_Line || []).find(l => l.Order_Line_ID === execMove.dataset.execMove);
      const ord = line ? (store.state.data.Order_Master || []).find(o => o.Order_ID === line.Order_ID) : null;
      const ptn = ord ? (store.state.data.Partner_Master || []).find(p => p.Partner_ID === ord.Partner_ID) : null;
      const toLoc = resolveFixedLocation(store.state.data, ptn?.Partner_Name || ord?.Partner_ID, '实验室');
      openActionDrawer('transfer', {
        Ref_Order_ID: line?.Order_ID || '',
        Ref_Order_Line_ID: line?.Order_Line_ID || '',
        Item_ID: line?.Item_ID || '',
        Lot_Spec_Tag:'',
        Qty: line ? Math.max(1, parseNum(line.Requested_Qty) - parseNum(line.Fulfilled_Qty)) : 1,
        To_Location: toLoc,
        Holder_Person: ord?.Our_DRI || ''
      });
      return;
    }

    // Copy address
    const copyBtn = e.target.closest('[data-copy-text]');
    if (copyBtn) {
      e.stopPropagation();
      try {
        await navigator.clipboard.writeText(copyBtn.dataset.copyText);
        toast(`已复制${copyBtn.dataset.copyLabel||'收件人信息'}到剪贴板`, 'success');
      } catch (_) {
        toast(copyBtn.dataset.copyText, 'info');
      }
      return;
    }

    // Master / Partner / Ledger CRUD modals
    if (e.target.closest('#btn-add-kit')) {
      e.stopPropagation();
      openItemModal({ defaultType: 'KIT' });
      return;
    }

    if (e.target.closest('#btn-add-item') || e.target.closest('[data-open-new-item]')) {
      e.stopPropagation();
      openItemModal();
      return;
    }
    const lotBtn=e.target.closest('[data-lot-item]');
    if(lotBtn){
      e.stopPropagation();
      openLotCatalog(store,lotBtn.dataset.lotItem,openCenterModal,toast);
      return;
    }
    const revBtn=e.target.closest('[data-revise-item]');
    if(revBtn){
      e.stopPropagation();
      openRevisionModal(store,revBtn.dataset.reviseItem,toast);
      return;
    }
    const editItemBtn = e.target.closest('[data-edit-item]');
    if (editItemBtn) {
      e.stopPropagation();
      const it = (store.state.data.Item_Master || []).find(i => i.Item_ID === editItemBtn.dataset.editItem);
      if (it) openItemModal({ editItem: it });
      return;
    }
    const recipeBtn=e.target.closest('#btn-add-bom,[data-kit]');
    if(recipeBtn){openRecipeEditor(store, openCenterModal, toast, recipeBtn.dataset.kit||currentInspectedItemId()||'');return;}
    const editBomBtn = e.target.closest('[data-edit-bom]');
    if (editBomBtn) {
      e.stopPropagation();
      const rec = (store.state.data.BOM_Recipe || []).find(b => b.Recipe_ID === editBomBtn.dataset.editBom);
      if (rec) openRecipeEditor(store,openCenterModal,toast,rec.Parent_Item_ID,rec.Recipe_ID);
      return;
    }
    const delBomBtn = e.target.closest('[data-del-bom]');
    if (delBomBtn) {
      e.stopPropagation();
      const line=store.state.data.BOM_Recipe.find(r=>r.Recipe_ID===delBomBtn.dataset.delBom);
      if(line)openRecipeEditor(store,openCenterModal,toast,line.Parent_Item_ID,line.Recipe_ID,true);
      return;
    }
    if(e.target.closest('#btn-employees')){employeeDirectory(store,openCenterModal,toast,lockFormOnce);return;}
    if (e.target.closest('#btn-add-partner')) { openPartnerModal(); return; }
    const editPtnBtn = e.target.closest('[data-edit-partner]');
    if (editPtnBtn) {
      e.stopPropagation();
      const ptn = (store.state.data.Partner_Master || []).find(p => p.Partner_ID === editPtnBtn.dataset.editPartner);
      if (ptn) openPartnerModal(ptn);
      return;
    }
    if (e.target.closest('#btn-add-contact')) { openContactModal(); return; }
    const addCntFor = e.target.closest('[data-add-contact-for]');
    if (addCntFor) {
      e.stopPropagation();
      openContactModal(addCntFor.dataset.addContactFor);
      return;
    }
    const editCntBtn = e.target.closest('[data-edit-contact]');
    if (editCntBtn) {
      e.stopPropagation();
      const cnt = (store.state.data.Contact_Master || []).find(c => c.Contact_ID === editCntBtn.dataset.editContact);
      if (cnt) openContactModal(cnt.Partner_ID, cnt);
      return;
    }
    const disposal=e.target.closest('[data-dispose-scrap]');
    if(disposal){
      const row=store.state.data.Inventory_Ledger.find(r=>r.Ledger_ID===disposal.dataset.disposeScrap);
      if(row)openScrapDisposal(row);
      return;
    }
    const editLdgBtn = e.target.closest('[data-edit-ledger]');
    if (editLdgBtn) {
      e.stopPropagation();
      const row = (store.state.data.Inventory_Ledger || []).find(r => r.Ledger_ID === editLdgBtn.dataset.editLedger);
      if (row) openEditLedgerMetaModal(row);
      return;
    }
    const revLdgBtn = e.target.closest('[data-reverse-ledger]');
    if (revLdgBtn) {
      e.stopPropagation();
      const row = (store.state.data.Inventory_Ledger || []).find(r => r.Ledger_ID === revLdgBtn.dataset.reverseLedger);
      if (row) openReverseLedgerModal(row);
      return;
    }

    // Offline queue controls
    const flushBtn = e.target.closest('#btn-flush-queue');
    if (flushBtn) {
      await withButtonLock(flushBtn, async () => {
        const res = await store.flushQueue();
        toast(`已同步 ${res.flushed} 条，剩余 ${res.remaining} 条`, res.remaining ? 'error' : 'success');
      }, '同步中...');
      return;
    }
    const dropQ = e.target.closest('[data-drop-queue]');
    if (dropQ) {
      store.clearQueueItem(dropQ.dataset.dropQueue);
      return;
    }

    // Command palette selection
    const cmdBtn = e.target.closest('[data-cmd-kind]');
    if (cmdBtn) {
      document.getElementById('command-dialog')?.close();
      const k = cmdBtn.dataset.cmdKind;
      const id = cmdBtn.dataset.cmdId;
      if (k === 'route') {
        location.hash = '#' + id;
      } else if (k === 'inspect') {
        if(cmdBtn.dataset.cmdInspect==='item')revealCommandItem(id);
        else openInspector(cmdBtn.dataset.cmdInspect, id);
      } else if (id === 'new-order') {
        openNewOrderPortal();
      } else if (id === 'new-item') {
        openItemModal();
      } else if (id === 'new-kit') {
        openItemModal({defaultType:'KIT'});
      } else if (id === 'new-bom') {
        openRecipeEditor(store,openCenterModal,toast,'');
      } else if (id === 'new-partner') {
        openPartnerModal();
      } else if (id === 'new-contact') {
        openContactModal();
      } else if (id === 'act-transfer') {
        openActionDrawer('transfer');
      } else if (id === 'act-inbound') {
        openActionDrawer('inbound');
      } else if (id === 'act-outbound') {
        openActionDrawer('outbound');
      } else if (id === 'act-assembly') {
        openActionDrawer('assembly');
      }
      return;
    }

    // Inspector trigger (cards, rows, trace buttons)
    const insp = e.target.closest('[data-inspect-kind]');
    if (insp) {
      openInspector(insp.dataset.inspectKind, insp.dataset.inspectId,insp.dataset.stockPlace);
    }
  });

  // Delegated search input handling（中文输入法合成保护 + 100ms 轻量防抖）
  let searchDebounceTimer = null;
  let isImeComposing = false;
  const SEARCH_FILTER_MAP = {
    'dash-stock-q': 'stockQuery',
    'orders-q': 'orderQuery',
    'partners-q': 'partnerQuery',
    'ledger-q': 'ledgerQuery',
    'loan-q':'loanQuery',
    'bom-q':'bomQuery', 'master-q': 'masterQuery'
  };

  function applySearchInput(target) {
    const field = SEARCH_FILTER_MAP[target?.id];
    if (!field) return;
    store.state.filters[field] = target.value;
    // Persist immediately; the visual refresh is debounced, but navigation/unload must not lose the last keystroke.
    store.persistUiState();
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      renderShell();
    }, 100);
  }

  document.addEventListener('compositionstart', e => {
    if (SEARCH_FILTER_MAP[e.target?.id]) isImeComposing = true;
  });
  document.addEventListener('compositionend', e => {
    if (SEARCH_FILTER_MAP[e.target?.id]) {
      isImeComposing = false;
      applySearchInput(e.target);
    }
  });
  document.addEventListener('input', e => {
    if (!SEARCH_FILTER_MAP[e.target?.id]) return;
    if (isImeComposing || e.isComposing) return;
    applySearchInput(e.target);
  });

  // O1 & 包裹检视抽屉内快捷保存表单（商务回款 / 物流运单与签收状态，带提交防连点锁）
  document.addEventListener('submit', async e => {
    const shipForm = e.target.closest('[data-quick-ship-form]');
    if (shipForm) {
      e.preventDefault();
      if (shipForm.dataset.submitting === 'true') return;
      shipForm.dataset.submitting = 'true';
      const submitBtn = shipForm.querySelector('button[type="submit"]');
      await withButtonLock(submitBtn || shipForm, async reqId => {
        const sid = shipForm.dataset.quickShipForm;
        const shp = (store.state.data.Shipment_Header || []).find(s => s.Shipment_ID === sid);
        if (!shp) return;
        const d = Object.fromEntries(new FormData(shipForm).entries());
        try {
          const patch=shipmentCorrections(shp,d);
          if(Object.keys(patch).length&&!confirm('确认更新包裹 '+sid+' 的收发信息？不会修改库存或已归档单据。'))return;
          await store.mutate('saveShipment', {
            ...shp,...patch,
            Carrier: d.Carrier,
            Tracking_No: (d.Tracking_No || '').trim(),
            Logistics_Status: d.Logistics_Status,
            Ship_Date: d.Ship_Date || shp.Ship_Date,
            Shipping_Address_Snapshot: (d.Shipping_Address_Snapshot || '').trim(),
            Notes: (d.Notes || '').trim()
          }, '更新包裹运单与状态', { requestId: reqId });
          const inspector=shipForm.closest('dialog');
          if(inspector?.open && inspector.querySelector('[data-quick-ship-form]')===shipForm){
            inspector._draft?.commit();
            renderShell();
          }
          toast(`已更新包裹 ${d.Tracking_No || sid} 信息`, 'success');
        } catch (err) {
          toast(err.message, 'error');
        }
      }, '正在保存...');
      delete shipForm.dataset.submitting;
      return;
    }

    const commForm = e.target.closest('[data-quick-comm-form]');
    if (!commForm) return;
    e.preventDefault();
    if (commForm.dataset.submitting === 'true') return;
    commForm.dataset.submitting = 'true';
    const submitBtn = commForm.querySelector('button[type="submit"]');
    await withButtonLock(submitBtn || commForm, async reqId => {
      const oid = commForm.dataset.quickCommForm;
      const ord = (store.state.data.Order_Master || []).find(o => o.Order_ID === oid);
      if (!ord) return;
      const d = Object.fromEntries(new FormData(commForm).entries());
      try {
        await store.mutate('saveOrder', {
          order: {
            ...ord,
            Invoice_Status: d.Invoice_Status,
            Invoice_No: (d.Invoice_No || '').trim(),
            Payment_Amount: parseNum(d.Payment_Amount),
            Actual_Payment_Date: d.Actual_Payment_Date || ''
          },
          lines: (store.state.data.Order_Line || []).filter(l => l.Order_ID === oid)
        }, '更新商务回款状态', { requestId: reqId });
        document.getElementById('inspector-drawer')?._draft?.commit();
        toast(`已更新 ${oid} 商务开票与回款信息`, 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    }, '正在保存...');
    delete commForm.dataset.submitting;
  });

  // 客户与伙伴页：原生卡片拖拽排序（本地持久化记住顺序）
  let draggingPartnerId = '';
  document.addEventListener('keydown',e=>{
    if(!e.target.matches('.partner-drag-handle') || !['ArrowUp','ArrowLeft','ArrowDown','ArrowRight'].includes(e.key))return;
    e.preventDefault();
    const visible=[...document.querySelectorAll('[data-partner-card]')].map(el=>el.dataset.partnerCard);
    const id=e.target.closest('[data-partner-card]').dataset.partnerCard;
    const pos=visible.indexOf(id), next=pos+(['ArrowUp','ArrowLeft'].includes(e.key)?-1:1);
    if(!visible[next])return;
    reorderPartner(id,visible[next]);
    document.querySelector('[data-partner-card="'+CSS.escape(id)+'"] .partner-drag-handle')?.focus();
  });
  document.addEventListener('dragstart', e => {
    if(!e.target.closest?.('.partner-drag-handle')) return;
    const card = e.target.closest?.('.partner-card[data-partner-card]');
    if (!card) return;
    draggingPartnerId = card.dataset.partnerCard || '';
    card.classList.add('is-dragging');
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', draggingPartnerId);
    }
  });
  document.addEventListener('dragover', e => {
    if (!draggingPartnerId) return;
    const card = e.target.closest?.('.partner-card[data-partner-card]');
    if (!card || card.dataset.partnerCard === draggingPartnerId) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    document.querySelectorAll('.partner-card.is-drag-over').forEach(el => {
      if (el !== card) el.classList.remove('is-drag-over');
    });
    card.classList.add('is-drag-over');
  });
  document.addEventListener('dragleave', e => {
    const card = e.target.closest?.('.partner-card[data-partner-card]');
    if (card && !card.contains(e.relatedTarget)) card.classList.remove('is-drag-over');
  });
  document.addEventListener('drop', e => {
    if (!draggingPartnerId) return;
    const targetCard = e.target.closest?.('.partner-card[data-partner-card]');
    if (!targetCard) return;
    e.preventDefault();
    const targetId = targetCard.dataset.partnerCard || '';
    targetCard.classList.remove('is-drag-over');
    if (!targetId || targetId === draggingPartnerId) return;

    reorderPartner(draggingPartnerId,targetId);
  });
  function reorderPartner(sourceId,targetId){
    const visible=[...document.querySelectorAll('[data-partner-card]')].map(el=>el.dataset.partnerCard);
    if(visible.includes(sourceId)&&visible.includes(targetId)){
      savePartnerOrder(reorder(loadPartnerOrder(store.state.config),visible,sourceId,targetId,visible.indexOf(sourceId)<visible.indexOf(targetId)),store.state.config);
      renderShell();
    }
  }
  document.addEventListener('dragend', () => {
    draggingPartnerId = '';
    document.querySelectorAll('.partner-card.is-dragging, .partner-card.is-drag-over').forEach(el => {
      el.classList.remove('is-dragging', 'is-drag-over');
    });
  });

  // BOM 树状卡片自由拖拽交换位置（本地持久化记住顺序）
  let draggingBomRoot = '';
  document.addEventListener('dragstart', e => {
    const bomCard = e.target.closest?.('.bom-tree-canvas[data-bom-root]');
    if (!bomCard) return;
    draggingBomRoot = bomCard.dataset.bomRoot || '';
    bomCard.classList.add('is-dragging');
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', draggingBomRoot);
    }
  });
  document.addEventListener('dragover', e => {
    if (!draggingBomRoot) return;
    const bomCard = e.target.closest?.('.bom-tree-canvas[data-bom-root]');
    if (!bomCard || bomCard.dataset.bomRoot === draggingBomRoot) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    document.querySelectorAll('.bom-tree-canvas.is-drag-over').forEach(el => {
      if (el !== bomCard) el.classList.remove('is-drag-over');
    });
    bomCard.classList.add('is-drag-over');
  });
  document.addEventListener('dragleave', e => {
    const bomCard = e.target.closest?.('.bom-tree-canvas[data-bom-root]');
    if (bomCard && !bomCard.contains(e.relatedTarget)) bomCard.classList.remove('is-drag-over');
  });
  document.addEventListener('drop', e => {
    if (!draggingBomRoot) return;
    const targetCard = e.target.closest?.('.bom-tree-canvas[data-bom-root]');
    if (!targetCard) return;
    e.preventDefault();
    const targetId = targetCard.dataset.bomRoot || '';
    targetCard.classList.remove('is-drag-over');
    if (!targetId || targetId === draggingBomRoot) return;

    const currentDomIds = Array.from(document.querySelectorAll('.bom-tree-canvas[data-bom-root]'))
      .map(el => el.dataset.bomRoot).filter(Boolean);
    if(currentDomIds.includes(draggingBomRoot)&&currentDomIds.includes(targetId)){
      saveBomTreeOrder(reorder(loadBomTreeOrder(),currentDomIds,draggingBomRoot,targetId,currentDomIds.indexOf(draggingBomRoot)<currentDomIds.indexOf(targetId)));
      renderShell();
    }
  });
  document.addEventListener('dragend', () => {
    draggingBomRoot = '';
    document.querySelectorAll('.bom-tree-canvas.is-dragging, .bom-tree-canvas.is-drag-over').forEach(el => {
      el.classList.remove('is-dragging', 'is-drag-over');
    });
  });

  window.addEventListener('beforeunload', savePaintSnapshot);
  window.addEventListener('pagehide', () => store.persistUiState());

  const initHash = location.hash.replace('#', '');
  if (ROUTES[initHash]) {
    store.state.route = initHash;
  } else if (ROUTES[store.state.route] && store.state.route !== 'dashboard') {
    location.hash = '#' + store.state.route;
  }
  backgroundSync=createBackgroundSync({
    getState:()=>store.state,
    refresh:options=>store.refresh(options),
    intervalMs:BACKGROUND_SYNC_INTERVAL_MS
  });
  document.addEventListener('visibilitychange',()=>backgroundSync?.sync());
  renderShell();
  store.refresh();
}

init();

// Resolve the current selection on hover, including rows added after opening a dialog.
document.addEventListener('pointerover', event => {
  const field = event.target.closest('dialog select, dialog input:is([type=text], :not([type]))');
  if (field) {
    const value = field.selectedOptions?.[0]?.textContent || field.value || field.placeholder;
    if (!field.hasAttribute('title') || field.hasAttribute('data-value-hint')) {
      field.dataset.valueHint = '';
      field.title = value || '';
    }
    return;
  }
  const label = event.target.closest('.choice-name > span, .choice-name > strong, .cmd-detail, .kit-options small, .multi-list small, #lookup-results small, .table-scroll .tag, .drawer-scroll .tag, .orders-table th, .orders-table .title-link, .table-scroll th, .table-scroll .title-link, .execution-summary .alert-pill, .execution-summary > .mono, .orders-col-comm > div, .po-badge');
  if (label && !label.title && label.scrollWidth > label.clientWidth) {
    label.title = label.textContent.trim();
  }
});
