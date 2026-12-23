import test from 'node:test';
import assert from 'node:assert/strict';
import {orderProgress} from '../src/orderProgress.js';
import {ledgerStamp,sortLedgerDesc} from '../src/model.js';

test('business day, Shanghai recording seconds and historical date fallback',()=>{
 const r={Txn_Date:'2026-12-23',Created_At:'2026-12-23T09:44:17.648Z'};
 assert.equal(ledgerStamp(r),'2026-12-23 17:44:17');
 assert.equal(ledgerStamp({Txn_Date:r.Txn_Date}),r.Txn_Date);
 const late={...r,Txn_Date:'2026-12-22'};
 assert.match(ledgerStamp(late),/录入 2026-12-23 17:44:17/);
 assert.equal(sortLedgerDesc([r,late,{...r,Created_At:'2026-12-23 17:44:16'}])[0],r);
});

const line={Order_ID:'O',Order_Line_ID:'L',Requested_Qty:5,Fulfilled_Qty:5,Item_ID:'A'};
const move=(Movement_Type,Qty_Delta,Location_Holder='产线仓')=>({Ref_Order_ID:'O',Ref_Order_Line_ID:'L',Item_ID:'A',Movement_Type,Qty_Delta,Location_Holder});
test('issued is cumulative while assembly, returns and losses reduce order balance',()=>{
 const data={Order_Line:[line],Inventory_Ledger:[move('601',5),move('602',-1),move('603',-2),move('605',-1),{...move('604_PROD_IN',2,'主仓库'),Item_ID:'B'}, {...move('601',8),Ref_Order_ID:'other'}]};
 const p=orderProgress(data,{Order_ID:'O',Order_Category:'PRODUCTION'},[line],{A:{Unit:'件'},B:{Unit:'台'}});
 assert.match(p.summary,/产线余料 1件 · 完工入库 2台/);
 assert.deepEqual(p.metrics(line),[['计划',5],['累计已领',5],['组装',2],['已退',1],['损耗',1],['产线剩余',1,true]]);
});
test('lab stock is distinct from transfers',()=>{
 const p=orderProgress({Inventory_Ledger:[move('202_INTERNAL_MOVE',5,'实验室')]},{Order_ID:'O',Order_Category:'INTERNAL'},[line],{});
 assert.deepEqual(p.metrics(line,{lots:[{loc:'实验室',qty:3},{loc:'主仓库',qty:8}]}),[['计划',5],['累计调拨',5],['待调拨',0,true],['实验室现存（全部单据）',3]]);
});
