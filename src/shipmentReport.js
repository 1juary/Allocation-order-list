import {buildIndex,filterOrdersByScope,escapeHtml as h,parseNum} from './model.js?v=order32a';
import {dispatchPO} from './dispatch.js?v=po40';
import {stockWorkbook} from './stockWorkbook.js?v=order32a';
import {activeFilterCount,filterPopover} from './components/filterPopover.js?v=drawer61';

const fields={po:'PO 订单号',buyer:'下单公司',owner:'我司负责人',sender:'发货公司',shipper:'实际发货人',receiver:'实际收货公司',item:'物料',person:'收货人',status:'发货状态'};
const groupFields={receiver:'收货公司',po:'PO + 下单公司',combined:'PO（跨下单公司）',buyer:'下单公司',sender:'发货公司',item:'物料'};
const clean=v=>String(v??'').trim()||'未登记';
const missingLabel=v=>/^(?:未登记|未记录)$/.test(String(v??'').trim());
const common=['po','buyer','owner','sender','shipper','receiver'];
const parcelFields=['sender','shipper','receiver','person'];
const round=n=>Number(n.toFixed(8));
const batchCount=rows=>new Set(rows.map(r=>r.batch)).size;
const key=r=>JSON.stringify([r.order,r.line]);

export function shipmentData(data,scope){
  const idx=buildIndex(data);
  const orders=filterOrdersByScope(data,scope||'ALL').map(o=>{
    const contractId=o.Contract_Company_ID||((data.Customer_PO||[]).find(p=>p.PO_ID===o.PO_ID)?.Company_ID)||o.Partner_ID;
    return {order:o.Order_ID,po:dispatchPO(idx.customerPOsById?.[o.PO_ID]?.PO_No||o.External_Order_No)||'无 PO',owner:clean(o.Our_DRI),
      buyer:idx.partnersById[contractId]?.Partner_Name||clean(contractId),buyerId:contractId,
      deliveryPartnerId:o.Partner_ID,outbound:['SO_FORMAL','RD_SAMPLE'].includes(o.Order_Category),cancelled:o.Status==='Cancelled'};
  });
  const lines=new Map(), rows=[];
  // A parcel can be replaced without changing the inventory or order cache stamp.
  const parcels=new Map((data.Shipment_Header||[]).map(s=>[s.Shipment_ID,s]));
  for(const o of orders){
    if(!o.outbound)continue;
    for(const l of idx.linesByOrder[o.order]||[]){
      const i=idx.itemsById[l.Item_ID], qty=parseNum(l.Requested_Qty);
      const line={...o,line:l.Order_Line_ID,item:[l.Item_ID,i?.Item_Name].filter(Boolean).join(' · '),
        unit:clean(i?.Unit),qty,sent:0,cancelled:o.cancelled||l.Line_Status==='Cancelled'};
      lines.set(key(line),line);
    }
  }
  for(const r of data.Inventory_Ledger||[]){
    if(r.Movement_Type!=='201_DIRECT_OUT'||!(Number(r.Qty_Delta)<0)||String(r.Notes).includes('[已冲销]'))continue;
    const l=lines.get(key({order:r.Ref_Order_ID,line:r.Ref_Order_Line_ID}));
    if(!l)continue;
    const s=parcels.get(r.Shipment_ID)||{};
    const amount=-Number(r.Qty_Delta);
    l.sent+=amount;
    rows.push({...l,amount,batch:r.Shipment_ID||'流水 '+r.Ledger_ID,shipper:clean(s.Sender_Name),
      legacy:idx.partnersById[s.Partner_ID]?.Partner_Name||'',
      date:String(s.Ship_Date||r.Txn_Date||'').slice(0,10),sender:clean(s.Sender_Company),
      receiver:clean(String(s.Ship_To_Company||'').trim()||idx.partnersById[s.Ship_To_Partner_ID]?.Partner_Name),
      person:clean(s.Ship_To_Name),tracking:clean(s.Tracking_No),carrier:clean(s.Carrier)});
  }
  for(const l of lines.values()){
    l.sent=round(l.sent);
    l.status=l.cancelled?'已取消':!l.sent?'未发货':l.sent>=l.qty?'全部发货':'部分发货';
  }
  for(const r of rows)r.status=lines.get(key(r)).status;
  rows.sort((a,b)=>b.date.localeCompare(a.date));
  return {orders,lines:[...lines.values()],rows};
}

const match=(r,f,keys)=>keys.every(k=>!f[k]||r[k]===f[k]||(f[k]==='__missing__'&&missingLabel(r[k])));
export function orderIds(source,f){
  if(!common.some(k=>f[k]))return new Set(source.orders.map(r=>r.order));
  const records=f.sender||f.receiver||f.shipper?source.rows:source.orders.filter(r=>r.outbound);
  return new Set(records.filter(r=>match(r,f,common)).map(r=>r.order));
}

