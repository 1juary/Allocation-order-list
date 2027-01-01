import {helpDot} from './helpDot.js?v=drawer61';
import {senderText} from './employees.js?v=drawer61';
import {escapeHtml as h,ITEM_TYPE_META} from '../model.js?v=dnhead1';
import {dispatchTotals,dispatchPO} from '../dispatch.js?v=po40';
import {grip} from '../rowMove.js';
import {senderKeys,defaultSenderForOrders} from '../senderInfo.js?v=sender52';

export function formalDraft(d,data){
  const types=new Map(data.Item_Master.map(it=>[it.Item_ID,ITEM_TYPE_META[it.Item_Type]?.label||it.Item_Type||""]));
  const contact=data.Contact_Master.find(c=>c.Contact_ID===d.rows[0].contact);
  const defaults=senderKeys.some(k=>String(d[k]||'').trim())?{}:defaultSenderForOrders(data,d.rows.map(r=>r.order));
  return {...d,...defaults,templateType:'formal',templateVersion:1,title:'送货单',deliveryDate:d.date,
    recipientName:contact?.Contact_Name||'',recipientPhone:contact?.Phone||'',dri:'',memo:'',
    rows:d.rows.map(r=>({...r,printType:types.get(r.item)||'',printSpec:String(r.spec??'').trim(),printRemark:''}))};
}

const labels={company:'收货单位',recipientName:'联系人',recipientPhone:'联系电话',deliveryDate:'送货日期',address:'送货地址',memo:'整单备注'};
export const columns=['NO','客户订单号','产品物料名称','类型','规格型号','单位','数量','备注'];
export const cells=(r,i)=>[i+1,dispatchPO(r.po)||'/',[r.name,r.part].filter(Boolean).join('\n'),r.printType||'/',r.printSpec||'/',r.unit,r.qty,r.printRemark||''];

export function shipmentDraft(doc,data){
  const shipment=data.Shipment_Header.find(s=>s.Shipment_ID===doc.noteNo);
  const orders=new Map(data.Order_Master.map(o=>[o.Order_ID,o]));
  const contact=data.Contact_Master.find(c=>c.Contact_ID===shipment?.Contact_ID&&c.Partner_ID===shipment?.Partner_ID);
  const rows=doc.rows.map(r=>{
    const order=orders.get(r.order);
    if(!order||!['SO_FORMAL','RD_SAMPLE'].includes(order.Order_Category)||order.Partner_ID!==shipment?.Partner_ID)
      throw Error('正式补打要求整包均为同一收货单位的订单出库，请核对关联订单');
    return {...r,po:order.External_Order_No||'',contact:contact?.Contact_ID,remaining:r.qty};
  });
  const draft=formalDraft({...doc,rows,actual:true},data);
  // Only historical snapshots are evidence of the recipient; the address book can change.
  draft.recipientName=shipment.Ship_To_Name||'';
  draft.recipientPhone=shipment.Ship_To_Phone||'';
  draft.recipient=[draft.recipientName,draft.recipientPhone].filter(Boolean).join(' ');
  return draft;
}

export function formalEditor(d,sender=''){
  return `<div class="formal-fields">${Object.entries(labels).map(([k,label])=>`<label class="field"><span>${label} ${k==='deliveryDate'?helpDot('本单修改仅用于打印或打印归档，不改变实际包裹快照。实际收发资料请在“发货出库”时填写，或在包裹详情中按包裹补录。'):''}</span>
    <input type="${k==='deliveryDate'?'date':'text'}" data-field="${k}" maxlength="180" value="${h(d[k])}"></label>`).join('')}</div>
  ${sender}
  <details class="optional-group" data-lines><summary>送货明细 · 数量、规格与备注 <span data-line-total></span> ${helpDot('仅修改本单。类型、规格留空打印为 /，规格默认取订单规格或实发批次，对外发送前请核对。单据编号和签字栏留空。')}</summary>
  <div class="dn-qty formal-lines">${d.rows.map((r,i)=>`<div data-movable="">
    ${grip('移动送货物料')}<span>${h(r.name)}<small>${h(r.part)} · PO ${h(r.po||'/')} · ${d.actual?'实发':'待发'} ${r.remaining} ${h(r.unit)}</small></span>
    <label>本次数量<input type="number" min="1" max="${r.remaining}" required ${d.actual?'readonly':''} data-qty="${i}" value="${r.qty}"></label>
    ${[['printType','类型'],['printSpec','规格型号'],['printRemark','备注']].map(([k,label])=>`<label>${label}<input data-print-field="${k}" maxlength="120" value="${h(r[k])}"></label>`).join('')}
    </div>`).join('')}</div></details>`;
}

