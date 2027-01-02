import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {renderInboundAttributes} from '../src/inboundAttributes.js';
import {stockSelection,stockDimensions,stockBalances,stockPosition,applyStockDelta,stockPosting} from '../src/stockDimensions.js';
import {computeInventoryModel} from '../src/model.js';
import {inStockLots,validateBatchDeductions} from '../src/search.js';
import {stockLotOptions} from '../src/stockLots.js';
import {createStore} from '../src/store.js';

let uuid=0;
const gas={Utilities:{formatDate:()=> '2027-01-02',getUuid:()=> 'test-'+(++uuid)},console};
vm.runInNewContext(readFileSync('gas/Code.gs','utf8')+';this.schema=TABLES;this.lotHeaders=LOT_TABLES;',gas);

function setup(extra={}){
 const seed={
  Item_Master:[{Item_ID:'I',Item_Name:'可调模组',Item_Type:'SEMI',Status:'Active'},{Item_ID:'J',Item_Name:'其他模组',Item_Type:'SEMI',Status:'Active'}],
  Location_Master:[{Location_ID:'LOC-001',Location_Name:'主仓库',Location_Type:'MAIN',Is_Available:true,Enabled:true}],
  Item_Lot_Policy:[{Item_ID:'I',Designer_ID:'D',Enabled:true,Variant_Enabled:true,Source_Enabled:true,Lot_Enabled:true,Note_Enabled:true,Record_Version:1}],
  Item_Variant:[{Variant_ID:'VAR-1',Item_ID:'I',Name:'0x20',Parameter:'EEPROM 0x20',Enabled:true,Record_Version:1},{Variant_ID:'VAR-J',Item_ID:'J',Name:'J配置',Enabled:true,Record_Version:1}],
  Item_Approved_Source:[{Source_ID:'SRC-1',Item_ID:'I',Partner_ID:'P',Manufacturer:'工厂甲',Approval:'APPROVED',Enabled:true,Record_Version:1},{Source_ID:'SRC-J',Item_ID:'J',Partner_ID:'P',Manufacturer:'工厂甲',Approval:'APPROVED',Enabled:true,Record_Version:1}],
  Lot_Master:[{Lot_ID:'LOT-1',Item_ID:'I',Origin:'BUY',Source_ID:'SRC-1',Vendor_Lot:'B001',Vendor_Date:'2026-12-25',Vendor_Date_Type:'PRODUCTION',Record_Version:1}],
  Inventory_Ledger:[],
 };
 if(extra.Item_Variant)seed.Item_Variant=extra.Item_Variant;
 if(extra.Item_Approved_Source)seed.Item_Approved_Source=extra.Item_Approved_Source;
 if(extra.Item_Lot_Policy)seed.Item_Lot_Policy=extra.Item_Lot_Policy;
 const db={useApi:true,requests:[],fallbackOps:[],tables:{}};
 for(const [name,headers] of Object.entries(gas.schema)){
  const rows=[headers];
  for(const r of (seed[name]||[]))rows.push(headers.map(h=>r[h]??''));
  db.tables[name]=gas.buildMemoryTable_(name,1,headers,rows);
 }
 return db;
}

const payload=(item={})=>({Movement_Type:'101_PO_IN',Txn_Date:'2027-01-02',Location_Holder:'主仓库',Items:[{Item_ID:'I',Qty:2,Structured_Receipt:true,...item}]});

test('浏览器与 GAS 使用相同的库存键、余额和关联生成规则',()=>{
 const code=readFileSync('gas/Code.gs','utf8').replaceAll('\r','');
 for(const fn of [stockSelection,stockDimensions,stockPosition,stockBalances,applyStockDelta,stockPosting])
   assert.ok(code.includes(fn.toString().replaceAll('\r','')),fn.name);
});

