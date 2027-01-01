import {senderFields,bindSender,senderText} from './employees.js?v=drawer61';
import {defaultSenderForOrders} from '../senderInfo.js?v=sender52';
import {formalDraft,shipmentDraft,formalEditor,formalSheet,formalText} from './formalDelivery.js?v=dnhead1';
import {grip} from '../rowMove.js';
import { icon } from '../icons.js';
import {cleanLotTag, escapeHtml as h,computeInventoryModel} from '../model.js?v=prep1';
import {businessDate,dispatchRows,dispatchTotals,groupDispatch,dispatchPO} from '../dispatch.js?v=po40';
import {createRequestId} from '../submitLock.js';

const copies = {white:'存根联',pink:'客户联',yellow:'回单联'};
const unique = values=>[...new Set(values.filter(Boolean))].join(' / ');
const fields = {title:'单据标题',company:'客户名称',recipientName:'联系人',recipientPhone:'联系电话',address:'送货地址',project:'项目',po:'合同 / PO',memo:'准备说明',dri:'需求负责人',checker:'仓管核对',sign:'出货交接 / 跟进'};
export function drafts(data, ids, manual=false, byPO=true) {
  const validated=dispatchRows(data,ids);
  const positions=new Map(ids.map((id,i)=>[id,i]));
  if(manual)validated.sort((a,b)=>positions.get(a.id)-positions.get(b.id));
  return groupDispatch(validated,byPO).map(rows=>{
    const first=rows[0];
    const mixed=groupDispatch(rows).length>1;
    const contact=data.Contact_Master.find(c=>c.Contact_ID===first.contact&&c.Partner_ID===first.partner);
    const draft={...defaultSenderForOrders(data,rows.map(r=>r.order)),rows,mergeByPO:mixed,noteNo:'草稿-'+createRequestId('DN'),date:businessDate(),title:'出货准备单',
      company:first.company,recipient:first.recipient,recipientName:contact?.Contact_Name||'',recipientPhone:contact?.Phone||'',address:first.address,project:unique(rows.map(r=>r.project)),
      po:unique(rows.map(r=>dispatchPO(r.po))),dri:unique(rows.map(r=>r.dri)),checker:'',sign:'',memo:''};
    return preparationContext(draft,data);
  });
}

// Purpose and stage come from the selected source orders. They stay live on a
// draft and are rehydrated for archived internal notes, whose older GAS
// archive handler intentionally persists only its original whitelist.
export function preparationContext(doc,data){
  if(!doc||doc.templateType==='formal'||doc.actual||!Array.isArray(doc.rows))return doc;
  const orders=new Map((data?.Order_Master||[]).map(o=>[o.Order_ID,o]));
  const briefs=[...new Set(doc.rows.map(r=>r.order).filter(Boolean))].map(order=>{
    const source=orders.get(order);
    return {order,purpose:String(source?.Purpose_Background||'').trim(),stage:String(source?.Stage||'').trim()};
  });
  return {...doc,title:doc.title==='发货通知单'?'出货准备单':doc.title,orderBriefs:briefs,purpose:briefs.map(b=>b.purpose).filter(Boolean).join('\n'),stage:[...new Set(briefs.map(b=>b.stage).filter(Boolean))].join(' / ')};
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
  return {Sender_Company:s.Sender_Company,Sender_Name:s.Sender_Name,Sender_Phone:s.Sender_Phone,Sender_Address:s.Sender_Address,rows,noteNo:id,date:s.Ship_Date,title:'实际出库记录',actual:true,company:s.Ship_To_Company||data.Partner_Master.find(p=>p.Partner_ID===s.Partner_ID)?.Partner_Name||s.Partner_ID,
    recipientName:s.Ship_To_Name||'',recipientPhone:s.Ship_To_Phone||'',address:s.Shipping_Address_Snapshot,recipient:[s.Ship_To_Name,s.Ship_To_Phone].filter(Boolean).join(' '),memo:'实际出库流水 · '+(s.Tracking_No||id)};
}

// 草稿号仅用于归档请求，正式单号和补打流水号照常显示。
function visibleNumber(d) {
  return String(d.noteNo || '').startsWith('草稿-') ? '' : d.noteNo;
}

