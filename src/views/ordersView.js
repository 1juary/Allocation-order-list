import {requirementLabel} from '../reservations.js?v=reserve56';
import {shipmentData,orderIds,shippingFilters,shippingFilterCount,reportView} from '../shipmentReport.js?v=prep1';
import {sortCaption} from '../sharedSort.js';
import {grip} from '../rowMove.js?v=sort36';
import {dispatchPO} from '../dispatch.js?v=reserve56';
import {readSequence} from '../orderSequence.js?v=sort36';
import {orderProgress} from '../orderProgress.js';
import {thumb} from '../photos.js';
import {issueEligibility} from '../components/issueNote.js?v=reserve56';
import {placePicker,placeQty,placeName} from '../warehouse.js?v=scrap52';
import {matches,orderText} from '../search.js?v=reserve56';
import { icon } from '../icons.js';
import { renderCustomerPOView } from './customerPOView.js?v=ux71';
import { orderReadiness } from '../orderReadiness.js?v=reserve56';
import { eligibleHandoverLine } from '../components/handoverNote.js';
import {purchases,remindable} from '../components/reminder.js?v=prep1';
import { businessDate, eligibleLine } from '../dispatch.js?v=reserve56';
import { orderPolicy } from '../orderPolicies.js?v=r7cpo1';
import { isUsableFrozenRecipe } from '../subcontractEligibility.js?v=r7cpo1';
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
} from '../model.js?v=reserve56';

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
  const allocation=invEntry?.allocation?.lines.get(line.Order_Line_ID);
  if(allocation?.mode==='PENDING')return '<span class="mono stock-gap">待确认 · 暂停发货</span>';
  const onHand=allocation?.available??invEntry?.allocation?.free??invEntry?.localQty??0;
  if(allocation?.variant!==undefined)return `<span class="mono ${onHand<rem?'stock-gap':''}">已预留 ${allocation.reserved} · 缺 ${Math.max(0,rem-onHand)}</span>`;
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

function compactReference(value){
  const text=String(value||'').trim();
  if(!text)return '';
  if(text.length<=15)return text.replace(/^PO\s*[·:：]\s*/i,'');
  const clean=text.replace(/^PO\s*[·:：]\s*/i,'');
  return clean.slice(0,3)+'…'+clean.slice(-4);
}