test('工作台 5.6 请求到 GAS 的往返使用 Stock_Key，旧标签不参与传输，核对函数只读',async()=>{
 const db=setup();
 const requests=[];
 const store=createStore(()=>{},{initialConfig:{gasUrl:'test',token:'test'},callGas:async(_,action,body)=>{
   if(action!=='getBootstrapData'){
     requests.push(structuredClone(body));
     assert.equal(body.Stock_Model,56);
     gas.checkWriteGuards_(db,body._guards);
     gas[action+'_'](db,body);
   }
   return structuredClone(gas.exportDbSnapshot_(db));
 }});
 await store.refresh();
 await store.mutate('recordInbound',payload({Variant_ID:'VAR-1',Lot_ID:'LOT-1'}));
 const key=inStockLots(store.state.data,'I')[0].tag;
 await store.mutate('recordOutbound',{Items:[{Item_ID:'I',Qty:1,Lot_Spec_Tag:key}]});
 assert.equal(requests[1].Items[0].Stock_Key,key);
 assert.equal('Lot_Spec_Tag' in requests[1].Items[0],false);
 assert.equal(inStockLots(store.state.data,'I')[0].qty,1);
 const audit={console:{log(){}},PropertiesService:{getScriptProperties:()=>({getProperty:()=> 'test'})}};
 vm.runInNewContext(readFileSync('gas/Code.gs','utf8'),audit);
 audit.openDb_=(_,readOnly)=>{assert.equal(readOnly,true);return db};
 const n=db.requests.length;
 const result=audit.auditAllocation55();
 assert.equal(result.mismatches.length,0);
 assert.equal(result.links,2);
 assert.equal(db.requests.length,n);
});

