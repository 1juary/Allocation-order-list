import {senderFields,bindSender,senderText} from './employees.js?v=drawer61';
import {defaultSenderForOrders} from '../senderInfo.js?v=sender52';
import {formalDraft,shipmentDraft,formalEditor,formalSheet,formalText,deliveryParties,deliveryHeaderHtml} from './formalDelivery.js?v=dnhead1';
import {grip} from '../rowMove.js';
import { icon } from '../icons.js';
import {cleanLotTag, escapeHtml as h,computeInventoryModel} from '../model.js?v=dnhead1';
import {businessDate,dispatchRows,dispatchTotals,groupDispatch,dispatchPO} from '../dispatch.js?v=po40';
import {createRequestId} from '../submitLock.js';

const copies = {white:'存根联',pink:'客户联',yellow:'回单联'};
const unique = values=>[...new Set(values.filter(Boolean))].join(' / ');
const fields = {title:'标题',company:'收货单位',recipientName:'联系人',recipientPhone:'联系电话',address:'地址',project:'项目',po:'合同 / PO',memo:'备注',dri:'制单人',checker:'仓管核对',sign:'跟进 / 签收'};
export function drafts(data, ids, manual=false, byPO=true) {
  const validated=dispatchRows(data,ids);
  const positions=new Map(ids.map((id,i)=>[id,i]));
  if(manual)validated.sort((a,b)=>positions.get(a.id)-positions.get(b.id));
  return groupDispatch(validated,byPO).map(rows=>{
    const first=rows[0];
    const mixed=groupDispatch(rows).length>1;
    const contact=data.Contact_Master.find(c=>c.Contact_ID===first.contact&&c.Partner_ID===first.partner);
    return {...defaultSenderForOrders(data,rows.map(r=>r.order)),rows,mergeByPO:mixed,noteNo:'草稿-'+createRequestId('DN'),date:businessDate(),title:'发货通知单',
      company:first.company,recipient:first.recipient,recipientName:contact?.Contact_Name||'',recipientPhone:contact?.Phone||'',address:first.address,project:unique(rows.map(r=>r.project)),
      po:unique(rows.map(r=>dispatchPO(r.po))),dri:unique(rows.map(r=>r.dri)),checker:'',sign:'',memo:'请按本次数量备货，实际发出以出库记录为准。'};
  });
}

export function reprintShipment(data,id) {
  const s=data.Shipment_Header.find(x=>x.Shipment_ID===id && x.Direction==='OUTBOUND');
  if(!s) throw Error('未找到出库包裹');
  const rows=data.Inventory_Ledger.filter(r=>r.Shipment_ID===id && r.Movement_Type==='201_DIRECT_OUT' &&
    Number(r.Qty_Delta)<0 && !String(r.Notes).includes('[已冲销]')).map(r=>{
    const it=data.Item_Master.find(i=>i.Item_ID===r.Item_ID);
    return {id:r.Ledger_ID,item:r.Item_ID,order:r.Ref_Order_ID||'',date:r.Txn_Date,name:it?.Item_Name||r.Item_ID,
      part:[r.Item_ID,it?.Drawing_Number].filter(Boolean).join(' · '),unit:it?.Unit||'pcs',spec:cleanLotTag(r.Lot_Spec_Tag),qty:-Number(r.Qty_Delta)};
  });
  if(!rows.length) throw Error('没有未冲销的实际出库明细');
  return {Sender_Company:s.Sender_Company,Sender_Name:s.Sender_Name,Sender_Phone:s.Sender_Phone,Sender_Address:s.Sender_Address,rows,noteNo:id,date:s.Ship_Date,title:'实际出库清单 · 补打',actual:true,company:s.Ship_To_Company||data.Partner_Master.find(p=>p.Partner_ID===s.Partner_ID)?.Partner_Name||s.Partner_ID,
    recipientName:s.Ship_To_Name||'',recipientPhone:s.Ship_To_Phone||'',address:s.Shipping_Address_Snapshot,recipient:[s.Ship_To_Name,s.Ship_To_Phone].filter(Boolean).join(' '),memo:'实际出库流水 · '+(s.Tracking_No||id)};
}