export function noteText(d) {
  if(d.templateType==='formal')return formalText(d);
  if(d.actual){
    const sender=[d.Sender_Name,d.Sender_Company,d.Sender_Phone,d.Sender_Address].filter(Boolean).join(' · ')||'历史快照未登记';
    return [d.title+' · 仅供内部留档','来源包裹：'+(d.noteNo||''),'出库日期：'+(d.date||''),'实际去向快照：'+([d.company,d.recipient,d.address].filter(Boolean).join(' · ')||'未登记'),'实际发货快照：'+sender,
      ...d.rows.map((r,i)=>[i+1,r.date||'待定',r.order,r.name,r.part,r.spec,'× '+r.qty+' '+r.unit].filter(Boolean).join(' ')),'合计：'+dispatchTotals(d.rows),d.memo].filter(Boolean).join('\n');
  }
  const purpose=purposeText(d);
  return ['出货准备单 · 仅供内部协同', '单据编号：'+(visibleNumber(d)||'归档后取号'), '编制日期：'+String(d.date||'').replaceAll('-','.'),
    ...(purpose?['出货目的：',...purpose.split('\n').map(line=>'  '+line)]:['出货目的：未填写，准备前请补充']),
    '项目：'+(d.project||'未登记'),...(d.stage?['阶段：'+d.stage]:[]),'合同 / PO：'+(d.po||'无 PO'),'需求负责人：'+(d.dri||'待确认'),
    '计划交付去向：'+([d.company,d.recipient,d.address].filter(Boolean).join(' · ')||'待确认'),
    ...d.rows.map((r,i)=>[i+1,(r.date||'待定')+' 要求',r.order,r.name,r.part,r.spec,'× '+r.qty+' '+r.unit].filter(Boolean).join(' ')),
    '合计：'+dispatchTotals(d.rows),...(d.memo?['准备说明：'+d.memo]:[]),'需求负责人：'+(d.dri||'________'),'仓管核对：'+(d.checker||'________'),'出货交接 / 跟进：'+(d.sign||'________'),
    '本单用于内部备货、齐套核对和交接，不扣库存；实际发出以出库记录为准。'].join('\n');
}

function purposeText(d){
  const briefs=d.orderBriefs||[];
  if(!briefs.length)return String(d.purpose||'').trim();
  return briefs.length===1?briefs[0].purpose:briefs.map(b=>b.order+'：'+(b.purpose||'未填写出货目的')).join('\n');
}

// Estimate whether the on-hand quantity in the main warehouse can cover this
// document. It is deliberately not a reservation: other orders may also need
// the same stock and the warehouse will confirm lots during actual picking.
export function preparationStock(d, inventory){
  const refs=new Map();
  if(!inventory)return refs;
  const demand=new Map();
  for(const row of d.rows||[])demand.set(row.item,(demand.get(row.item)||0)+Number(row.qty||0));
  for(const [item,qty] of demand){
    const entry=inventory.get(item);
    if(!entry)continue;
    const onHand=Number(entry.localQty)||0;
    refs.set(item,{demand:qty,onHand,shortage:Math.max(0,qty-Math.max(0,onHand))});
  }
  return refs;
}