function dueCell(alert,statusRaw,today){
  const date=String(alert.earliestPlanned||'');
  if(!date)return '<span class="order-due-normal muted">待确认</span>';
  const short=date.length>=10?date.slice(5):date;
  if(alert.isClosed)return `<span class="order-due-normal muted mono">${escapeHtml(short)}</span>`;
  if(alert.deliveryLevel==='overdue'||alert.deliveryLevel==='stale_overdue')
    return `<span class="order-due-tag is-overdue mono">${escapeHtml(short)} · 逾期${escapeHtml(alert.overdueDays||0)}天</span>`;
  if(alert.deliveryLevel==='today')
    return `<span class="order-due-tag is-today mono">${escapeHtml(short)} · 今日到期</span>`;
  const days=Math.max(0,Math.round((Date.parse(date)-Date.parse(today))/86400000));
  return `<span class="order-due-normal mono" title="计划 ${escapeHtml(date)}">${escapeHtml(short)}${Number.isFinite(days)?` · 剩 ${days} 天`:''}</span>`;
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
  function completionRatio({lines}){
    const active=lines.filter(l=>l.Line_Status!=='Cancelled');
    if(!active.length)return 0;
    if(new Set(active.map(l=>itemsById[l.Item_ID]?.Unit||'件')).size>1)
      return active.filter(l=>l.Line_Status==='Done'||parseNum(l.Fulfilled_Qty)>=parseNum(l.Requested_Qty)).length/active.length;
    const total=active.reduce((n,l)=>n+parseNum(l.Requested_Qty),0);
    return total?Math.min(1,active.reduce((n,l)=>n+parseNum(l.Fulfilled_Qty),0)/total):0;
  }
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
    if(sortField==='progress')return mult*(completionRatio(a)-completionRatio(b));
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
  const catEntries = [
    ['ALL', `全部 (${counts.ALL})`],
    ...['RD_SAMPLE','SO_FORMAL','SUBCONTRACT','PO_SUPPLIER','PO_ADHOC','PRODUCTION','INTERNAL'].map(code=>[code,`${ORDER_CATEGORY_META[code]?.label||code} (${counts[code]||0})`])
  ];
  const catPills = catEntries.map(([k, label]) =>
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
  const autoExpandDefaults=!Array.isArray(state.filters.expandedOrders);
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
    return `<details class="order-lane" ${['Done','Cancelled'].includes(status)&&!(group.length&&(q||!['ALL','ACTIVE'].includes(statusFilter)))?'':'open'}><summary><i data-lane="${status}"></i>${label}<small>${group.length}</small></summary>
      ${group.map(({o,lines,alert,stamp,progress})=>{
        const active = lines.filter(l => l.Line_Status !== 'Cancelled');
        const cardExpandable=active.length>=2;
        const cardExpanded=cardExpandable&&expandedOrders.has(o.Order_ID);
        const cardReq = active.reduce((s, l) => s + parseNum(l.Requested_Qty), 0);
        const cardFul = active.reduce((s, l) => s + parseNum(l.Fulfilled_Qty), 0);
        const cardPct = cardReq > 0 ? Math.min(100, Math.round((cardFul / cardReq) * 100)) : 0;
        const cardLines=active.map(l=>{
          const item=itemsById[l.Item_ID];
          return `<div class="order-card-line"><span><strong>${escapeHtml(item?.Item_Name||l.Item_ID)}</strong>${(requirementLabel(data,l)||cleanLotTag(l.Spec_Variant))?`<small>${escapeHtml((requirementLabel(data,l)||cleanLotTag(l.Spec_Variant)))}</small>`:''}</span><span class="mono">${parseNum(l.Fulfilled_Qty)} / ${parseNum(l.Requested_Qty)} ${escapeHtml(item?.Unit||'件')}</span></div>`;
        }).join('');
        return `<div class="order-card-wrap" data-inspect-id="${escapeHtml(o.Order_ID)}"><button type="button" draggable="true" data-order-grip="${escapeHtml(o.Order_ID)}" class="order-grip" title="同一状态内移动订单" aria-label="调整卡片顺序">${icon('grip')}</button><button type="button" class="order-card" data-inspect-kind="order" data-inspect-id="${escapeHtml(o.Order_ID)}"
          data-selected="${state.inspected?.kind==='order' && state.inspected.id===o.Order_ID}">
          <small class="mono" style="display:flex;justify-content:space-between;gap:0.4rem;width:100%;"><span>${escapeHtml(o.Order_ID)}</span><span class="muted">${escapeHtml(stamp.day || stamp.primary)}</span></small>
          <strong>${escapeHtml(partnersById[o.Partner_ID]?.Partner_Name || (o.Order_Category==='INTERNAL' && o.Partner_ID) || o.Project_ID || '内部单据')}</strong>
          <span>${escapeHtml(ORDER_CATEGORY_META[o.Order_Category]?.label || o.Order_Category)} · 我司 DRI：${escapeHtml(o.Our_DRI||"—")}</span>
          <span>${escapeHtml(active.slice(0,2).map(l=>(itemsById[l.Item_ID]?.Item_Name || l.Item_ID)+'（'+placeName(place)+' '+placeQty(invMap.get(l.Item_ID),place)+'）').join('、'))}${active.length>2?'…':''}</span>
          ${cardReq > 0 ? `<div class="fulfill-track" style="width:100%;margin:4px 0 2px;"><div class="fulfill-fill ${cardPct === 0 ? 'is-zero' : ''} ${cardPct >= 100 ? 'is-done' : ''}" style="width:${cardPct}%"></div></div>` : ''}
          <small>${escapeHtml(progress.summary)} ${!alert.isClosed && alert.earliestPlanned ? ` · <b class="${alert.overdueDays>0?'late':''}">${escapeHtml(alert.earliestPlanned)}</b>` : ''}</small>
        </button>${cardExpandable?`<button type="button" class="order-card-disclosure" data-toggle-order-expand="${escapeHtml(o.Order_ID)}" aria-expanded="${cardExpanded}" aria-controls="card-lines-${escapeHtml(o.Order_ID)}" aria-label="${cardExpanded?'收起':'展开'} ${escapeHtml(o.Order_ID)} 的 ${active.length} 项物料明细" title="${cardExpanded?'收起':'展开'}物料明细"><span>物料明细 <b>${active.length}</b> 项</span><small>${cardExpanded?'收起':'展开'}</small><i aria-hidden="true"></i></button>${cardExpanded?`<div class="order-card-details" id="card-lines-${escapeHtml(o.Order_ID)}">${cardLines}</div>`:''}`:''}</div>`;
      }).join('') || '<p class="muted">暂无单据</p>'}</details>`;
  }).join('') : '';
  const dnKind = state.filters.dnKind || 'out';
  const canSelect = dnKind==='issue'?issueEligibility(data):dnKind === 'in' ? remindable : (dnKind === 'move' ? eligibleHandoverLine : eligibleLine);
  const label = dnKind==='formal'?'正式送货单':dnKind==='issue'?'领料单':dnKind === 'in' ? '催交单' : (dnKind === 'move' ? '移交单' : '出货准备单');
  const issueIds=visibleEntries.filter(({o})=>o.Order_Category==='PRODUCTION').map(({o})=>o.Order_ID);
  const issueButton=`<button type="button" id="btn-dn-toggle-mode" data-kind="issue" ${issueIds.length?'':'disabled'}>${icon('doc')} 生成领料单</button>`;
  const generate = catFilter==='PRODUCTION'?issueButton:catFilter === 'INTERNAL'
    ? `<button type="button" id="btn-dn-toggle-mode" data-kind="move">${icon('doc')} 生成移交单</button>`
    : catFilter === 'ALL'
      ? '<select id="dn-kind" aria-label="生成单据" style="width:auto"><option value="">生成单据</option><option value="out">生成出货准备单</option><option value="formal">正式送货单</option><option value="in">生成催交单</option><option value="move">生成移交单</option><option value="issue">生成领料单</option></select>'
      : [...purchases, 'INBOUND_OPEN'].includes(catFilter)
        ? `<button type="button" id="btn-dn-toggle-mode" data-kind="in">${icon('doc')} 生成催交单</button>`
        : `<button type="button" id="btn-dn-toggle-mode">${icon('doc')} 生成出货准备单</button><button type="button" id="btn-formal-delivery" data-kind="formal">${icon("print")} 正式送货单</button>`;
  const available = new Set(visibleEntries.flatMap(({o,lines})=>lines.filter(l=>canSelect(o,l)).map(l=>l.Order_Line_ID)));
  const dnMode = Boolean(state.filters.dnSelectMode) && !board;
  const dnSelectedSet = new Set(Array.isArray(state.filters.dnSelectedLines) ? state.filters.dnSelectedLines : []);

  const hiddenCount=[...dnSelectedSet].filter(id=>!available.has(id)).length;
  const modernHeader=Boolean(state.filters?.orderDimension);
  const categoryOptions=catEntries.map(([key,label])=>`<option value="${escapeHtml(key)}" ${catFilter===key?'selected':''}>${escapeHtml(label)}</option>`).join('');
  return `
    <section class="panel order-register modern-register" data-modern-register="1">
      <header class="panel-head">
        <div class="orders-tools">
          ${switcher}
          ${ordMode||modernHeader?'':`<div class="pill-bar order-types" role="group" aria-label="单据类型筛选">${catPills}</div>`}
          <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
            ${(data.Delivery_Note?.length||0)>0?`<button type="button" id="dn-history">出货单归档 (${data.Delivery_Note.length})</button>`:''}
            ${!board ? (dnMode ? `
              <div class="dn-select-bar">
                ${!available.size?`<span role="status">当前范围没有可选的${label}明细，请切换业务类型或筛选条件。</span>`:''}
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
          ${modernHeader&&!ordMode?`<select id="order-category-filter" aria-label="业务类型" class="order-category-select">${categoryOptions}</select>`:''}
          <select id="order-status-filter" aria-label="执行状态">${statusOptions}</select>

          ${placePicker(data,'orderPlace',place)}

