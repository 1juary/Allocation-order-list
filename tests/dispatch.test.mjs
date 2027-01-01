import {formalDraft,formalSheet,formalEditor,shipmentDraft,deliveryParties} from '../src/components/formalDelivery.js';
import {reorder} from '../src/orderSequence.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createMockData} from '../src/mock.js';
import {createStore,queueMatches} from '../src/store.js';
import {businessDate,dispatchRows,groupDispatch,dispatchTotals,eligibleLine,warehouseBalance} from '../src/dispatch.js';
import {drafts,noteText,reprintShipment,deliverySheet} from '../src/components/deliveryNoteModal.js';
import {renderOrdersView} from '../src/views/ordersView.js';
import {renderPartnersView} from '../src/views/partnersView.js';

function sample(){
 const data=createMockData();
 const o=data.Order_Master.find(o=>o.Order_Category==='RD_SAMPLE');
 const l=data.Order_Line.find(l=>l.Order_ID===o.Order_ID);
 return {data,o,l,id:l.Order_Line_ID};
}
test('only active customer lines are selectable, including after scope changes',()=>{
 const {data,id,o,l}=sample();
 const markup=renderOrdersView(data,{filters:{dnSelectMode:true,dnSelectedLines:['hidden']},scope:'ALL'});
 assert.equal((markup.match(/data-dn-toggle-line=/g)||[]).length,1);
 assert.match(markup,/移除隐藏/);
 for(const type of ['PO_ADHOC','PO_SUPPLIER','INTERNAL','SUBCONTRACT']){
  assert.equal(eligibleLine({...o,Order_Category:type},l),false);
 }
 for(const x of data.Order_Line.filter(x=>x.Order_Line_ID!==id))assert.throws(()=>dispatchRows(data,[x.Order_Line_ID]));
 o.Status='Cancelled';assert.throws(()=>dispatchRows(data,[id]));
});
test('partial shipment uses remaining quantity and validates each requested amount',()=>{
 const {data,id}=sample();
 assert.equal(dispatchRows(data,[id])[0].qty,3);
 assert.equal(dispatchRows(data,[id],{[id]:1})[0].qty,1);
 for(const n of [0,-1,1.1,4])assert.throws(()=>dispatchRows(data,[id],{[id]:n}));
 assert.throws(()=>dispatchRows(data,[id,id]));
});
test('split by partner or address, subtotal by unit, copy current draft',()=>{
 const {data,id}=sample();const d=drafts(data,[id])[0], r=d.rows[0];
 assert.notEqual(d.noteNo,drafts(data,[id])[0].noteNo);
 assert.equal(groupDispatch([r,{...r,partner:'p2'},{...r,address:'other'}]).length,3);
 d.company='new company';d.rows[0].qty=1;
 assert.match(noteText(d),/new company/);
 assert.equal(dispatchTotals([{qty:1,unit:'pcs'},{qty:2,unit:'套'}]),'1 pcs、2 套');
});
test('server archive is idempotent, sequential and does not change stock',()=>{
 const {data,id,l}=sample(), doc=drafts(data,[id])[0];
 data.Order_Line.push({...l,Order_Line_ID:'Z2',Planned_Date:'2099-12-31'});
 doc.recipient='test';doc.address='example';doc.rows[0].qty=1;
 const gas=readFileSync(new URL('../gas/Code.gs',import.meta.url),'utf8');
 for(const fn of [dispatchRows,groupDispatch]) assert.ok(gas.replaceAll('\r','').includes(fn.toString().replaceAll('\r','')));
 const ctx=vm.createContext({data,Utilities:{formatDate:()=> '2026-12-17'}});
 vm.runInContext(gas+`
 const db={useApi:true,tables:{},requests:[]};
 Object.entries(TABLES).forEach(([key,headers],i)=>{
 db.tables[key]=buildMemoryTable_(key,i,headers,[headers,...(data[key]||[]).map(r=>headers.map(k=>r[k]??''))]);
 });
 this.archive=p=>archiveNote_(db,p);
 this.actions=db.requests;
 `,ctx);
 const first=ctx.archive({requestId:'x',doc}).note;
 assert.equal(first.Note_ID,'DN-20261217-001');
 assert.equal(ctx.archive({requestId:'x',doc}).deduplicated,true);
 assert.equal(ctx.archive({requestId:'y',doc}).note.Note_ID,'DN-20261217-002');
 assert.equal(ctx.actions.length,2);
 const both=drafts(data,[id,'Z2'])[0];
 both.recipient='test';both.address='example';
 const custom=both.rows.map(r=>r.id).reverse();
 assert.deepEqual(drafts(data,custom,true)[0].rows.map(r=>r.id),custom);
 assert.deepEqual(JSON.parse(ctx.archive({requestId:'manual',doc:both,printOrder:custom}).note.Document_JSON).rows.map(r=>r.id),custom);
 const official=formalDraft(both,data);
 official.Sender_Name='寄件人甲';
 official.Sender_Address='原寄件地址';
 official.recipientName='客户';
 official.recipientPhone='123';
 official.recipient='客户 123';
 official.address='测试地址';
 official.deliveryDate='2026-12-26';
 official.rows[0].printSpec='公开型号';
 official.rows[1].printRemark='第二条';
 const saved=JSON.parse(ctx.archive({requestId:'formal',doc:official,printOrder:custom}).note.Document_JSON);
 official.Sender_Address='新地址';
 assert.equal(saved.Sender_Address,'原寄件地址');
 assert.match(formalSheet(saved,'存根联'),/寄件人甲/);
 assert.equal(saved.templateType,'formal');
 assert.equal(saved.deliveryDate,'2026-12-26');
 assert.equal(saved.recipientPhone,'123');
 assert.equal(saved.rows[0].printRemark,'第二条');
 assert.equal(saved.rows[1].printSpec,'公开型号');
 assert.equal(saved.dri,'');
 assert.equal(ctx.archive({requestId:'formal',doc:official}).deduplicated,true);
 assert.throws(()=>ctx.archive({requestId:'bad',doc:both,printOrder:[id,id]}));
 doc.rows[0].qty=88;
 assert.throws(()=>ctx.archive({requestId:'z',doc}));
});
test('Shanghai business day starts at 16:00 UTC',()=>{
 assert.equal(businessDate(new Date('2026-12-16T16:00:01Z')),'2026-12-17');
});
test('offline replay skips other targets and unbound legacy requests',async()=>{
 const cfg={gasUrl:'g',spreadsheetId:'s',token:'t'}, calls=[];
 const st=createStore(()=>{},{initialConfig:cfg,callGas:async(c,a)=>{calls.push(a);return {data:createMockData()}}});
 st.state.queue=[{action:'legacy'},{...cfg,spreadsheetId:'s2',action:'foreign'},{...cfg,action:'same'}];
 assert.equal(queueMatches({gasUrl:'z',spreadsheetId:'s'},cfg),false);
 await st.flushQueue();
 assert.deepEqual(calls,['same','getBootstrapData']);
 assert.equal(st.state.queue.length,2);
});
test('customer cards allow selection and only the handle is draggable',()=>{
 const html=renderPartnersView(createMockData(),{filters:{}});
 assert.match(html,/draggable="true" class="partner-drag-handle"/);
 assert.doesNotMatch(html,/class="partner-card" draggable/);
});
test('actual shipment reprint excludes reversed stock and supplier custody is isolated',()=>{
 const {data}=sample();
 data.Shipment_Header=[{Shipment_ID:'x',Direction:'OUTBOUND'}];
 const r={Shipment_ID:'x',Movement_Type:'201_DIRECT_OUT',Qty_Delta:-2};
 data.Inventory_Ledger=[r,{...r,Notes:'[已冲销]'},{Custodian_Partner_ID:'p',Movement_Type:'501_SUB_SEND',Qty_Delta:20}];
 assert.equal(reprintShipment(data,'x').rows.length,1);
 assert.equal(warehouseBalance(data,'p')[0].balance,20);
});

