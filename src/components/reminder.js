import { icon } from '../icons.js';
import {escapeHtml as h} from '../model.js';
import {businessDate,dispatchTotals} from '../dispatch.js';
import {printSheet} from './deliveryNoteModal.js';

export const purchases=['PO_SUPPLIER','PO_ADHOC','SUBCONTRACT'];
export function pending(o,l){
  const received=Number(l.Fulfilled_Qty||0);
  return purchases.includes(o?.Order_Category) && !!o.Partner_ID &&
    ![o.Status,l.Line_Status].some(s=>['Cancelled','Done'].includes(s)) &&
    Number.isFinite(+l.Requested_Qty) && received>=0 && l.Requested_Qty>received;
}

export function reminders(data,ids,today=businessDate()){
  const index=(rows,key)=>new Map(rows.map(r=>[r[key],r]));
  const orders=index(data.Order_Master,'Order_ID'), lines=index(data.Order_Line,'Order_Line_ID');
  const items=index(data.Item_Master,'Item_ID'), partners=index(data.Partner_Master,'Partner_ID');
  const contacts=index(data.Contact_Master||[],'Contact_ID'), groups=new Map();
  for(const id of new Set(ids)){
    const l=lines.get(id), o=orders.get(l?.Order_ID);
    const item=items.get(l?.Item_ID), company=partners.get(o?.Partner_ID)?.Partner_Name;
    if(!company||!item?.Item_Name||!l||!pending(o,l)) throw Error('明细已关闭或资料不全，请核对 '+id);
    const c=contacts.get(o.Contact_ID);
    const date=String(l.Planned_Date||'').trim();
    const days=/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
      new Date(date).toISOString().startsWith(date)?(Date.parse(date)-Date.parse(today))/86400000:Infinity;
    const received=Number(l.Fulfilled_Qty||0);
    if(!groups.has(o.Partner_ID)) groups.set(o.Partner_ID,[]);
    groups.get(o.Partner_ID).push({company,contact:c?.Partner_ID===o.Partner_ID?c.Contact_Name:'',
      purpose:String(o.Purpose_Background||'').trim(),orderId:o.Order_ID,
      po:/^(?:TBD|待定|—|-)?$/i.test(String(o.External_Order_No||'').trim())?o.Order_ID:String(o.External_Order_No).trim(),name:item.Item_Name,part:[l.Item_ID,item.Drawing_Number].filter(Boolean).join(' · '),spec:l.Spec_Variant||'',
      requested:+l.Requested_Qty,received,qty:+l.Requested_Qty-received,unit:item.Unit||'pcs',
      date:days===Infinity?'待确认':date,days,
      status:days===Infinity?'':days<0?'逾期 '+(-days)+' 天':days===0?'今日到期':'剩 '+days+' 天',
      color:days===Infinity?'#486986':days<=0?'#ad3427':days<=2?'#b34c09':days<=5?'#886600':'#626262'});
  }
  return [...groups.values()].map(rows=>rows.sort((a,b)=>a.days-b.days));
}

export function message(rows,tone){
  const first=rows[0], person=rows.every(r=>r.contact===first.contact)?first.contact:'';
  const intro=['烦请确认以下物料的交期。','以下物料请优先安排，烦请今天回复发货计划。',
    first.days<0?'以下清单中有物料已过计划交期，请说明原因并回复补交安排。':'烦请今天逐项确认以下物料能否按期交付。'];
  return [first.company+' '+(person||'团队')+'，您好！',intro[tone],
    ...rows.map((r,i)=>[i+1+'.',r.po,r.name,r.part,r.spec,'待收 '+r.qty+' '+r.unit,'交期 '+r.date,r.status].filter(Boolean).join(' ')),
    '请逐项回复预计到货日期，分批交付请注明每批数量。如已发出，请提供物流单号。谢谢！'].join('\n');
}

export function sheet(rows,today){
  // Keep the earliest due group first. Empty purposes are scoped to one order.
  const groups=new Map();
  for(const row of rows){
    const key=row.purpose?'purpose:'+row.purpose:'order:'+row.orderId;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(row);
  }
  const grouped=[...groups.values()].flatMap(group=>group.map((row,i)=>({
    ...row,span:i===0?group.length:0
  })));
  return `<section class="dn-sheet"><div class="dispatch-head"><strong>交期确认</strong>
    <div><h2>物料交期确认单</h2>Material Delivery Schedule Confirmation</div><span>${today}</span></div>
    <div class="dispatch-meta"><div>供应商　${h(rows[0].company)}</div><div>${rows.length} 项　待收 ${h(dispatchTotals(rows))}</div></div>
    <table class="dn-table" style="width:100%"><thead><tr><th style="width:17%">背景用途</th><th style="width:13%">外部单号<br>/ 订单号</th><th style="width:22%">物料 / 料号·图号 / 规格</th>
    <th>有效需求</th><th>已收</th><th>待收</th><th>单位</th><th style="width:13%">计划交期</th><th style="width:11%">预计到货<br>供应商填写</th></tr></thead>
    <tbody>${grouped.map(r=>`<tr>${r.span?`<td rowspan="${r.span}" style="vertical-align:middle;white-space:pre-line">${h(r.purpose||'—')}</td>`:''}<td>${h(r.po)}</td><td>${[r.name,r.part,r.spec].filter(Boolean).map(x=>h(x)).join('<br>')}</td>
    <td>${r.requested}</td><td>${r.received}</td><td><strong>${r.qty}</strong></td><td>${h(r.unit)}</td>
    <td style="color:${r.color}">${r.date}<br>${r.status}</td><td></td></tr>`).join('')}</tbody></table>
    <footer>有效需求已扣除取消数量，待收数量以我方收货记录为准。如已发货，请附物流单号。分批交付请注明数量和日期。<p>供应商确认 __________________　　 日期 ______________</p></footer></section>`;
}

export function openReminder(store,open,toast,ids){
  const today=businessDate(), groups=reminders(store.state.data,ids,today), drafts=new Map();
  open('SUPPLIER','物料交期确认单 · 仅预览，不发送',`<div id="dispatch-editor">
    <div class="dn-toolbar"><select data-lookup="group" aria-label="供应商" data-company>${groups.map((rows,i)=>`<option value="${i}">${i+1}/${groups.length}　${h(rows[0].company)} · ${rows.length} 项</option>`).join('')}</select>
    <select aria-label="提醒语气" data-tone><option>日常确认</option><option>加急催交</option><option>逾期跟进</option></select>
    <button type="button" data-copy>${icon('copy')} 复制消息</button><button type="button" class="primary" data-print>${icon('print')} 打印本单 / PDF</button></div>
    <label class="field">微信 / 飞书消息 · 可编辑，关闭后不保留<textarea rows="6"></textarea></label>
    <div class="dn-stage"></div></div>`,body=>{
    const q=s=>body.querySelector(s), company=q('[data-company]'),tone=q('[data-tone]'),box=q('textarea');
    const key=()=>company.value+':'+tone.selectedIndex;
    function show(){
      const rows=groups[company.value];
      box.value=drafts.get(key())??message(rows,tone.selectedIndex);
      q('.dn-stage').innerHTML=sheet(rows,today);
    }
    box.oninput=()=>drafts.set(key(),box.value);
    company.onchange=tone.onchange=show;
    q('[data-copy]').onclick=async()=>{
      try{await navigator.clipboard.writeText(box.value);toast('消息已复制','success')}
      catch{box.select();toast('请按 Ctrl+C 复制选中内容','info')}
    };
    q('[data-print]').onclick=()=>printSheet(q('.dn-stage'));
    show();
  });
}
