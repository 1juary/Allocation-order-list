import test from 'node:test';
import assert from 'node:assert/strict';
import {pending,reminders,message} from '../src/components/reminder.js';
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

test('purchase view exposes only eligible lines in selection mode',()=>{
  const filters={orderCategory:'PO_SUPPLIER',orderStatus:'ALL',orderView:'table'};
  const render=()=>renderOrdersView(data,{filters,scope:'ALL'});
  assert.match(render(),/生成催交单/);
  filters.dnKind='in';
  filters.dnSelectMode=true;
  assert.equal(render().match(/data-dn-toggle-line=/g)?.length,6);
});
