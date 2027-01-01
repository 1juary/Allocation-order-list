import {grip} from '../rowMove.js';
import { icon } from '../icons.js';
import {escapeHtml as h} from '../model.js?v=order32a';
import {businessDate,dispatchTotals} from '../dispatch.js';
import {printSheet} from './deliveryNoteModal.js?v=order32a';

export const purchases=['PO_SUPPLIER','PO_ADHOC','SUBCONTRACT'];
export function pending(o,l){
  const received=Number(l.Fulfilled_Qty||0);
  return purchases.includes(o?.Order_Category) && !!o.Partner_ID &&
    ![o.Status,l.Line_Status].some(s=>['Cancelled','Done'].includes(s)) &&
    Number.isFinite(+l.Requested_Qty) && received>=0 && l.Requested_Qty>received;
}

// Reminder selection is a document choice, not an execution guard: completed,
// cancelled and still-open purchase lines can all be placed on the same sheet.
export function remindable(o,l){
  const requested=Number(l?.Requested_Qty),received=Number(l?.Fulfilled_Qty||0);
  return purchases.includes(o?.Order_Category) && !!o.Partner_ID &&
    Number.isFinite(requested) && requested>=0 && Number.isFinite(received) && received>=0;
}

export function reminders(data,ids,today=businessDate(),keepOrder=false){
  const index=(rows,key)=>new Map(rows.map(r=>[r[key],r]));
  const orders=index(data.Order_Master,'Order_ID'), lines=index(data.Order_Line,'Order_Line_ID');
  const items=index(data.Item_Master,'Item_ID'), partners=index(data.Partner_Master,'Partner_ID');
  const contacts=index(data.Contact_Master||[],'Contact_ID'), groups=new Map();
  for(const id of new Set(ids)){
    const l=lines.get(id), o=orders.get(l?.Order_ID);
    const item=items.get(l?.Item_ID), company=partners.get(o?.Partner_ID)?.Partner_Name;
    if(!l||!o||!remindable(o,l)) throw Error('明细不存在或不属于采购、零采、委外订单，请核对 '+id);
    const c=contacts.get(o.Contact_ID);
    const date=String(l.Planned_Date||'').trim();
    const days=/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
      new Date(date).toISOString().startsWith(date)?(Date.parse(date)-Date.parse(today))/86400000:Infinity;
    const effectiveRequested=Number(l.Requested_Qty),received=Number(l.Fulfilled_Qty||0);
    const outstanding=Math.max(0,effectiveRequested-received);
    const notes=String(l.Notes||'');
    const hasCancellation=notes.includes('【取消交付】');
    const hasFieldOrig=l.Original_Requested_Qty!==''&&l.Original_Requested_Qty!=null;
    const fieldOrig=hasFieldOrig?Number(l.Original_Requested_Qty):NaN;
    // Cross-check structured Original_Requested_Qty against the first 【取消交付】 log entry.
    // Both must exist and match before trusting the pre-cancel demand on the printed sheet.
    const cancelLog=notes.match(/【取消交付】[^\r\n]*?需求\s+(\d+(?:\.\d+)?)\s*→/);
    const logOrig=cancelLog?Number(cancelLog[1]):NaN;
    if(hasCancellation||hasFieldOrig){
      if(!hasFieldOrig||!Number.isFinite(fieldOrig)||!Number.isFinite(logOrig)||fieldOrig!==logOrig){
        throw Error(`明细 ${id} 的取消前原始需求校验不一致（字段 ${hasFieldOrig?l.Original_Requested_Qty:'空'} ≠ 日志 ${cancelLog?cancelLog[1]:'无'}），请先核对数据库 Order_Line`);
      }
    }
    const requested=hasFieldOrig?fieldOrig:effectiveRequested;
    const hardCancelled=[o.Status,l.Line_Status].includes('Cancelled');
    // Any cancellation record strikes the original demand. A partial
    // cancellation prints the cancelled outstanding quantity struck through
    // with「取消」; a full cancel with no receipts prints only「取消」in 待收
    // and adds the same word beside the struck original demand.
    const cancelled=hardCancelled||hasCancellation;
    const pendingCancelled=cancelled;
    const strikeOriginalDemand=cancelled&&received===0;
    const fullCancelWithoutReceipt=hardCancelled&&received===0;
    const cancelledPending=hardCancelled
      ?Math.max(0,requested-received)
      :Math.max(0,requested-received-outstanding);
    const qty=hardCancelled?0:outstanding;
    if(!groups.has(o.Partner_ID)) groups.set(o.Partner_ID,[]);
    groups.get(o.Partner_ID).push({company:company||o.Partner_ID,contact:c?.Partner_ID===o.Partner_ID?c.Contact_Name:'',
      project:o.Project_ID||'',purpose:String(o.Purpose_Background||'').trim(),orderId:o.Order_ID,
      po:/^(?:TBD|待定|—|-)?$/i.test(String(o.External_Order_No||'').trim())?o.Order_ID:String(o.External_Order_No).trim(),name:item?.Item_Name||l.Item_ID,part:[l.Item_ID,item?.Drawing_Number].filter(Boolean).join(' · '),spec:l.Spec_Variant||'',
      requested,received,qty,unit:item?.Unit||'pcs',cancelled,pendingCancelled,strikeOriginalDemand,fullCancelWithoutReceipt,cancelledPending,
      date:days===Infinity?'待确认':date,days,
      status:qty===0||days===Infinity?'':days<0?'逾期 '+(-days)+' 天':days===0?'今日到期':'剩 '+days+' 天',
      color:qty===0?'#4f4f4f':days===Infinity?'#486986':days<=0?'#ad3427':days<=2?'#b34c09':days<=5?'#886600':'#626262'});
  }
  if(keepOrder) return [...groups.values()];
  const rank=r=>r.pendingCancelled?2:r.qty>0?0:1;
  return [...groups.values()].map(rows=>rows.sort((a,b)=>rank(a)-rank(b)||a.days-b.days));
}

