import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {normalizeCatalog} from '../src/store.js';
import {callGas} from '../src/api.js';
const ctx={Utilities:{formatDate:()=> '2026-12-24'},Session:{getScriptTimeZone:()=> 'Asia/Shanghai'}};
vm.runInNewContext(readFileSync('gas/Code.gs','utf8')+';this.h=TABLES.Item_Master;',ctx);
const load=(a,b)=>ctx.readSheetTable_('Item_Master',4,ctx.h,[[a,b,...ctx.h.slice(2)],['ITM-080','PCBA-01','主板']]);
for(const pair of [['Item_ID','Part_Number'],['Part_Number','Drawing_Number']]){
 test('stable A/B reads, updates and appends '+pair.join('/'),()=>{
  const t=load(...pair),db={tables:{Item_Master:t},useApi:true,requests:[]};
  assert.equal(t.byId.get('ITM-080').data.Drawing_Number,'PCBA-01');
  ctx.saveItem_(db,{item:{Item_ID:'ITM-080',Item_Name:'主板',Drawing_Number:'X\nY',Record_Version:1}});
  const cells=db.requests[0].updateCells.rows[0].values;
  assert.deepEqual(Array.from(cells.slice(0,3),x=>x.userEnteredValue.stringValue),['ITM-080','X\nY','主板']);
  assert.equal(cells.length,17);
  const saved=ctx.saveItem_(db,{item:{Item_Name:'其他主板',Part_Number:'X\nY'}}).item;
  assert.equal(saved.Item_ID,'ITM-081');
  assert.equal(saved.Drawing_Number,'X\nY');
  assert.equal(ctx.saveItem_(db,{item:{Item_Name:'无图纸'}}).item.Item_ID,'ITM-082');
 });
}
test('mixed headers fail closed',()=>{
 for(const pair of [['Part_Number','Part_Number'],['Item_ID','Drawing_Number'],['Drawing_Number','Part_Number']])
   assert.throws(()=>load(...pair),/表头/);
});
test('legacy snapshots and save payloads preserve item identity',async t=>{
 const row={Item_ID:'ITM-080',Part_Number:'X'};
 normalizeCatalog({Item_Master:[row]});
 assert.deepEqual(row,{Item_ID:'ITM-080',Drawing_Number:'X'});
 t.mock.method(globalThis,'fetch',async (_,opts)=>{
  const sent=JSON.parse(opts.body).payload.item;
  assert.deepEqual(sent,{Item_ID:'ITM-080',Part_Number:'X'});
  return {ok:true,json:async()=>({ok:true,result:{item:sent}})};
 });
 assert.equal((await callGas({},'saveItem',{item:row})).result.item.Drawing_Number,'X');
});
