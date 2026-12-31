import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

import { createMockData } from '../src/mock.js';
import { createStore } from '../src/store.js';
import { ORDER_CATEGORY_META } from '../src/model.js';
import { ORDER_POLICIES, PORTAL_GROUPS, orderPolicy, partnerRoleAllowed } from '../src/orderPolicies.js';
import { eligibleSubcontractItems, subcontractEligibility, isUsableFrozenRecipe } from '../src/subcontractEligibility.js';
import { productionPlanRequirements, compareProductionPlan } from '../src/productionPlan.js';
import { renderOrderPortalHtml } from '../src/components/orderPortal.js';
import { renderOrderModalHtml } from '../src/components/orderModal.js';

test('R5-06 门户只列六类有独立后果的业务，按方向分组且不再默认研发寄送', () => {
  const html=renderOrderPortalHtml();
  assert.deepEqual(PORTAL_GROUPS.map(group=>group.title),['对外交付','外部供料与加工','内部生产与流转']);
  assert.equal((html.match(/data-create-portal-cat=/g)||[]).length,6);
  for(const code of ['SO_FORMAL','RD_SAMPLE','SUBCONTRACT','PO_SUPPLIER','PRODUCTION','INTERNAL'])assert.ok(html.includes(`data-create-portal-cat="${code}"`),code);
  assert.equal(html.includes('data-create-portal-cat="PO_ADHOC"'),false);
  assert.equal(html.includes('自由零采申请'),false);
  assert.ok(html.includes('尚未到货才需要预登记'));
  const prereg=renderOrderModalHtml(createMockData(),'PO_ADHOC',{preregister:true});
  assert.equal((prereg.match(/<option value="[A-Z_]+"/g)||[]).filter(x=>x.includes('SO_FORMAL')||x.includes('PO_ADHOC')).length,1);
  assert.match(prereg,/零采待到货预登记（外部 → 我司）/);
});

test('R5-02/03 类型策略裁剪无关字段、伙伴角色与往来名称', () => {
  assert.equal(orderPolicy('PO_SUPPLIER').showDefaultSender,false);
  assert.equal(orderPolicy('PRODUCTION').showStage,false);
  assert.equal(orderPolicy('INTERNAL').purposeLabel,'领用用途');
  assert.equal(partnerRoleAllowed('PO_SUPPLIER','Customer'),false);
  assert.equal(partnerRoleAllowed('SUBCONTRACT','Supplier'),true);
  assert.equal(partnerRoleAllowed('SO_FORMAL','Supplier'),true);
  for(const code of ['SO_FORMAL','RD_SAMPLE','SUBCONTRACT','PO_SUPPLIER','PRODUCTION','INTERNAL'])assert.equal(ORDER_POLICIES[code].portal,true,code);
  const data=createMockData();
  const purchase=renderOrderModalHtml(data,'PO_SUPPLIER');
  assert.match(purchase,/id="ord-default-sender"[^>]*hidden/);
  assert.match(purchase,/name="Stage"[^>]*disabled/);
  assert.match(purchase,/id="spec-quick-chips" hidden/);
  assert.ok(purchase.includes('采购用途'));
  assert.equal(purchase.includes('value="PRT-001"'),false,'采购供货商过滤 Customer-only 客户');
  const production=renderOrderModalHtml(data,'PRODUCTION');
  assert.ok(production.includes('计划产出成品 *'));
  assert.ok(production.includes('本次计划产出数量'));
  assert.ok(production.includes('生产批次 / 领料目的'));
  assert.equal(ORDER_CATEGORY_META.PO_ADHOC.label,'零采待到货预登记（外部 → 我司）');
});

test('R5-01 委外只接受有 BOM 且至少一个我司必选件的实物成品', () => {
  const data=createMockData();
  assert.equal(subcontractEligibility(data,'ITM-006').code,'NO_RECIPE');
  assert.equal(subcontractEligibility(data,'ITM-001').ok,true);
  assert.deepEqual(eligibleSubcontractItems(data).map(item=>item.Item_ID),['ITM-001']);
  const optionalOnly=structuredClone(data);
  for(const row of optionalOnly.BOM_Recipe.filter(r=>r.Parent_Item_ID==='ITM-001')){row.Is_Optional=true;}
  assert.equal(subcontractEligibility(optionalOnly,'ITM-001').code,'NO_COMPANY_PART');
  const supplierOnly=structuredClone(data);
  for(const row of supplierOnly.BOM_Recipe.filter(r=>r.Parent_Item_ID==='ITM-001'))row.Supply_Mode='SUPPLIER';
  assert.equal(subcontractEligibility(supplierOnly,'ITM-001').code,'NO_COMPANY_PART');
  assert.equal(isUsableFrozenRecipe([]),false);
  assert.equal(isUsableFrozenRecipe(data.BOM_Recipe.filter(r=>r.Parent_Item_ID==='ITM-001')),true);
});

test('R5-04 生产计划按产出套数展开必选配方，并识别缺项、超量与计划外物料', () => {
  const data=createMockData();
  assert.deepEqual(productionPlanRequirements(data,'ITM-001',2),[{Item_ID:'ITM-002',Qty:2},{Item_ID:'ITM-003',Qty:2},{Item_ID:'ITM-005',Qty:2}]);
  const required=productionPlanRequirements(data,'ITM-001',2);
  assert.equal(compareProductionPlan(required,{'ITM-002':2,'ITM-003':2,'ITM-005':2}).balanced,true);
  const deviation=compareProductionPlan(required,{'ITM-002':3,'ITM-005':1,'ITM-004':1});
  assert.deepEqual(deviation.missing,[{Item_ID:'ITM-003',required:2,planned:0},{Item_ID:'ITM-005',required:2,planned:1}]);
  assert.deepEqual(deviation.over,[{Item_ID:'ITM-002',required:2,planned:3}]);
  assert.deepEqual(deviation.extra,['ITM-004']);
});