// 草稿号仅用于归档请求，正式单号和补打流水号照常显示。
function visibleNumber(d) {
  return String(d.noteNo || '').startsWith('草稿-') ? '' : d.noteNo;
}

export function noteText(d) {
  if(d.templateType==='formal')return formalText(d);
  const {left,right}=deliveryParties(d,{actual:Boolean(d.actual),number:visibleNumber(d)});
  const headerKeys=['title','company','recipientName','recipientPhone','address'];
  return [d.title+' · 仅供内部参考',...left.map(([label,value])=>label+'：'+value),...right.map(([label,value])=>label+'：'+value),
    ...Object.keys(fields).filter(k=>!headerKeys.includes(k)&&d[k]).map(k=>fields[k]+'：'+d[k]),...d.rows.map((r,i)=>[i+1,(d.title?.includes('实际出库')?'出库日期 ':'计划交期 ')+(r.date||'待定'),r.order,r.name,r.part,r.spec,'× '+r.qty+' '+r.unit].filter(Boolean).join(' ')),
    '合计：'+dispatchTotals(d.rows)].join('\n');
}

export function deliverySheet(d,paper='white') {
  if(d.templateType==='formal')return formalSheet(d,copies[paper]);
  const number=visibleNumber(d);
  return `<article class="dn-sheet" data-paper="${paper}">
  ${deliveryHeaderHtml(d,{title:d.title,copy:copies[paper],mark:'仅供内部参考',actual:Boolean(d.actual),number})}
  <div class="delivery-context"><span>项目：${h(d.project||'—')}</span><span>合同 / PO：${h(d.po||'—')}</span></div>
  <table class="dn-table"><colgroup><col style="width:7%"><col style="width:10%"><col style="width:15%"><col style="width:25%"><col style="width:27%"><col style="width:9%"><col style="width:7%"></colgroup><thead><tr><th colspan="7">${[d.company,number,copies[paper]].filter(Boolean).map(h).join(' · ')}</th></tr>
  <tr><th>序号</th><th>${d.title?.includes('实际出库')?'出库日期':'计划交期'}</th><th>来源单号</th><th>物料 / 料号·图号</th><th>规格</th><th>数量</th><th>单位</th></tr></thead><tbody>
  ${d.rows.map((r,i)=>`<tr><td>${i+1}</td><td>${h(r.date||'待定')}</td><td class="dn-source-order">${h(r.order)}</td><td>${h(r.name)}<br>${h(r.part)}</td><td>${h(r.spec)}</td><td><b>${h(r.qty)}</b></td><td>${h(r.unit)}</td></tr>`).join('')}</tbody></table>
  <footer><strong>合计 · ${h(dispatchTotals(d.rows))}</strong><p>${h(d.memo)}</p>
  <div class="dn-sign-row">${['dri','checker','sign'].map(k=>`<span>${fields[k]}：${h(d[k]||'________')}</span>`).join('')}</div></footer></article>`;
}

