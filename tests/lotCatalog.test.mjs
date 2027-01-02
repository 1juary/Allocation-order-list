import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const gas={Utilities:{formatDate:()=> '2027-01-02',getUuid:()=>String(++seq),
  DigestAlgorithm:{SHA_256:'SHA_256'},Charset:{UTF_8:'UTF_8'},
  computeDigest:(_algorithm,text)=>Array.from(Buffer.from(String(text),'utf8'))}};
let seq=0;
vm.runInNewContext(readFileSync('gas/Code.gs','utf8')+';this.schema=TABLES;this.lotTables=LOT_TABLES;',gas);
const admin={id:'A',admin:true},designer={id:'D'},warehouse={id:'W',warehouse:true};
function setup(){
 const seed={
 Item_Master:[{Item_ID:'I'},{Item_ID:'J'}],
 Employee_Master:['A','D','W'].map(Employee_ID=>({Employee_ID,Status:'Active'})),
 Partner_Master:['P','Q'].map(Partner_ID=>({Partner_ID,Partner_Type:'Supplier'})),
 Inventory_Ledger:[{Ledger_ID:'L',Item_ID:'I',Movement_Type:'101_PO_IN',Qty_Delta:10,Location_Holder:'主仓库',Lot_Spec_Tag:'原标签'}]};
 const db={useApi:true,requests:[],tables:{}};
 for(const [k,h] of Object.entries(gas.schema))db.tables[k]=gas.buildMemoryTable_(k,1,h,[h,...(seed[k]||[]).map(r=>h.map(x=>r[x]??''))]);
 const save=(op,fields={},actor=designer)=>gas.saveLotCatalog_(db,{op,Item_ID:'I',...fields},actor).record;
 return {db,save};
}
const policy={Designer_ID:'D',Enabled:true};
test('配置字段与参数语义、设计者授权、重复校验、停用及旧版本拦截',()=>{
 const {save}=setup();
 assert.throws(()=>save('policy',policy),/管理员/);
 save('policy',policy,admin);
 assert.throws(()=>save('variant',{Name:'A'},warehouse),/设计/);
 const a=save('variant',{Name:'设备地址',Parameter:'0x20(方案甲)'});
 assert.equal(a.Name,'设备地址');assert.equal(a.Parameter,'0x20(方案甲)');assert.equal(a.Is_Default,false);
 assert.throws(()=>save('variant',{Name:' 设备地址 ',Parameter:'0X20(方案甲)'}),/已有相同参数/);
 assert.throws(()=>save('variant',{Name:'另一字段',Parameter:'0x30'}),/只支持一个配置字段/);
 assert.throws(()=>save('variant',{...a,Record_Version:0,Enabled:false}));
 const b=save('variant',{...a,Enabled:false});
 assert.equal(b.Is_Default,false);
 assert.equal(save('variant',{Name:'设备地址',Parameter:'0x6c(方案乙)'}).Parameter,'0x6c(方案乙)');
});
test('同料双供、来源审批、批次登记不增加库存，批次拆分累计不能超过原入库',()=>{
 const {db,save}=setup();
 save('policy',policy,admin);
 const v=save('variant',{Name:'设备地址',Parameter:'配置 A'});
 const source=save('source',{Partner_ID:'P'});
 const other=save('source',{Partner_ID:'Q'});
 const p={Source_ID:source.Source_ID,Vendor_Lot:'0001',Ledger_ID:'L',Qty:6,Variant_ID:v.Variant_ID,Quality:'PENDING'};
 assert.throws(()=>save('lot',p));
 const lot=save('lot',p,warehouse);
 assert.equal(db.tables.Lot_Master.byId.get(lot.Lot_ID).data.Vendor_Lot,'0001');
 assert.throws(()=>save('lot',{...p,Qty:1},warehouse));
 assert.throws(()=>save('lot',{...p,Source_ID:other.Source_ID},warehouse));
 save('lot',{...p,Source_ID:other.Source_ID,Qty:4},warehouse);
 assert.equal(db.tables.Inventory_Ledger.rows.length,1);
 assert.equal(db.tables.Lot_Master.rows.length,2);
 assert.equal(db.tables.Lot_Ledger_Link.rows.length,2);
 assert.equal(db.tables.Inventory_Ledger.rows[0].data.Lot_Spec_Tag,'原标签');
 assert.ok(db.requests.every(x=>x.appendCells||x.updateCells));
});