export function message(rows,tone){
  const first=rows[0], person=rows.every(r=>r.contact===first.contact)?first.contact:'';
  const active=rows.filter(r=>!r.pendingCancelled&&r.qty>0);
  if(!active.length) return [first.company+' '+(person||'团队')+'，您好！',
    ...rows.map(r=>[r.po,r.name,r.part,r.spec].filter(Boolean).join(' ')),
    '仅以上所列明细均已完成交付或取消，无需继续交货。其他明细仍按原约定办理，谢谢！'].join('\n');
  const intro=['烦请确认以下物料的交期。','以下物料请优先安排，烦请今天回复发货计划。',
    active[0].days<0?'以下清单中有物料已过计划交期，请说明原因并回复补交安排。':'烦请今天逐项确认以下物料能否按期交付。'];
  return [first.company+' '+(person||'团队')+'，您好！',intro[tone],
    ...active.map((r,i)=>[i+1+'.',r.po,r.name,r.part,r.spec,'待收 '+r.qty+' '+r.unit,'交期 '+r.date,r.status].filter(Boolean).join(' ')),
    '请逐项回复预计到货日期，分批交付请注明每批数量。如已发出，请提供物流单号。谢谢！'].join('\n');
}

export function sheet(rows,today,manual=false){
  // In list order, only merge adjacent rows with the same purpose. Empty purposes are scoped to one order.
  const groups=new Map();
  let prior,section=0;
  for(const row of rows){
    const purpose=row.purpose?'purpose:'+row.purpose:'order:'+row.orderId;
    if(prior!==purpose)section++;
    prior=purpose;
    const key=manual?section:purpose;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(row);
  }
  const grouped=[...groups.values()].flatMap(group=>group.map((row,i)=>({
    ...row,span:i===0?group.length:0
  })));
  const pendingTotals=dispatchTotals(rows.filter(r=>!r.pendingCancelled&&r.qty>0));
  const cancelWord='<span class="reminder-cancel-word">取消</span>';
  const demandCell=r=>{
    if(!r.strikeOriginalDemand) return h(r.requested);
    return `<span class="reminder-cancel-mark"><s>${h(r.requested)}</s>${r.fullCancelWithoutReceipt?cancelWord:''}</span>`;
  };
  const pendingCell=r=>{
    if(!r.pendingCancelled) return `<strong>${h(r.qty)}</strong>`;
    if(r.fullCancelWithoutReceipt) return cancelWord;
    return `<span class="reminder-cancel-mark"><s>${h(r.cancelledPending)}</s>${cancelWord}</span>`;
  };
  return `<section class="dn-sheet reminder-sheet"><div class="dispatch-head"><strong>交期确认</strong>
    <div><h2>物料交期确认单</h2>Material Delivery Schedule Confirmation</div><span>${today}</span></div>
    <div class="dispatch-meta"><div>供应商　${h(rows[0].company)}</div><div>共 ${rows.length} 项　待收 ${h(pendingTotals||'0')}</div></div>
    <table class="dn-table reminder-table"><colgroup><col style="width:19%"><col style="width:16%"><col style="width:26%"><col style="width:9%"><col style="width:9%"><col style="width:9%"><col style="width:12%"></colgroup>
    <thead><tr><th>背景用途</th><th>外部单号<br>/ 订单号</th><th>物料 / 料号·图号 / 规格</th>
    <th>需求</th><th>已收</th><th>待收</th><th>计划交期</th></tr></thead>
    <tbody>${grouped.map(r=>`<tr>${r.span?`<td rowspan="${r.span}" style="vertical-align:middle;white-space:pre-line">${h(r.purpose||'—')}</td>`:''}<td class="reminder-po">${h(r.po)}</td><td>${[r.name,r.part,r.spec].filter(Boolean).map(x=>h(x)).join('<br>')}</td>
    <td class="reminder-demand${r.strikeOriginalDemand?' is-cancelled':''}">${demandCell(r)}</td><td class="reminder-received">${h(r.received)}</td><td class="reminder-pending${r.pendingCancelled?' is-cancelled':''}">${pendingCell(r)}</td>
    <td class="reminder-date" style="color:${r.color}">${r.date}${r.status?`<br>${r.status}`:''}</td></tr>`).join('')}</tbody></table>
    <footer>需求列为取消前的原始数量。已交付部分并取消剩余需求时，待收列表示已取消的数量。全部取消且未收货时，待收直接显示「取消」。待收数量为0 表示已交齐。<p>供应商确认 __________________　　 日期 ______________</p></footer></section>`;
}

