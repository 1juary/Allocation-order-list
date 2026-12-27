import test from 'node:test';
import assert from 'node:assert/strict';
import {cancellation,cancelOrderRemaining} from '../src/cancellation.js';
import {pending,reminders,sheet} from '../src/components/reminder.js';

const order={Order_ID:'A',Order_Category:'PO_SUPPLIER',Status:'Partial',Partner_ID:'P',Purpose_Background:'<验证>',External_Order_No:'TBD'};
const line={Order_ID:'A',Order_Line_ID:'1',Item_ID:'I',Requested_Qty:10,Fulfilled_Qty:6,Line_Status:'Partial',Notes:'分批'};
const data={Order_Master:[order],Order_Line:[line],Item_Master:[{Item_ID:'I',Item_Name:'材料'}],Partner_Master:[{Partner_ID:'P',Partner_Name:'供应商'}]};
test('部分取消后继续催交，取消剩余后结案，保留原收货与历史',()=>{
  const a=cancellation(data,'1',2,'缩量','12:00');
  assert.equal(a.lines[0].Requested_Qty,8);
  assert.equal(a.lines[0].Fulfilled_Qty,6);
  const d={...data,Order_Line:a.lines,Order_Master:[a.order]};
  const partial=reminders(d,['1'],'2026-12-26')[0][0];
  assert.equal(partial.qty,2);
  assert.equal(partial.cancelled,true);
  assert.equal(partial.pendingCancelled,true);
  assert.equal(partial.requested,10);
  assert.equal(partial.cancelledPending,2);
  assert.equal(partial.strikeOriginalDemand,false);
  assert.equal(partial.fullCancelWithoutReceipt,false);
  const b=cancellation(d,'1',2,'停供','13:00');
  assert.equal(b.order.Status,'Done');
  assert.match(b.lines[0].Notes,/分批[\s\S]+缩量[\s\S]+停供/);
  assert.equal(pending(b.order,b.lines[0]),false);
  const closed=reminders({...d,Order_Line:b.lines,Order_Master:[b.order]},['1'],'2026-12-26')[0][0];
  assert.equal(closed.cancelled,true);
  assert.equal(closed.pendingCancelled,true);
  assert.equal(closed.qty,0);
  assert.equal(closed.requested,10);
  assert.equal(closed.cancelledPending,4);
  assert.equal(closed.strikeOriginalDemand,false);
  assert.match(sheet([closed],'2026-12-26'),/reminder-demand">10<\/td><td class="reminder-received">6<\/td><td class="reminder-pending is-cancelled"><span class="reminder-cancel-mark"><s>4<\/s><span class="reminder-cancel-word">取消<\/span><\/span><\/td>/);
  assert.equal(line.Requested_Qty,10);
  for(const n of [0,-1,1.5,5])assert.throws(()=>cancellation(data,'1',n,'原因',''));
  assert.throws(()=>cancellation(data,'1',1,' ',''));
});
test('原始需求 11、已交 6 后取消剩余 5：保留已交 6 与原需 11，仅关闭剩余需求',()=>{
  const o={...order,Order_ID:'ORD-261213215820-777'};
  const l={...line,Order_ID:o.Order_ID,Requested_Qty:11,Fulfilled_Qty:6,Line_Status:'Partial',Notes:''};
  const d={Order_Master:[o],Order_Line:[l],Item_Master:[{Item_ID:'I',Item_Name:'材料',Unit:'pcs'}],Partner_Master:[{Partner_ID:'P',Partner_Name:'供应商'}]};
  const result=cancellation(d,'1',5,'项目取消剩余需求','2026-12-26 16:20:00');
  assert.equal(result.lines[0].Requested_Qty,6);
  assert.equal(result.lines[0].Fulfilled_Qty,6);
  assert.equal(result.lines[0].Line_Status,'Done');
  assert.equal(result.order.Status,'Done');
  assert.match(result.lines[0].Notes,/需求 11 → 6 · 已交 6 · 取消 5 · 剩余待交 0/);
  assert.equal(l.Requested_Qty,11);
  assert.equal(l.Fulfilled_Qty,6);
  const row=reminders({...d,Order_Master:[result.order],Order_Line:result.lines},['1'],'2026-12-26')[0][0];
  assert.equal(row.requested,11);
  assert.equal(row.received,6);
  assert.equal(row.qty,0);
  assert.equal(row.cancelled,true);
  assert.equal(row.pendingCancelled,true);
  assert.equal(row.cancelledPending,5);
  assert.equal(row.strikeOriginalDemand,false);
  assert.equal(row.fullCancelWithoutReceipt,false);
  assert.match(sheet([row],'2026-12-26'),/reminder-demand">11<\/td><td class="reminder-received">6<\/td><td class="reminder-pending is-cancelled"><span class="reminder-cancel-mark"><s>5<\/s><span class="reminder-cancel-word">取消<\/span><\/span><\/td>/);
});
test('全部未交取消，不影响同单其他明细',()=>{
  const fresh={...line,Fulfilled_Qty:0,Line_Status:'Open'};
  const d={...data,Order_Line:[fresh]};
  const full=cancellation(d,'1',10,'停供','');
  assert.equal(full.order.Status,'Cancelled');
  const noReceipt=reminders({...d,Order_Master:[full.order],Order_Line:full.lines},['1'],'2026-12-26')[0][0];
  assert.equal(noReceipt.requested,10);
  assert.equal(noReceipt.received,0);
  assert.equal(noReceipt.qty,0);
  assert.equal(noReceipt.strikeOriginalDemand,true);
  assert.equal(noReceipt.fullCancelWithoutReceipt,true);
  assert.match(sheet([noReceipt],'2026-12-26'),/reminder-demand is-cancelled"><span class="reminder-cancel-mark"><s>10<\/s><span class="reminder-cancel-word">取消<\/span><\/span><\/td><td class="reminder-received">0<\/td><td class="reminder-pending is-cancelled"><span class="reminder-cancel-word">取消<\/span><\/td>/);
  d.Order_Line.push({...line,Order_Line_ID:'2'});
  const a=cancellation(d,'1',10,'停供','');
  assert.equal(a.order.Status,'Partial');
  assert.equal(a.lines[0].Line_Status,'Cancelled');
});
test('整单取消剩余明细统一逐行走正式取消日志，已完成和历史行保持不变',()=>{
  const o={...order,Order_ID:'ORD-BATCH',Status:'Partial'};
  const base={Order_ID:o.Order_ID,Item_ID:'I'};
  const done={...base,Order_Line_ID:'done',Requested_Qty:3,Fulfilled_Qty:3,Line_Status:'Done',Notes:'已完成'},
    partial={...base,Order_Line_ID:'partial',Requested_Qty:11,Fulfilled_Qty:6,Line_Status:'Partial',Notes:'首批到货'},
    open={...base,Order_Line_ID:'open',Requested_Qty:4,Fulfilled_Qty:0,Line_Status:'Open',Notes:''},
    oldCancel={...base,Order_Line_ID:'old',Requested_Qty:0,Fulfilled_Qty:0,Line_Status:'Cancelled',Notes:'历史取消'};
  const d={Order_Master:[o],Order_Line:[done,partial,open,oldCancel],Item_Master:[],Partner_Master:[],Inventory_Ledger:[]};
  const payload=cancelOrderRemaining(d,'ORD-BATCH','项目终止','2026-12-26 17:00:00');
  assert.equal(payload.order.Status,'Done');
  assert.deepEqual(payload.lines.map(l=>l.Order_Line_ID),['partial','open']);
  assert.deepEqual(payload.lines.map(l=>[l.Requested_Qty,l.Fulfilled_Qty,l.Line_Status]),[[6,6,'Done'],[0,0,'Cancelled']]);
  assert.match(payload.lines[0].Notes,/首批到货[\s\S]+【取消交付】2026-12-26 17:00:00 · 需求 11 → 6 · 已交 6 · 取消 5 · 剩余待交 0 · 项目终止/);
  assert.match(payload.lines[1].Notes,/【取消交付】2026-12-26 17:00:00 · 需求 4 → 0 · 已交 0 · 取消 4 · 剩余待交 0 · 项目终止/);
  assert.equal(partial.Requested_Qty,11);
  assert.equal(open.Line_Status,'Open');
  assert.equal(done.Notes,'已完成');
  assert.equal(oldCancel.Notes,'历史取消');
  assert.throws(()=>cancelOrderRemaining(d,'ORD-BATCH','  ',''),/填写取消原因/);
  const allOpen={...d,Order_Master:[{...o,Status:'Open'}],Order_Line:[{...open,Order_Line_ID:'a'},{...open,Order_Line_ID:'b'}]};
  const all=cancelOrderRemaining(allOpen,'ORD-BATCH','需求取消','2026-12-26 17:01:00');
  assert.equal(all.order.Status,'Cancelled');
  assert.ok(all.lines.every(l=>l.Line_Status==='Cancelled'&&l.Requested_Qty===0&&l.Notes.includes('【取消交付】')));
  assert.throws(()=>cancelOrderRemaining({...d,Order_Line:[done]},'ORD-BATCH','原因',''),/没有可取消/);
});
test('跨订单合并相同用途，保留各自单号，空用途不跨单合并',()=>{
  const d={...data,Order_Master:[order,...['B','C','D'].map(id=>({...order,Order_ID:id,Purpose_Background:id==='C'?order.Purpose_Background:'',External_Order_No:'PO-'+id}))]};
  d.Order_Line=d.Order_Master.map(o=>({...line,Order_ID:o.Order_ID,Order_Line_ID:o.Order_ID}));
  const html=sheet(reminders(d,['A','B','C','D'],'2026-12-26')[0],'2026-12-26');
  assert.equal(html.match(/rowspan="2"/g).length,1);
  assert.equal(html.match(/rowspan="1"/g).length,2);
  assert.match(html,/&lt;验证&gt;/);
  assert.match(html,/>A<\/td>/);
  assert.match(html,/PO-C/);
  assert.doesNotMatch(html,/TBD|分批<\/td>/);
});

test('取消前原始需求字段与正则日志双重校验：多次部分取消保留首次值，不一致或缺失直接拦截',()=>{
  const baseLine={Order_Line_ID:'OL-DUAL',Order_ID:'A',Item_ID:'I',Requested_Qty:11,Fulfilled_Qty:6,Line_Status:'Partial',Planned_Date:'2026-12-20',Notes:''};
  const d0={...data,Order_Master:[{...order,Status:'Partial'}],Order_Line:[baseLine]};
  const first=cancellation(d0,'OL-DUAL',3,'首次缩量','2026-12-26 15:00:00');
  assert.equal(first.lines[0].Original_Requested_Qty,11);
  assert.equal(first.lines[0].Requested_Qty,8);
  const d1={...d0,Order_Master:[first.order],Order_Line:first.lines};
  const second=cancellation(d1,'OL-DUAL',2,'二次缩量','2026-12-26 16:00:00');
  assert.equal(second.lines[0].Original_Requested_Qty,11);
  assert.equal(second.lines[0].Requested_Qty,6);
  const d2={...d0,Order_Master:[second.order],Order_Line:second.lines};
  const okRow=reminders(d2,['OL-DUAL'],'2026-12-27')[0][0];
  assert.equal(okRow.requested,11);
  assert.equal(okRow.cancelledPending,5);
  // 字段与日志不一致 -> 阻断
  const mismatch={...d2,Order_Line:[{...second.lines[0],Original_Requested_Qty:10}]};
  assert.throws(()=>reminders(mismatch,['OL-DUAL'],'2026-12-27'),/校验不一致/);
  // 有取消日志但字段为空 -> 阻断
  const missingField={...d2,Order_Line:[{...second.lines[0],Original_Requested_Qty:''}]};
  assert.throws(()=>reminders(missingField,['OL-DUAL'],'2026-12-27'),/校验不一致/);
  // 有字段但无取消日志 -> 阻断
  const missingLog={...d2,Order_Line:[{...baseLine,Original_Requested_Qty:11,Notes:'手工备注'}]};
  assert.throws(()=>reminders(missingLog,['OL-DUAL'],'2026-12-27'),/校验不一致/);
});
