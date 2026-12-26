import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createMockData} from '../src/mock.js';
import {renderDashboardView} from '../src/views/dashboardView.js';
import {fixedLocations,internalTargetLocations,placePicker} from '../src/warehouse.js';

const gas={Utilities:{getUuid:()=> 'fake'}};
vm.runInNewContext(readFileSync('gas/Code.gs','utf8')+';this.tables=TABLES;',gas);
function database(seed){
  const db={requests:[],useApi:true,tables:{},receipts:[]};
  for(const [k,h] of Object.entries(gas.tables))
    db.tables[k]=gas.buildMemoryTable_(k,1,h,[h,...(seed[k]||[]).map(r=>h.map(x=>r[x]??''))]);
  return db;
}
const row=(who,n,id='I')=>({Ledger_ID:'LED-00'+n,Item_ID:id,Location_Holder:'个人借用仓',Holder_Person:who,Qty_Delta:n,Lot_Spec_Tag:'X'});
test('姓名不能进入仓位，内部领用限实验室和个人借用仓',()=>{
  const data={Location_Master:['甲','实验室','个人借用仓','主仓库','产线仓'].map(Location_Name=>({Location_Name,Enabled:true}))};
  assert.deepEqual(fixedLocations(data),['主仓库','实验室','个人借用仓']);
  assert.deepEqual(internalTargetLocations(data),['实验室','个人借用仓']);
  assert.ok(!placePicker(data,'ledger','exact:甲').includes('甲'));
  const db=database({...data,Partner_Master:[{Partner_ID:'P',Partner_Type:'Internal_Loc',Partner_Name:'实验室'}]});
  assert.equal(gas.internalDestination_(db,'P'),'实验室');
  assert.throws(()=>gas.saveOrder_(db,{order:{Order_Category:'INTERNAL',Partner_ID:'甲',Our_DRI:'乙'}}),/实验室/);
  assert.throws(()=>gas.appendDbLedgerRows_(db,[{Location_Holder:'甲',Qty_Delta:1}]),/固定/);
});
test('同料同批分人显示',()=>{
  const d=createMockData(),id=d.Item_Master[0].Item_ID;
  d.Inventory_Ledger=[row('甲',2,id),row('乙',7,id)];
  for(const [name,n] of [['甲',2],['乙',7]]){
    const html=renderDashboardView(d,{filters:{location:'holder:'+name,stockScope:'all'}});
    assert.match(html,new RegExp('class="stock-num"[^>]*>\\s*'+n+'\\s*<'));
  }
});
test('借用归还分人校验且成对记账',()=>{
  const db=database({Inventory_Ledger:[row('甲',2),row('乙',7)]});
  const move=(Holder_Person,Qty)=>gas.recordTransferOrAdjust_(db,{Movement_Type:'202_INTERNAL_MOVE',Item_ID:'I',Lot_Spec_Tag:'X',Txn_Date:'2026-12-26',From_Location:'个人借用仓',To_Location:'主仓库',Holder_Person,Qty});
  assert.throws(()=>move('',1),/领用人/);
  assert.throws(()=>move('甲',3),/不足/);
  assert.equal(db.requests.length,0);
  const {ledger}=move('甲',2);
  assert.equal(ledger.length,2);
  assert.ok(ledger.every(r=>r.Holder_Person==='甲'));
  assert.equal(ledger[0].Qty_Delta+ledger[1].Qty_Delta,0);
});