test('同料两配置、两来源、三批次分仓核算，备注不拆库存，重载后出库、调拨和冲销守恒',()=>{
 const db=setup();
 const add=(table,row)=>gas.upsertDbRow_(db,table,row,false);
 add('Location_Master',{Location_ID:'LOC-002',Location_Name:'实验室',Location_Type:'LAB',Enabled:true});
 add('Item_Variant',{Item_ID:'I',Name:'地址',Parameter:'0x30',Variant_ID:'V2',Enabled:true});
 add('Item_Approved_Source',{Item_ID:'I',Source_ID:'S2',Manufacturer:'工厂乙',Approval:'APPROVED',Enabled:true});
 const receive=opts=>gas.recordInbound_(db,payload(opts)).ledger[0];
 const first={Variant_ID:'VAR-1',Lot_ID:'LOT-1'};
 const a=receive({...first,Receipt_Note:'甲'}).Stock_Key;
 assert.equal(receive({...first,Receipt_Note:'乙'}).Stock_Key,a);
 const b=receive({...first,Variant_ID:'V2'}).Stock_Key;
 const c=receive({Variant_ID:'VAR-1',Source_ID:'S2',Vendor_Lot:'B001'}).Stock_Key;
 const d=receive({Variant_ID:'VAR-1',Source_ID:'SRC-1',Vendor_Lot:'B002'}).Stock_Key;
 const e=receive({Variant_ID:'VAR-1',Source_ID:'SRC-1'}).Stock_Key;
 const f=receive({Variant_ID:'VAR-1',Source_ID:'S2'}).Stock_Key;
 receive({});
 assert.equal(new Set([a,b,c,d,e,f,'']).size,7);
 // Drop every derived projection, exactly as a subsequent Sheets request would.
 for(const [name,h] of Object.entries(gas.schema)){
   const matrix=db.tables[name].rows.map(({data:r})=>h.map(k=>r[k]??''));
   db.tables[name]=gas.buildMemoryTable_(name,1,h,[h,...matrix]);
 }
 const data=()=>gas.exportDbSnapshot_(db).data;
 const raw=Object.fromEntries(Object.entries(db.tables).map(([name,t])=>[name,t.rows.map(e=>({...e.data}))]));
 assert.equal(computeInventoryModel(raw).byItemMap.get('I').lots.length,7);
 assert.equal(inStockLots(raw,'I').find(x=>x.tag===a).qty,4);
 const qty=(key,loc='主仓库')=>inStockLots(data(),'I',loc).find(r=>r.tag===key)?.qty||0;
 assert.equal(qty(a),4);
 assert.equal(computeInventoryModel(data()).byItemMap.get('I').lots.length,7);
 assert.match(stockLotOptions(data(),'I'),/工厂乙.*B001/);
 const row={Item_ID:'I',Lot_Spec_Tag:a,Qty:3};
 assert.equal(validateBatchDeductions(data(),[row,row]).ok,false);
 assert.throws(()=>gas.recordOutbound_(db,{Items:[row,row]}),/库存不足/);
 assert.throws(()=>gas.recordOutbound_(db,{...row,Lot_Spec_Tag:b}),/库存不足/);
 assert.throws(()=>gas.recordOutbound_(db,{...row,Lot_Spec_Tag:''}),/库存不足/);
 assert.throws(()=>gas.recordOutbound_(db,{...row,Auto_Zero_In:true}),/自动补录/);
 assert.throws(()=>gas.recordOutbound_(db,{Item_ID:'I',Stock_Key:a,Variant_ID:'V2',Qty:1}),/不一致/);
 const sent=gas.recordOutbound_(db,{Item_ID:'I',Variant_ID:'VAR-1',Lot_ID:'LOT-1',Source_ID:'SRC-1',Qty:3}).ledger[0];
 assert.equal(sent.Lot_Spec_Tag,'');
 assert.equal(qty(a),1);
 const moved=gas.recordTransferOrAdjust_(db,{Item_ID:'I',Stock_Key:a,Qty:1,From_Location:'主仓库',To_Location:'实验室',Movement_Type:'202_INTERNAL_MOVE'}).ledger;
 assert.equal(qty(a),0);
 assert.equal(qty(a,'实验室'),1);
 assert.throws(()=>gas.reverseLedgerEntry_(db,{Ledger_ID:'LED-001',Reason:'已耗用'}),/库存不足/);
 gas.reverseLedgerEntry_(db,{Ledger_ID:moved[0].Ledger_ID,Reason:'退回'});
 gas.reverseLedgerEntry_(db,{Ledger_ID:sent.Ledger_ID,Reason:'取消'});
 assert.equal(qty(a),4);
 assert.equal(qty(a,'实验室'),0);
 for(const k of [b,c,d,e,f,''])assert.equal(qty(k),2);
 const snapshot=data();
 assert.equal(snapshot.Inventory_Ledger.length,snapshot.Lot_Ledger_Link.length);
 assert.ok(snapshot.Inventory_Ledger.every(r=>!r.Lot_Spec_Tag));
 assert.equal(snapshot.Lot_Ledger_Link[0].Original_Tag,'甲');
});

test('历史标签只作原文保留，历史池不能扣用无配置新库存，异常关联拒绝混算',()=>{
 const db=setup();
 for(const [Ledger_ID,Lot_Spec_Tag,Qty_Delta] of [['X','历史甲',13],['Y','历史乙',4],['Z','',-1]]){
  gas.upsertDbRow_(db,'Inventory_Ledger',{Ledger_ID,Lot_Spec_Tag,Qty_Delta,Item_ID:'I',Location_Holder:'主仓库'},false);
 }
 gas.recordInbound_(db,payload({Receipt_Note:'历史甲'}));
 const read=()=>gas.exportDbSnapshot_(db).data;
 assert.deepEqual(inStockLots(read(),'I').map(x=>x.qty),[16,2]);
 assert.throws(()=>gas.recordOutbound_(db,{Item_ID:'I',Qty:3}),/库存不足/);
 gas.recordOutbound_(db,{Item_ID:'I',Qty:16,Lot_Spec_Tag:'历史未分类'});
 assert.deepEqual(inStockLots(read(),'I').map(x=>x.qty),[2]);
 assert.equal(read().Inventory_Ledger[0].Lot_Spec_Tag,'历史甲');
 const bad=structuredClone(read());
 bad.Lot_Ledger_Link.push({...bad.Lot_Ledger_Link[0]});
 assert.throws(()=>stockDimensions(bad),/多笔/);
 bad.Lot_Ledger_Link.pop();
 bad.Lot_Ledger_Link[0].Qty=1;
 assert.throws(()=>stockDimensions(bad),/不一致/);
});