test('一个配置字段一次新增多条参数，入库选项保存字段名和参数值',()=>{
 const {db,save}=setup();
 save('policy',policy,admin);
 const last=save('variants',{Name:'设备地址',Options:['0x20(方案甲)','  0x6c(方案乙)  ']},designer);
 const rows=db.tables.Item_Variant.rows.map(r=>r.data);
 assert.equal(rows.length,2);
 assert.deepEqual(Array.from(rows,r=>r.Parameter),['0x20(方案甲)','0x6c(方案乙)']);
 assert.ok(rows.every(r=>r.Name==='设备地址'&&r.Enabled===true&&r.Is_Default===false&&r.Item_ID==='I'));
 assert.equal(last.Name,'设备地址');
 const before=JSON.stringify(db.requests);
 assert.throws(()=>save('variants',{Name:'设备地址',Options:['0x30(方案丙)','0x30(方案丙)']},designer),/相同参数/);
 assert.throws(()=>save('variants',{Name:'设备地址',Options:['0X6C(方案乙)']},designer),/相同参数/);
 assert.throws(()=>save('variants',{Name:'另一个字段',Options:['0x30']},designer),/只支持一个配置字段/);
 assert.throws(()=>save('variants',{Name:'设备地址',Options:[]},designer),/至少填写/);
 assert.throws(()=>save('variants',{Name:'设备地址',Options:['好配置']},warehouse),/设计者/);
 assert.throws(()=>save('variants',{Name:'设备地址',Options:['x'.repeat(161)]},designer),/160/);
 assert.equal(db.tables.Item_Variant.rows.length,2);
 assert.equal(JSON.stringify(db.requests),before,'失败批次不得产生部分选项');
 const alternate=setup();alternate.save('policy',policy,admin);
 const oldField=alternate.save('variant',{Name:'旧字段',Parameter:'旧参数'});
 assert.throws(()=>alternate.save('variants',{Name:'新字段',Options:['新参数']}),/只支持一个配置字段/);
 alternate.save('variant',{...oldField,Enabled:false,Record_Version:oldField.Record_Version});
 const replacement=alternate.save('variants',{Name:'新字段',Options:['新参数甲','新参数乙']});
 assert.equal(replacement.Name,'新字段');
 assert.equal(alternate.db.tables.Item_Variant.rows.filter(r=>r.data.Name==='新字段').length,2);
});

test('个人授权码绑定经办员工，失败拒绝并清除请求中的密钥',()=>{
 const key='a-secure-personal-lot-key-2027';
 const values=new Map([['LOT_KEY_A',key],['LOT_KEY_W',key],['LOT_ADMIN_IDS','A, B'],['LOT_WAREHOUSE_IDS','W']]);
 const props={getProperty:name=>values.get(name)||null};
 const request={Employee_ID:'A',Lot_Key:key};
 assert.equal(JSON.stringify(gas.identifyLotActor_(props,request)),JSON.stringify({id:'A',admin:true,warehouse:false}));
 assert.equal('Lot_Key' in request,false);
 assert.equal(JSON.stringify(gas.identifyLotActor_(props,{Employee_ID:'W',Lot_Key:key})),JSON.stringify({id:'W',admin:false,warehouse:true}));
 for(const bad of [{Employee_ID:'A',Lot_Key:key+'x'},{Employee_ID:'B',Lot_Key:key},{Employee_ID:'../A',Lot_Key:key},{Employee_ID:'A'}])
  assert.throws(()=>gas.identifyLotActor_(props,bad),e=>e.code==='UNAUTHORIZED',JSON.stringify(bad));
 values.set('LOT_KEY_B','too-short');
 assert.throws(()=>gas.identifyLotActor_(props,{Employee_ID:'B',Lot_Key:'too-short'}),/授权码/);
});

