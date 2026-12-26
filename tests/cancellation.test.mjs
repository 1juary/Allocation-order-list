import test from 'node:test';
import assert from 'node:assert/strict';
import {cancellation} from '../src/cancellation.js';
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
  const b=cancellation(d,'1',2,'停供','13:00');
  assert.equal(b.order.Status,'Done');
  assert.match(b.lines[0].Notes,/分批[\s\S]+缩量[\s\S]+停供/);
  assert.equal(pending(b.order,b.lines[0]),false);
  const closed=reminders({...d,Order_Line:b.lines,Order_Master:[b.order]},['1'],'2026-12-26')[0][0];
  assert.equal(closed.cancelled,true);
  assert.equal(closed.qty,0);
  assert.match(sheet([closed],'2026-12-26'),/reminder-demand is-cancelled">取消<\/td>/);
  assert.equal(line.Requested_Qty,10);
  for(const n of [0,-1,1.5,5])assert.throws(()=>cancellation(data,'1',n,'原因',''));
  assert.throws(()=>cancellation(data,'1',1,' ',''));
});
test('全部未交取消，不影响同单其他明细',()=>{
  const fresh={...line,Fulfilled_Qty:0,Line_Status:'Open'};
  const d={...data,Order_Line:[fresh]};
  assert.equal(cancellation(d,'1',10,'停供','').order.Status,'Cancelled');
  d.Order_Line.push({...line,Order_Line_ID:'2'});
  const a=cancellation(d,'1',10,'停供','');
  assert.equal(a.order.Status,'Partial');
  assert.equal(a.lines[0].Line_Status,'Cancelled');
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
