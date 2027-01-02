import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {computeInventoryModel} from '../src/model.js';
import {createStore} from '../src/store.js';
import {planSubcontract} from '../src/subcontract.js';

const gas = readFileSync(new URL('../gas/Code.gs',import.meta.url),'utf8');
function fixture() {
  return {
    Partner_Master:[{Partner_ID:'P',Partner_Name:'受托加工商',Partner_Type:'Supplier',Is_Archived:false}],
    Item_Master:['A','a','B','b','C'].map(Item_ID=>({Item_ID,Item_Name:Item_ID})),
    BOM_Recipe:[['B','A'],['B','a'],['C','B'],['C','b']].map(([Parent_Item_ID,Child_Item_ID],i)=>({
      Recipe_ID:'R'+i, Parent_Item_ID,Child_Item_ID,Qty_Per_Unit:1,Supply_Mode:i===1?'SUPPLIER':''})),
    Order_Master:[{Order_ID:'O',Partner_ID:'P',Order_Category:'SUBCONTRACT',Status:'Open'}],
    Order_Line:[{Order_ID:'O',Order_Line_ID:'L',Item_ID:'B',Requested_Qty:100,Fulfilled_Qty:0}],
    Inventory_Ledger:['A','b'].map((Item_ID,i)=>({Ledger_ID:'LED-00'+(i+1),Item_ID,Qty_Delta:100,Location_Holder:'主仓库',Lot_Spec_Tag:'标准版'}))
  };
}
function backend() {
  const ctx = vm.createContext({data:fixture(),Utilities:{formatDate:()=> '2026-01-01'}});
  vm.runInContext(gas+`
    const db = {useApi:true,tables:{},requests:[]};
    Object.entries(TABLES).forEach(([name,headers],i)=>{
      db.tables[name] = buildMemoryTable_(name,i,headers,[headers,...(data[name]||[]).map(r=>headers.map(k=>r[k]??''))]);
    });
    this.freeze = ()=>saveOrder_(db,{order:data.Order_Master[0],lines:data.Order_Line});
    this.changeBom = ()=>{db.tables.BOM_Recipe.rows[0].data.Qty_Per_Unit=2};
    this.run = p=>recordSubcontract_(db,p);
    this.snapshot = ()=>exportDbSnapshot_(db).data;
    this.assemble = p=>recordAssembly_(db,p);
    this.ship = p=>recordOutbound_(db,p);
  `,ctx);
  ctx.freeze();
  return ctx;
}
const job = (op,qty,batch,extra={})=>({op,qty,batch,tag:'历史未分类',line:'L',item:'A',date:'2026-01-01',...extra});
test('GAS and UI use identical subcontract rules',()=>{
  assert.ok(gas.replaceAll('\r','').includes(planSubcontract.toString().replaceAll('\r','')));
});
test('GAS dispatches, FIFO settlement, loss, return, local assembly and sale',()=>{
  const c=backend();
  c.changeBom();
  c.freeze();
  assert.equal(JSON.parse(c.snapshot().Subcontract_BOM[0].Recipe_JSON)[0].Qty_Per_Unit,1);
  c.run(job('send',60,'s1',{tracking:'T'}));
  c.run(job('send',40,'s2'));
  assert.equal(c.run(job('send',40,'s2')).deduplicated,true);
  const stock = k=>computeInventoryModel(c.snapshot()).byItemMap.get(k);
  assert.equal(stock('A').localQty,0);
  assert.equal(stock('A').totalQty,100);
  assert.equal(stock('B').assemblableQty,0);
  assert.throws(()=>c.assemble({Parent_Item_ID:'B',Produce_Qty:1,Components:[{Item_ID:'A',Qty:1}]}),/库存不足/);
  const rows=c.run(job('receive',80,'r')).ledger;
  assert.equal(rows.length,3);
  assert.equal(rows[0].Qty_Delta,-60);
  assert.equal(rows[1].Qty_Delta,-20);
  assert.notEqual(rows[0].Related_Ledger_ID,rows[1].Related_Ledger_ID);
  assert.equal(c.snapshot().Order_Line[0].Fulfilled_Qty,80);
  assert.equal(stock('C').assemblableQty,80);
  c.run(job('loss',2,'x',{notes:'test'}));
  assert.equal(stock('A').externalQty,18);
  assert.throws(()=>c.run(job('receive',20,'bad')),/不足/);
  c.run(job('return',18,'t'));
  c.assemble({Parent_Item_ID:'C',Produce_Qty:80,Components:[{Item_ID:'B',Qty:80},{Item_ID:'b',Qty:80,Lot_Spec_Tag:'历史未分类'}]});
  c.ship({Item_ID:'C',Qty:80});
  assert.equal(stock('C').totalQty,0);
  assert.equal(stock('A').localQty,18);
  assert.equal(stock('A').externalQty,0);
  assert.equal(stock('a').totalQty,0);
});
test('rejects supplier stock, overdelivery, wrong line and excess issues',()=>{
  const c=backend();
  for (const p of [job('send',1,'1',{item:'a'}),job('receive',101,'2'),job('send',1,'3',{line:'other'}),job('send',101,'4')])
    assert.throws(()=>c.run(p));
  assert.equal(c.snapshot().Inventory_Ledger.length,2);
});
test('live mode waits for GAS and never queues uncertain subcontract writes',async()=>{
  let calls=0;
  const st=createStore(()=>{},{initialConfig:{gasUrl:'test',token:'test'},callGas:async()=>{
    calls++;throw Error('offline');
  }});
  st.state.data=fixture();
  for(const r of st.state.data.Inventory_Ledger)r.Stock_Key='历史未分类';
  await assert.rejects(st.mutate('recordSubcontract',job('send',10,'a')),/5.6/);
  st.state.schemaVersion='5.6';
  await assert.rejects(st.mutate('recordSubcontract',job('send',10,'b')),/offline/);
  assert.equal(calls,2); // 同一请求重试一次，不进离线队列
  assert.equal(st.state.queue.length,0);
  assert.equal(st.state.data.Inventory_Ledger.length,2);
});