test('手动排序只移动可见订单，保留隐藏订单位置',()=>{
 assert.deepEqual(reorder(['A','B','C','D'],['A','C','D'],'D','A',false),['D','B','A','C']);
 assert.deepEqual(reorder([],['A','C','D'],'A','D',true),['C','D','A']);
});

test('正式单按行显示客户 PO，自动带出形态和规格，允许清空',()=>{
 const {data,o,id,l}=sample();
 o.External_Order_No='PO-A123';
 o.Our_DRI='内部负责人';
 l.Spec_Variant='内部版本';
 const doc=formalDraft(drafts(data,[id])[0],data);
 assert.ok(doc.rows[0].printType);
 assert.match(formalSheet(doc,'客户联'),/内部版本/);
 doc.rows[0].printSpec='';
 doc.noteNo='DN-999';
 doc.rows[0].printRemark='<script>';
 const html=formalSheet(doc,'客户联');
 assert.match(html,/客户联/);
 assert.match(html,/&lt;script&gt;/);
 assert.match(html,/制单人：____/);
 for(const text of [html,noteText(doc)]){
   assert.match(text,/PO-A123/);
   assert.doesNotMatch(text,/内部负责人|内部版本|DN-999|仅供内部参考|ORD-/);
 }
 const markup=renderOrdersView(data,{filters:{orderCategory:'SO_FORMAL'},scope:'ALL'});
 assert.match(markup,/生成出货单<\/button><button[^>]*id="btn-formal-delivery"/);
});
test('发货通知单与正式送货单共用左右分栏的收货发货抬头',()=>{
 const {data,id}=sample(), draft=drafts(data,[id])[0], official=formalDraft(draft,data);
 assert.equal(draft.recipientName,'郑工');
 assert.equal(draft.recipientPhone,'13800001003');
 assert.deepEqual(deliveryParties(draft),deliveryParties(official));
 assert.deepEqual(deliveryParties(draft).left.map(([label])=>label),['日期','客户名称','联系人','联系电话','送货地址']);
 assert.deepEqual(deliveryParties(draft).right.map(([label])=>label),['单据编号','送货单位','联系人','联系电话','联系地址']);
 const internal=deliverySheet(draft,'存根联');
 assert.match(internal,/class="delivery-sheet-head"><span><b>仅供内部参考<\/b><\/span><h2>发货通知单<\/h2>/);
 assert.match(formalSheet(official,'存根联'),/class="delivery-sheet-head"><span><\/span><h2>送货单<\/h2>/);
 for(const html of [internal,formalSheet(official,'存根联')]){
   assert.match(html,/class="delivery-party-grid"><div><span>日期：\d{4}\.\d\d\.\d\d<\/span><span>单据编号：<\/span><\/div>/);
   assert.match(html,/<span>客户名称：伙伴 Z（方案联调方）<\/span><span>送货单位：示例制造有限公司<\/span>/);
   assert.match(html,/<span>联系人：郑工<\/span><span>联系人：/);
   assert.match(html,/<span>联系电话：13800001003<\/span><span>联系电话：/);
 }
 assert.doesNotMatch(internal,/dispatch-head|dispatch-meta/);
 assert.match(internal,/class="delivery-context"><span>项目：Project-Beta<\/span><span>合同 \/ PO：—<\/span><\/div>/);
 const text=noteText(draft);
 assert.match(text,/日期：\d{4}\.\d\d\.\d\d\n客户名称：伙伴 Z（方案联调方）\n联系人：郑工\n联系电话：13800001003\n送货地址：/);
});
test('正式补打锁定实际发货量，排除已冲销记录',()=>{
 const {data}=sample();
 const doc=shipmentDraft(reprintShipment(data,'SHP-003'),data);
 assert.equal(doc.rows[0].qty,3);
 assert.match(formalEditor(doc),/readonly data-qty/);
 data.Inventory_Ledger.find(r=>r.Shipment_ID==='SHP-003').Notes='[已冲销]';
 assert.throws(()=>reprintShipment(data,'SHP-003'));
});