test('R5-01/02/03 本地 store：客户不能做供货商或加工商，无关默认值由表单清空', async()=>{
  const fresh=()=>createStore(()=>{}, {initialConfig:null,localStorage:undefined,sessionStorage:undefined});
  const base={Project_ID:'Project-Alpha',Our_DRI:'体验官',Stage:'EVT',Default_Sender_Employee_ID:'EMP-001',Purpose_Background:'策略验证',Status:'Open'};
  for(const [cat,item,extra] of [['PO_SUPPLIER','ITM-002',{External_Order_No:'X'}],['PO_ADHOC','ITM-006',{}],['SUBCONTRACT','ITM-001',{}]]){
    const store=fresh();
    await assert.rejects(()=>store.mutate('saveOrder',{order:{...base,...extra,Order_Category:cat,Partner_ID:'PRT-001'},lines:[{Item_ID:item,Requested_Qty:1,Fulfilled_Qty:0,Planned_Date:'2027-03-01'}]}),/商业角色|交易对手|仅可选择/,cat);
  }
  const store=fresh();
  await assert.rejects(()=>store.mutate('saveOrder',{order:{...base,Order_Category:'SUBCONTRACT',Partner_ID:'PRT-002'},lines:[{Item_ID:'ITM-006',Requested_Qty:1,Fulfilled_Qty:0,Planned_Date:'2027-03-01'}]}),/BOM/, '无配方原料不能建委外单');
  const valid=await store.mutate('saveOrder',{order:{...base,Order_Category:'SUBCONTRACT',Partner_ID:'PRT-002'},lines:[{Item_ID:'ITM-001',Requested_Qty:1,Fulfilled_Qty:0,Planned_Date:'2027-03-01'}]});
  assert.equal(valid.result.order.Partner_ID,'PRT-002');
  const frozen=store.state.data.Subcontract_BOM.find(row=>row.Order_Line_ID===valid.result.lines[0].Order_Line_ID);
  assert.equal(isUsableFrozenRecipe(JSON.parse(frozen.Recipe_JSON)),true);
});

const gas={Utilities:{formatDate:(_d,_tz,pattern)=>pattern==='yyMM'?'2612':pattern==='yyyyMM'?'202612':'2026-12-31'},console};
vm.runInNewContext(readFileSync('gas/Code.gs','utf8')+';this.tables=TABLES;',gas);
function gasDb(recipeMode='company'){
  const recipe=[{Recipe_ID:'R1',Parent_Item_ID:'FG',Child_Item_ID:'PART',Qty_Per_Unit:1,Supply_Mode:recipeMode==='supplier'?'SUPPLIER':'COMPANY',Is_Optional:false}];
  const seed={Partner_Master:[{Partner_ID:'C',Partner_Name:'客户',Partner_Type:'Customer'},{Partner_ID:'S',Partner_Name:'供应商',Partner_Type:'Supplier'}],Item_Master:[{Item_ID:'FG',Item_Name:'成品',Item_Type:'FG',Status:'Active',Unit:'套'},{Item_ID:'RAW',Item_Name:'原料',Item_Type:'RAW',Status:'Active',Unit:'pcs'},{Item_ID:'PART',Item_Name:'子件',Item_Type:'RAW',Status:'Active',Unit:'pcs'}],BOM_Recipe:recipe};
  const db={requests:[],useApi:true,tables:{},receipts:[]};
  for(const [name,headers] of Object.entries(gas.tables))db.tables[name]=gas.buildMemoryTable_(name,1,headers,[headers,...(seed[name]||[]).map(row=>headers.map(h=>row[h]??''))]);
  return db;
}
test('R5-01/02 GAS 内存表与前端同规则：角色错配与无我司必选件均拒绝',()=>{
  for(const [cat,partner,item,extra] of [['PO_SUPPLIER','C','RAW',{External_Order_No:'X'}],['PO_ADHOC','C','RAW',{}],['SUBCONTRACT','C','FG',{}]]){
    const db=gasDb();
    assert.throws(()=>gas.saveOrder_(db,{order:{Order_Category:cat,Partner_ID:partner,Project_ID:'P',Our_DRI:'u',Status:'Open',...extra},lines:[{Item_ID:item,Requested_Qty:1,Planned_Date:'2027-03-01'}]}),/商业角色/,cat);
  }
  const invalidRecipe=gasDb('supplier');
  assert.throws(()=>gas.saveOrder_(invalidRecipe,{order:{Order_Category:'SUBCONTRACT',Partner_ID:'S',Project_ID:'P',Our_DRI:'u',Status:'Open'},lines:[{Item_ID:'FG',Requested_Qty:1,Planned_Date:'2027-03-01'}]}),/至少需要一个我司供料必选子件/);
  const valid=gasDb();
  const saved=gas.saveOrder_(valid,{order:{Order_Category:'SUBCONTRACT',Partner_ID:'S',Project_ID:'P',Our_DRI:'u',Status:'Open'},lines:[{Item_ID:'FG',Requested_Qty:1,Planned_Date:'2027-03-01'}]});
  assert.equal(saved.order.Partner_ID,'S');
  assert.equal(valid.tables.Subcontract_BOM.rows.length,1);
});