export function summarize(source,f){
  const lines=source.lines.filter(l=>match(l,f,['po','buyer','owner','item','status']));
  const rows=source.rows.filter(r=>match(r,f,Object.keys(fields))&&
    (!f.from||r.date>=f.from)&&(!f.to||r.date&&r.date<=f.to));
  const group=f.group||'receiver', groups=new Map();
  for(const r of rows){
    const id=JSON.stringify([...(group==='po'?[r.buyerId,r.po==='无 PO'?r.order:'']:[]),
      group==='combined'?(r.po==='无 PO'?r.order:r.po):group==='buyer'?r.buyerId:r[group],r.item,r.unit]);
    const poLabel=r.po==='无 PO'?'无 PO · '+r.order:r.po;
    const name=group==='po'?r.buyer+' · '+poLabel:group==='combined'?poLabel:r[group];
    if(!groups.has(id))groups.set(id,{name,item:r.item,unit:r.unit,amount:0,rows:[]});
    const g=groups.get(id);
    g.amount+=r.amount;
    g.rows.push(r);
  }
  return {lines,rows,groups:[...groups.values()]};
}

function totals(records,value){
  const sums=new Map();
  for(const r of records)sums.set(r.unit,(sums.get(r.unit)||0)+value(r));
  return [...sums].map(([u,n])=>round(n)+' '+u).join(' / ')||'0';
}
function select(k,label,options,value){
  return `<label>${label}<select data-shipping="${k}">${options.map(([v,t])=>`<option value="${h(v)}" ${(value||'')===v?'selected':''}>${h(t)}</option>`).join('')}</select></label>`;
}
export function shippingFilters(source,f,report=false){
  const keys=report?Object.keys(fields):common;
  const inputs=keys.map(k=>{
    const orderPool=report?source.lines:source.orders.filter(r=>r.outbound);
    const pool=['po','buyer','owner'].includes(k)?orderPool:['item','status'].includes(k)?source.lines:source.rows;
    const candidates=pool.filter(r=>match(r,f,keys.filter(other=>other!==k&&other in r)));
    const values=new Set(candidates.map(r=>r[k]).filter(v=>!missingLabel(v)));
    if(f[k]&&f[k]!=='__missing__'&&!missingLabel(f[k]))values.add(f[k]);
    const list=[...values].sort((a,b)=>a.localeCompare(b,'zh-CN'));
    if(k==='po')return select(k,fields[k],[['','全部'],...list.map(v=>[v,v])],f[k]);
    const missing=parcelFields.includes(k)&&(f[k]==='__missing__'||candidates.some(r=>missingLabel(r[k])));
    const empty=!list.length&&!missing&&parcelFields.includes(k);
    return select(k,fields[k],[['',empty?'暂无发货记录':'全部'],...(missing?[['__missing__','仅看资料缺失']]:[]),...list.map(v=>[v,v])],f[k]);
  });
  if(report)for(const [k,label] of [['from','发货起日'],['to','发货止日']])
    inputs.push(`<label>${label}<input type="date" data-shipping="${k}" value="${h(f[k]||'')}"></label>`);
  return filterPopover({
    id:report?'ship-report-filters':'order-ship-filters',
    label:report?'筛选发货':'更多筛选',
    active:shippingFilterCount(f,report),
    body:`<div class="ship-filters">${inputs.join('')}<button type="button" data-shipping-clear>清空发货筛选</button></div>`
  });
}

export function shippingFilterCount(f={},report=false){
  return activeFilterCount(f,report?[...Object.keys(fields),'from','to']:common);
}

