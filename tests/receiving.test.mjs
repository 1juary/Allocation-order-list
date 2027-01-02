import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {pendingReceipts,checkReceipt,possibleRepeat} from '../src/receiving.js';

const code=readFileSync('gas/Code.gs','utf8').replaceAll('\r','');
const item={Item_ID:'A',Ref_Order_ID:'PO',Ref_Order_Line_ID:'L',Qty:10};
const receipt={Partner_ID:'P',Txn_Date:'2026-12-28',Movement_Type:'101_PO_IN',Items:[item]};
function seed(){
  return {
    Item_Master:[{Item_ID:'A'},{Item_ID:'B'}],Partner_Master:[{Partner_ID:'P',Partner_Name:'供应商'}],
    Order_Master:[{Order_ID:'PO',Order_Category:'PO_SUPPLIER',Partner_ID:'P',Status:'Open'}],
    Order_Line:[{Order_ID:'PO',Order_Line_ID:'L',Item_ID:'A',Requested_Qty:25,Fulfilled_Qty:0,Line_Status:'Open'}]
  };
}
function backend(){
  const ctx={Utilities:{formatDate:()=>receipt.Txn_Date,getUuid:()=> 'fake',base64EncodeWebSafe:v=>v.join('')}};
  vm.runInNewContext(code+';this.tables=TABLES;',ctx);
  const data=seed(),db={requests:[],useApi:true,tables:{},receipts:[]};
  for(const [k,h] of Object.entries(ctx.tables))
    db.tables[k]=ctx.buildMemoryTable_(k,1,h,[h,...(data[k]||[]).map(r=>h.map(x=>r[x]??''))]);
  let stored,batches=0;
  Object.assign(ctx,{
    PropertiesService:{getScriptProperties:()=>({getProperty:()=> 'test'})},
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
    hash_:s=>[...s],openDb_:()=>db,
    Sheets:{Spreadsheets:{Values:{get:()=>({values:[[stored]]})},batchUpdate:({requests})=>{
      batches++;
      const row=requests.at(-1).appendCells.rows.at(-1).values.map(v=>v.userEnteredValue.stringValue);
      db.receipts.push(row.slice(0,3));stored=row[3];
    }}}
  });
  return {submit:(requestId,payload=receipt)=>ctx.dispatch_({token:'test',action:'recordInbound',payload:{...payload,Stock_Model:56,Items:payload.Items.map(i=>({...i,Structured_Receipt:true}))},requestId}),batches:()=>batches};
}
test('25 件分批收 10 + 15，重试同请求只记一次，收齐后不再推荐',()=>{
  const {submit,batches}=backend();
  const first=submit('one').data;
  assert.equal(first.Order_Line[0].Fulfilled_Qty,10);
  assert.equal(first.Order_Master[0].Status,'Partial');
  assert.equal(pendingReceipts(first)[0].remaining,15);
  assert.ok(possibleRepeat(first,receipt));
  const replay=submit('one');
  assert.ok(replay.deduplicated);
  assert.equal(replay.data.Inventory_Ledger.length,1);
  assert.equal(replay.data.Inventory_Ledger[0].Qty_Delta,10);
  assert.throws(()=>submit('over',{...receipt,Items:[{...item,Qty:16}]}),/待收/);
  const second=submit('two',{...receipt,Items:[{...item,Qty:15}]}).data;
  assert.equal(second.Order_Master[0].Status,'Done');
  assert.equal(second.Inventory_Ledger.reduce((n,r)=>n+r.Qty_Delta,0),25);
  assert.equal(pendingReceipts(second).length,0);
  assert.throws(()=>submit('three'),/收齐/);
  assert.equal(batches(),2);
});
test('同一明细拆行合计校验，未关联行只加自己的库存',()=>{
  const {submit,batches}=backend();
  assert.throws(()=>submit('a',{...receipt,Items:[item,item,item]}),/合计 30/);
  assert.equal(batches(),0);
  const data=submit('b',{...receipt,Items:[item,{Item_ID:'B',Qty:5}]}).data;
  assert.equal(data.Inventory_Ledger.length,2);
  assert.equal(data.Inventory_Ledger[1].Ref_Order_Line_ID,'');
  assert.equal(data.Order_Line[0].Fulfilled_Qty,10);
});
test('限制采购范围，防止供应商、物料、明细串单及退货误记',()=>{
  const d=seed();
  d.Order_Master[0].Order_Category='PO_ADHOC';
  assert.equal(pendingReceipts(d).length,1);
  for(const p of [{Partner_ID:'other'},{Movement_Type:'103_RETURN_IN'},{Items:[{...item,Item_ID:'B'}]},
    {Items:[{...item,Qty:0}]},{Items:[{...item,Ref_Order_ID:'other'}]},
    {Ref_Order_Line_ID:'L',Items:[item,{Item_ID:'B',Qty:5}]}])assert.throws(()=>checkReceipt(d,{...receipt,...p}));
  d.Order_Line[0].Line_Status='Cancelled';
  assert.equal(pendingReceipts(d).length,0);
  assert.throws(()=>checkReceipt(d,receipt));
  d.Order_Line[0].Line_Status='Open';
  d.Order_Master[0].Order_Category='SO_FORMAL';
  assert.equal(pendingReceipts(d).length,0);
  assert.throws(()=>checkReceipt(d,receipt));
});
test('GAS 与工作台收货校验一致',()=>{
  assert.ok(code.includes(readFileSync('src/receiving.js','utf8').replaceAll('\r','').split('export function pendingReceipts')[0].replace('export function','function').trim()));
});

test('未关联入库后从订单重复录入同日同量，或运单号重复，提示核对',()=>{
  const data={Inventory_Ledger:[{Movement_Type:'101_PO_IN',Txn_Date:receipt.Txn_Date,Item_ID:'A',Qty_Delta:10,Shipment_ID:'S'}],
    Shipment_Header:[{Shipment_ID:'S',Direction:'INBOUND',Tracking_No:'TR1'}]};
  assert.ok(possibleRepeat(data,receipt));
  const next={...receipt,Txn_Date:'2026-12-29'};
  assert.equal(possibleRepeat(data,next),undefined);
  assert.ok(possibleRepeat(data,{...next,Tracking_No:'TR1'}));
});

test('已冲销收料不再触发同日等量重复提示',()=>{
  const original={Ledger_ID:'A1',Item_ID:'A',Txn_Date:receipt.Txn_Date,Movement_Type:'101_PO_IN',Qty_Delta:10};
  const data={Inventory_Ledger:[original]};
  assert.ok(possibleRepeat(data,receipt));
  data.Inventory_Ledger.push({Business_Type:'REVERSAL',Related_Ledger_ID:'A1',Qty_Delta:-10});
  assert.equal(possibleRepeat(data,receipt),undefined);
  data.Inventory_Ledger.pop();
  original.Notes='[已冲销]';
  assert.equal(possibleRepeat(data,receipt),undefined);
});