test('LOT_TEST_OPEN 仅显式开启时免密并允许人工测试全部目录操作，默认仍严格校验',()=>{
 const openProps={getProperty:name=>name==='LOT_TEST_OPEN'?' TRUE ':null};
 const request={Employee_ID:'W',Lot_Key:'temporary-ignored-key'};
 const actor=gas.identifyLotActor_(openProps,request);
 assert.equal(JSON.stringify(actor),JSON.stringify({id:'W',admin:true,warehouse:true,testOpen:true}));
 assert.equal('Lot_Key' in request,false);
 assert.throws(()=>gas.identifyLotActor_(openProps,{Employee_ID:'../W'}),/身份无效/);
 const explicitFalse={getProperty:name=>name==='LOT_TEST_OPEN'?'FALSE':null};
 assert.throws(()=>gas.identifyLotActor_(explicitFalse,{Employee_ID:'W'}),e=>e.code==='UNAUTHORIZED');
 const {db}=setup();
 const saveOpen=(op,fields={})=>gas.saveLotCatalog_(db,{op,Item_ID:'I',...fields},actor).record;
 saveOpen('policy',{Designer_ID:'D',Enabled:true});
 const variant=saveOpen('variant',{Name:'人工测试配置',Parameter:'人工测试规格'});
 const source=saveOpen('source',{Partner_ID:'P'});
 assert.equal(source.Approval,'APPROVED'); assert.equal(source.Enabled,true);
 const link=saveOpen('lot',{Source_ID:source.Source_ID,Variant_ID:variant.Variant_ID,Ledger_ID:'L',Vendor_Lot:'TEST-01',Qty:1,Quality:'PENDING'});
 assert.equal(link.Operator_ID,'W'); assert.equal(link.Enabled,true);
 const voided=saveOpen('voidLink',{Link_ID:link.Link_ID,Record_Version:link.Record_Version,Void_Reason:'人工测试撤销'});
 assert.equal(voided.Enabled,false);
 assert.equal(db.tables.Inventory_Ledger.rows.length,1);
});

test('设计者审批与提报分离，停用、过期版本和跨料号均被拒绝',()=>{
 const {db,save}=setup();
 db.tables.Employee_Master.byId.get('W').data.Employee_Name='仓管';
 const designer={id:'D'},warehouse={id:'W',warehouse:true};
 save('policy',policy,admin);
 const v=save('variant',{Name:'可调地址',Parameter:'0x6c',Is_Default:true},designer);
 assert.throws(()=>save('variant',{Name:'越权'},warehouse),/设计者/);
 assert.throws(()=>save('variant',{Name:'非法布尔',Enabled:'true'}),/布尔/);
 assert.throws(()=>save('policy',{Enabled:'false'},admin),/布尔/);
 const proposed=save('source',{Partner_ID:'P',Manufacturer:'实际工厂甲',Vendor_Part:'P-01'},warehouse);
 assert.equal(proposed.Approval,'PENDING'); assert.equal(proposed.Enabled,false);
 assert.throws(()=>save('source',{Source_ID:proposed.Source_ID,Partner_ID:'P',Enabled:true,Record_Version:proposed.Record_Version},warehouse),/设计者/);
 assert.throws(()=>save('source',{Source_ID:proposed.Source_ID,Partner_ID:'P',Enabled:true,Record_Version:0},designer),/变化/);
 const approved=save('source',{Source_ID:proposed.Source_ID,Partner_ID:'P',Enabled:true,Record_Version:proposed.Record_Version},designer);
 assert.equal(approved.Approval,'APPROVED'); assert.equal(approved.Enabled,true);
 assert.throws(()=>save('source',{Source_ID:approved.Source_ID,Partner_ID:'Q',Enabled:true,Record_Version:approved.Record_Version},designer),/身份不可改写/);
 const lot={Source_ID:approved.Source_ID,Vendor_Lot:'L1',Ledger_ID:'L',Qty:3,Variant_ID:v.Variant_ID,Quality:'PASS'};
 assert.throws(()=>save('lot',{...lot,Variant_ID:'VAR-not-this-item'},warehouse),/启用的规格/);
 const disabled=save('variant',{...v,Enabled:false,Is_Default:false,Record_Version:v.Record_Version},designer);
 assert.equal(disabled.Enabled,false);
 assert.throws(()=>save('lot',lot,warehouse),/启用的规格/);
 // 另一个料号不能冒用本料号的规格、来源、入库凭证或批次关联。
 save('policy',{...policy,Item_ID:'J'},admin);
 assert.throws(()=>save('variant',{Item_ID:'J',Variant_ID:v.Variant_ID,Name:'借用'},designer),/不属于该料号/);
 assert.throws(()=>save('source',{Item_ID:'J',Source_ID:approved.Source_ID,Partner_ID:'P',Record_Version:approved.Record_Version},designer),/不属于该料号/);
 assert.throws(()=>save('lot',{...lot,Item_ID:'J',Variant_ID:disabled.Variant_ID,Source_ID:approved.Source_ID},warehouse),/凭证|规格/);
 assert.equal(db.tables.Inventory_Ledger.rows.length,1);
 assert.equal(db.tables.Lot_Ledger_Link.rows.length,0);
});

