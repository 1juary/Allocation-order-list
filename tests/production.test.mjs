import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {productionLines} from '../src/production.js';

test('GAS production: isolated stock, retry, consumption, partial return, loss and closure',()=>{
 const gas=readFileSync('gas/Code.gs','utf8');
 assert.ok(gas.replaceAll('\r','').trim().endsWith(readFileSync('src/production.js','utf8').replaceAll('export function','function').replaceAll('\r','').trim()));
 const ctx={};
 vm.runInNewContext(gas+'\nthis.schema=TABLES;',ctx);
 const seed={
 Location_Master:[{Location_ID:'P',Location_Name:'产线仓',Location_Type:'PRODUCTION',Enabled:true}],
 Item_Master:[{Item_ID:'C',Item_Type:'SEMI'}],
 Order_Master:[{Order_ID:'O',Order_Category:'PRODUCTION',Status:'Open',Production_Location:'产线仓',Record_Version:1}],
 Order_Line:['A','B'].map(id=>({Order_ID:'O',Order_Line_ID:id,Item_ID:id,Requested_Qty:5,Fulfilled_Qty:0})),
 Inventory_Ledger:['A','B'].map(id=>({Item_ID:id,Location_Holder:'主仓库',Lot_Spec_Tag:'X',Qty_Delta:5}))
 };
 const db={tables:{},requests:[],useApi:true};
 for(const [name,h] of Object.entries(ctx.schema))
   db.tables[name]=ctx.buildMemoryTable_(name,1,h,[h,...(seed[name]||[]).map(r=>h.map(k=>r[k]??''))]);
 const item=(line,qty,tag='X')=>({line,qty,tag});
 const run=(op,version,items=[],more={})=>ctx.recordProduction_(db,{order:'O',date:'2026-12-22',op,version,items,group:'G'+version,...more});
 const remaining=()=>Array.from(productionLines(ctx.exportDbSnapshot_(db).data,db.tables.Order_Master.rows[0].data),x=>x.left);
 assert.throws(()=>run('issue',1,[item('A',6)]),/不足/);
 run('issue',1,[item('A',5),item('B',5)]);
 assert.equal(run('issue',1).deduplicated,true);
 assert.deepEqual(remaining(),[5,5]);
 assert.throws(()=>run('return',2,[item('A',1,'Y')]),/余量/);
 run('finish',2,[item('A',4),item('B',4)],{output:'C',qty:4});
 run('return',3,[item('A',1)]);
 assert.deepEqual(remaining(),[0,1]);
 assert.throws(()=>run('close',4),/余料/);
 assert.throws(()=>run('loss',4,[item('B',1)]),/原因/);
 run('loss',4,[item('B',1)],{notes:'破损'});
 run('close',5);
 assert.equal(db.tables.Order_Master.rows[0].data.Status,'Done');
 const main=id=>db.tables.Inventory_Ledger.rows.reduce((n,{data:r})=>n+(r.Location_Holder==='主仓库'&&r.Item_ID===id?Number(r.Qty_Delta):0),0);
 assert.deepEqual(['A','B','C'].map(main),[1,0,4]);
});
