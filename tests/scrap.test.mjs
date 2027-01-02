import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createMockData} from '../src/mock.js';
import {renderActionDrawer} from '../src/components/actionDrawer.js';
import {fixedLocations,placeQty,matchesPlace} from '../src/warehouse.js';
import {computeInventoryModel} from '../src/model.js';
import {checkTransfer} from '../src/transfer.js';
let seq=0;
const gas={Utilities:{getUuid:()=>String(++seq),formatDate:()=> '2027-01-02'}};
vm.runInNewContext(readFileSync('gas/Code.gs','utf8')+';this.tables=TABLES;',gas);
const p={Movement_Type:'202_INTERNAL_MOVE',From_Location:'主仓库',To_Location:'报废仓',Qty:2,Item_ID:'I',Lot_Spec_Tag:'A',Notes:'损坏',Txn_Date:'2027-01-02'};
function seed(){
 const data=createMockData();
 data.Item_Master=[{Item_ID:'I',Item_Name:'模组',Item_Type:'PART'}];
 data.Inventory_Ledger=[{Ledger_ID:'LED-001',Item_ID:'I',Location_Holder:'主仓库',Qty_Delta:3,Lot_Spec_Tag:'A'}];
 const db={requests:[],useApi:true,tables:{}};
 for(const [k,h] of Object.entries(gas.tables))db.tables[k]=gas.buildMemoryTable_(k,1,h,[h,...(data[k]||[]).map(r=>h.map(x=>r[x]??''))]);
 return {db,data};
}
test('报废只作调入目标，独立统计，不误归个人仓',()=>{
 const {data,db}=seed();
 assert.ok(!fixedLocations(data).includes('报废仓'));
 assert.equal(matchesPlace('报废仓','PERSONAL'),false);
 assert.equal(renderActionDrawer('transfer',data,{}).match(/value="报废仓"/g)?.length,1);
 assert.throws(()=>checkTransfer(data,{...p,Notes:''},[p]),/原因/);
 const {ledger}=gas.recordTransferOrAdjust_(db,p);
 assert.deepEqual(Array.from(ledger,r=>r.Qty_Delta),[-2,2]);
 assert.ok(ledger.every(r=>r.Business_Type==='SCRAP_MOVE'&&r.Lot_Spec_Tag==='A'&&r.Movement_Group_ID===ledger[0].Movement_Group_ID));
 data.Inventory_Ledger.push(...ledger);
 const entry=computeInventoryModel(data).byItemMap.get('I');
 assert.deepEqual([entry.localQty,entry.totalQty,placeQty(entry,'报废仓'),placeQty(entry,'PERSONAL')],[1,3,2,0]);
});
test('报废禁止旁路和超额，误报成组冲销',()=>{
 const {db}=seed();
 for(const change of [{Notes:' '},{Qty:4},{From_Location:'个人借用仓'},{Ref_Order_ID:'O'}])
  assert.throws(()=>gas.recordTransferOrAdjust_(db,{...p,...change}));
 const {ledger}=gas.recordTransferOrAdjust_(db,p);
 for(const n of [-1,1])assert.throws(()=>gas.appendDbLedgerRows_(db,[{...ledger[1],Movement_Type:'401_ADJUST',Qty_Delta:n}]));
 assert.throws(()=>gas.recordTransferOrAdjust_(db,{...p,From_Location:'报废仓',To_Location:'实验室'}));
 assert.throws(()=>gas.updateLedgerMeta_(db,{Ledger_ID:ledger[0].Ledger_ID,Lot_Spec_Tag:'B'}));
 gas.reverseLedgerEntry_(db,{Ledger_ID:ledger[1].Ledger_ID,Reason:'误报'});
 assert.equal(db.tables.Inventory_Ledger.rows.length,5);
 assert.throws(()=>gas.disposeScrap_(db,{Ledger_ID:ledger[1].Ledger_ID,Qty:1,Reason:'回收'}));
});
test('处置按原凭证限额，已处置不可冲销，其他同批余额不能替代',()=>{
 const {db}=seed();
 const {ledger}=gas.recordTransferOrAdjust_(db,p);
 gas.recordTransferOrAdjust_(db,{...p,Qty:1});
 const d={Ledger_ID:ledger[1].Ledger_ID,Reason:'回收',Qty:1};
 gas.disposeScrap_(db,d);
 assert.throws(()=>gas.disposeScrap_(db,{...d,Qty:2}));
 assert.throws(()=>gas.reverseLedgerEntry_(db,{Ledger_ID:ledger[0].Ledger_ID,Reason:'误报'}));
 assert.equal(db.tables.Inventory_Ledger.rows.at(-1).data.Qty_Delta,-1);
});
test('实验室多行报废按批合并校验，禁用仓位与重复超额均拒绝',()=>{
 const {db}=seed();
 db.tables.Inventory_Ledger.rows[0].data.Location_Holder='实验室';
 const line={Item_ID:'I',Qty:1,Lot_Spec_Tag:'A'};
 const batch={...p,From_Location:'实验室',Items:[line,line]};
 assert.throws(()=>gas.recordTransferBatch_(db,{...batch,Items:[line,{...line,Qty:3}]}));
 assert.equal(db.tables.Inventory_Ledger.rows.length,1);
 assert.equal(gas.recordTransferBatch_(db,batch).ledger.length,4);
 db.tables.Location_Master.rows.find(e=>e.data.Location_Name==='报废仓').data.Enabled=false;
 assert.throws(()=>gas.recordTransferOrAdjust_(db,{...batch,Items:undefined,Qty:1}),/报废仓/);
});