test('批次拆分可撤销重登，撤销留痕且不改变实物库存',()=>{
 const {db,save}=setup();
 save('policy',policy,admin);
 const v=save('variant',{Name:'设备地址',Parameter:'配置 A'});
 const s=save('source',{Partner_ID:'P'},designer);
 const warehouse={id:'W',warehouse:true};
 const p={Source_ID:s.Source_ID,Variant_ID:v.Variant_ID,Vendor_Lot:'0001',Ledger_ID:'L',Qty:6,Quality:'PENDING'};
 const link=save('lot',p,warehouse);
 assert.equal(link.Record_Version,1);
 const paused=save('policy',{...policy,Enabled:false,Record_Version:1},admin);
 assert.equal(paused.Enabled,false);
 assert.throws(()=>save('lot',{...p,Qty:1},warehouse),/开启批次管理/);
 assert.throws(()=>save('voidLink',{Link_ID:link.Link_ID,Void_Reason:'误选'},warehouse),/变化/);
 assert.throws(()=>save('voidLink',{Link_ID:link.Link_ID,Void_Reason:'',Record_Version:link.Record_Version},warehouse),/Void_Reason/);
 const voided=save('voidLink',{Link_ID:link.Link_ID,Void_Reason:'误选凭证',Record_Version:link.Record_Version,Qty:10},warehouse);
 assert.equal(voided.Enabled,false); assert.equal(voided.Qty,6); assert.equal(voided.Void_Reason,'误选凭证'); assert.equal(voided.Record_Version,2);
 assert.throws(()=>save('voidLink',{Link_ID:link.Link_ID,Void_Reason:'重复',Record_Version:voided.Record_Version},warehouse),/已撤销/);
 assert.equal(db.tables.Lot_Ledger_Link.rows.length,1);
 assert.equal(db.tables.Inventory_Ledger.rows.length,1);
 assert.equal(db.tables.Inventory_Ledger.rows[0].data.Qty_Delta,10);
 save('policy',{...paused,Enabled:true,Record_Version:paused.Record_Version},admin);
 const again=save('lot',{...p,Qty:10},warehouse);
 assert.equal(again.Enabled,true); assert.notEqual(again.Link_ID,link.Link_ID);
 assert.equal(db.tables.Lot_Ledger_Link.rows.length,2);
 assert.throws(()=>save('lot',{...p,Qty:1},warehouse),/超出|已登记/);
});

test('live 目录写入允许提交空授权码供开放测试，超时重试不把密钥写入离线队列或本地缓存',async()=>{
 const {createStore}=await import('../src/store.js');
 const {createMockData}=await import('../src/mock.js');
 const backing={};
 const storage={getItem:k=>backing[k]??null,setItem:(k,v)=>{backing[k]=String(v)},removeItem:k=>{delete backing[k]}};
 const secret='personal-lot-code-0123456789abcdef';
 const calls=[]; let behaviour='timeout';
 const store=createStore(()=>{},{initialConfig:{gasUrl:'https://example.test/exec',token:'api-token'},localStorage:storage,sessionStorage:storage,
  callGas:async(_cfg,action,body,id)=>{calls.push({action,body,id});if(behaviour==='timeout')throw Error('network down');if(behaviour==='denied')throw Object.assign(Error('员工身份或个人授权码无效'),{code:'UNAUTHORIZED'});return {schemaVersion:'5.4',data:createMockData()}}});
 store.state.data=createMockData(); store.state.schemaVersion='5.2';
 const payload={op:'policy',Item_ID:'ITM-002',Employee_ID:'EMP-001',Designer_ID:'EMP-001',Enabled:true,Record_Version:0};
 await assert.rejects(store.saveLot(payload,secret,'REQ-LOT-OLD'),/5\.4/);
 assert.equal(calls.length,0);
 store.state.schemaVersion='5.4';
 await assert.rejects(store.saveLot(payload,secret,'REQ-LOT-1'),/network down/);
 assert.equal(calls.length,2);
 assert.ok(calls.every(c=>c.action==='saveLotCatalog'&&c.id==='REQ-LOT-1'&&c.body.Lot_Key===secret));
 assert.equal(calls[0].body.Lot_Key,secret);
 assert.equal(store.state.queue.length,0); assert.equal(store.state.syncing,false);
 assert.ok(!JSON.stringify(backing).includes(secret));
 behaviour='denied'; calls.length=0;
 await assert.rejects(store.saveLot(payload,secret,'REQ-LOT-2'),/身份/);
 assert.equal(calls.length,1); assert.equal(store.state.queue.length,0);
 assert.ok(!JSON.stringify(backing).includes(secret));
 behaviour='ok'; calls.length=0;
 const saved=await store.saveLot(payload,secret,'REQ-LOT-3');
 assert.equal(saved.ok,true); assert.equal(calls.length,1); assert.equal(store.state.queue.length,0);
 assert.equal(store.state.lastError,''); assert.ok(!JSON.stringify(backing).includes(secret));
 calls.length=0;
 const open=await store.saveLot(payload,'','REQ-LOT-OPEN');
 assert.equal(open.ok,true); assert.equal(calls.length,1); assert.equal(calls[0].body.Lot_Key,'');
});