function preparationSheet(d,{inventory}={}){
  const number=visibleNumber(d), purpose=purposeText(d), refs=preparationStock(d,inventory);
  const dates=[...new Set((d.rows||[]).map(r=>r.date).filter(Boolean))].sort();
  const shortages=[...refs.values()].filter(r=>r.shortage>0).length;
  const stockSummary=!inventory?'待核对':!refs.size?'待核对':shortages?`${shortages} 项有账面缺口`:'账面均可覆盖';
  const recipient=[d.recipientName,d.recipientPhone].filter(Boolean).join(' ')||d.recipient||'联系人待确认';
  return `<article class="dn-sheet internal-sheet prep-sheet">
    <header class="internal-sheet-head"><div class="internal-title"><span class="internal-kicker">内部协同 · 非送货凭证</span><h2>${h(d.title||'出货准备单')}</h2><p>备货 · 齐套核对 · 交接</p></div>
      <div class="internal-document-meta"><span><small>单据编号</small>${h(number||'归档后取号')}</span><span><small>编制日期</small>${h(String(d.date||'').replaceAll('-','.'))}</span></div></header>
    <section class="internal-purpose ${purpose?'':'is-missing'}"><div class="internal-section-label"><span>01</span><h3>出货目的</h3><small>为什么准备这一次出货</small></div><p>${purpose?h(purpose):'未填写出货目的，准备前请补充。'}</p></section>
    <section class="internal-overview"><div><small>项目</small><strong>${h(d.project||'未登记')}</strong></div><div><small>阶段</small><strong>${h(d.stage||'未登记')}</strong></div><div><small>合同 / PO</small><strong>${h(d.po||'无 PO')}</strong></div><div><small>需求负责人</small><strong>${h(d.dri||'待确认')}</strong></div><div><small>要求日期</small><strong>${h(dates.length?dates.join(' / '):'待确认')}</strong></div><div><small>账面概况</small><strong>${h(stockSummary)}</strong></div></section>
    <div class="internal-destination"><strong>计划交付去向</strong><span>${h(d.company||'客户待确认')}</span><span>${h(recipient)}</span><span>${h(d.address||'送货地址待确认')}</span></div>
    <section class="internal-preparation"><div class="internal-section-label"><span>02</span><h3>准备清单</h3><small>要准备哪些物料、数量和日期</small></div>
      <table class="internal-table"><colgroup><col style="width:5%"><col style="width:37%"><col style="width:11%"><col style="width:18%"><col style="width:11%"><col style="width:18%"></colgroup><thead><tr><th>序号</th><th>物料 / 料号·图号 / 要求</th><th>本单需求</th><th>主仓账面 / 缺口</th><th>要求日期</th><th>来源订单</th></tr></thead><tbody>
      ${(d.rows||[]).map((r,i)=>{const ref=refs.get(r.item); const stock=ref?(ref.shortage>0?`<strong class="stock-short">账面缺 ${h(ref.shortage)} ${h(r.unit)}</strong><small>主仓账面 ${h(ref.onHand)} ${h(r.unit)}</small><small>本单合计需 ${h(ref.demand)} ${h(r.unit)}</small>`:`<strong class="stock-ready">账面可覆盖</strong><small>主仓账面 ${h(ref.onHand)} ${h(r.unit)}</small><small>本单合计需 ${h(ref.demand)} ${h(r.unit)}</small>`):'<span class="stock-unknown">待核对</span>'; return `<tr><td>${i+1}</td><td class="internal-material"><strong>${h(r.name)}</strong><small>${h(r.part)}</small>${r.spec?`<small>要求：${h(r.spec)}</small>`:''}</td><td><b>${h(r.qty)} ${h(r.unit)}</b></td><td class="internal-stock">${stock}</td><td>${h(r.date||'待确认')}</td><td class="dn-source-order">${h(r.order)}</td></tr>`;}).join('')}</tbody></table>
      <p class="internal-stock-note">${inventory?'账面参考按本单需求与当前主仓库结存比较，未扣除其他订单占用，不构成库存预留或出货承诺。':d.archived?'存档不回算当前账面；请按实际库存和批次另行核对。':'当前未取得库存账面参考，请按实际库存和批次人工核对。'}</p></section>
    <section class="internal-memo"><div class="internal-section-label"><span>03</span><h3>准备重点与特别要求</h3></div><p>${d.memo?h(d.memo):'暂无特别说明。可在准备单上补充包装、标签、版本、随货资料或分批要求。'}</p></section>
    <section class="internal-handoff"><div class="internal-section-label"><span>04</span><h3>准备与交接确认</h3><small>打印后可手写勾选</small></div>
      <div class="internal-checklist"><span>□ 出货目的、规格与数量已和需求方确认</span><span>□ 账面缺口已安排生产、采购或替代方案</span><span>□ 包装、标签及随货资料已核对</span><span>□ 实际发货人及出货日期已确认</span></div>
      <div class="internal-sign-row"><span><small>需求负责人</small><strong>${h(d.dri||'____________')}</strong></span><span><small>备货 / 生产确认</small><strong>____________</strong></span><span><small>仓管核对</small><strong>${h(d.checker||'____________')}</strong></span><span><small>出货交接 / 跟进</small><strong>${h(d.sign||'____________')}</strong></span></div></section>
    <footer class="internal-footnote">本单用于内部备货、齐套核对和交接，不扣库存；实际发出以出库记录为准。</footer></article>`;
}

