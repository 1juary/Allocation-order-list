import test from 'node:test';
import assert from 'node:assert/strict';
import {finishRecipe,allocateFinish,suggestFinish} from '../src/finish.js';
import {planProduction} from '../src/production.js';

const ids=['A','B','C'];
const lines=ids.map(Item_ID=>({line:{Item_ID},left:3}));
const batches=ids.map(id=>({id,stock:3}));
const kit={Item_ID:'K',Item_Type:'KIT'};
const rows=ids.map(Child_Item_ID=>({Parent_Item_ID:'K',Child_Item_ID,Qty_Per_Unit:1}));

function composite(){
 const BOM_Recipe=Array.from({length:22},(_,i)=>({Parent_Item_ID:i<12?'X':'Y',Child_Item_ID:'I'+i,Qty_Per_Unit:[13,16].includes(i)?2:1}));
 const list=BOM_Recipe.map((r,i)=>({line:{Item_ID:r.Child_Item_ID,Order_ID:'O',Order_Line_ID:'L'+i,Requested_Qty:r.Qty_Per_Unit*3,Fulfilled_Qty:r.Qty_Per_Unit*3},left:r.Qty_Per_Unit*3}));
 const data={BOM_Recipe,Item_Master:[{...kit,Item_ID:'X'},{...kit,Item_ID:'Y'},{Item_ID:'F',Item_Type:'FG'}],
 Order_Master:[{Order_ID:'O',Order_Category:'PRODUCTION'}],Order_Line:list.map(x=>x.line),
 Inventory_Ledger:list.map(x=>({Item_ID:x.line.Item_ID,Ref_Order_ID:'O',Ref_Order_Line_ID:x.line.Order_Line_ID,Location_Holder:'产线仓',Lot_Spec_Tag:'X',Qty_Delta:x.left,Movement_Type:'601_PROD_ISSUE'}))};
 return {data,list};
}
test('two kits scale 22 components with double usage, returns and output posting',()=>{
 const {data,list}=composite();
 const r=suggestFinish(data,list,'F');
 assert.equal(r.max,3);assert.equal(r.kits.length,2);
 for(const qty of [1,2,3]){
   const {rows,missing}=allocateFinish(r.parts,qty,list.map(x=>({id:x.line.Item_ID,stock:x.left})));
   assert.deepEqual(missing,[]);
   const make=field=>rows.flatMap((x,i)=>x[field]?[{line:'L'+i,qty:x[field],tag:'X'}]:[]);
   const plan=planProduction(data,{order:'O',op:'finishReturn',output:'F',qty,date:'2026-12-23',items:make('used'),returns:make('left')},'G');
   const total=code=>plan.rows.filter(x=>x.Movement_Type.startsWith(code)&&x.Location_Holder==='主仓库').reduce((n,x)=>n+x.Qty_Delta,0);
   assert.equal(total('602'),24*(3-qty));assert.equal(total('604'),qty);
   assert.equal(rows[13].used,2*qty);
 }
 list[13].left=1;
 assert.equal(suggestFinish(data,list,'F').max,0);
});
test('no guess on missing, ambiguous, mixed ratios or supplier-only components',()=>{
 for(const problem of ['missing','ambiguous','ratio','supplier','optional','deprecated']){
   const {data,list}=composite();
   if(problem==='missing')data.BOM_Recipe.pop();
   if(problem==='ambiguous'){data.Item_Master.push(kit);data.BOM_Recipe.push({...data.BOM_Recipe[0],Parent_Item_ID:'K'})}
   if(problem==='ratio')list[0].line.Requested_Qty++;
   if(problem==='supplier')data.BOM_Recipe[0].Supply_Mode='SUPPLIER';
   if(problem==='optional')data.BOM_Recipe[0].Is_Optional=true;
   if(problem==='deprecated')data.Item_Master[0].Status='Deprecated';
   assert.equal(suggestFinish(data,list,'F').parts.size,0,problem);
 }
});
test('direct output BOM wins over kit combination',()=>{
 const {data,list}=composite();
 data.BOM_Recipe.push({...data.BOM_Recipe[0],Parent_Item_ID:'F',Qty_Per_Unit:3});
 assert.deepEqual([...suggestFinish(data,list,'F').parts],[['I0',3]]);
});

test('exact kit provides suggested consumption, never multiplies remaining stock',()=>{
 const r=finishRecipe({BOM_Recipe:rows,Item_Master:[kit]},lines,'F');
 assert.equal(r.max,3);
 assert.equal(r.kit,kit);
 for(const qty of [2,3]){
   const plan=allocateFinish(r.parts,qty,batches);
   assert.deepEqual(plan.rows,ids.map(()=>({used:qty,left:3-qty})));
   assert.deepEqual(plan.missing,[]);
 }
 assert.equal(allocateFinish(r.parts,4,batches).missing.length,3);
});
test('output BOM takes precedence; split batches share demand; ambiguous kits are not guessed',()=>{
 const data={Item_Master:[kit,{...kit,Item_ID:'L'}],BOM_Recipe:[...rows,...rows.map(x=>({...x,Parent_Item_ID:'L'}))]};
 assert.equal(finishRecipe(data,lines,'F').parts.size,0);
 data.BOM_Recipe.push({...rows[0],Parent_Item_ID:'F',Qty_Per_Unit:2},{...rows[1],Parent_Item_ID:'F',Is_Optional:true},{...rows[2],Parent_Item_ID:'F',Supply_Mode:'SUPPLIER'});
 const r=finishRecipe(data,lines,'F');
 assert.equal(r.max,1);
 assert.deepEqual(allocateFinish(r.parts,1,[{id:'A',stock:1},{id:'A',stock:2}]).rows,[{used:1,left:0},{used:1,left:1}]);
});
