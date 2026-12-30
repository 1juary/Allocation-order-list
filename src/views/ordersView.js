import {shipmentData,orderIds,shippingFilters,shippingFilterCount,reportView} from '../shipmentReport.js?v=drawer61';
import {sortCaption} from '../sharedSort.js';
import {grip} from '../rowMove.js?v=sort36';
import {dispatchPO} from '../dispatch.js?v=po40';
import {readSequence} from '../orderSequence.js?v=sort36';
import {orderProgress} from '../orderProgress.js';
import {thumb} from '../photos.js';
import {issueEligibility} from '../components/issueNote.js';
import {placePicker,placeQty,placeName} from '../warehouse.js';
import {matches,orderText} from '../search.js';
import { icon } from '../icons.js';
import { renderCustomerPOView } from './customerPOView.js?v=po50';
import { eligibleHandoverLine } from '../components/handoverNote.js';
import {purchases,remindable} from '../components/reminder.js';
import { businessDate, eligibleLine } from '../dispatch.js';
import {
  buildIndex,
  classifyOrderAlert,
  cleanLotTag,
  computeInventoryModel,
  escapeHtml,
  filterOrdersByScope,
  ORDER_CATEGORY_META,
  orderStampInfo,
  parseNum
} from '../model.js';

const STATUS_CN = {
  Open: '待执行',
  Partial: '部分交付',
  Done: '已完结',
  Cancelled: '已取消'
};

const INVOICE_CN = {
  Pending: '待开票 / 待结算',
  Invoiced: '已开票待回款',
  Paid: '已结清',
  Not_Required: '免结算'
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

export function lineDeadline(date,today,closed,cancelled) {
  if (cancelled || closed) return {level:'closed',text:cancelled?'已取消':'已完成'};
  const time=Date.parse(date);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0,10)!==date)
    return {level:'normal',text:'待确认'};
  const days=(time-Date.parse(today))/86400000;
  if (days===0) return {level:'today',text:'今日到期'};
  return days<0 ? {level:'overdue',text:`逾期 ${-days} 天`} : {level:'normal',text:`剩余 ${days} 天`};
}

function renderLineReadinessHint(line, isOutbound, invMap) {
  if (!isOutbound || line.Line_Status === 'Done' || line.Line_Status === 'Cancelled') return '';
  const rem = Math.max(0, parseNum(line.Requested_Qty) - parseNum(line.Fulfilled_Qty));
  if (rem <= 0) return '';
  const invEntry = invMap.get(line.Item_ID);
  const onHand = invEntry ? invEntry.localQty : 0;
  if (onHand >= rem) {
    return `<span class="mono" style="font-size:11px;color:var(--sage);">现货充足(${onHand})</span>`;
  }
  if (invEntry?.hasBom && onHand + invEntry.assemblableQty >= rem) {
    return `<button type="button" class="title-link mono" style="font-size:11px;color:var(--amber);" data-quick-assy-item="${escapeHtml(line.Item_ID)}">现存${onHand}·可组${invEntry.assemblableQty}套</button>`;
  }
  const inboundNote = invEntry?.inboundQty > 0 ? ` 在途+${invEntry.inboundQty}` : '';
  return `<span class="mono stock-gap" aria-label="现存${onHand}·缺${rem - onHand}${inboundNote}">现存 ${onHand} · <strong>缺 ${rem - onHand}</strong>${inboundNote}</span>`;
}

function sortArrow(activeField, activeDir, field) {
  if (activeField !== field) return `<span class="sort-arrow is-idle" aria-hidden="true">↕</span>`;
  return `<span class="sort-arrow is-active" aria-hidden="true">${activeDir === 'asc' ? '↑' : '↓'}</span>`;
}

function orderHeading(o){
  const po=dispatchPO(o.External_Order_No);
  return po?'PO · '+po:o.Order_ID;
}