test('正式送货单 Excel 按联次保留编辑值和客户长单号',async()=>{
 const {deliveryWorkbook}=await import('../src/deliveryWorkbook.js');
 const {data,id,o}=sample();
 o.External_Order_No='000123456789123456789';
 const doc=formalDraft(drafts(data,[id])[0],data);
 doc.Sender_Company='我方单位';
 doc.rows[0].printSpec='V2 & <试制>';
 doc.rows[0].printRemark='=1+2';
 const xml=await deliveryWorkbook(doc,['存根联','客户联','回单联']).text();
 assert.equal(xml.split('<worksheet ').length-1,3);
 assert.ok(xml.includes('000123456789123456789'));
 assert.ok(xml.includes('送货单位：我方单位'));
 assert.ok(xml.includes('V2 &amp; &lt;试制&gt;'));
 assert.ok(xml.includes('>=1+2</t>'));
 assert.ok(xml.includes('r="G8" s="4"><v>'+doc.rows[0].qty+'</v>'));
 assert.ok(!xml.includes(o.Order_ID));
});

test('第三方收货补打优先使用包裹快照，不改原客户',()=>{
 const {data}=sample();
 const s=data.Shipment_Header.find(r=>r.Shipment_ID==='SHP-003');
 const partner=s.Partner_ID;
 Object.assign(s,{Ship_To_Company:'代收公司',Ship_To_Name:'李工',Ship_To_Phone:'0123',Shipping_Address_Snapshot:'第三方地址'});
 const doc=reprintShipment(data,s.Shipment_ID);
 const official=shipmentDraft(doc,data);
 for(const text of [noteText(doc),formalSheet(official,'客户联'),deliverySheet(doc,'客户联')])
   for(const v of ['代收公司','李工','0123','第三方地址'])assert.ok(text.includes(v));
 assert.match(deliverySheet(doc,'客户联'),/<span>来源包裹：SHP-003<\/span>/);
 assert.match(deliverySheet(doc,'客户联'),/<span>联系人：李工<\/span><span>联系人：/);
 assert.match(deliverySheet(doc,'客户联'),/<span>联系电话：0123<\/span><span>联系电话：/);
 assert.equal(s.Partner_ID,partner);
});

