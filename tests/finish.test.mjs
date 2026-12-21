import test from 'node:test';
import assert from 'node:assert/strict';
import {finishRecipe,allocateFinish} from '../src/finish.js';

const ids=['A','B','C'];
const lines=ids.map(Item_ID=>({line:{Item_ID},left:3}));
const batches=ids.map(id=>({id,stock:3}));
const kit={Item_ID:'K',Item_Type:'KIT'};
const rows=ids.map(Child_Item_ID=>({Parent_Item_ID:'K',Child_Item_ID,Qty_Per_Unit:1}));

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