export function renderOrdersView(data, state) {
  const supportsCustomerPO=Array.isArray(data.Customer_PO);
  if(supportsCustomerPO&&(state.filters?.orderDimension||'flat')==='company')return renderCustomerPOView(data,state);
  const effectiveDimension=supportsCustomerPO?(state.filters?.orderDimension||'flat'):'';
  const scope = state.scope || 'ALL';
  const f=state.filters.shipping||{}, source=shipmentData(data,scope);
  const dimensionNav=effectiveDimension?`<div class="switch-set po-scope-switch" role="group" aria-label="客户订单视图"><button type="button" data-order-dimension="company" aria-pressed="false">按公司</button><button type="button" data-order-dimension="flat" aria-pressed="${effectiveDimension==='flat'}">按订单平铺</button><button type="button" data-order-dimension="ord" aria-pressed="${effectiveDimension==='ord'}">按出货单 ORD</button></div>`:'';
  const switcher=`${dimensionNav}<div class="switch-set" role="group" aria-label="单据视图">
    ${[['table','表格'],['board','看板'],['report','发货汇总']].map(([v,label])=>`<button type="button" data-order-view="${v}" aria-pressed="${(state.filters.orderView||'table')===v}">${label}</button>`).join('')}
  </div>`;
  if(state.filters.orderView==='report')return reportView(source,f,switcher);
  const allowed=orderIds(source,f);
  const ordMode = effectiveDimension === 'ord';
  const catFilter = ordMode ? 'ALL' : (state.filters.orderCategory || 'ALL');
  const statusFilter = state.filters.orderStatus || 'ALL';
  const sortField = state.filters.orderSortField || 'smart';
  const sortDir = state.filters.orderSortDir || 'asc';
  const q = (state.filters.orderQuery || '').trim().toLowerCase();

  const idx=buildIndex(data);
  const { itemsById, partnersById, contactsById, linesByOrder } = idx;
  const invMap = computeInventoryModel(data, 'ALL').byItemMap;

  const ledgersByOrder = new Map();
  for (const r of (data.Inventory_Ledger || [])) {
    if (!r.Ref_Order_ID) continue;
    if (!ledgersByOrder.has(r.Ref_Order_ID)) ledgersByOrder.set(r.Ref_Order_ID, []);
    ledgersByOrder.get(r.Ref_Order_ID).push(r);
  }

  const scopedOrders = filterOrdersByScope(data, scope).map(o => {
    const lines = linesByOrder[o.Order_ID] || [];
    const alert = classifyOrderAlert(o, lines);
    const stamp = orderStampInfo(o, ledgersByOrder.get(o.Order_ID) || [], lines);
    return { o, lines, alert, stamp };
  });

  const counts = { ALL: scopedOrders.length };
  for (const key of Object.keys(ORDER_CATEGORY_META)) {
    counts[key] = scopedOrders.filter(x => x.o.Order_Category === key).length;
  }

  const DRILLDOWN_LABELS = {
    OUTBOUND_OPEN: '驾驶舱下钻：待发货单据（正式单 + 研发寄送）',
    INBOUND_OPEN: '驾驶舱下钻：在途待收（采购、零采、委外）',
    RECEIVABLE_OPEN: '驾驶舱下钻：正式订单待回款'
  };

  const categoryEntries = scopedOrders.filter(({ o, lines, alert, stamp }) => {
    if(ordMode&&!['SO_FORMAL','RD_SAMPLE'].includes(o.Order_Category))return false;
    // 1) 类型或驾驶舱下钻过滤
    if (catFilter === 'OUTBOUND_OPEN') {
      if (!((o.Order_Category === 'SO_FORMAL' || o.Order_Category === 'RD_SAMPLE') && !alert.isClosed)) return false;
    } else if (catFilter === 'INBOUND_OPEN') {
      if (!((o.Order_Category === 'SUBCONTRACT' || o.Order_Category === 'PO_SUPPLIER' || o.Order_Category === 'PO_ADHOC') && !alert.isClosed)) return false;
    } else if (catFilter === 'RECEIVABLE_OPEN') {
      if (!(o.Order_Category === 'SO_FORMAL' && o.Status !== 'Cancelled' && !o.Actual_Payment_Date && parseNum(o.Payment_Amount) > 0)) return false;
    } else if (catFilter !== 'ALL' && o.Order_Category !== catFilter) {
      return false;
    }

    return !q||matches(`${orderText(o,idx)} ${stamp.primary}`,q);
  });
  const candidates=categoryEntries.filter(({o})=>allowed.has(o.Order_ID));
  const categoryIds=new Set(categoryEntries.map(({o})=>o.Order_ID));
  const filterSource={orders:source.orders.filter(r=>categoryIds.has(r.order)),
    rows:source.rows.filter(r=>categoryIds.has(r.order))};
  const totals=new Map();
  const count=k=>totals.get(k)||0;
  const visibleEntries=candidates.filter(entry=>{
    const {o,lines,alert}=entry;
    const dir=ORDER_CATEGORY_META[o.Order_Category]?.dir;
    const progress=entry.progress=orderProgress(data,o,lines,itemsById);
    const label=entry.label=progress.status||(o.Status==='Partial'?
      (dir==='INBOUND'?'部分到货':dir==='OUTBOUND'?'部分发货':'部分执行'):STATUS_CN[o.Status]||o.Status||'待执行');
    const keys=['ALL',alert.isClosed?'CLOSED':'ACTIVE','state:'+label];
    if(['SO_FORMAL','SUBCONTRACT','PO_SUPPLIER'].includes(o.Order_Category)&&o.Status!=='Cancelled'&&
      (o.Invoice_Status==='Pending'||(!o.Actual_Payment_Date&&parseNum(o.Payment_Amount)>0)))keys.push('COMMERCIAL_OPEN');
    if(['overdue','stale_overdue'].includes(alert.deliveryLevel)||alert.paymentOverdue)keys.push('OVERDUE');
    keys.forEach(k=>totals.set(k,count(k)+1));
    return keys.includes(statusFilter);
  });

  // O3: 表头排序（默认智能排序：未完结逾期优先 -> 计划日期升序 -> 已完结/已取消沉底）
  const mult = sortDir === 'desc' ? -1 : 1;
  visibleEntries.sort((a, b) => {
    if (sortField === 'id') {
      return mult * String(a.o.Order_ID).localeCompare(String(b.o.Order_ID));
    }
    if (sortField === 'time') {
      const diff = (a.stamp.sortMs || -Infinity) - (b.stamp.sortMs || -Infinity);
      if (diff !== 0 && Number.isFinite(diff)) return mult * diff;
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

  const sequence=readSequence(state.config);
  const manual=sequence.length>0 && sortField==='smart';
  if(manual){
    const rank=new Map(sequence.map((id,i)=>[id,i]));
    visibleEntries.sort((a,b)=>(rank.get(a.o.Order_ID)??Infinity)-(rank.get(b.o.Order_ID)??Infinity));
  }
  const catPills = [
    ['ALL', `全部 (${counts.ALL})`],
    ['RD_SAMPLE', `研发寄送 (${counts.RD_SAMPLE || 0})`],
    ['SO_FORMAL', `正式订单 (${counts.SO_FORMAL || 0})`],
    ['SUBCONTRACT', `委外加工 (${counts.SUBCONTRACT || 0})`],
    ['PO_SUPPLIER', `供应商采购 (${counts.PO_SUPPLIER || 0})`],
    ['PO_ADHOC', `自由零采 (${counts.PO_ADHOC || 0})`],
    ['PRODUCTION', `产线领料 (${counts.PRODUCTION||0})`],
    ['INTERNAL', `内部领用 (${counts.INTERNAL || 0})`]
  ].map(([k, label]) =>
    `<button type="button" data-order-cat="${k}" aria-pressed="${catFilter === k}">${label}</button>`
  ).join('');

  const today=businessDate();
  const exact=new Set(['待执行','部分发货','部分到货','待调拨','部分调拨','已调拨','已完结','已取消']);
  for(const k of [...totals.keys(),statusFilter])if(k.startsWith('state:'))exact.add(k.slice(6));
  const statusOptions=[
    ['ACTIVE','进行中'],['ALL','全部状态'],
    ...[...exact].filter(label=>count('state:'+label)||statusFilter==='state:'+label||(['SO_FORMAL','RD_SAMPLE'].includes(catFilter)&&['待执行','部分发货','已完结','已取消'].includes(label))).map(label=>['state:'+label,label]),
    ['CLOSED','已完结 / 取消'],['COMMERCIAL_OPEN','待开票/回款'],['OVERDUE','已逾期']
  ].map(([k,label])=>`<option value="${escapeHtml(k)}"${statusFilter===k?' selected':''}>${escapeHtml(label)} (${count(k)})</option>`).join('');

  const place=state.filters.orderPlace||'主仓库';
  const expandedOrders = new Set(Array.isArray(state.filters.expandedOrders) ? state.filters.expandedOrders : []);
  const hasActiveFilter = place!=='主仓库'||catFilter !== 'ALL' || (statusFilter !== 'ACTIVE' && statusFilter !== 'ALL') || Boolean(q) || sortField !== 'smart' || shippingFilterCount(f)>0;

  const drillBanner = DRILLDOWN_LABELS[catFilter] ? `
    <div class="summary-strip" style="justify-content:space-between;">
      <span><strong>${escapeHtml(DRILLDOWN_LABELS[catFilter])}</strong> · 共 ${visibleEntries.length} 笔</span>
      <button type="button" class="ghost-btn sm" data-reset-page="orders">重置筛选 ${icon('close')}</button>
    </div>
  ` : '';

  const board = state.filters.orderView === 'board';
  const lanes = [['Open','待执行'],['Partial','进行中'],['Done','已完成'],['Cancelled','已取消']];
  const cards = board ? lanes.map(([status,label]) => {
    const group = visibleEntries.filter(({o}) => (lanes.some(([key])=>key===o.Status) ? o.Status : 'Open') === status);
    return `<details class="order-lane" ${['Done','Cancelled'].includes(status)?'':'open'}><summary><i data-lane="${status}"></i>${label}<small>${group.length}</small></summary>
      ${group.map(({o,lines,alert,stamp,progress})=>{
        const active = lines.filter(l => l.Line_Status !== 'Cancelled');

        const cardReq = active.reduce((s, l) => s + parseNum(l.Requested_Qty), 0);
        const cardFul = active.reduce((s, l) => s + parseNum(l.Fulfilled_Qty), 0);
        const cardPct = cardReq > 0 ? Math.min(100, Math.round((cardFul / cardReq) * 100)) : 0;
        return `<div class="order-card-wrap" data-inspect-id="${escapeHtml(o.Order_ID)}"><button type="button" draggable="true" data-order-grip="${escapeHtml(o.Order_ID)}" class="order-grip" title="同一状态内移动订单" aria-label="调整卡片顺序">${icon('grip')}</button><button type="button" class="order-card" data-inspect-kind="order" data-inspect-id="${escapeHtml(o.Order_ID)}"
          data-selected="${state.inspected?.kind==='order' && state.inspected.id===o.Order_ID}">
          <small class="mono" style="display:flex;justify-content:space-between;gap:0.4rem;width:100%;"><span>${escapeHtml(o.Order_ID)}</span><span class="muted">${escapeHtml(stamp.day || stamp.primary)}</span></small>
          <strong>${escapeHtml(partnersById[o.Partner_ID]?.Partner_Name || (o.Order_Category==='INTERNAL' && o.Partner_ID) || o.Project_ID || '内部单据')}</strong>
          <span>${escapeHtml(ORDER_CATEGORY_META[o.Order_Category]?.label || o.Order_Category)} · 我司 DRI：${escapeHtml(o.Our_DRI||"—")}</span>
          <span>${escapeHtml(active.slice(0,2).map(l=>(itemsById[l.Item_ID]?.Item_Name || l.Item_ID)+'（'+placeName(place)+' '+placeQty(invMap.get(l.Item_ID),place)+'）').join('、'))}${active.length>2?'…':''}</span>
          ${cardReq > 0 ? `<div class="fulfill-track" style="width:100%;margin:4px 0 2px;"><div class="fulfill-fill ${cardPct === 0 ? 'is-zero' : ''} ${cardPct >= 100 ? 'is-done' : ''}" style="width:${cardPct}%"></div></div>` : ''}
          <small>${escapeHtml(progress.summary)} ${!alert.isClosed && alert.earliestPlanned ? ` · <b class="${alert.overdueDays>0?'late':''}">${escapeHtml(alert.earliestPlanned)}</b>` : ''}</small>
        </button></div>`;
      }).join('') || '<p class="muted">暂无单据</p>'}</details>`;
  }).join('') : '';
  const dnKind = state.filters.dnKind || 'out';
  const canSelect = dnKind==='issue'?issueEligibility(data):dnKind === 'in' ? remindable : (dnKind === 'move' ? eligibleHandoverLine : eligibleLine);
  const label = dnKind==='formal'?'正式送货单':dnKind==='issue'?'领料单':dnKind === 'in' ? '催交单' : (dnKind === 'move' ? '移交单' : '出货单');
  const issueIds=visibleEntries.filter(({o})=>o.Order_Category==='PRODUCTION').map(({o})=>o.Order_ID);
  const issueButton=`<button type="button" id="btn-dn-toggle-mode" data-kind="issue" ${issueIds.length?'':'disabled'}>${icon('doc')} 生成领料单</button>`;
  const generate = catFilter==='PRODUCTION'?issueButton:catFilter === 'INTERNAL'
    ? `<button type="button" id="btn-dn-toggle-mode" data-kind="move">${icon('doc')} 生成移交单</button>`
    : catFilter === 'ALL'
      ? '<select id="dn-kind" aria-label="生成单据" style="width:auto"><option value="">生成单据</option><option value="out">生成出货单</option><option value="formal">正式送货单</option><option value="in">生成催交单</option><option value="move">生成移交单</option><option value="issue">生成领料单</option></select>'
      : [...purchases, 'INBOUND_OPEN'].includes(catFilter)
        ? `<button type="button" id="btn-dn-toggle-mode" data-kind="in">${icon('doc')} 生成催交单</button>`
        : `<button type="button" id="btn-dn-toggle-mode">${icon('doc')} 生成出货单</button><button type="button" id="btn-formal-delivery" data-kind="formal">${icon("print")} 正式送货单</button>`;
  const available = new Set(visibleEntries.flatMap(({o,lines})=>lines.filter(l=>canSelect(o,l)).map(l=>l.Order_Line_ID)));
  const dnMode = Boolean(state.filters.dnSelectMode) && !board;
  const dnSelectedSet = new Set(Array.isArray(state.filters.dnSelectedLines) ? state.filters.dnSelectedLines : []);

  const hiddenCount=[...dnSelectedSet].filter(id=>!available.has(id)).length;
  return `
    <section class="panel order-register">
      <header class="panel-head">
        <div class="orders-tools">
          ${switcher}
          ${ordMode?'':`<div class="pill-bar order-types" role="group" aria-label="单据类型筛选">${catPills}</div>`}
          <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
            <button type="button" id="dn-history">出货单归档 (${data.Delivery_Note?.length||0})</button>
            ${!board ? (dnMode ? `
              <div class="dn-select-bar">
                ${['issue','in'].includes(dnKind)?`<button type="button" id="dn-all-visible" ${available.size?'':'disabled'}>全选当前结果</button>`:''}
                <span class="mono" style="font-size:12px;">已勾选 <strong>${dnSelectedSet.size}</strong> 条明细</span>
                ${hiddenCount?`<button id="dn-clean" type="button">移除隐藏的 ${hiddenCount} 项</button>`:''}
                <button type="button" class="cobalt sm" id="btn-dn-preview"  ${dnSelectedSet.size === 0 || hiddenCount ? 'disabled' : ''}>${icon('doc')} 预览${label} (${dnSelectedSet.size})</button>
                ${dnSelectedSet.size > 0 ? `<button type="button" class="ghost-btn sm" id="btn-dn-clear">清空</button>` : ''}
                <button type="button" class="ghost-btn sm" id="btn-dn-toggle-mode">退出勾选</button>
              </div>
            ` : generate) : (catFilter==='PRODUCTION'?issueButton:'')}
            <button type="button" class="primary" data-create-order>${icon('plus')} 新建单据</button>
          </div>
        </div>
        <div class="panel-controls">
          <input data-suggest="" autocomplete="off" aria-label="检索单据"  id="orders-q" type="search" placeholder="单号、PO、伙伴、料号、图号或别名" value="${escapeHtml(state.filters.orderQuery || '')}">
          <select id="order-status-filter" aria-label="执行状态">${statusOptions}</select>

          ${placePicker(data,'orderPlace',place)}

${hasActiveFilter && !drillBanner ? `<button type="button" class="ghost-btn sm" data-reset-page="orders">重置筛选</button>` : ''}
          ${shippingFilters(filterSource,f)}
          ${!board&&!dnMode&&visibleEntries.length?`<button class="sm" data-expand-visible="1">全部展开</button><button class="sm" data-expand-visible="0">全部收起</button>`:''}
          <span class="muted result-count">共 ${visibleEntries.length} 笔单据</span>
        </div>
      </header>
      ${drillBanner}

      ${board ? `<div class="order-board">${cards}</div>` : `
      <div class="table-scroll">
        <table class="orders-table">
            ${manual?`<caption class="sequence-caption">手动排序 · ${sortCaption()} <button type="button" data-reset-sequence>恢复默认排序</button></caption>`:''}
          <thead>
            <tr>
              <th class="orders-col-id">
                <div style="display:inline-flex;align-items:center;gap:0.28rem;flex-wrap:wrap;">
                  <button type="button" class="th-sort-btn" data-order-sort="time" title="按业务时间排序">
                    <span>业务时间</span>${sortArrow(sortField, sortDir, 'time')}
                  </button>
                  <span class="muted">/</span>
                  <button type="button" class="th-sort-btn" data-order-sort="status" title="按单号与状态排序">
                    <span>单号与状态</span>${sortArrow(sortField, sortDir, 'status')}
                  </button>
                </div>
              </th>
              <th class="orders-col-partner">往来对象与项目</th>
              <th class="orders-col-lines">
                <button type="button" class="th-sort-btn" data-order-sort="planned">
                  <span>订单号与执行进度</span>${sortArrow(sortField, sortDir, 'planned')}
                </button>
              </th>
              <th class="orders-col-purpose">背景用途</th>
              <th class="orders-col-comm">
                <button type="button" class="th-sort-btn" data-order-sort="amount">
                  <span>商务与回款周期</span>${sortArrow(sortField, sortDir, 'amount')}
                </button>
              </th>
              <th class="orders-col-actions">操作</th>
            </tr>
          </thead>
          <tbody>
${visibleEntries.length ? visibleEntries.map(({ o, lines, alert, stamp, progress, label:statusLabel }, rowIndex) => {
              const meta = ORDER_CATEGORY_META[o.Order_Category] || { label: o.Order_Category, dir: 'OUTBOUND' };
              const ptn = partnersById[o.Partner_ID];
              const cnt = contactsById[o.Contact_ID];
              const isInbound = meta.dir === 'INBOUND';
              const isOutbound = meta.dir === 'OUTBOUND';
              const isInternal = meta.dir === 'INTERNAL';

              const statusRaw = String(o.Status || 'Open');
              const stateKey = statusRaw.toLowerCase();
              const isSelected = state.inspected?.kind === 'order' && state.inspected?.id === o.Order_ID;
              // 催交单可附已完成、已取消明细供供应商核对；平时列表仍隐藏非整单取消的失效行。
              const displayLines = statusRaw === 'Cancelled' || (dnMode && dnKind === 'in')
                ? lines
                : lines.filter(l => l.Line_Status !== 'Cancelled');
              const openLines = displayLines.filter(l => l.Line_Status !== 'Done' && l.Line_Status !== 'Cancelled');
              const amt = parseNum(o.Payment_Amount);
              const invRaw = o.Invoice_Status || 'Not_Required';
              const invLabel = INVOICE_CN[invRaw] || invRaw;
              const isNonCommercial = amt <= 0 && invRaw === 'Not_Required' && !o.Invoice_No && !o.Actual_Payment_Date && !o.Expected_Payment_Date;
              const selectable = dnMode ? displayLines.filter(l=>canSelect(o,l)) : [];
              const isExpanded = dnMode ? selectable.length > 0 : expandedOrders.has(o.Order_ID);
              const dates = dnMode ? new Set(displayLines.map(l=>String(l.Planned_Date||'').trim()).filter(Boolean)).size : 0;
              const totalReq = displayLines.reduce((s, l) => s + parseNum(l.Requested_Qty), 0);
              const totalFul = displayLines.reduce((s, l) => s + parseNum(l.Fulfilled_Qty), 0);
              const aggPct = totalReq > 0 ? Math.min(100, Math.round((totalFul / totalReq) * 100)) : 0;

              const renderLineItemsHtml = () => displayLines.length ? displayLines.map(l => {
                const it = itemsById[l.Item_ID];
                const req = parseNum(l.Requested_Qty);
                const ful = parseNum(l.Fulfilled_Qty);
                const pct = req > 0 ? Math.min(100, Math.round((ful / req) * 100)) : 0;
                const lineOpen = !alert.isClosed && l.Line_Status !== 'Done' && l.Line_Status !== 'Cancelled';
                const readinessHtml = (place==='主仓库' && isOutbound && lineOpen && renderLineReadinessHint(l,isOutbound,invMap)) ||
                  `<span class="muted mono">${escapeHtml(placeName(place))} ${placeQty(invMap.get(l.Item_ID),place)}</span>`;
                const lineDate = String(l.Planned_Date || '').trim();
                const {level:lineDateLevel,text:timing}=lineDeadline(lineDate,today,!lineOpen,
                  l.Line_Status==='Cancelled'||statusRaw==='Cancelled');
                const isLineChecked = dnMode && dnSelectedSet.has(l.Order_Line_ID);
                const hasCheck = dnMode && canSelect(o, l);
                return `
                  <div data-movable="lines:${escapeHtml(o.Order_ID)}" data-move-id="${escapeHtml(l.Order_Line_ID)}" class="fulfill-item${isLineChecked ? ' is-dn-selected' : ''}">
                    ${grip("移动物料明细")}
                    <div class="fulfill-info">
                      ${hasCheck ? `<input type="checkbox" class="dn-check dn-line-check" data-dn-toggle-line="${escapeHtml(l.Order_Line_ID)}" ${isLineChecked ? 'checked' : ''} title="勾选此条物料加入${label}">` : ''}
                      <div class="item-cell">
                        <span class="item-thumb-slot" aria-hidden="true">${thumb(l.Item_ID)}</span>
                        <div class="item-cell-text">
                          <div class="fulfill-name">${progress.prod&&(l.Line_Type==='SUPPLEMENT'||(!l.Line_Type&&String(l.Notes||'').startsWith('【生产补料】')))?'<b class="prod-extra">补料</b> ':''}<button type="button" class="title-link" data-inspect-kind="item" data-inspect-id="${escapeHtml(l.Item_ID)}">${escapeHtml(it?.Item_Name || l.Item_ID)}</button></div>
                    <div class="fulfill-sub mono"><span title="料号：${escapeHtml(l.Item_ID)}">${escapeHtml(l.Item_ID)}</span><span title="批次号：${escapeHtml(cleanLotTag(l.Spec_Variant)||'—')}">${escapeHtml(cleanLotTag(l.Spec_Variant)||'—')}</span></div>
                  </div></div></div>
                  <span class="line-date mono">${escapeHtml(lineDate||'—')}</span>

                    <div class="fulfill-meter">
                      <span class="fulfill-nums">
                        <span>${progress.prod?'已领 ':progress.move?'已调拨 ':''}${ful}/${req}</span>

                      </span>
                      <div class="fulfill-track"><div class="fulfill-fill ${pct === 0 ? 'is-zero' : ''} ${pct >= 100 ? 'is-done' : ''}" style="width:${pct}%"></div></div>
                  </div>
                  <span class="line-timing" data-level="${lineDateLevel}">${timing}</span>
                  <div class="line-stock">${readinessHtml}</div>
                  <div class="line-action">
                    ${lineOpen && !isInternal && o.Order_Category!=='SUBCONTRACT' ?
                      `<button type="button" class="line-exec" data-exec-${isInbound?'in':'out'}="${escapeHtml(l.Order_Line_ID)}">${isInbound?'到货':'发货'}</button>`:
                      (lineOpen && o.Order_Category==='INTERNAL' ?
                        `<button type="button" class="line-exec" data-exec-move="${escapeHtml(l.Order_Line_ID)}">调拨</button>` :
                        `<button type="button" class="line-exec" data-inspect-kind="order" data-inspect-id="${escapeHtml(o.Order_ID)}">详情</button>`)}
                  </div>
                  </div>
                `;
              }).join('') : `<span class="muted">无明细行</span>`;

              return `
                <tr class="clickable-row ${alert.isClosed ? 'is-closed' : ''} ${isExpanded ? 'is-expanded' : ''}"
                    data-inspect-kind="order"
                    data-inspect-id="${escapeHtml(o.Order_ID)}"
                    data-selected="${isSelected}">
                  <td class="orders-col-id">
                    <div style="display:flex;align-items:flex-start;gap:0.35rem;">
                      <button type="button" class="order-grip" draggable="true" data-order-grip="${escapeHtml(o.Order_ID)}" title="拖动调整订单顺序，也可按 ↑ ↓ 移动" aria-label="调整订单 ${escapeHtml(o.Order_ID)} 顺序">${icon('grip')}</button>
                      ${!dnMode && displayLines.length > 0 ? `<button type="button" class="order-expand-btn" data-toggle-order-expand="${escapeHtml(o.Order_ID)}" aria-expanded="${isExpanded}" aria-label="${isExpanded?'收起':'展开'}物料明细" title="${isExpanded ? '收起物料明细' : '展开物料明细'}"><span aria-hidden="true"></span></button>` : ''}
                      <div style="min-width:0;flex:1;">

                        <div class="mono muted" style="font-size:11.2px;margin-top:0.12rem;display:flex;align-items:center;gap:0.38rem;">
                          ${selectable.length ? (() => {
                            const allChecked = selectable.every(l => dnSelectedSet.has(l.Order_Line_ID));
                            return `<input type="checkbox" class="dn-check" data-dn-toggle-order="${escapeHtml(o.Order_ID)}" ${allChecked ? 'checked' : ''} title="全选/取消本单全部明细">`;
                          })() : ''}
                      <button type="button" class="title-link mono order-number" data-inspect-kind="order" data-inspect-id="${escapeHtml(o.Order_ID)}">${escapeHtml(o.Order_ID)}</button>
                        </div>
                        <div style="margin-top:0.2rem;display:flex;align-items:center;gap:0.35rem;flex-wrap:wrap;">
                      <span class="mono" style="font-size:12px;color:var(--ink-primary);" title="${escapeHtml(stamp.latest ? `建单时间 ${stamp.primary} · 最近变动 ${stamp.latest}` : `业务时间 ${stamp.primary}`)}">${escapeHtml(String(stamp.primary).split(" ")[0].replace(/^\d{4}-/,""))}</span>
                      <span class="status-inline" data-state="${escapeHtml(stateKey)}">
                            <span class="status-dot" aria-hidden="true"></span>
                        <span>${escapeHtml(statusLabel)}</span>
                          </span>
                      ${catFilter==='ALL'?`<span class="muted">${escapeHtml(meta.label)}</span>`:''}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td class="orders-col-partner">
                    <button type="button" class="title-link" data-inspect-kind="order" data-inspect-id="${escapeHtml(o.Order_ID)}">
                      ${escapeHtml(o.Production_Location || ptn?.Partner_Name || o.Partner_ID || '内部流转')}
                    </button>
                  <div class="orders-meta-line muted" title="${escapeHtml([o.Stage,'我司负责人：'+(o.Our_DRI||'—'),cnt?.Contact_Name&&'对方联系人：'+cnt.Contact_Name,cnt?.Phone].filter(Boolean).join(' · '))}">
                    ${escapeHtml([o.Project_ID||'—','我司 DRI：'+(o.Our_DRI||'—')].filter(Boolean).join(' · '))}
                  </div>

                  </td>
                  <td class="orders-col-lines">
                    <div class="order-summary-head">
                      <button type="button" class="title-link order-list-link" title="${escapeHtml(orderHeading(o))}" data-inspect-kind="order" data-inspect-id="${escapeHtml(o.Order_ID)}">
                        ${escapeHtml(orderHeading(o))}
                      </button>
                  </div>
                  <div class="execution-summary">
                    ${totalReq > 0 ? `<div class="fulfill-track order-summary-track"><div class="fulfill-fill ${aggPct === 0 ? 'is-zero' : ''} ${aggPct >= 100 ? 'is-done' : ''}" style="width:${aggPct}%"></div></div>` : ''}
                    <span class="mono">${escapeHtml(progress.summary)}</span>
                    ${!alert.isClosed&&alert.earliestPlanned?renderDeliveryDateAlert(alert):''}
                  </div>


                  </td>
                  <td class="orders-col-purpose">
                    ${lines.some(l=>String(l.Notes||'').includes('【取消交付】'))?'<div><span class="tag" data-tone="amber">有取消交付记录</span></div>':''}
                    <div style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden" title="${escapeHtml(o.Purpose_Background||'')}">${escapeHtml(o.Purpose_Background || '—')}</div>

                  </td>
                  <td class="orders-col-comm">
                    ${isNonCommercial ? `<span class="muted" style="font-size:11.8px;">免结算</span>` : `
                      ${amt > 0 ? `<div class="mono" style="font-weight:600;">¥${amt.toLocaleString('zh-CN')}</div>` : ''}
                      <div class="muted" style="font-size:11.5px;margin-top:${amt > 0 ? '0.16rem' : '0'};">${escapeHtml(invLabel)}${o.Invoice_No ? ` · <span class="mono">${escapeHtml(o.Invoice_No)}</span>` : ''}</div>
                      ${o.Actual_Payment_Date
                        ? `<div class="mono muted" style="font-size:11px;margin-top:0.14rem;">已结清 ${escapeHtml(o.Actual_Payment_Date)}</div>`
                        : (alert.paymentOverdue
                            ? `<div class="mono alert-text" data-level="overdue" style="margin-top:0.14rem;">回款逾期 · ${escapeHtml(o.Expected_Payment_Date)}</div>`
                            : (alert.paymentDueToday
                                ? `<div class="mono alert-text" data-level="today" style="margin-top:0.14rem;">今日回款 · ${escapeHtml(o.Expected_Payment_Date)}</div>`
                                : (o.Expected_Payment_Date && o.Status !== 'Cancelled'
                                    ? `<div class="mono muted" style="font-size:11px;margin-top:0.14rem;">预计 ${escapeHtml(o.Expected_Payment_Date)}</div>`
                                    : '')))}
                    `}
                  </td>
                  <td class="orders-col-actions">
                    <div class="orders-actions-wrap">
${o.Order_Category==='PRODUCTION'?`<button class="row-action-btn" data-production="${escapeHtml(o.Order_ID)}">生产管理</button>`:o.Order_Category === 'SUBCONTRACT'
                        ? `<button type="button" class="row-action-btn" data-sub-order="${escapeHtml(o.Order_ID)}">委外管理</button>`
                        : !alert.isClosed && openLines.length > 0
                        ? (openLines.length > 1
                            ? (isInbound
                                ? `<button type="button" class="row-action-btn" data-exec-order-in="${escapeHtml(o.Order_ID)}">批量到货(${openLines.length})</button>`
                                : (isInternal
                                    ? `<button type="button" class="row-action-btn" data-exec-order-move="${escapeHtml(o.Order_ID)}">批量调拨(${openLines.length})</button>`
                                    : `<button type="button" class="row-action-btn" data-exec-order-out="${escapeHtml(o.Order_ID)}">批量发货(${openLines.length})</button>`))
                            : (isInternal
                                ? `<button type="button" class="row-action-btn" data-exec-move="${escapeHtml(openLines[0].Order_Line_ID)}">登记调拨</button>`
                                : (isInbound
                                    ? `<button type="button" class="row-action-btn" data-exec-in="${escapeHtml(openLines[0].Order_Line_ID)}">登记到货</button>`
                                    : `<button type="button" class="row-action-btn" data-exec-out="${escapeHtml(openLines[0].Order_Line_ID)}">发起发货</button>`)))
                        : ''}
                    <button type="button" class="order-more" popovertarget="order-menu-${rowIndex}" aria-label="更多操作">更多 ⋯</button>
                    <div class="order-menu" id="order-menu-${rowIndex}" popover="auto">
                      <button type="button" class="row-action-btn" data-edit-order="${escapeHtml(o.Order_ID)}">${o.Order_Category==='PRODUCTION'&&o.Status!=='Open'?'详情':'编辑'}</button>
                      ${o.Order_Category==='PRODUCTION'?`<button type="button" data-issue-note="${escapeHtml(o.Order_ID)}">领料单 PDF</button>`:''}
                      <button type="button" data-duplicate="${escapeHtml(o.Order_ID)}">复制为新单</button>
                                            ${o.Order_Category === 'RD_SAMPLE' && statusRaw !== 'Cancelled'
                        ? `<button type="button" class="row-action-btn" data-convert-order="${escapeHtml(o.Order_ID)}" title="转化为正式商业订单">转正式</button>`
                        : ''}
                    </div>

                    </div>
                  </td>
                </tr>
                ${isExpanded ? `
                <tr class="order-expand-row">
                  <td colspan="6">
                    <div class="order-expand-panel">
                <div class="line-columns"><span>物料 / 料号 / 批次（${displayLines.length} 项${dates>1?' · 分 '+dates+' 批交期':''}）</span><span>计划交期</span><span>${progress.prod?'领料':progress.move?'调拨':isInbound?'到货':'发货'}进度</span><span>交期状态</span><span>仓位库存 / 缺口</span><span>快捷操作</span></div>
                      <div class="fulfill-bar">${renderLineItemsHtml()}</div>
                    </div>
                  </td>
                </tr>` : ''}
              `;
            }).join('') : `<tr><td colspan="6" class="muted">当前筛选条件下暂无单据记录。</td></tr>`}
          </tbody>
        </table>
      </div>`}
    </section>
  `;
}
