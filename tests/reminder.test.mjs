import test from 'node:test';
import assert from 'node:assert/strict';
import {pending,remindable,reminders,message,sheet} from '../src/components/reminder.js';
import {printSheet} from '../src/components/deliveryNoteModal.js';
import {renderOrdersView} from '../src/views/ordersView.js';
import {createMockData} from '../src/mock.js';

const order={Order_ID:'A',Partner_ID:'P',Order_Category:'PO_SUPPLIER',Status:'Partial',Notes:'secret'};
const line={Order_ID:'A',Item_ID:'I',Requested_Qty:11,Fulfilled_Qty:6};
const data={...createMockData(),Partner_Master:[{Partner_ID:'P',Partner_Name:'大禾'},{Partner_ID:'Q',Partner_Name:'乙方'}],
  Item_Master:[{Item_ID:'I',Item_Name:'模组',Unit:'套'}],
  Order_Master:[order,{...order,Order_ID:'B',Partner_ID:'Q',Order_Category:'SUBCONTRACT'}],
  Order_Line:['','2026-12-23','2026-12-16','2026-12-17','2026-12-19','2026-12-22','2026-12-18']
    .map((Planned_Date,i)=>({...line,Order_Line_ID:String(i),Planned_Date,Order_ID:i===6?'B':'A'}))};

test('only open incoming lines with a positive balance',()=>{
  assert.ok(pending({...order,Order_Category:'PO_ADHOC'},line));
  for(const status of ['Done','Cancelled']){
    assert.ok(!pending({...order,Status:status},line));
    assert.ok(!pending(order,{...line,Line_Status:status}));
  }
  for(const n of [11,12]) assert.ok(!pending(order,{...line,Fulfilled_Qty:n}));
  assert.ok(!pending({...order,Order_Category:'SO_FORMAL'},line));
  assert.throws(()=>reminders(data,['missing']));
});

test('split by supplier, keep batches and sort by Shanghai calendar day',()=>{
  const [a,b]=reminders(data,['0','1','2','3','4','5','6','6'],'2026-12-17');
  assert.deepEqual(a.map(r=>r.days),[-1,0,2,5,6,Infinity]);
  assert.equal(new Set(a.map(r=>r.color)).size,5);
  assert.equal(b.length,1);
  assert.match(message(a,2),/待收 5 套/);
  assert.doesNotMatch(message(a,0),/乙方|secret/);
  assert.doesNotMatch(message(b,2),/大禾|逾期|已过/);
});

test('register sequence survives due dates and nonadjacent matching purposes',()=>{
  const ids=['010','025','024'];
  const sample={...data,
    Order_Master:ids.map((Order_ID,i)=>({...order,Order_ID,Purpose_Background:i===1?'Y':'X'})),
    Order_Line:ids.map((Order_ID,i)=>({...line,Order_ID,Order_Line_ID:Order_ID,
      Planned_Date:['2026-12-24','2027-01-04','2026-12-28'][i]}))};
  const [rows]=reminders(sample,ids,'2026-12-28',true);
  assert.deepEqual(rows.map(row=>row.orderId),ids);
  const html=sheet(rows,'2026-12-28',true);
  assert.deepEqual([...html.matchAll(/class="reminder-po">([^<]+)/g)].map(match=>match[1]),ids);
});

test('purchase view exposes pending lines in selection mode',()=>{
  const filters={orderCategory:'PO_SUPPLIER',orderStatus:'ALL',orderView:'table'};
  const render=()=>renderOrdersView(data,{filters,scope:'ALL'});
  assert.match(render(),/生成催交单/);
  filters.dnKind='in';
  filters.dnSelectMode=true;
  assert.equal(render().match(/data-dn-toggle-line=/g)?.length,6);
});