export function actualRecordSheet(d){
  const destination=[d.company,d.recipient,d.address].filter(Boolean).join(' · ')||'历史快照未登记';
  const sender=[d.Sender_Name,d.Sender_Company,d.Sender_Phone,d.Sender_Address].filter(Boolean).join(' · ')||'历史快照未登记';
  return `<article class="dn-sheet internal-sheet actual-sheet">
    <header class="internal-sheet-head"><div class="internal-title"><span class="internal-kicker actual">内部留档 · 实际出库记录</span><h2>${h(d.title||'实际出库记录')}</h2><p>实际数量 · 收发快照 · 包裹追溯</p></div><div class="internal-document-meta"><span><small>来源包裹</small>${h(d.noteNo||'未登记')}</span><span><small>出库日期</small>${h(d.date||'未登记')}</span></div></header>
    <section class="actual-facts"><div><small>实际去向快照</small><p>${h(destination)}</p></div><div><small>实际发货快照</small><p>${h(sender)}</p></div></section>
    <table class="dn-table internal-table actual-table"><colgroup><col style="width:6%"><col style="width:11%"><col style="width:16%"><col style="width:31%"><col style="width:13%"><col style="width:10%"><col style="width:8%"></colgroup><thead><tr><th>序号</th><th>出库日期</th><th>来源订单</th><th>物料 / 料号·图号</th><th>批次 / 规格</th><th>实发数量</th><th>单位</th></tr></thead><tbody>
      ${(d.rows||[]).map((r,i)=>`<tr><td>${i+1}</td><td>${h(r.date||'待定')}</td><td class="dn-source-order">${h(r.order)}</td><td class="internal-material"><strong>${h(r.name)}</strong><small>${h(r.part)}</small></td><td>${h(r.spec||'—')}</td><td><b>${h(r.qty)}</b></td><td>${h(r.unit)}</td></tr>`).join('')}</tbody></table>
    <footer><div class="actual-total"><span><small>实发合计</small><strong>${h(dispatchTotals(d.rows))}</strong></span>${d.memo?`<span><small>运单 / 流水备注</small>${h(d.memo)}</span>`:''}</div><p class="internal-footnote">本记录由实际出库流水及包裹快照补打，仅供内部留档和追溯；不替代正式送货单或客户签收凭证。</p></footer></article>`;
}

export function deliverySheet(d,paper='white',options={}) {
  if(d.templateType==='formal')return formalSheet(d,copies[paper]);
  return d.actual?actualRecordSheet(d):preparationSheet(d,options);
}