test('5.4 表头在 5.3 基础上只追加字段开关、供应商日期与关联来源',()=>{
 assert.deepEqual(Array.from(gas.lotHeaders.Item_Lot_Policy).slice(8),['Variant_Enabled','Source_Enabled','Lot_Enabled','Note_Enabled']);
 assert.deepEqual(Array.from(gas.lotHeaders.Lot_Master).slice(9),['Vendor_Date','Vendor_Date_Type']);
 assert.deepEqual(Array.from(gas.lotHeaders.Lot_Ledger_Link).slice(15),['Source_ID']);
});

test('收料来源下拉优先显示供应商档案名称，可选制造商和供方料号留空时绝不暴露内部 Source_ID',()=>{
 const source={Source_ID:'SRC-internal-only',Item_ID:'I',Partner_ID:'P',Manufacturer:'',Vendor_Part:'',Approval:'APPROVED',Enabled:true};
 const data={Item_Master:[],Partner_Master:[{Partner_ID:'P',Partner_Name:'备选供应商甲'}],Item_Approved_Source:[source],Item_Variant:[],Lot_Master:[]};
 const plain=renderInboundAttributes(data,{Item_ID:'I'});
 assert.match(plain,/<option value="SRC-internal-only"[^>]*>备选供应商甲<\/option>/);
 assert.equal(plain.includes('>SRC-internal-only<'),false);
 const missingPartner=renderInboundAttributes({...data,Partner_Master:[]},{Item_ID:'I'});
 assert.match(missingPartner,/>未知供应商（P）<\/option>/);
 assert.equal(missingPartner.includes('SRC-internal-only</option>'),false,'即使档案缺失也不能用内部 Source_ID 充当名称');
 const detailed=renderInboundAttributes({...data,Item_Approved_Source:[{...source,Manufacturer:'实际工厂乙',Vendor_Part:'VP-01'}]},{Item_ID:'I'});
 assert.match(detailed,/>备选供应商甲 · 实际工厂乙 · VP-01<\/option>/);
});

test('结构化入库原子记录配置、批准来源、既有批次和自由备注，备注不进入旧标签扣库键',()=>{
 const db=setup();
 const {ledger,inboundLinks}=gas.recordInbound_(db,payload({Variant_ID:'VAR-1',Source_ID:'SRC-1',Lot_ID:'LOT-1',Receipt_Note:'标准版 · 随货备注'}));
 assert.equal(ledger.length,1);assert.equal(ledger[0].Lot_Spec_Tag,'');assert.equal(ledger[0].Qty_Delta,2);
 assert.equal(inboundLinks.length,1);const link=db.tables.Lot_Ledger_Link.rows[0].data;
 assert.equal(link.Link_ID,inboundLinks[0].Link_ID);assert.equal(link.Ledger_ID,ledger[0].Ledger_ID);
 assert.deepEqual([link.Variant_ID,link.Source_ID,link.Lot_ID,link.Qty,link.Quality,link.Receipt_Date,link.Original_Tag],[ 'VAR-1','SRC-1','LOT-1',2,'','2027-01-02','标准版 · 随货备注']);
 assert.equal(db.tables.Inventory_Ledger.rows.length,1);assert.equal(db.tables.Lot_Master.rows.length,1);
});