const detail=['发货日期','PO','下单公司','订单号','订单行','我司负责人','发货公司','实际发货人','实际收货公司','收货人','原伙伴（仅参考）','物料','发货量','单位','批次','承运商','快递单号'];
const values=r=>[r.date,r.po,r.buyer,r.order,r.line,r.owner,r.sender,r.shipper,r.receiver,r.person,r.legacy,r.item,r.amount,r.unit,r.batch,r.carrier,r.tracking];
const headings=labels=>labels.map(x=>`<th>${h(x)}</th>`).join('');
const cells=arr=>arr.map(x=>`<td>${h(String(x))}</td>`).join('');
function shipmentTable(rows){
  return `<div class="table-scroll"><table><thead><tr><th>核对包裹</th>${headings(detail)}</tr></thead>
  <tbody>${rows.map(r=>`<tr><td>${r.batch.startsWith('流水 ')?'无包裹':`<button type="button" class="sm" data-inspect-kind="shipment" data-inspect-id="${h(r.batch)}">${h(r.batch)}</button>`}</td>${cells(values(r))}</tr>`).join('')}</tbody></table></div>`;
}
const summaryLabels=group=>[groupFields[group],'物料','累计发货','单位','批次','最近发货'];
const summaryValues=g=>[g.name,g.item,round(g.amount),g.unit,batchCount(g.rows),g.rows[0].date];
const lineLabels=['PO','下单公司','订单号','订单行','物料','状态','有效需求','累计发货','待发','单位'];
const lineValues=l=>[l.po,l.buyer,l.order,l.line,l.item,l.status,l.cancelled?0:l.qty,l.sent,l.cancelled?0:round(Math.max(0,l.qty-l.sent)),l.unit];
function table(labels,rows){
  return `<div class="table-scroll"><table><thead><tr>${headings(labels)}</tr></thead><tbody>${rows.map(row=>`<tr>${cells(row)}</tr>`).join('')}</tbody></table></div>`;
}
export function reportView(source,f,switcher){
  const {lines,rows,groups}=summarize(source,f),group=f.group||'receiver';
  const active=lines.filter(l=>!l.cancelled);
  const demand=active.reduce((n,l)=>n+l.qty,0);
  const delivered=active.reduce((n,l)=>n+Math.min(l.qty,l.sent),0);
  const progress=demand>0&&new Set(active.map(l=>l.unit)).size===1
    ?[['交付进度',Math.round(delivered/demand*1000)/10+'%']]:[];
  const metrics=[['有效需求',totals(active,l=>l.qty)],['订单行累计已发',totals(lines,l=>l.sent)],
    ['剩余待发',totals(active,l=>Math.max(0,l.qty-l.sent))],...progress,['筛选已发',totals(rows,r=>r.amount)],['筛选批次',batchCount(rows)]];
  return `<section class="panel ship-report">
  <div class="ship-actions">${switcher}
    ${select('group','汇总维度',Object.entries(groupFields),group)}
    <button data-ship-export="lines" ${lines.length?'':'disabled'}>导出订单进度</button>
    <button data-ship-export="groups" ${rows.length?'':'disabled'}>导出汇总</button>
    <button class="primary" data-ship-export="rows" ${rows.length?'':'disabled'}>导出明细</button>
  </div>
  ${shippingFilters(source,f,true)}
  <p class="muted">正式订单与研发寄送 · 含已完结订单。订单进度按 PO、下单公司、负责人、物料及订单行状态统计。收发双方和日期只影响筛选已发与批次。原伙伴仅供核对，未确认的实际收货公司列为未登记。</p>
  <div class="ship-metrics">${metrics.map(([label,v])=>`<div>${label}<strong>${h(String(v))}</strong></div>`).join('')}</div>
  <details><summary>订单行进度（${lines.length}）</summary>${table(lineLabels,lines.map(lineValues))}</details>
  <h3>按${groupFields[group]}汇总 · ${groups.length} 组</h3>
  ${groups.length?`<div class="table-scroll"><div class="ship-groups">
  <div class="ship-grid">${summaryLabels(group).map(v=>`<span>${v}</span>`).join('')}</div>
  ${groups.map(g=>`<details><summary class="ship-grid">${summaryValues(g).map(v=>`<span>${h(String(v))}</span>`).join('')}</summary>${shipmentTable(g.rows)}</details>`).join('')}
  </div></div>`:f.from&&f.to&&f.from>f.to?'发货起日不能晚于止日':'没有符合条件的发货流水'}
  <p class="muted">按关联订单行的实际出库流水统计，未扣退货。取消行保留历史发货，不计需求和待发。相同批次跨组只计一次，缺少批次号时按流水计次。</p></section>`;
}
export function exportReport(state,kind){
  const f=state.filters.shipping||{};
  const {lines,rows,groups}=summarize(shipmentData(state.data,state.scope),f);
  const [name,labels,records]=kind==='lines'?['订单进度',lineLabels,lines.map(lineValues)]:
    kind==='groups'?['发货汇总',summaryLabels(f.group||'receiver'),groups.map(summaryValues)]:['发货明细',detail,rows.map(values)];
  const link=document.createElement('a');
  const period=kind==='lines'?'订单累计进度（不按发货日期及收发人过滤）':
    '发货日期 '+(f.from||'不限')+' 至 '+(f.to||'不限');
  const selections=Object.keys(fields).filter(k=>f[k]&&(kind!=='lines'||!parcelFields.includes(k)))
    .map(k=>fields[k]+' '+(f[k]==='__missing__'?'未登记':f[k]));
  const title=[name,period,'项目 '+(!state.scope||state.scope==='ALL'?'全部':state.scope),...selections].join(' · ');
  link.href=URL.createObjectURL(stockWorkbook(labels.map(label=>({label,width:label==='物料'?38:22,date:['发货日期','最近发货'].includes(label)})),records,title,{sheetName:name}));
  link.download=name+'.xlsx';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