export function openDelivery(store,open,toast,ids,historyDoc=null,manual=false,formal=false) {
  const data=store.state.data;
  const actual=!!historyDoc&&formal;
  if(actual)historyDoc=shipmentDraft(historyDoc,data);
  if(historyDoc)formal=historyDoc.templateType==='formal';
  const build=byPO=>drafts(data,ids,manual,byPO).map(d=>formal?formalDraft(d,data):d);
  const docs=historyDoc?[historyDoc]:build(true);
  const inventory=computeInventoryModel(data).byItemMap;
  const minimum=formal?'3.3':'2.2';
  const live=store.state.mode==='live' && Number(store.state.schemaVersion)>=Number(minimum);
  open('DELIVERY',actual?'补打正式送货单 · 实发数量已锁定':historyDoc?'历史单据 · 只读':formal?'正式送货单 · 预览和归档不扣库存':'核对本次发货 · 不扣库存','<div id="dispatch-editor"></div>',(body,dlg)=>{
    const container=body.querySelector('#dispatch-editor');
    const original=docs.map(({company,recipient,address})=>({company,recipient,address}));
    let index=0,paper='white';
    function show(){
      const d=docs[index], locked=(historyDoc&&!actual)||d.archived;
      const destinations=d.mergeByPO&&!locked?groupDispatch(d.rows).map(g=>g.find(r=>r.id===d.destinationId)||g[0]):[];
      const sender=!locked&&(store.state.mode!=='live'||Number(store.state.schemaVersion)>=3.5)?senderFields(data,d,{
        title:actual?'实际包裹已登记的我方送货信息（仅用于本单展示）':'送货单上的我方送货信息（仅用于本单打印）',
        labels:actual?undefined:{Sender_Company:'送货单位',Sender_Name:'联系人',Sender_Phone:'联系电话',Sender_Address:'联系地址'}
      }):'';
      container.innerHTML=`
        ${actual?`<div class="callout">来源包裹 ${h(d.noteNo)} · ${h([...new Set(d.rows.map(r=>r.order))].join('、'))}。历史未登记的收件信息请核对原凭证后补填。</div>`:''}
        ${destinations.length?`<div class="callout warn"><strong>同一 PO · ${h(d.po)}，收件资料不同</strong>
        <label class="field">请确认全部 ${d.rows.length} 项的实际收货方
        <select data-destination><option value="">选择统一收货方后可打印</option>${destinations.map(r=>`<option value="${h(r.id)}" ${r.id===d.destinationId?'selected':''}>${h([r.company,r.recipient,r.address].join(' · '))}</option>`).join('')}</select></label>
        <button type="button" data-split>按收件资料拆单</button></div>`:''}
        ${docs.length>1?`<label class="field">按 PO 和收件资料拆为 ${docs.length} 张，请逐张核对
        <select data-lookup="group" id="dn-group">${docs.map((x,i)=>`<option value="${i}" ${i===index?'selected':''}>${i+1}. ${h(x.po||"无 PO")} · ${h(x.company)} · ${h(x.recipient||'待补收件人')} · ${x.rows.length} 项</option>`).join('')}</select></label>`:''}
        ${locked?'':formal?formalEditor(d,sender):`${sender}<details class="optional-group" data-lines><summary>出货明细 · 数量与顺序 <span data-line-total></span></summary><div class="dn-qty">${d.rows.map((r,i)=>`<label data-movable="">${grip("移动出货物料")}<span>${h(r.name)} · ${h(r.spec)} <small>${h(r.order)} · 待发 ${r.remaining} · 本地 ${inventory.get(r.item)?.localQty||0}</small></span><input type="number" min="1" step="1" max="${r.remaining}" required value="${r.qty}" data-qty="${i}">${h(r.unit)}</label>`).join('')}</div></details>
        <details class="optional-group" ${!d.recipient||!d.address?'open':''}><summary>收件信息、备注与签字</summary><div class="form-grid">${Object.keys(fields).map(k=>`<label class="field">${fields[k]}<input ${['checker','dri','sign'].includes(k)?'data-suggest="dri"':k==='project'?'data-suggest="project"':''} maxlength="180"  data-field="${k}" value="${h(d[k])}"></label>`).join('')}</div></details>`}
        <div class="dn-toolbar"><select aria-label="打印联次" id="dn-paper">${Object.entries({...copies,all:'打印全部三联'}).map(([k,v])=>`<option value="${k}" ${k===paper?'selected':''}>${v}</option>`).join('')}</select>
        <button data-copy>${icon('copy')} 复制本单</button><button class="primary" data-print>${icon('print')} 打印 / PDF</button>${formal?'<button type="button" data-excel>导出 Excel</button>':''}
        ${locked||actual?'':live?'<button data-archive>确认归档取号</button>':`<small>可直接打印，归档需连接 GAS ${minimum}</small>`}</div>
        <div hidden data-destination-warning role="status" style="background:#fff5dc;color:#814800;padding:8px">本单收货信息已修改，请核对实际收件人和地址。修改仅用于本单。</div><output aria-live="polite"></output><div class="dn-stage"></div>`;
      const q=s=>container.querySelector(s);
      bindSender(container,data);
      if(destinations.length){
        q('[data-destination]').onchange=e=>{
          const row=destinations.find(r=>r.id===e.target.value);
          d.destinationId=row?.id||'';
          if(row){
            const c=data.Contact_Master.find(c=>c.Contact_ID===row.contact);
            Object.assign(d,{company:row.company,address:row.address,recipient:row.recipient,
              recipientName:c?.Contact_Name||'',recipientPhone:c?.Phone||''});
          }
          show();
        };
        q('[data-split]').onclick=()=>{
          const selected=new Map(d.rows.map(r=>[r.id,r]));
          const parts=drafts(data,[...selected.keys()],true,false).map(part=>{
            const doc=formal?formalDraft(part,data):part;
            doc.rows=part.rows.map(r=>selected.get(r.id));
            for(const k of ['Sender_Name','Sender_Phone','Sender_Company','Sender_Address','deliveryDate','memo','title'])doc[k]=d[k];
            return doc;
          });
          docs.splice(index,1,...parts);
          original.splice(index,1,...parts.map(({company,recipient,address})=>({company,recipient,address})));
          show();
        };
      }
      const quantities=q('.dn-qty');
      if(quantities)quantities.addEventListener('rowsmoved',({detail:{from,to,rows}})=>{
        d.rows.splice(to,0,d.rows.splice(from,1)[0]);
        rows.forEach((el,i)=>el.querySelector('[data-qty]').dataset.qty=i);
        manual=true;
        update();
      });
      const group=q('#dn-group');
      if(group) group.onchange=()=>{index=Number(group.value);show();};
      function update(){
        q('[data-destination-warning]').hidden=locked||Object.entries(original[index]).every(([k,v])=>v===d[k]);
        const error=q('output');
        const bad=container.querySelector('input:invalid');
        const lines=q('[data-lines]');
        if(lines){
          const invalid=lines.querySelector('input:invalid');
          q('[data-line-total]').textContent=`（${d.rows.length} 行 · ${invalid?'请核对数量':dispatchTotals(d.rows)}）`;
          if(invalid)lines.open=true;
        }
        const pendingDestination=destinations.length&&!d.destinationId;
        const missing=!locked && (!d.title.trim()||!d.company.trim()||!(d.recipientName||'').trim()||!d.address.trim()||
          (formal&&(!d.deliveryDate||!d.recipientName.trim())));
        const sums=new Map();
        for(const row of d.rows) sums.set(row.item,(sums.get(row.item)||0)+row.qty);
        const shortage=!actual&&!locked && [...sums].some(([key,n])=>n>(inventory.get(key)?.localQty||0));
        error.textContent=pendingDestination?'请确认收件资料，或按收件资料拆单':bad?'请填写不超过待发量的正整数':missing?(formal?'请补全送货日期、收货单位、联系人和地址':'请补全标题、收货单位、收件人和地址'):shortage?'本单有物料超过本地可用库存，请确认备货。':'';
        for(const b of container.querySelectorAll('.dn-toolbar button')) b.disabled=!!bad||!!missing||!!pendingDestination;
        if(live&&Number(store.state.schemaVersion)<4&&(d.mergeByPO||(!formal&&senderText(d)))&&q('[data-archive]')){
          q('[data-archive]').disabled=true;
          q('[data-archive]').textContent='此单归档需 GAS 4.0';
        }
        const preview=pendingDestination?{...d,company:'请确认统一收货方',recipient:'',recipientName:'',recipientPhone:'',address:''}:d;
        q('.dn-stage').innerHTML=bad?'':(paper==='all'?Object.keys(copies):[paper]).map(k=>deliverySheet(preview,k)).join('');
      }
      container.oninput=e=>{
        const el=e.target;
        if(el.matches('[data-sender]'))el.querySelectorAll('[data-field]').forEach(f=>d[f.dataset.field]=f.value);
        if(!actual&&el.dataset.qty!=null)d.rows[Number(el.dataset.qty)].qty=Number(el.value);
        if(el.dataset.field)d[el.dataset.field]=el.value;
        if(formal&&el.dataset.printField){
          const i=el.closest('[data-movable]').querySelector('[data-qty]').dataset.qty;
          d.rows[i][el.dataset.printField]=el.value;
        }
        if(['recipientName','recipientPhone'].includes(el.dataset.field))d.recipient=[d.recipientName,d.recipientPhone].filter(Boolean).join(' ');
        update();
      };
      q('#dn-paper').onchange=e=>{paper=e.target.value;update()};
      q('[data-copy]').onclick=async()=>{
        try{await navigator.clipboard.writeText(noteText(d));toast('已复制当前单据','success')}
        catch{toast('剪贴板不可用，请手动复制','info')}
      };
      if(formal)q('[data-excel]').onclick=async()=>{
        try{
          const snapshot=structuredClone(d);
          const names=paper==='all'?Object.values(copies):[copies[paper]];
          const {deliveryWorkbook}=await import('../deliveryWorkbook.js?v=dnhead1');
          const link=document.createElement('a');
          link.download=`送货单-${snapshot.company}-${snapshot.deliveryDate}-${names.length===1?names[0]:'全部三联'}.xlsx`.replace(/[\\/:*?"<>|]/g,'_');
          link.href=URL.createObjectURL(deliveryWorkbook(snapshot,names));
          link.click();
          setTimeout(()=>URL.revokeObjectURL(link.href),30000);
        }catch(e){toast('Excel 导出失败：'+e.message,'error')}
      };
      q('[data-print]').onclick=()=>printSheet(q('.dn-stage'));
      const archive=q('[data-archive]');
      if(archive) archive.onclick=async()=>{
        if(!confirm('确认归档当前单据并分配正式编号？归档不扣库存，不占用待发数量。'))return;
        container.inert=true;
        try{
          // Older deployments validate in planned-date order. Keep that wire format.
          const printOrder=manual?d.rows.map(r=>r.id):undefined;
          const doc=manual?{...d,rows:[...d.rows].sort((a,b)=>String(a.date||'9999').localeCompare(String(b.date||'9999'))||a.id.localeCompare(b.id))}:d;
          const result=await store.mutate('archiveNote',{doc,printOrder},'出货单归档',{requestId:d.noteNo,optimistic:false});
          docs[index]=JSON.parse(result.result.note.Document_JSON);
          if(printOrder && docs[index].rows.some((r,i)=>r.id!==printOrder[i]))
            toast('已归档，当前 GAS 按交期保存，请更新 GAS 以保留手动顺序','info');
          else toast('已归档 '+docs[index].noteNo,'success');
          const saved=new Set(d.rows.map(r=>r.id));
          store.state.filters.dnSelectedLines=(store.state.filters.dnSelectedLines||[]).filter(id=>!saved.has(id));
          store.notify();show();
        }catch(e){toast(e.message,'error')}
        finally{container.inert=false}
      };
      update();
    }
    show();
  });
}

export function printSheet(stage){
  const print=document.createElement('div');
  print.id='dispatch-print';
  print.innerHTML=stage.innerHTML;
  document.body.append(print);
  // Chromium puts document.title in the browser print header, but an empty
  // title falls back to the current URL. Use a non-breaking-space placeholder
  // while the dialog/preview is open, then restore the application tab title.
  const title=document.title;
  const restore=()=>{
    document.title=title;
    window.removeEventListener('afterprint',restore);
  };
  document.title='\u00a0';
  window.addEventListener('afterprint',restore);
  try{window.print()}finally{print.remove();restore()}
}
