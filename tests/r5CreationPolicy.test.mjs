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
import { renderOrderModalHtml, stageStatusVisibility } from '../src/components/orderModal.js';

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
  assert.doesNotMatch(purchase,/spec-quick-chips|class="ol-spec"/,'旧规格快捷填入与手工输入已停用');
  assert.ok(purchase.includes('采购用途'));
  assert.equal(purchase.includes('value="PRT-001"'),false,'采购供货商过滤 Customer-only 客户');
  const production=renderOrderModalHtml(data,'PRODUCTION');
  assert.ok(production.includes('计划产出成品 *'));
  assert.ok(production.includes('本次计划产出数量'));
  assert.ok(production.includes('生产批次 / 领料目的'));
  assert.equal(ORDER_CATEGORY_META.PO_ADHOC.label,'零采待到货预登记（外部 → 我司）');
});

test('界面组显隐：阶段与状态整组隐藏，编辑时仅保留有业务含义的字段', () => {
  const data=createMockData();
  const allCats=['SO_FORMAL','RD_SAMPLE','SUBCONTRACT','PO_SUPPLIER','PO_ADHOC','PRODUCTION','INTERNAL'];
  for(const cat of allCats){
    const state=stageStatusVisibility(cat,{hasStatus:false});
    assert.equal(state.visible,state.showStage,`${cat} 新建只显示阶段策略允许的字段`);
    const html=renderOrderModalHtml(data,cat,cat==='PO_ADHOC'?{preregister:true}:{});
    const row=html.match(/<div class="form-grid" id="ord-stage-status-row"[^>]*>/)?.[0];
    assert.ok(row,`${cat} 保留可整体隐藏的字段组外壳`);
    assert.equal(/\shidden(?:\s|>)/.test(row),!state.visible,`${cat} 字段组是否渲染与策略一致`);
    assert.equal(html.includes('<div></div>'),false,`${cat} 不留下空占位单元格`);
    assert.equal((html.match(/name="Status"/g)||[]).length,0,`${cat} 新建不显示通用状态`);
  }
  const prodEdit=stageStatusVisibility('PRODUCTION',{hasStatus:true,production:true});
  assert.deepEqual(prodEdit,{showStage:false,showStatus:false,visible:false});
  const supplierEdit=stageStatusVisibility('PO_SUPPLIER',{hasStatus:true});
  assert.deepEqual(supplierEdit,{showStage:false,showStatus:true,visible:true});
  assert.deepEqual(stageStatusVisibility('RD_SAMPLE',{hasStatus:true}),{showStage:true,showStatus:true,visible:true});
  const editOptions=cat=>({editOrder:{order:{Order_Category:cat,Status:'Partial'},lines:[]}});
  const supplier=renderOrderModalHtml(data,'PO_SUPPLIER',editOptions('PO_SUPPLIER'));
  assert.match(supplier,/id="ord-stage-status-row"\s*>/,'供货商编辑仍有状态可选，整组保留');
  assert.match(supplier,/id="ord-stage-field" hidden/);
  assert.equal((supplier.match(/name="Status"/g)||[]).length,1);
  const production=renderOrderModalHtml(data,'PRODUCTION',editOptions('PRODUCTION'));
  assert.match(production,/id="ord-stage-status-row" hidden/,'产线单编辑没有可用字段时整组隐藏');
  assert.match(production,/<label class="field" hidden>\s*<span>单据状态 \(Status\)<\/span>\s*<select name="Status" disabled>/,'产线状态由生产动作推进，控件停用并随整组隐藏');
  assert.equal((production.match(/name="Status"/g)||[]).length,1,'切换回其他类型时仍可恢复状态字段');
  const research=renderOrderModalHtml(data,'RD_SAMPLE',editOptions('RD_SAMPLE'));
  assert.match(research,/id="ord-stage-status-row"\s*>/);
  assert.equal((research.match(/name="(Stage|Status)"/g)||[]).length,2);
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

test('正式和研发订单共用七个项目阶段，新建默认 EVT1.0，已有阶段不重复迁移',()=>{
  const data=createMockData();
  const stages=['Proto1.0','Proto1.1','EVT1.0','EVT1.1','DVT','PVT','MP'];
  for(const cat of ['SO_FORMAL','RD_SAMPLE']){
    for(const Stage of ['',...stages]){
      const html=renderOrderModalHtml(data,cat,{prefillOrder:{Stage}});
      const select=html.match(/<select name="Stage"[^>]*>([\s\S]*?)<\/select>/)[1];
      assert.deepEqual([...select.matchAll(/value="([^"]+)"/g)].map(m=>m[1]),stages);
      assert.equal(select.match(/value="([^"]+)" selected/)[1],Stage||'EVT1.0');
    }
  }
});