export function openReminder(store,open,toast,ids,keepOrder=false){
  const today=businessDate(), groups=reminders(store.state.data,ids,today,keepOrder), drafts=new Map();
  open('SUPPLIER','物料交期确认单 · 仅预览，不发送',`<div id="dispatch-editor">
    <div class="dn-toolbar"><select data-lookup="group" aria-label="供应商" data-company>${groups.map((rows,i)=>`<option value="${i}">${i+1}/${groups.length}　${h(rows[0].company)} · ${rows.length} 项</option>`).join('')}</select>
    <select aria-label="提醒语气" data-tone><option>日常确认</option><option>加急催交</option><option>逾期跟进</option></select>
    <button type="button" data-copy>${icon('copy')} 复制消息</button><button type="button" class="primary" data-print>${icon('print')} 打印本单 / PDF</button></div>
    <label class="field">微信 / 飞书消息 · 可编辑，关闭后不保留<textarea rows="6"></textarea></label>
    <div class="callout" data-reminder-scope></div><div class="reminder-mobile"></div>
    <details class="optional-group"><summary>调整打印顺序</summary><div class="paper-sort"></div></details><div class="dn-stage"></div></div>`,body=>{
    const q=s=>body.querySelector(s), company=q('[data-company]'),tone=q('[data-tone]'),box=q('textarea');
    const key=()=>company.value+':'+tone.selectedIndex;
    const adjusted=new Set();
    function show(){
      const rows=groups[company.value];
      const projects=[...new Set(rows.map(r=>r.project||'未登记'))];
      q('[data-reminder-scope]').textContent='订单项目：'+projects.join('、')+' · 纸面 '+rows.length+' 项。消息优先列待收项，无待收时仅确认所选明细。';
      q('.reminder-mobile').innerHTML=rows.map(r=>`<p><b>${h(r.name)}</b> · 待收 ${h(r.qty)} ${h(r.unit)}<br>${h(r.po)} · ${h(r.date)}</p>`).join('');
      const sort=q('.paper-sort');
      sort.innerHTML=rows.map(r=>`<div data-movable="">${grip("移动打印明细")}${h([r.name,r.spec,r.po||r.orderId].filter(Boolean).join(' · '))}</div>`).join('');
      sort.onmoveRows=({detail:{from,to}})=>{
        rows.splice(to,0,rows.splice(from,1)[0]);
        adjusted.add(company.value);
        show();
      };
      box.value=drafts.get(key())??message(rows,tone.selectedIndex);
      q('.dn-stage').innerHTML=sheet(rows,today,keepOrder || adjusted.has(company.value));
    }
    q('.paper-sort').addEventListener('rowsmoved',e=>e.currentTarget.onmoveRows(e));
    box.oninput=()=>drafts.set(key(),box.value);
    let previousTone=0;
    tone.onchange=()=>{
      const previous=company.value+':'+previousTone;
      if(drafts.has(previous)&&!confirm('切换语气将显示另一份文案，当前修改仅在本次预览内保留。切回原语气可找回，继续吗？')){
        tone.selectedIndex=previousTone;return;
      }
      previousTone=tone.selectedIndex;show();
    };
    company.onchange=show;
    q('[data-copy]').onclick=async()=>{
      try{await navigator.clipboard.writeText(box.value);toast('消息已复制','success')}
      catch{box.select();toast('请按 Ctrl+C 复制选中内容','info')}
    };
    q('[data-print]').onclick=()=>printSheet(q('.dn-stage'));
    show();
  });
}
