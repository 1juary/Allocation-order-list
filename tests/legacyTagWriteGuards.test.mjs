import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createStore} from '../src/store.js';
import {createMockData} from '../src/mock.js';
import {renderOrderModalHtml,renderOrderLineInputRow} from '../src/components/orderModal.js';
import {renderActionDrawer,renderAssyComponentRow} from '../src/components/actionDrawer.js';

const gas={Utilities:{formatDate:()=> '2027-01-03',getUuid:()=> 'u',DigestAlgorithm:{SHA_256:'x'},Charset:{UTF_8:'x'},computeDigest:(_a,s)=>[...String(s)]},console};
vm.runInNewContext(readFileSync('gas/Code.gs','utf8')+';this.schema=TABLES;',gas);

test('前端订单不再提供旧规格下拉或手填，只在历史明细显示只读原文',()=>{
 const data=createMockData();
 for(const cat of ['RD_SAMPLE','SO_FORMAL','PO_SUPPLIER','PO_ADHOC','SUBCONTRACT','INTERNAL','PRODUCTION']){
  const html=renderOrderModalHtml(data,cat);
  assert.equal(html.includes('class="ol-spec"'),false,cat+' 不应渲染旧规格输入');
  assert.equal(html.includes('spec-quick-chips'),false,cat+' 不应渲染旧规格快捷填入');
  assert.equal(html.includes('data-suggest="spec"'),false);
 }
 const legacy=renderOrderLineInputRow(data,{Item_ID:'ITM-004',Spec_Variant:'已校准',Requested_Qty:3});
 assert.match(legacy,/data-legacy-spec="已校准"/);
 assert.match(legacy,/历史规格备注只读：已校准/);
 assert.equal(/<input[^>]*ol-spec/.test(legacy),false);
});

test('扣减类业务只允许选择当前仓位有余额的库存记录，不再提供自由规格输入',()=>{
 const data=createMockData();
 const outbound=renderActionDrawer('outbound',data,{Item_ID:'ITM-004'});
 const select=outbound.match(/<select[^>]*class="pi-tag"[^>]*>([\s\S]*?)<\/select>/);
 assert.ok(select,'出库应使用原生受控下拉');
 assert.match(select[1],/已校准/);
 assert.equal(outbound.includes('data-suggest="tag"'),false);
 const assy=renderActionDrawer('assembly',data,{Parent_Item_ID:'ITM-001'});
 assert.equal(/name="Lot_Spec_Tag"/.test(assy),false,'组装完工不再填写产出旧标签');
 const comp=renderAssyComponentRow(data,{Item_ID:'ITM-004',Qty:1},'主仓库');
 assert.match(comp,/<select[^>]*class="comp-tag"/);
 assert.equal(comp.includes('data-suggest="tag"'),false);
 const transfer=renderActionDrawer('transfer',data,{Item_ID:'ITM-004'});
 assert.match(transfer,/<select[^>]*id="tr-tag"/);
 assert.equal(transfer.includes('data-suggest="tag"'),false);
});

test('本地账务保护：订单不能手填旧规格，改备注不能改旧标签或保管人',async()=>{
 const store=createStore(()=>{},{initialConfig:null,localStorage:undefined,sessionStorage:undefined});
 const data=store.state.data;
 const base={Project_ID:'Project-Alpha',Our_DRI:'测试员',Purpose_Background:'限制测试',Status:'Open'};
 await assert.rejects(()=>store.mutate('saveOrder',{order:{...base,Order_Category:'PO_SUPPLIER',Partner_ID:'PRT-002',External_Order_No:'PO-X'},lines:[{Item_ID:'ITM-002',Spec_Variant:'手工新备注',Requested_Qty:1,Planned_Date:'2027-01-04'}]}),/旧规格微变体已停用/);
 assert.equal(data.Order_Line.some(l=>l.Spec_Variant==='手工新备注'),false);
 const ledger=data.Inventory_Ledger.find(r=>r.Lot_Spec_Tag==='Addr-A');
 await assert.rejects(()=>store.mutate('updateLedgerMeta',{Ledger_ID:ledger.Ledger_ID,Lot_Spec_Tag:'改写旧备注'}),/只在入库时写入/);
 assert.equal(ledger.Lot_Spec_Tag,'Addr-A');
 const holderRow=data.Inventory_Ledger.find(r=>r.Holder_Person);
 await assert.rejects(()=>store.mutate('updateLedgerMeta',{Ledger_ID:holderRow.Ledger_ID,Holder_Person:'改写领用人'}),/不能通过改备注修改/);
 await store.mutate('updateLedgerMeta',{Ledger_ID:ledger.Ledger_ID,Source_Channel:'允许修正的来源说明',Notes:'允许修正的说明文字'});
 assert.equal(ledger.Notes,'允许修正的说明文字');
});

test('GAS 同样拒绝改备注写旧标签、组装产出旧标签及生产完工手写旧标签',()=>{
 const headers=gas.schema.Inventory_Ledger;
 const seed={Ledger_ID:'LED-1',Item_ID:'I',Lot_Spec_Tag:'旧备注',Holder_Person:'旧保管人',Movement_Type:'102_FREE_IN',Location_Holder:'主仓库'};
 const row=[headers,...[seed]].map((r,i)=>i===0?r:headers.map(h=>r[h]??''));
 const db={useApi:true,requests:[],tables:{Inventory_Ledger:gas.buildMemoryTable_('Inventory_Ledger',1,headers,row)}};
 assert.throws(()=>gas.updateLedgerMeta_(db,{Ledger_ID:'LED-1',Lot_Spec_Tag:'手工改写'}),/只在入库时写入/);
 assert.throws(()=>gas.updateLedgerMeta_(db,{Ledger_ID:'LED-1',Holder_Person:'新保管人'}),/不能通过改备注修改/);
 const ok=gas.updateLedgerMeta_(db,{Ledger_ID:'LED-1',Lot_Spec_Tag:'旧备注',Source_Channel:'新来源',Notes:'新说明'});assert.equal(ok.updated,true);
 assert.throws(()=>gas.recordAssembly_(db,{Parent_Item_ID:'P',Produce_Qty:1,Lot_Spec_Tag:'手工产出标签'}),/不再手工填写/);
 assert.throws(()=>gas.recordProduction_(db,{op:'finish',tag:'手工产出标签'}),/不再手工填写/);
});