test('reminder selection includes completed and cancelled lines; closed cancellation prints as cancelled demand',()=>{
  const mixed={...data,Order_Master:[{...order,Status:'Open'}],Order_Line:[
    {Order_ID:'A',Order_Line_ID:'open',Item_ID:'I',Requested_Qty:10,Fulfilled_Qty:4,Line_Status:'Partial',Planned_Date:'2026-12-28',Notes:''},
    {Order_ID:'A',Order_Line_ID:'done',Item_ID:'I',Requested_Qty:3,Original_Requested_Qty:4,Fulfilled_Qty:3,Line_Status:'Done',Planned_Date:'2026-12-20',Notes:'【取消交付】2026-12-20 10:00:00 · 需求 4 → 3 · 已交 3 · 取消 1 · 剩余待交 0 · 缩量后已交齐'},
    {Order_ID:'A',Order_Line_ID:'regular',Item_ID:'I',Requested_Qty:4,Fulfilled_Qty:4,Line_Status:'Done',Planned_Date:'2026-12-19',Notes:''},
    {Order_ID:'A',Order_Line_ID:'cancel',Item_ID:'I',Requested_Qty:0,Original_Requested_Qty:5,Fulfilled_Qty:0,Line_Status:'Cancelled',Planned_Date:'2026-12-18',Notes:'【取消交付】2026-12-18 09:00:00 · 需求 5 → 0 · 已交 0 · 取消 5 · 剩余待交 0 · 停供'},
    {Order_ID:'A',Order_Line_ID:'partial',Item_ID:'I',Requested_Qty:8,Original_Requested_Qty:10,Fulfilled_Qty:6,Line_Status:'Partial',Planned_Date:'2026-12-27',Notes:'【取消交付】2026-12-27 11:00:00 · 需求 10 → 8 · 已交 6 · 取消 2 · 剩余待交 2 · 只取消了一部分'}
  ]};
  for(const line of mixed.Order_Line) assert.ok(remindable(order,line));
  assert.equal(remindable({...order,Order_Category:'SO_FORMAL'},mixed.Order_Line[0]),false);
  const rows=reminders(mixed,['open','done','regular','cancel','partial'],'2026-12-26')[0];
  const byId=id=>reminders(mixed,[id],'2026-12-26')[0][0];
  assert.equal(rows.length,5);
  assert.deepEqual(rows.map(r=>r.qty),[6,0,0,0,2]);
  assert.deepEqual(rows.map(r=>r.cancelled),[false,false,true,true,true]);
  assert.deepEqual(rows.map(r=>r.pendingCancelled),[false,false,true,true,true]);
  assert.deepEqual(rows.map(r=>r.strikeOriginalDemand),[false,false,true,false,false]);
  assert.deepEqual(rows.map(r=>r.requested),[10,4,5,4,10]);
  assert.deepEqual(rows.map(r=>r.cancelledPending),[0,0,5,1,2]);
  assert.deepEqual(rows.map(r=>r.fullCancelWithoutReceipt),[false,false,true,false,false]);
  assert.equal(byId('open').qty,6);
  assert.equal(byId('open').requested,10);
  assert.equal(byId('done').cancelled,true);
  assert.equal(byId('done').pendingCancelled,true);
  assert.equal(byId('done').qty,0);
  assert.equal(byId('done').requested,4);
  assert.equal(byId('done').cancelledPending,1);
  assert.equal(byId('done').strikeOriginalDemand,false);
  assert.equal(byId('done').fullCancelWithoutReceipt,false);
  assert.equal(byId('regular').cancelled,false);
  assert.equal(byId('regular').pendingCancelled,false);
  assert.equal(byId('regular').qty,0);
  assert.equal(byId('regular').requested,4);
  assert.equal(byId('cancel').cancelled,true);
  assert.equal(byId('cancel').pendingCancelled,true);
  assert.equal(byId('cancel').requested,5);
  assert.equal(byId('cancel').cancelledPending,5);
  assert.equal(byId('cancel').strikeOriginalDemand,true);
  assert.equal(byId('cancel').fullCancelWithoutReceipt,true);
  assert.equal(byId('partial').cancelled,true);
  assert.equal(byId('partial').pendingCancelled,true);
  assert.equal(byId('partial').qty,2);
  assert.equal(byId('partial').requested,10);
  assert.equal(byId('partial').cancelledPending,2);
  assert.equal(byId('partial').strikeOriginalDemand,false);
  assert.equal(byId('partial').fullCancelWithoutReceipt,false);
  const orderCancelled=reminders({...mixed,Order_Master:[{...order,Status:'Cancelled'}]},['regular'],'2026-12-26')[0][0];
  assert.equal(orderCancelled.cancelled,true);
  assert.equal(orderCancelled.pendingCancelled,true);
  assert.equal(orderCancelled.strikeOriginalDemand,false);
  assert.equal(orderCancelled.qty,0);

  const html=sheet(rows,'2026-12-26');
  assert.match(html,/class="dn-sheet reminder-sheet"/);
  assert.match(html,/共 5 项　待收 6 套/);
  assert.match(html,/<th>需求<\/th><th>已收<\/th><th>待收<\/th><th>计划交期<\/th>/);
  assert.doesNotMatch(html,/有效需求|<th>单位<\/th>|预计到货|供应商填写/);
  assert.match(html,/reminder-demand">10<\/td><td class="reminder-received">4<\/td><td class="reminder-pending"><strong>6<\/strong>/);
  assert.match(html,/reminder-demand">4<\/td><td class="reminder-received">4<\/td><td class="reminder-pending"><strong>0<\/strong>/);
  assert.match(html,/reminder-demand is-cancelled"><span class="reminder-cancel-mark"><s>5<\/s><span class="reminder-cancel-word">取消<\/span><\/span><\/td><td class="reminder-received">0<\/td><td class="reminder-pending is-cancelled"><span class="reminder-cancel-word">取消<\/span><\/td>/);
  assert.match(html,/reminder-demand">4<\/td><td class="reminder-received">3<\/td><td class="reminder-pending is-cancelled"><span class="reminder-cancel-mark"><s>1<\/s><span class="reminder-cancel-word">取消<\/span><\/span><\/td>/);
  assert.match(html,/reminder-demand">10<\/td><td class="reminder-received">6<\/td><td class="reminder-pending is-cancelled"><span class="reminder-cancel-mark"><s>2<\/s><span class="reminder-cancel-word">取消<\/span><\/span><\/td>/);
  assert.match(html,/需求列为取消前的原始数量。已交付部分并取消剩余需求时，待收列表示已取消的数量。全部取消且未收货时，待收直接显示「取消」。待收数量为0 表示已交齐。/);

  const draft=message(rows,2);
  assert.equal(draft.match(/待收 /g)?.length,1);
  assert.match(draft,/待收 6 套/);
  assert.doesNotMatch(draft,/待收 2 套|待收 0 /);
  assert.match(draft,/烦请今天逐项确认/);
  assert.doesNotMatch(draft,/已过计划交期/);
  const closed=message(rows.filter(r=>r.pendingCancelled||r.qty===0),0);
  assert.match(closed,/均已完成交付或取消/);
  assert.doesNotMatch(closed,/待收 /);

  const filters={orderCategory:'PO_SUPPLIER',orderStatus:'ALL',orderView:'table',dnKind:'in',dnSelectMode:true,dnSelectedLines:[]};
  const selection=renderOrdersView(mixed,{filters,scope:'ALL'});
  assert.equal(selection.match(/data-dn-toggle-line=/g)?.length,5);
  assert.match(selection,/全选当前结果/);
  assert.match(selection,/<tr class="order-expand-row">\s*<td colspan="6">[\s\S]*?class="line-columns"[\s\S]*?data-dn-toggle-line=[\s\S]*?class="line-date mono"[\s\S]*?class="line-stock"/);
  assert.doesNotMatch(selection,/<td class="orders-col-lines">(?:(?!<\/td>)[\s\S])*?fulfill-bar/);
});

test('printing clears the browser header title during the print dialog and restores it',()=>{
  const hadDocument=Object.prototype.hasOwnProperty.call(globalThis,'document');
  const hadWindow=Object.prototype.hasOwnProperty.call(globalThis,'window');
  const oldDocument=globalThis.document,oldWindow=globalThis.window;
  const title='Allocation Workbench｜物料追踪与客户关系工作台';
  const listeners=new Map(),element={id:'',innerHTML:'',removed:false,remove(){this.removed=true}};
  const doc={title,body:{append(node){assert.equal(node,element)}},createElement(){return element}};
  let titleDuringPrint,removedDuringPrint;
  globalThis.document=doc;
  globalThis.window={
    print(){titleDuringPrint=doc.title;removedDuringPrint=element.removed},
    addEventListener(type,listener){listeners.set(type,listener)},
    removeEventListener(type,listener){if(listeners.get(type)===listener)listeners.delete(type)}
  };
  try{
    printSheet({innerHTML:'<section class="reminder-sheet">check</section>'});
    assert.equal(titleDuringPrint,'\u00a0');
    assert.equal(removedDuringPrint,false);
    assert.equal(element.id,'dispatch-print');
    assert.equal(element.innerHTML,'<section class="reminder-sheet">check</section>');
    assert.equal(element.removed,true);
    assert.equal(doc.title,title);
    assert.equal(listeners.size,0);
  }finally{
    if(hadDocument)globalThis.document=oldDocument;else delete globalThis.document;
    if(hadWindow)globalThis.window=oldWindow;else delete globalThis.window;
  }
});
