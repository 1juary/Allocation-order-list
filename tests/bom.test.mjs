import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {validateRecipe,recipeLines,copyRecipe,changes,kitCount} from '../src/bom.js';
import {createStore} from '../src/store.js';
const line=(id,parent,child)=>({Recipe_ID:id,Parent_Item_ID:parent,Child_Item_ID:child,Qty_Per_Unit:1,Is_Optional:false,Notes:'',Supply_Mode:'COMPANY'});
const data={Item_Master:['A','B','C','D','E','F'].map(Item_ID=>({Item_ID,Item_Name:Item_ID,Record_Version:1,Status:'Active'})),
 BOM_Recipe:[line('BOM-001','A','B'),line('BOM-002','A','C'),line('BOM-003','D','E'),line('BOM-004','C','F')]};
test('copy has no source IDs and rejects direct or nested cycles',()=>{
 const rows=copyRecipe(data,'A','D');
 assert.equal(rows.length,2);
 assert.ok(rows.every(r=>!r.Recipe_ID));
 assert.throws(()=>copyRecipe(data,'A','C'),/自身/);
 assert.throws(()=>validateRecipe('F',[line('','F','A')],data.BOM_Recipe),/循环/);
 assert.throws(()=>validateRecipe('D',[rows[0],rows[0]],[]),/重复/);
 assert.throws(()=>validateRecipe('D',[{...rows[0],Qty_Per_Unit:0}],[]),/正整数/);
});
test('kit preview uses local mandatory company supply only',()=>{
 const orig=recipeLines(data,'A');
 const next=[{...orig[0],Qty_Per_Unit:3},{...orig[1],Is_Optional:true},{...line('','A','E'),Supply_Mode:'SUPPLIER'}];
 assert.equal(kitCount(next,new Map([['B',{localQty:8,totalQty:120}]])),2);
 assert.deepEqual(changes(orig,next).map(r=>r.kind),['修改','修改','新增']);
 assert.equal(changes(orig,[]).length,2);
});
test('GAS edits surviving rows before deletion, retaining other parents and IDs',()=>{
 const source=readFileSync(new URL('../gas/Code.gs',import.meta.url),'utf8');
 for(const fn of [validateRecipe,recipeLines])assert.ok(source.replaceAll('\r','').includes(fn.toString().replaceAll('\r','')));
 const ctx=vm.createContext({data});
 vm.runInContext(source+`
 const db={useApi:true,tables:{},requests:[]};
 Object.entries(TABLES).forEach(([key,headers],i)=>{
 db.tables[key]=buildMemoryTable_(key,i,headers,[headers,...(data[key]||[]).map(r=>headers.map(k=>r[k]??''))]);
 });
 this.save=p=>saveItem_(db,p);
 this.ops=db.requests;
 this.read=()=>exportDbSnapshot_(db).data;
 `,ctx);
 const before=recipeLines(data,'A');
 const payload={item:data.Item_Master[0],syncBom:true,bomBaseline:before,bomLines:[{...before[1],Qty_Per_Unit:4},line('','A','E')]};
 ctx.save(payload);
 assert.ok(ctx.ops.at(-1).deleteDimension);
 const rows=ctx.read().BOM_Recipe;
 assert.equal(rows.find(r=>r.Recipe_ID==='BOM-002').Qty_Per_Unit,4);
 assert.equal(rows.find(r=>r.Recipe_ID==='BOM-003').Parent_Item_ID,'D');
 assert.equal(rows.find(r=>r.Recipe_ID==='BOM-005').Child_Item_ID,'E');
 assert.throws(()=>ctx.save(payload),/配方已更新/);
});
test('legacy server rejects removal without sending or queuing a write',async()=>{
 let called=false;
 const st=createStore(()=>{},{initialConfig:{gasUrl:'x',token:'x'},callGas:async()=>{called=true}});
 st.state.data=structuredClone(data);st.state.schemaVersion='2.2';
 await assert.rejects(st.mutate('saveItem',{item:data.Item_Master[0],syncBom:true,bomLines:[]}),/2.3/);
 assert.equal(called,false);assert.equal(st.state.queue.length,0);
});