${hasActiveFilter && !drillBanner ? `<button type="button" class="ghost-btn sm" data-reset-page="orders">重置筛选</button>` : ''}
          ${shippingFilters(filterSource,f)}
          ${!board&&!dnMode&&visibleEntries.length?`<button class="ghost-btn sm" data-expand-visible="1">全部展开</button><button class="ghost-btn sm" data-expand-visible="0">全部收起</button>`:''}
          <span class="muted result-count">共 ${visibleEntries.length} 笔单据</span>
        </div>
      </header>
      ${drillBanner}

      ${board ? `<div class="order-board">${cards}</div>` : `
      <div class="table-scroll">
        <table class="orders-table">
            ${manual?`<caption class="sequence-caption"><span>手动排序已启用</span><button type="button" data-reset-sequence>恢复默认</button></caption>`:''}
          <thead>
            <tr>
              <th class="orders-col-who"><span>单据 / 往来对象</span><span class="order-head-sorts"><button type="button" class="th-sort-btn" data-order-sort="time" title="按业务时间排序" aria-label="按业务时间排序">时间${sortArrow(sortField, sortDir, 'time')}</button><button type="button" class="th-sort-btn" data-order-sort="status" title="按执行状态排序" aria-label="按执行状态排序">状态${sortArrow(sortField, sortDir, 'status')}</button></span></th>
              <th class="orders-col-content">订单内容 / 物料明细</th>
              <th class="orders-col-stock">库存 / 齐套</th>
              <th class="orders-col-lines"><button type="button" class="th-sort-btn" data-order-sort="progress"><span>交付进度</span>${sortArrow(sortField, sortDir, 'progress')}</button></th>
              <th class="orders-col-due"><button type="button" class="th-sort-btn" data-order-sort="planned">计划交期${sortArrow(sortField,sortDir,'planned')}</button></th>
              <th class="orders-col-actions"><button type="button" class="th-sort-aux" data-order-sort="amount" aria-label="按金额排序">金额${sortArrow(sortField, sortDir, 'amount')}</button>操作</th>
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
              const sameItem=displayLines.every(l=>l.Item_ID===displayLines[0].Item_ID);
              const totalReq = displayLines.reduce((s, l) => s + parseNum(l.Requested_Qty), 0);
              const totalFul = displayLines.reduce((s, l) => s + parseNum(l.Fulfilled_Qty), 0);
              const aggPct = totalReq > 0 ? Math.min(100, Math.round((totalFul / totalReq) * 100)) : 0;
              const contentLines=displayLines.filter(l=>l.Line_Status!=='Cancelled');
              const skuMap=new Map();
              for(const l of (contentLines.length?contentLines:displayLines)){
                const qty=parseNum(l.Requested_Qty)||parseNum(l.Original_Requested_Qty);
                skuMap.set(l.Item_ID,(skuMap.get(l.Item_ID)||0)+qty);
              }
              const skuList=[...skuMap].map(([id,qty])=>({id,name:itemsById[id]?.Item_Name||id,qty}));
              const skuFull=skuList.map(x=>`${x.name} × ${x.qty}`).join('、');
              const detailFull=(contentLines.length?contentLines:displayLines).map(l=>`${itemsById[l.Item_ID]?.Item_Name||l.Item_ID}${l.Config_Mode||l.Spec_Variant?' · '+(requirementLabel(data,l)||l.Spec_Variant):''} × ${parseNum(l.Requested_Qty)||parseNum(l.Original_Requested_Qty)}`).join('；');
              const skuLead=skuList.slice(0,2).map(x=>`${x.name} × ${x.qty}`).join('、');
              const progressLines=displayLines.filter(l=>l.Line_Status!=='Cancelled');
              const progressUnits=new Set(progressLines.map(l=>itemsById[l.Item_ID]?.Unit||'件'));
              const singleUnit=progressUnits.size<=1;
              const progressReq=progressLines.reduce((s,l)=>s+parseNum(l.Requested_Qty),0);
              const progressFul=progressLines.reduce((s,l)=>s+parseNum(l.Fulfilled_Qty),0);
              const progressDone=progressLines.filter(l=>l.Line_Status==='Done'||parseNum(l.Fulfilled_Qty)>=parseNum(l.Requested_Qty)).length;
              const progressText=statusRaw==='Cancelled'?'已取消':!progressLines.length?'—':singleUnit?`${progressFul} / ${progressReq} ${[...progressUnits][0]||'件'}`:`${progressDone} / ${progressLines.length} 项`;
              const progressPct=statusRaw==='Cancelled'||!progressLines.length?0:singleUnit?(progressReq>0?progressFul/progressReq*100:0):progressDone/progressLines.length*100;
              const linkedPo=(data.Customer_PO||[]).find(p=>p.PO_ID===o.PO_ID)||null;
              const contractId=o.Contract_Company_ID||linkedPo?.Company_ID||o.Partner_ID;
              const account=partnersById[contractId]||ptn;
              const deliveryDiff=ptn&&account&&ptn.Partner_ID!==account.Partner_ID?ptn.Partner_Name:'';
              const rawReference=linkedPo?.PO_No||dispatchPO(o.External_Order_No);
              const shortReference=compactReference(rawReference);
              const isTempReference=linkedPo?.PO_Type==='TEMP';
              const referenceLabel=linkedPo?(isTempReference?'临时':'正式'):'外部';
              const referenceClass=linkedPo?(isTempReference?'is-tmp':'is-po'):'is-external';
              const readiness=orderReadiness(o,displayLines,id=>invMap.get(id)?.allocation?.free??invMap.get(id)?.localQty??0,itemsById,l=>invMap.get(l.Item_ID)?.allocation?.lines.get(l.Order_Line_ID));
              const visibleCount=(contentLines.length?contentLines:displayLines).length;
              const contentHeadline=!skuList.length?'暂无物料':visibleCount<=1?skuList[0].name:`${skuList[0].name} 等 ${visibleCount} 项`;
              // Any order with more than one visible line gets an explicit disclosure.
              // Risk-based default expansion stays limited to compact 2–3 line rows;
              // larger bills of material remain manually expandable without flooding the register.
              const inlineExpandable=!dnMode&&displayLines.length>=2;
              const compactPreview=inlineExpandable&&displayLines.length<=3;
              const autoExpand=autoExpandDefaults&&!alert.isClosed&&openLines.length>0&&compactPreview&&(readiness.tone==='short'||['overdue','stale_overdue','today'].includes(alert.deliveryLevel));
              const isExpanded = dnMode ? selectable.length > 0 : (inlineExpandable && (expandedOrders.has(o.Order_ID) || autoExpand));
              let frozenRecipeProblem=false;
              if(o.Order_Category==='SUBCONTRACT'){
                const activeSubLines=lines.filter(line=>line.Line_Status!=='Cancelled');
                frozenRecipeProblem=activeSubLines.some(line=>{
                  const snapshot=(data.Subcontract_BOM||[]).find(row=>row.Order_Line_ID===line.Order_Line_ID);
                  if(!snapshot)return false;
                  try{return !isUsableFrozenRecipe(JSON.parse(snapshot.Recipe_JSON||'[]'));}catch{return true;}
                });
              }

              const renderLineItemsHtml = () => displayLines.length ? displayLines.map(l => {
                const it = itemsById[l.Item_ID];
                const req = parseNum(l.Requested_Qty);
                const ful = parseNum(l.Fulfilled_Qty);
                const pct = req > 0 ? ful / req * 100 : 0;
                const lineOpen = !alert.isClosed && l.Line_Status !== 'Done' && l.Line_Status !== 'Cancelled';
                const readinessHtml = (place==='主仓库' && isOutbound && lineOpen && renderLineReadinessHint(l,isOutbound,invMap)) ||
                  `<span class="muted mono">${escapeHtml(placeName(place))} ${placeQty(invMap.get(l.Item_ID),place)}</span>`;
                const lineDate = String(l.Planned_Date || '').trim();
                const {level:lineDateLevel,text:timing}=lineDeadline(lineDate,today,!lineOpen,
                  l.Line_Status==='Cancelled'||statusRaw==='Cancelled');
                const inheritedTiming=alert.isClosed||statusRaw==='Cancelled'||Boolean(lineDate&&lineDate===alert.earliestPlanned);
                const isLineChecked = dnMode && dnSelectedSet.has(l.Order_Line_ID);
                const hasCheck = dnMode && canSelect(o, l);
                const hasSpec = Boolean(requirementLabel(data,l)||cleanLotTag(l.Spec_Variant));
                const showItemName = !sameItem||!hasSpec;
                return `
                  <div data-movable="lines:${escapeHtml(o.Order_ID)}" data-move-id="${escapeHtml(l.Order_Line_ID)}" class="fulfill-item${isLineChecked ? ' is-dn-selected' : ''}${lineOpen ? '' : ' is-line-closed'}">
                    ${grip("移动物料明细")}
                    <div class="line-spec">
                      ${hasCheck ? `<input type="checkbox" class="dn-check dn-line-check" data-dn-toggle-line="${escapeHtml(l.Order_Line_ID)}" ${isLineChecked ? 'checked' : ''} title="勾选此条物料加入${label}">` : ''}
                      <span class="item-thumb-slot" aria-hidden="true">${thumb(l.Item_ID)}</span>
                      <div class="line-name-copy">
                        ${progress.prod&&(l.Line_Type==='SUPPLEMENT'||(!l.Line_Type&&String(l.Notes||'').startsWith('【生产补料】')))?'<b class="prod-extra">补料</b> ':''}
                        ${hasSpec?`<strong>${escapeHtml((requirementLabel(data,l)||cleanLotTag(l.Spec_Variant)))}</strong>`:''}
                        ${showItemName?`<button type="button" class="title-link line-name-link" data-inspect-kind="item" data-inspect-id="${escapeHtml(l.Item_ID)}" title="${escapeHtml(it?.Item_Name||l.Item_ID)}">${escapeHtml(it?.Item_Name||l.Item_ID)}</button>`:''}
                      </div>
                    </div>
                    <div class="line-main">
                      <button type="button" class="title-link mono line-code-chip" data-inspect-kind="item" data-inspect-id="${escapeHtml(l.Item_ID)}" title="${escapeHtml(it?.Item_Name||l.Item_ID)}">${escapeHtml(l.Item_ID)}</button>
                    </div>
                    <div class="line-stock">${readinessHtml}</div>
                    <div class="fulfill-meter">
                      <span class="fulfill-nums"><span>${progress.prod?'已领 ':progress.move?'已调拨 ':''}${ful}/${req}</span></span>
                      ${pct>0&&pct<100?`<div class="fulfill-track"><div class="fulfill-fill" style="width:${pct}%"></div></div>`:''}
                    </div>
                    <div class="line-due-cell">${inheritedTiming ? `<span class="muted line-due-inherit">—</span>` : `<div class="line-batch-schedule"><span class="line-date mono">${escapeHtml(lineDate||'—')}</span><span class="line-timing" data-level="${escapeHtml(lineDateLevel)}">${escapeHtml(timing)}</span></div>`}</div>
                    <div class="line-action">
                      ${lineOpen&&l.Config_Mode==='PENDING'?'待确认':lineOpen && !isInternal && o.Order_Category!=='SUBCONTRACT' ?
                        `<button type="button" class="line-exec" data-exec-${isInbound?'in':'out'}="${escapeHtml(l.Order_Line_ID)}">${isInbound?'到货':'发货'}</button>`:
                        (lineOpen && o.Order_Category==='INTERNAL' ?
                          `<button type="button" class="line-exec" data-exec-move="${escapeHtml(l.Order_Line_ID)}">调拨</button>` :
                          `<button type="button" class="line-exec" data-inspect-kind="order" data-inspect-id="${escapeHtml(o.Order_ID)}">详情</button>`)}
                    </div>
                  </div>
                `;
              }).join('') : `<span class="muted">无明细行</span>`;

              const rowAlertLevel = alert.isClosed
                ? ''
                : (readiness.tone === 'short'
                  ? 'short'
                  : (['overdue', 'stale_overdue'].includes(alert.deliveryLevel)
                    ? 'overdue'
                    : (alert.deliveryLevel === 'today' ? 'today' : '')));

              return `
                <tr class="clickable-row modern-order-row ${alert.isClosed ? 'is-closed' : ''} ${isExpanded ? 'is-expanded' : ''}" data-inspect-kind="order" data-inspect-id="${escapeHtml(o.Order_ID)}" data-selected="${isSelected}"${rowAlertLevel ? ` data-alert="${rowAlertLevel}"` : ''}>
                  <td class="orders-col-who"><div class="order-who-wrap">
                    <button type="button" class="order-grip" draggable="true" data-order-grip="${escapeHtml(o.Order_ID)}" title="拖动调整订单顺序，也可按 ↑ ↓ 移动" aria-label="调整订单 ${escapeHtml(o.Order_ID)} 顺序">${icon('grip')}</button>
                    ${selectable.length ? (() => { const allChecked=selectable.every(l=>dnSelectedSet.has(l.Order_Line_ID)); return `<input type="checkbox" class="dn-check" data-dn-toggle-order="${escapeHtml(o.Order_ID)}" ${allChecked?'checked':''} title="全选/取消本单全部明细">`; })() : ''}
                    <div class="order-who-copy order-account" title="${escapeHtml([o.Our_DRI?`我司 DRI：${o.Our_DRI}`:'',cnt?.Contact_Name?`联系人：${cnt.Contact_Name}`:'',cnt?.Phone||'',stamp.primary?`${stamp.latest ? `${stamp.label} ${stamp.primary} · 最近变动 ${stamp.latest}` : `${stamp.label} ${stamp.primary}`}`:''].filter(Boolean).join(' · '))}">
                      <div class="order-primary-line">
                        <span class="order-id-group"><span class="order-id-label">订单</span><button type="button" class="title-link mono order-number order-list-link" title="查看 ${escapeHtml(o.Order_ID)}" data-inspect-kind="order" data-inspect-id="${escapeHtml(o.Order_ID)}">${escapeHtml(o.Order_ID)}</button></span>
                        ${rawReference?`<span class="order-ref-inline"><span class="order-ref-kind ${referenceClass}">${escapeHtml(referenceLabel)}</span><span class="mono order-ref-short" title="${escapeHtml(rawReference)}" aria-label="${escapeHtml(referenceLabel)} · ${escapeHtml(rawReference)}">${escapeHtml(shortReference)}</span><button type="button" class="order-copy-btn" data-copy-text="${escapeHtml(rawReference)}" data-copy-label="完整单号" aria-label="复制完整${escapeHtml(referenceLabel)} ${escapeHtml(rawReference)}" title="复制完整${escapeHtml(referenceLabel)}">${icon('copy')}</button></span>`:''}
                      </div>
                      <div class="order-who-meta">
                        <button type="button" class="title-link" data-inspect-kind="order" data-inspect-id="${escapeHtml(o.Order_ID)}">${escapeHtml(o.Production_Location || account?.Partner_Name || o.Partner_ID || '内部流转')}</button>
                        ${o.Project_ID?`<span class="order-project">${escapeHtml(o.Project_ID)}</span>`:''}
                        ${deliveryDiff?`<span class="order-delivery-to" title="契约归属 ${escapeHtml(account?.Partner_Name||contractId)}，本次交付至 ${escapeHtml(deliveryDiff)}">交付 ${escapeHtml(deliveryDiff)}</span>`:''}
                      </div>
                    </div>
                  </div></td>
                  <td class="orders-col-content"><div class="order-sku-summary" title="${escapeHtml([detailFull||'暂无物料',o.Purpose_Background||''].filter(Boolean).join(' · '))}">${inlineExpandable && skuList.length ? (isExpanded ? `<button type="button" class="order-items-toggle is-expanded" data-toggle-order-expand="${escapeHtml(o.Order_ID)}" aria-expanded="true" aria-label="收起 ${escapeHtml(o.Order_ID)} 的 ${displayLines.length} 项物料明细" title="收起全部物料明细"><span>收起 ${displayLines.length} 项物料</span><i aria-hidden="true"></i></button>` : `<button type="button" class="order-items-toggle" data-toggle-order-expand="${escapeHtml(o.Order_ID)}" aria-expanded="false" aria-label="展开 ${escapeHtml(o.Order_ID)} 的 ${displayLines.length} 项物料明细" title="${escapeHtml([detailFull||'暂无物料',o.Purpose_Background||''].filter(Boolean).join(' · '))}"><span class="order-sku-lead">${escapeHtml(skuList[0].name)}</span><em class="order-count-pill">+${Math.max(1, displayLines.length - 1)}<i aria-hidden="true"></i></em></button>`) : `<span class="order-sku-lead">${escapeHtml(contentHeadline)}</span>`}</div></td>
                  <td class="orders-col-stock"><span class="order-readiness ${escapeHtml(readiness.tone)}" title="${escapeHtml(readiness.title)}">${readiness.tone==='short'?icon('warn'):''}<span>${place!=='主仓库'&&readiness.label!=='—'?'主仓 · ':''}${escapeHtml(readiness.label)}</span></span></td>
                  <td class="orders-col-lines"><div class="order-progress-line"><strong class="mono">${escapeHtml(progressText)}</strong><span class="status-inline" data-state="${escapeHtml(stateKey)}"><span class="status-dot" aria-hidden="true"></span><span>${escapeHtml(statusLabel)}</span></span></div>${progressPct>0&&progressPct<100?`<div class="order-modern-meter" aria-hidden="true"><i style="width:${progressPct}%"></i></div>`:''}<span class="execution-summary" hidden></span>${frozenRecipeProblem?'<div class="order-cancel-note">配方冻结异常：无法发料，需核对后取消重建</div>':''}${lines.some(l=>String(l.Notes||'').includes('【取消交付】'))?'<div class="order-cancel-note">有取消交付记录</div>':''}</td>
                  <td class="orders-col-due">${dueCell(alert,statusRaw,today)}</td>
                  <td class="orders-col-actions"><div class="orders-actions-wrap">${o.Order_Category==='PRODUCTION'?`<button class="row-action-btn" data-production="${escapeHtml(o.Order_ID)}">生产管理</button>`:o.Order_Category==='SUBCONTRACT'?`<button type="button" class="row-action-btn" data-sub-order="${escapeHtml(o.Order_ID)}">委外管理</button>`:!alert.isClosed&&openLines.length>0?(openLines.length>1?(isInbound?`<button type="button" class="row-action-btn" data-exec-order-in="${escapeHtml(o.Order_ID)}">批量到货(${openLines.length})</button>`:isInternal?`<button type="button" class="row-action-btn" data-exec-order-move="${escapeHtml(o.Order_ID)}">批量调拨(${openLines.length})</button>`:`<button type="button" class="row-action-btn" data-exec-order-out="${escapeHtml(o.Order_ID)}">批量发货(${openLines.length})</button>`):isInternal?`<button type="button" class="row-action-btn" data-exec-move="${escapeHtml(openLines[0].Order_Line_ID)}">登记调拨</button>`:isInbound?`<button type="button" class="row-action-btn" data-exec-in="${escapeHtml(openLines[0].Order_Line_ID)}">登记到货</button>`:`<button type="button" class="row-action-btn" data-exec-out="${escapeHtml(openLines[0].Order_Line_ID)}">发起发货</button>`):''}<button type="button" class="order-more" popovertarget="order-menu-${rowIndex}" aria-label="更多操作">⋯</button><div class="order-menu" id="order-menu-${rowIndex}" popover="auto"><div class="order-menu-meta">${isNonCommercial?'免结算':escapeHtml([amt>0?`¥${amt.toLocaleString('zh-CN')}`:'',invLabel,o.Invoice_No].filter(Boolean).join(' · '))}</div><button type="button" class="row-action-btn" data-inspect-kind="order" data-inspect-id="${escapeHtml(o.Order_ID)}">${escapeHtml(orderPolicy(o.Order_Category).detailsLabel)}</button><button type="button" class="row-action-btn" data-edit-order="${escapeHtml(o.Order_ID)}">${o.Order_Category==='PRODUCTION'&&o.Status!=='Open'?'详情':'编辑'}</button>${o.Order_Category==='PRODUCTION'?`<button type="button" data-issue-note="${escapeHtml(o.Order_ID)}">领料单 PDF</button>`:''}${o.Order_Category==='PO_ADHOC'?'':`<button type="button" data-duplicate="${escapeHtml(o.Order_ID)}">复制为新单</button>`}${o.Order_Category==='RD_SAMPLE'&&statusRaw!=='Cancelled'?`<button type="button" class="row-action-btn" data-convert-order="${escapeHtml(o.Order_ID)}" title="转化为正式商业订单">转正式</button>`:''}</div></div></td>
                </tr>
                ${isExpanded ? `
                <tr class="order-expand-row">
                  <td colspan="6">
                    <div class="order-expand-panel">
                      <div class="order-expand-head"><strong>物料明细</strong><span>共 ${displayLines.length} 项 · ${escapeHtml(o.Order_ID)}</span></div>
                      <div class="order-subtable">
                        <div class="order-subtable-head" aria-hidden="true"><span>物料名称 / 规格</span><span>物料编码</span><span>库存 / 齐套</span><span class="is-center">执行进度</span><span>分批交期</span><span class="is-num">操作</span></div>
                        <div class="fulfill-bar">${renderLineItemsHtml()}</div>
                      </div>
                    </div>
                  </td>
                </tr>` : ''}
              `;
            }).join('') : `<tr><td colspan="6" class="muted">当前筛选条件下暂无单据记录。${count('ALL')?`其他状态下还有 ${count('ALL')} 笔。<button type="button" class="sm" data-show-all-status>保留条件查看全部状态</button>`:''}</td></tr>`}
          </tbody>
        </table>
      </div>`}
    </section>
  `;
}