test('同 PO 合并跨收货方明细，必须确认统一去向才能归档，空值和占位号不跨单位合并',()=>{
  const {data,id,o,l}=sample();
  const contact=data.Contact_Master.find(c=>c.Partner_ID!==o.Partner_ID&&c.Shipping_Address);
  const other={...o,Order_ID:'ALT',Partner_ID:contact.Partner_ID,Contact_ID:contact.Contact_ID};
  data.Order_Master.push(other);
  data.Order_Line.push({...l,Order_ID:'ALT',Order_Line_ID:'ALT-L'});
  const ids=[id,'ALT-L'];
  for(const po of ['','TBD','待定','—','N/A']){
    o.External_Order_No=other.External_Order_No=po;
    assert.equal(drafts(data,ids).length,2);
  }
  o.External_Order_No='PO · ABC009';other.External_Order_No='ABC009';
  assert.equal(drafts(data,ids,true,false).length,2);
  const docs=drafts(data,ids,true);
  assert.equal(docs.length,1);
  const doc=docs[0];
  assert.equal(doc.po,'ABC009');
  assert.deepEqual(doc.rows.map(r=>r.id),ids);
  const ctx=vm.createContext({data,Utilities:{formatDate:()=> '2026-12-30'}});
  vm.runInContext(readFileSync('gas/Code.gs','utf8')+`
    const db={useApi:true,tables:{},requests:[]};
    for(const [key,headers] of Object.entries(TABLES))
      db.tables[key]=buildMemoryTable_(key,1,headers,[headers,...(data[key]||[]).map(r=>headers.map(k=>r[k]??''))]);
    this.archive=p=>archiveNote_(db,p);
  `,ctx);
  doc.rows.sort((a,b)=>a.id.localeCompare(b.id));
  assert.throws(()=>ctx.archive({requestId:'no',doc}),/核对/);
  const dest=doc.rows.find(r=>r.id==='ALT-L');
  Object.assign(doc,{destinationId:dest.id,company:dest.company,recipient:dest.recipient,address:dest.address,Sender_Address:'发货仓 A'});
  const note=ctx.archive({requestId:'yes',doc}).note;
  assert.equal(note.Partner_ID,contact.Partner_ID);
  assert.equal(JSON.parse(note.Document_JSON).Sender_Address,'发货仓 A');
  assert.equal(JSON.parse(note.Document_JSON).rows.length,2);
  other.External_Order_No='ABC010';
  assert.equal(drafts(data,ids).length,2);
});
test('状态筛选按当前类别与搜索结果计数，展示 PO 和我司负责人',()=>{
  const {data,o}=sample();
  o.External_Order_No='PO · PO · QA999';
  const html=renderOrdersView(data,{scope:'ALL',filters:{orderCategory:'RD_SAMPLE',orderStatus:'state:部分发货',orderQuery:'QA999'}});
  assert.match(html,/部分发货 \(1\)/);
  assert.match(html,/全部状态 \(1\)/);
  assert.match(html,/我司 DRI：/);
  assert.match(html,/外部单号 · QA999/);
  assert.doesNotMatch(html,/PO · PO · QA999/);
  assert.match(html,/全部展开/);
});
