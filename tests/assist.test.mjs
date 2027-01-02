import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../src/store.js';
import {copyDraft,topics,nextStep} from '../src/assist.js';
import {impact} from '../src/impact.js';
import {ORDER_CATEGORY_META} from '../src/model.js';

test('every category has a help shortcut and closed orders have no pending actions',()=>{
  for(const category of Object.keys(ORDER_CATEGORY_META)){
    if(category==='PO_ADHOC'){
      const help=topics.find(t=>t[1]==='inbound'&&t[2].includes('预登记待到货'));
      assert.ok(help,'零采兼容单据应引导到收料102或预登记，而不是从主入口再建自由零采单');
    }else assert.ok(topics.some(t=>t[1]===category),category);
    assert.doesNotMatch(nextStep({}, {Status:'Cancelled',Order_Category:category},[{}]),/button/);
  }
});
test('duplicate keeps only the editable new order fields',()=>{
  const draft=copyDraft({Order_ID:'a',Payment_Amount:100,Actual_Payment_Date:'x',External_Order_No:'PO',Status:'Done',Project_ID:'B'},
    [{Order_ID:'a',Order_Line_ID:'L',Item_ID:'1',Requested_Qty:5,Fulfilled_Qty:4,Planned_Date:'x'},
    {Order_ID:'a',Line_Status:'Cancelled'},{Order_ID:'b'}]);
  assert.deepEqual(JSON.parse(JSON.stringify(draft)),{order:{Project_ID:'B'},lines:[{Item_ID:'1',Requested_Qty:5}]});
});
test('simulated postings are isolated and preserve both sides of a transfer',()=>{
  const s=createStore(()=>assert.fail('preview notified'),{initialConfig:{}});
  const before=structuredClone(s.state.data);
  const Item_ID=before.Item_Master[0].Item_ID;
  const p={Item_ID,Qty:2,Movement_Type:'202_INTERNAL_MOVE',From_Location:'主仓库',To_Location:'实验室'};
  const preview=(a,b)=>s.previewLedger(a,b).map(x=>x.Qty_Delta);
  assert.deepEqual(preview('recordTransferOrAdjust',p),[-2,2]);
  assert.deepEqual(preview('recordTransferOrAdjust',{...p,Movement_Type:'401_ADJUST',Location_Holder:'主仓库',Qty:-2}),[-2]);
  assert.throws(()=>preview('recordTransferOrAdjust',{...p,Movement_Type:'401_ADJUST',Location_Holder:'主仓库',Lot_Spec_Tag:'新造标签'}),/有余额/);
  assert.deepEqual(preview('recordInbound',p),[2]);
  assert.deepEqual(preview('recordOutbound',{...p,Auto_Zero_In:true}),[2,-2]);
  assert.deepEqual(preview('recordAssembly',{Parent_Item_ID:Item_ID,Components:[p]}),[-2,1]);
  assert.deepEqual(preview('reverseLedgerEntry',{Ledger_ID:before.Inventory_Ledger[0].Ledger_ID}),[-before.Inventory_Ledger[0].Qty_Delta]);
  assert.match(impact(before,s.previewLedger('recordTransferOrAdjust',p)),/全仓总量不变/);
  assert.deepEqual(s.state.data,before);
});