test('5.3 迁移一次批量创建五张受保护表，重复运行零写入',()=>{
 const sheets=[{title:'Inventory_Ledger',id:1},{title:'Item_Master',id:2}].map(({title,id})=>({title,id,protections:[],getSheetId(){return this.id},getLastColumn(){return 0},getRange(){return {getValues:()=>[]}},getProtections(){return this.protections}}));
 const book={getSheets:()=>sheets,getSheetByName:title=>sheets.find(s=>s.title===title)||null};
 const batches=[]; let locked=false;
 Object.assign(gas, {
  LockService: {getScriptLock: () => ({waitLock() { locked = true; }, releaseLock() { locked = false; }})},
  PropertiesService: {getScriptProperties: () => ({getProperty: () => 'sheet-id'})},
  DriveApp: {getFileById: () => ({getOwner: () => ({getEmail: () => 'owner@example.test'})})},
  SpreadsheetApp: {openById: () => book,ProtectionType:{SHEET:'SHEET'}},
  Sheets: {Spreadsheets: {batchUpdate: ({requests}) => {
   batches.push(requests);
   for (const request of requests) {
    if (request.addSheet) {
     const p = request.addSheet.properties;
     sheets.push({title: p.title, id: p.sheetId, headers: [], protections: [],
      getSheetId() { return this.id; },
      getLastColumn() { return this.headers.length; },
      getRange() { return {getValues: () => [this.headers]}; },
      getProtections() { return this.protections; }});
    }
    if (request.updateCells) {
     sheets.find(s => s.id === request.updateCells.start.sheetId).headers =
      request.updateCells.rows[0].values.map(v => v.userEnteredValue.stringValue);
    }
    if (request.addProtectedRange) {
     const s = sheets.find(s => s.id === request.addProtectedRange.protectedRange.range.sheetId);
     s.protections.push({...request.addProtectedRange.protectedRange,isWarningOnly:()=>false,canEdit:()=>true,getUnprotectedRanges:()=>[]});
    }
   }
  }}}
 });
 const first=gas.migrateAllocation53();
 assert.equal(first.schemaVersion,'5.3');
 assert.deepEqual(Array.from(first.created).sort(),Object.keys(gas.lotTables).sort());
 assert.equal(batches.length,1); assert.equal(batches[0].length,15); assert.equal(locked,false);
 for(const [name,headers] of Object.entries(gas.lotTables)){
  const sheet=sheets.find(s=>s.title===name); assert.deepEqual(Array.from(sheet.headers),Array.from(headers));
  assert.equal(sheet.protections.length,1); assert.equal(sheet.protections[0].warningOnly,false); assert.equal(sheet.protections[0].editors.domainUsersCanEdit,false); assert.deepEqual(Array.from(sheet.protections[0].editors.users),['owner@example.test']);
 }
 assert.deepEqual(Array.from(gas.migrateAllocation53().created),[]); assert.equal(batches.length,1);
 // 任一已有的同名表表头不符时，即使前面的表尚未创建，也不得发出部分批次。
 // 使用一个干净的五表场景验证冲突发生在首张已有表。
 sheets.splice(0,sheets.length,{title:'Inventory_Ledger',id:1,protections:[],getSheetId:()=>1},{title:'Item_Master',id:2,protections:[],getSheetId:()=>2},{title:'Item_Lot_Policy',id:53000,getSheetId:()=>53000,getLastColumn:()=>2,getRange:()=>({getValues:()=>[['Item_ID','Wrong']]}),getProtections:()=>[]});
 assert.throws(()=>gas.migrateAllocation53(),/结构冲突/); assert.equal(batches.length,1); assert.equal(locked,false);
});