test('5.2 正式看板迁移一次批量写入，重复运行无变更，冲突停止',()=>{
 const rows=[gas.tables.Location_Master,...createMockData().Location_Master.filter(r=>r.Location_Type!=='SCRAP').map(r=>gas.tables.Location_Master.map(k=>r[k]))];
 const headers=['Total_Stock','Main_Warehouse_Stock','External_Or_Lab_Stock','','','','','','','Personal_Stock',''];
 const formulas={I4:'=ARRAYFORMULA(IF(A4:A="","",G4:G-H4:H))'};
 let batches=0,locked=false;
 const loc={getSheetId:()=>1,getDataRange:()=>({getValues:()=>rows})};
 const view={getSheetId:()=>2,getRange:a=>({getValues:()=>[headers],getFormula:()=>formulas[a],isBlank:()=>!headers[10]})};
 gas.LockService={getScriptLock:()=>({waitLock(){locked=true},releaseLock(){locked=false}})};
 gas.PropertiesService={getScriptProperties:()=>({getProperty:()=> 'test'})};
 gas.SpreadsheetApp={openById:()=>({getSheetByName:n=>n==='Location_Master'?loc:view})};
 gas.Sheets={Spreadsheets:{batchUpdate({requests}){
   batches++;
   for(const {updateCells:c} of requests){
     const values=Array.from(c.rows[0].values,v=>Object.values(v.userEnteredValue)[0]);
     if(c.start.sheetId===1)rows.push(values);
     else if(c.start.rowIndex===2)headers[10]=values[0];
     else formulas[c.start.columnIndex===8?'I4':'Q4']=values[0];
   }
 }}};
 assert.equal(gas.migrateAllocation52().changes,4);
 assert.deepEqual(rows.at(-1),['LOC-005','报废仓','SCRAP',false,true]);
 assert.match(formulas.I4,/G4:G-H4:H-Q4:Q/);
 assert.match(formulas.Q4,/报废仓/);
 assert.equal(gas.migrateAllocation52().changes,0);
 formulas.I4='=1';
 assert.throws(()=>gas.migrateAllocation52(),/未写入/);
 assert.equal(batches,1);
 assert.equal(locked,false);
});
test('旧 GAS 拦截报废，升级后网络失败不虚增实物、不进离线重放队列',async()=>{
 const {createStore}=await import('../src/store.js');
 const calls=[];
 const store=createStore(()=>{},{initialConfig:{gasUrl:'https://example.test/exec',token:'test'},callGas:async(config,action,body,id)=>{calls.push({body,id});throw Error('network timeout')}});
 store.state.data=seed().data;
 store.state.schemaVersion='5.1';
 await assert.rejects(store.mutate('recordTransferOrAdjust',p),/5\.2/);
 assert.equal(calls.length,0);
 store.state.schemaVersion='5.2';
 await assert.rejects(store.mutate('recordTransferOrAdjust',p),/timeout/);
 assert.equal(calls.length,2);
 assert.ok(calls[0].id);
 assert.deepEqual(calls[0],calls[1]);
 assert.equal(store.state.queue.length,0);
 assert.equal(store.state.data.Inventory_Ledger.length,1);
});
