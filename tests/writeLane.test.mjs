import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createWriteLane,guardsFor} from '../src/writeLane.js';
import {createStore} from '../src/store.js';

test('two writes serialize, duplicate click joins, retry keeps original ID',async()=>{
  const ids=[],end=[];
  const lane=createWriteLane(async(a,p,id)=>{
    ids.push(id);
    if(ids.length===1)throw Error('reply lost');
    return id;
  });
  const run=(n,id)=>lane.run('saveItem',{n},id,{},()=> (err,r)=>end.push(r));
  const first=run(1,'A');
  assert.equal(first,run(1,'B'));
  await Promise.all([first,run(2,'C')]);
  assert.deepEqual(ids,['A','A','C']);
  assert.deepEqual(end,['A','C']);
});

test('live write keeps confirmed inventory until ack and ignores late refresh',async()=>{
  const calls=[];
  const store=createStore(()=>{}, {initialConfig:{token:'demo',gasUrl:'mock'},callGas:()=>new Promise(resolve=>calls.push(resolve))});
  store.state.schemaVersion='2.7';
  const refresh=store.refresh();
  const save=store.mutate('savePartner',{Partner_Name:'A'});
  await Promise.resolve();
  assert.equal(store.state.syncing,true);
  calls[1]({data:{Partner_Master:[{Partner_Name:'A'}]}});
  await save;
  calls[0]({data:{Partner_Master:[]}});
  await refresh;
  assert.equal(store.state.data.Partner_Master[0].Partner_Name,'A');
  assert.equal(store.state.syncing,false);
});

function backend(){
  const ctx={};
  vm.runInNewContext(readFileSync('gas/Code.gs','utf8')+';this.tables=TABLES;',ctx);
  const db={requests:[],useApi:true,tables:{},receipts:[]};
  for(const [k,h] of Object.entries(ctx.tables))db.tables[k]=ctx.buildMemoryTable_(k,1,h,[h]);
  return {ctx,db};
}
test('changed version, changed line and same-item inventory conflict, unrelated inventory allowed',()=>{
  const {ctx,db}=backend();
  const data={Item_Master:[{Item_ID:'A',Record_Version:2}],Inventory_Ledger:[],Order_Line:[{Order_Line_ID:'L',Item_ID:'A',Requested_Qty:2}]};
  db.tables.Item_Master.byId.set('A',{data:data.Item_Master[0]});
  db.tables.Order_Line.byId.set('L',{data:data.Order_Line[0]});
  const g=guardsFor(data,'recordInbound',{item:'A',line:'L'});
  const check=()=>ctx.checkWriteGuards_(db,g);
  db.tables.Inventory_Ledger.rows.push({data:{Item_ID:'B',Ledger_ID:'X'}});
  check();
  db.tables.Item_Master.byId.get('A').data.Record_Version++;
  assert.throws(check,/已变化/);
  db.tables.Item_Master.byId.get('A').data.Record_Version--;
  db.tables.Order_Line.byId.get('L').data={...data.Order_Line[0],Requested_Qty:3};
  assert.throws(check,/已变化/);
  db.tables.Order_Line.byId.get('L').data=data.Order_Line[0];
  db.tables.Inventory_Ledger.rows.push({data:{Item_ID:'A',Ledger_ID:'Y'}});
  assert.throws(check,/已变化/);
});

test('one atomic batch, replay after lost response, mismatched payload and missing API fail closed',()=>{
  const {ctx,db}=backend();
  let batches=0,writes=0,stored;
  Object.assign(ctx,{
    PropertiesService:{getScriptProperties:()=>({getProperty:()=> 'test'})},
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
    hash_:s=>[...s],Utilities:{base64EncodeWebSafe:v=>v.join('')},
    openDb_:()=>db,savePartner_:()=>{writes++;db.requests.push({updateCells:{}});return {partner:{Partner_ID:'P'}}},
    Sheets:{Spreadsheets:{Values:{get:()=>({values:[[stored]]})},batchUpdate:({requests})=>{
      batches++;
      assert.equal(requests.length,3);
      assert.ok(requests[0].updateCells&&requests[1].addSheet.properties.hidden);
      const row=requests[2].appendCells.rows[1].values.map(v=>v.userEnteredValue.stringValue);
      db.receipts.push(row.slice(0,3));stored=row[3];
    }}}
  });
  const submit=(name='A')=>ctx.dispatch_({token:'test',action:'savePartner',payload:{name},requestId:'req'});
  submit();
  assert.equal(submit().deduplicated,true);
  assert.throws(()=>submit('B'),/已保存其他内容/);
  db.useApi=false;
  assert.throws(()=>submit(),/Sheets/);
  assert.equal(batches,1);assert.equal(writes,1);
});

test('production waits for the current bootstrap and rechecks a stale deployment',async()=>{
  const calls=[];
  const store=createStore(()=>{}, {initialConfig:{token:'demo',gasUrl:'mock'},callGas:()=>new Promise(resolve=>calls.push(resolve))});
  store.refresh();
  const opening=store.ensureProductionVersion();
  assert.equal(calls.length,1);
  calls[0]({schemaVersion:'2.9',data:{}});
  assert.equal(await opening,true);
  assert.equal(store.state.schemaVersion,'2.9');
  const reopen=store.ensureProductionVersion();
  calls[1]({schemaVersion:'3.0',data:{}});
  assert.equal(await reopen,true);
  assert.equal(store.state.schemaVersion,'3.0');
  assert.equal(await store.ensureProductionVersion(),true);
  assert.equal(calls.length,2);
});