export function openDelivery(store,open,toast,ids,historyDoc=null,manual=false,formal=false) {
  const data=store.state.data;
  const actual=!!historyDoc&&formal;
  if(actual)historyDoc=shipmentDraft(historyDoc,data);
  if(historyDoc)formal=historyDoc.templateType==='formal';
  if(historyDoc&&!formal)historyDoc=preparationContext(historyDoc,data);
  const build=byPO=>drafts(data,ids,manual,byPO).map(d=>formal?formalDraft(d,data):d);
  const docs=historyDoc?[historyDoc]:build(true);
  const inventory=computeInventoryModel(data).byItemMap;
  const minimum=formal?'3.3':'2.2';
  const live=store.state.mode==='live' && Number(store.state.schemaVersion)>=Number(minimum);
  open('DELIVERY',actual?'补打正式送货单 · 实发数量已锁定':historyDoc?.actual?'实际出库记录 · 只读留档':historyDoc?'历史单据 · 只读':formal?'正式送货单 · 预览和归档不扣库存':'内部出货准备单 · 备货与交接协同','<div id="dispatch-editor"></div>',(body,dlg)=>{
    const container=body.querySelector('#dispatch-editor');
    const original=docs.map(({company,recipient,address})=>({company,recipient,address}));
    let index=0,paper='white';
    function show(){
      const d=docs[index], locked=(historyDoc&&!actual)||d.archived;
      const destinations=d.mergeByPO&&!locked?groupDispatch(d.rows).map(g=>g.find(r=>r.id===d.destinationId)||g[0]):[];
      const sender=!locked&&(store.state.mode!=='live'||Number(store.state.schemaVersion)>=3.5)?senderFields(data,d,{
        title:actual?'实际包裹已登记的我方送货信息（仅用于本单展示）':formal?'送货单上的我方送货信息（仅用于本单打印）':'我司默认发货人（用于后续正式出货衔接）',
        labels:actual?undefined:{Sender_Company:'送货单位',Sender_Name:'联系人',Sender_Phone:'联系电话',Sender_Address:'联系地址'}
      }):'';
      container.innerHTML=`
        ${actual||d.actual?`<div class="callout">来源包裹 ${h(d.noteNo)} · ${h([...new Set(d.rows.map(r=>r.order))].join('、'))}。${formal?'历史未登记的收件信息请核对原凭证后补填。':'以下为实际出库流水与包裹快照，仅供内部留档和追溯。'}</div>`:''}
        ${destinations.length?`<div class="callout warn"><strong>同一 PO · ${h(d.po)}，收件资料不同</strong>
        <label class="field">请确认全部 ${d.rows.length} 项的实际收货方
        <select data-destination><option value="">选择统一收货方后可打印</option>${destinations.map(r=>`<option value="${h(r.id)}" ${r.id===d.destinationId?'selected':''}>${h([r.company,r.recipient,r.address].join(' · '))}</option>`).join('')}</select></label>
        <button type="button" data-split>按收件资料拆单</button></div>`:''}
        ${docs.length>1?`<label class="field">按 PO 和收件资料拆为 ${docs.length} 张，请逐张核对
        <select data-lookup="group" id="dn-group">${docs.map((x,i)=>`<option value="${i}" ${i===index?'selected':''}>${i+1}. ${h(x.po||"无 PO")} · ${h(x.company)} · ${h(x.recipient||'待补收件人')} · ${x.rows.length} 项</option>`).join('')}</select></label>`:''}
        ${locked?'':formal?formalEditor(d,sender):`<div class="prep-purpose-source ${purposeText(d)?'':'is-missing'}"><strong>出货目的 · 来自所选订单</strong><p>${purposeText(d)?h(purposeText(d)):'所选订单未填写出货目的，准备前请先补充来源订单。'}</p><small>这里只展示订单用途；如需修改，请到对应订单的编辑页调整。</small></div>${sender}<details class="optional-group" data-lines><summary>准备清单 · 数量与顺序 <span data-line-total></span></summary><div class="dn-qty">${d.rows.map((r,i)=>`<label data-movable="">${grip("移动准备物料")}<span>${h(r.name)} · ${h(r.spec)} <small>${h(r.order)} · 待发 ${r.remaining} · 主仓账面 ${inventory.get(r.item)?.localQty||0}</small></span><input type="number" min="1" step="1" max="${r.remaining}" required value="${r.qty}" data-qty="${i}">${h(r.unit)}</label>`).join('')}</div></details>
        <details class="optional-group" ${d.memo||!d.recipient||!d.address?'open':''}><summary>准备说明、交付去向与内部交接</summary><div class="form-grid">${Object.keys(fields).map(k=>`<label class="field ${k==='memo'?'field-wide':''}">${fields[k]}${k==='memo'?`<textarea rows="3" maxlength="500" data-field="${k}" placeholder="例如：包装方式、标签、版本、随货资料或分批要求">${h(d[k]||'')}</textarea>`:`<input ${['checker','dri','sign'].includes(k)?'data-suggest="dri"':k==='project'?'data-suggest="project"':''} maxlength="180" data-field="${k}" value="${h(d[k]||'')}">`}</label>`).join('')}</div></details>`}
        <div class="dn-toolbar">${formal?`<select aria-label="打印联次" id="dn-paper">${Object.entries({...copies,all:'打印全部三联'}).map(([k,v])=>`<option value="${k}" ${k===paper?'selected':''}>${v}</option>`).join('')}</select>`:''}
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
        const missing=!locked && (formal?(!d.title.trim()||!d.company.trim()||!(d.recipientName||'').trim()||!d.address.trim()||!d.deliveryDate):(!d.title.trim()||!d.company.trim()));
        const archiveDestinationMissing=!formal&&!d.actual&&(!(d.recipient||'').trim()||!(d.address||'').trim());
        const sums=new Map();
        for(const row of d.rows) sums.set(row.item,(sums.get(row.item)||0)+row.qty);
        const shortage=formal&&!actual&&!locked && [...sums].some(([key,n])=>n>(inventory.get(key)?.localQty||0));
        error.textContent=pendingDestination?'请确认收件资料，或按收件资料拆单':bad?'请填写不超过待发量的正整数':missing?(formal?'请补全送货日期、收货单位、联系人和地址':'请补全单据标题和客户名称'):archiveDestinationMissing?'可直接打印准备单；补齐联系人和送货地址后才能归档取号。':shortage?'本单有物料超过本地可用库存，请确认备货。':'';
        for(const b of container.querySelectorAll('.dn-toolbar button')) b.disabled=!!bad||!!missing||!!pendingDestination;
        const archive=q('[data-archive]');
        if(archive&&archiveDestinationMissing){archive.disabled=true;archive.textContent='补齐去向资料后可归档';}
        else if(live&&archive&&Number(store.state.schemaVersion)<4&&(d.mergeByPO||(!formal&&senderText(d)))){
          archive.disabled=true;
          archive.textContent='此单归档需 GAS 4.0';
        }
        const preview=pendingDestination?{...d,company:'请确认统一收货方',recipient:'',recipientName:'',recipientPhone:'',address:''}:d;
        const stockInventory=historyDoc||d.archived?null:inventory;
        q('.dn-stage').innerHTML=bad?'':(paper==='all'?Object.keys(copies):[paper]).map(k=>deliverySheet(preview,k,{inventory:stockInventory})).join('');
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
      const paperSelect=q('#dn-paper');
      if(paperSelect)paperSelect.onchange=e=>{paper=e.target.value;update()};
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
          const result=await store.mutate('archiveNote',{doc,printOrder},formal?'正式送货单归档':'出货准备单归档',{requestId:d.noteNo,optimistic:false});
          docs[index]=preparationContext(JSON.parse(result.result.note.Document_JSON),data);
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
