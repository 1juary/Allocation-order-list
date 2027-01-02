import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {productionLines} from '../src/production.js';

function fixture(){
 const gas=readFileSync('gas/Code.gs','utf8');
 const source=path=>readFileSync(path,'utf8').replaceAll('\r','').replaceAll('export function','function');
 const production=source('src/production.js');
 const recipe=source('src/finish.js').split('function allocateFinish')[0];
 assert.ok(gas.replaceAll('\r','').trim().endsWith((recipe+production.slice(production.indexOf('// Shared with Code.gs.'))).trim()));
 const ctx={};
 vm.runInNewContext(gas+'\nthis.schema=TABLES;',ctx);
 const seed={
 Location_Master:[{Location_ID:'P',Location_Name:'产线仓',Location_Type:'PRODUCTION',Enabled:true}],
 Item_Master:[{Item_ID:'C',Item_Type:'SEMI'},...['A','B','D'].map(Item_ID=>({Item_ID,Item_Type:'RAW'}))],
 Order_Master:[{Order_ID:'O',Order_Category:'PRODUCTION',Status:'Open',Production_Location:'产线仓',Record_Version:1}],
 Order_Line:['A','B'].map(id=>({Order_ID:'O',Order_Line_ID:id,Item_ID:id,Requested_Qty:5,Fulfilled_Qty:0})),
 Inventory_Ledger:['A','B','D'].map(id=>({Item_ID:id,Location_Holder:'主仓库',Lot_Spec_Tag:'X',Qty_Delta:5}))
 };
 const db={tables:{},requests:[],useApi:true};
 for(const [name,h] of Object.entries(ctx.schema))
   db.tables[name]=ctx.buildMemoryTable_(name,1,h,[h,...(seed[name]||[]).map(r=>h.map(k=>r[k]??''))]);
 const item=(line,qty,tag='历史未分类')=>({line,qty,tag});
 const run=(op,version,items=[],more={})=>ctx.recordProduction_(db,{order:'O',date:'2026-12-22',op,version,items,group:'G'+version,...more});
 const remaining=()=>Array.from(productionLines(ctx.exportDbSnapshot_(db).data,db.tables.Order_Master.rows[0].data),x=>x.left);
 const snapshot=()=>JSON.stringify({data:ctx.exportDbSnapshot_(db).data,requests:db.requests});
 return {ctx,db,run,item,remaining,snapshot};
}

test('GAS production: isolated stock, retry, consumption, partial return, loss and closure',()=>{
 const {db,run,item,remaining}=fixture();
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

test('one commit for finish plus partial return; failed validation and retries leave no writes',()=>{
 const {db,ctx,run,item,remaining,snapshot}=fixture();
 run('issue',1,[item('A',5),item('B',5)]);
 db.requests=[];
 const before=snapshot();
 const finish=returns=>run('finishReturn',2,[item('A',4),item('B',4)],{output:'C',qty:4,returns});
 assert.throws(()=>finish([item('A',1),item('B',2)]),/余量/);
 assert.throws(()=>finish([item('A',1,'Y')]),/余量/);
 assert.throws(()=>finish([item('A',1),item('A',1)]),/合并/);
 assert.equal(snapshot(),before);
 finish([item('A',1)]);
 assert.deepEqual(remaining(),[0,1]);
 const rows=db.tables.Inventory_Ledger.rows.map(e=>e.data).filter(r=>r.Movement_Group_ID==='G2');
 assert.deepEqual(Array.from(rows,r=>r.Qty_Delta),[-4,-4,4,-1,1]);
 const after=snapshot();
 assert.equal(finish([item('A',1)]).deduplicated,true);
 assert.equal(snapshot(),after);
 let commits=0;
 ctx.Sheets={Spreadsheets:{batchUpdate:({requests})=>{assert.ok(requests.length);commits++}}};
 ctx.commitDb_(db);
 assert.equal(commits,1);
});
test('full consumption allows zero returns and no extra return rows',()=>{
 const {db,run,item,remaining}=fixture();
 const all=[item('A',5),item('B',5)];
 run('issue',1,all);
 run('finishReturn',2,all,{output:'C',qty:5,returns:[]});
 assert.deepEqual(remaining(),[0,0]);
 assert.equal(db.tables.Inventory_Ledger.rows.filter(e=>e.data.Movement_Group_ID==='G2').length,3);
});

test('additional lots on the same order preserve the initial plan and commit once',()=>{
  const {db,run,item,remaining,snapshot}=fixture();
  run('issue',1,[item('A',5),item('B',2)]);
  run('return',2,[item('A',2)]);
  const notes={notes:'临时追加'};
  const extra=[{item:'A',qty:2,tag:'历史未分类'},{item:'D',qty:3,tag:'历史未分类'}];
  const before=snapshot();
  assert.throws(()=>run('supplement',3,extra),/原因/);
  assert.throws(()=>run('supplement',3,[{item:'B',qty:1,tag:'历史未分类'}],notes),/未领/);
  assert.throws(()=>run('supplement',3,[extra[0],{...extra[1],qty:6}],notes),/不足/);
  assert.equal(snapshot(),before);
  run('supplement',3,extra,notes);
  assert.equal(run('supplement',3,extra,notes).deduplicated,true);
  assert.deepEqual(remaining(),[3,2,2,3]);
  const lines=db.tables.Order_Line.rows.map(r=>r.data);
  assert.equal(lines[0].Requested_Qty,5);
  assert.ok(lines.slice(2).every(l=>l.Order_ID==='O'&&l.Line_Status==='Done'));
  assert.throws(()=>run('undoReturn',4,[],{sourceGroup:'G2',notes:'误退'}),/不足/);
});

test('undo only the paired returns in a completion, preserving output and consumption',()=>{
  const {db,run,item,remaining,snapshot}=fixture();
  run('issue',1,[item('A',5),item('B',5)]);
  run('finishReturn',2,[item('A',2),item('B',2)],{output:'C',qty:2,returns:[item('A',3),item('B',1)]});
  const undo={sourceGroup:'G2',notes:'实物留线'};
  const before=snapshot();
  assert.throws(()=>run('undoReturn',3,[],{...undo,sourceGroup:'G1'}),/退料/);
  assert.throws(()=>run('undoReturn',3,[],{sourceGroup:'G2'}),/原因/);
  assert.equal(snapshot(),before);
  run('undoReturn',3,[],undo);
  assert.deepEqual(remaining(),[3,3]);
  const rows=db.tables.Inventory_Ledger.rows.map(r=>r.data);
  assert.equal(rows.filter(r=>r.Related_Ledger_ID).length,4);
  assert.equal(rows.filter(r=>r.Item_ID==='C').length,1);
  assert.equal(run('undoReturn',3,[],undo).deduplicated,true);
  assert.throws(()=>run('undoReturn',4,[],undo),/已撤销/);
  assert.throws(()=>run('undoReturn',4,[],{...undo,sourceGroup:'G3'}),/撤销/);
});