test('收料时可主动登记新供应商批次及生产或送货日期，之后只能下拉引用已有批次',()=>{
 const db=setup();
 const p=payload({Vendor_Lot:'SUP-20270102-A',Vendor_Date:'2026-12-28',Vendor_Date_Type:'PRODUCTION',Source_ID:'SRC-1',Receipt_Note:'首批'});
 const result=gas.recordInbound_(db,p);
 const lot=db.tables.Lot_Master.byId.get(result.inboundLinks[0].Lot_ID).data;
 assert.match(lot.Lot_ID,/^LOT-/);assert.deepEqual([lot.Vendor_Lot,lot.Vendor_Date,Vendor_Date_Type(lot),lot.Source_ID],['SUP-20270102-A','2026-12-28','PRODUCTION','SRC-1']);
 assert.equal(db.tables.Inventory_Ledger.rows.length,1);
 const oldRows=db.tables.Inventory_Ledger.rows.length;
 assert.throws(()=>gas.recordInbound_(db,payload({Vendor_Lot:' sup-20270102-a ',Source_ID:'SRC-1'})),/已经登记/);
 assert.equal(db.tables.Inventory_Ledger.rows.length,oldRows+1); // memory copy only; failed handler is never committed by dispatch_
});
function Vendor_Date_Type(lot){return lot.Vendor_Date_Type}

test('空白配置、空白来源和空白批次均合法；自由备注保留原文',()=>{
 const db=setup();
 const result=gas.recordInbound_(db,payload({Receipt_Note:'  包装完好，标准版说明保留  '}));
 const link=db.tables.Lot_Ledger_Link.rows[0].data;
 assert.deepEqual([result.ledger[0].Lot_Spec_Tag,link.Variant_ID,link.Source_ID,link.Lot_ID,link.Original_Tag],['','','','','包装完好，标准版说明保留']);
});

test('停用字段、跨料号选项、未批准来源、不一致来源和非法日期全部拒绝',()=>{
 const cases=[
  [{Item_Lot_Policy:[{Item_ID:'I',Designer_ID:'D',Enabled:true,Variant_Enabled:false,Source_Enabled:true,Lot_Enabled:true,Note_Enabled:true}]},{Variant_ID:'VAR-1'},/未启用配置/],
  [{Item_Lot_Policy:[{Item_ID:'I',Designer_ID:'D',Enabled:true,Variant_Enabled:true,Source_Enabled:false,Lot_Enabled:true,Note_Enabled:true}]},{Source_ID:'SRC-1'},/未启用来料来源/],
  [{Item_Lot_Policy:[{Item_ID:'I',Designer_ID:'D',Enabled:true,Variant_Enabled:true,Source_Enabled:true,Lot_Enabled:false,Note_Enabled:true}]},{Vendor_Lot:'NEW'},/未启用供应商批次/],
  [{Item_Lot_Policy:[{Item_ID:'I',Designer_ID:'D',Enabled:true,Variant_Enabled:true,Source_Enabled:true,Lot_Enabled:true,Note_Enabled:false}]},{Receipt_Note:'不允许'},/未启用来料备注/],
  [{},{Variant_ID:'VAR-J'},/配置不属于/],[{},{Source_ID:'SRC-J'},/来源不属于/],[{},{Lot_ID:'LOT-NOT'},/批次不属于/],
  [{},{Lot_ID:'LOT-1',Source_ID:'SRC-J'},/来源不属于|不一致/],
  [{},{Vendor_Lot:'NEW-DATE',Vendor_Date:'2027-02-30',Vendor_Date_Type:'DELIVERY'},/日期格式/],
  [{},{Vendor_Lot:'NEW-TYPE',Vendor_Date:'2027-01-01',Vendor_Date_Type:'UNKNOWN'},/日期类型/],
  [{},{Receipt_Note:'x'.repeat(1001)},/1000/],
 ];
 for(const [extra,fields,pattern] of cases){const db=setup(extra);assert.throws(()=>gas.recordInbound_(db,payload(fields)),pattern,JSON.stringify(fields))}
});

test('拒绝旧客户端通过标签绕过结构化收料',()=>{
 const db=setup();
 assert.throws(()=>gas.recordInbound_(db,{Items:[{Item_ID:'I',Qty:1,Lot_Spec_Tag:'旧标签'}]}),/结构化/);
 assert.equal(db.requests.length,0);
});