// Both the formal delivery note and the internal shipping notice print the
// same receiving/shipping block. Keep the data here so the two templates
// cannot drift back into different field orders or labels.
export function deliveryParties(d,{actual=Boolean(d.actual),number=''}={}){
  const split=Boolean(d.recipientName||d.recipientPhone);
  const recipientName=split?d.recipientName||'':d.recipient||'';
  const recipientPhone=split?d.recipientPhone||'':'';
  return {
    left:[['日期',String(d.deliveryDate||d.date||'').replaceAll('-','.')],['客户名称',d.company||''],['联系人',recipientName],['联系电话',recipientPhone],['送货地址',d.address||'']],
    right:[[actual?'来源包裹':'单据编号',actual?d.noteNo||'':number||''],['送货单位',d.Sender_Company||''],['联系人',d.Sender_Name||''],['联系电话',d.Sender_Phone||''],['联系地址',d.Sender_Address||'']]
  };
}

export function formalHeader(d){
  const {left,right}=deliveryParties(d);
  return {left,right:right.map(([label,value])=>label+'：'+value)};
}

export function deliveryHeaderHtml(d,{title=d.title||'送货单',copy='',mark='',actual=Boolean(d.actual),number=''}={}){
  const {left,right}=deliveryParties(d,{actual,number});
  return `<header class="delivery-sheet-head"><span>${mark?`<b>${h(mark)}</b>`:''}</span><h2>${h(title)}</h2><span>${h(copy)}</span></header>
    <section class="delivery-party-grid">${left.map(([label,value],i)=>`<div><span>${h(label)}：${h(value)}</span><span>${h(right[i][0])}：${h(right[i][1])}</span></div>`).join('')}</section>`;
}

export function formalSheet(d,copy){
  return `<article class="dn-sheet formal-sheet">
    ${deliveryHeaderHtml(d,{title:'送货单',copy})}
    <table class="dn-table"><colgroup>${[5,18,24,9,15,6,7,16].map(w=>`<col style="width:${w}%">`).join('')}</colgroup>
    <thead><tr>${columns.map(c=>`<th>${c}</th>`).join('')}</tr></thead>
    <tbody>${d.rows.map((r,i)=>`<tr>${cells(r,i).map(v=>`<td>${h(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>
    <footer><strong>合计：${h(dispatchTotals(d.rows))}</strong><p>备注：${h(d.memo)}</p>
    <div class="dn-sign-row"><span>制单人：____________</span><span>发货人：____________</span><span>收货人：____________</span><span>签收日期：____年____月____日</span></div></footer></article>`;
}

export function formalText(d){
  return ['送货单',...(d.actual?['来源包裹：'+d.noteNo]:[]),...Object.keys(labels).filter(k=>k!=='memo').map(k=>labels[k]+'：'+d[k]),
    ...(senderText(d)?[senderText(d)]:[]),columns.join(' | '),...d.rows.map((r,i)=>cells(r,i).join(' | ').replaceAll('\n',' ')),
    '合计：'+dispatchTotals(d.rows),'备注：'+d.memo].join('\n');
}
