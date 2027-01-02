import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../src/store.js';
import {createMockData} from '../src/mock.js';
import {computeInventoryModel} from '../src/model.js';

const day='2027-01-03';

test('本地演示全链路：新增料号与微变体 → 新批次入库 → 出库调拨 → 生产订单 → 正式订单发货',async()=>{
 const store=createStore(()=>{},{initialConfig:null,localStorage:undefined,sessionStorage:undefined});
 const data=store.state.data;
 assert.equal(store.state.mode,'demo');

 // 1. 新建可调配置的原材料与成品料号，成品 BOM 每套消耗 2 个原材料。
 const rawRes=await store.mutate('saveItem',{item:{Item_Name:'本地仿真可调传感器',Drawing_Number:'SIM-RAW-001',Alias_Names:'仿真原料',Item_Type:'RAW',Unit:'pcs',Project_Code:'Project-Alpha',Safety_Stock:0,Is_Key_Focus:false,Status:'Active',Notes:'全链路仿真'},syncBom:true,bomLines:[]});
 const rawId=rawRes.result.item.Item_ID;
 assert.match(rawId,/^ITM-/);
 const fgRes=await store.mutate('saveItem',{item:{Item_Name:'本地仿真终端成品',Drawing_Number:'SIM-FG-001',Alias_Names:'仿真诚品',Item_Type:'FG',Unit:'套',Project_Code:'Project-Alpha',Safety_Stock:0,Is_Key_Focus:true,Status:'Active',Notes:'全链路仿真'},syncBom:true,bomLines:[{Child_Item_ID:rawId,Qty_Per_Unit:2,Supply_Mode:'COMPANY',Is_Optional:false,Notes:'仿真必选件'}]});
 const fgId=fgRes.result.item.Item_ID;
 assert.notEqual(fgId,rawId);

 // 2. 料号管理预设字段和选项；入库值默认为空。
 await store.saveLot({op:'policy',Item_ID:rawId,Employee_ID:'EMP-001',Designer_ID:'EMP-001',Delegate_ID:'',Enabled:true,Record_Version:0},'','SIM-POLICY');
 const policy=data.Item_Lot_Policy.find(r=>r.Item_ID===rawId);
 assert.deepEqual([policy.Variant_Enabled,policy.Source_Enabled,policy.Lot_Enabled,policy.Note_Enabled],[true,true,true,true]);
 await store.saveLot({op:'variant',Item_ID:rawId,Employee_ID:'EMP-001',Name:'设备地址',Parameter:'蓝标 0x6c',Enabled:true,Is_Default:false,Record_Version:0},'','SIM-V1');
 await store.saveLot({op:'variant',Item_ID:rawId,Employee_ID:'EMP-001',Name:'设备地址',Parameter:'红标 0x20',Enabled:true,Is_Default:false,Record_Version:0},'','SIM-V2');
 const variants=data.Item_Variant.filter(r=>r.Item_ID===rawId);
 assert.equal(variants.length,2);assert.ok(variants.every(v=>!v.Is_Default));
 await store.saveLot({op:'source',Item_ID:rawId,Employee_ID:'EMP-001',Partner_ID:'PRT-002',Manufacturer:'仿真工厂',Vendor_Part:'SIM-PN-01',Record_Version:0},'','SIM-S1');
 const source=data.Item_Approved_Source.find(r=>r.Item_ID===rawId);assert.equal(source.Approval,'APPROVED');assert.equal(source.Enabled,true);

 // 3. 收料入库：选择预设微变体、批准来源，主动登记新供应商批次与送货日期，并写自由备注。
 const mainQty=id=>data.Inventory_Ledger.reduce((n,r)=>n+(r.Item_ID===id&&r.Location_Holder==='主仓库'?Number(r.Qty_Delta):0),0);
 const totalQty=id=>computeInventoryModel(data,'ALL').byItemMap.get(id)?.totalQty||0;
 const inbound=await store.mutate('recordInbound',{Txn_Date:'2027-01-03',Movement_Type:'102_FREE_IN',Location_Holder:'主仓库',Items:[{Item_ID:rawId,Qty:20,Location_Holder:'主仓库',Structured_Receipt:true,Receipt_Note:'首批包装完好；原文“标准版”仅作备注',Variant_ID:variants[0].Variant_ID,Source_ID:source.Source_ID,Vendor_Lot:'SUP-SIM-001',Vendor_Date:'2026-12-30',Vendor_Date_Type:'DELIVERY'}]});
 assert.equal(inbound.result.ledger.length,1);assert.equal(mainQty(rawId),20);assert.equal(totalQty(rawId),20);
 assert.equal(inbound.result.ledger[0].Lot_Spec_Tag,'');
 let link=data.Lot_Ledger_Link.find(r=>r.Ledger_ID===inbound.result.ledger[0].Ledger_ID);
 assert.ok(link);assert.deepEqual([link.Item_ID,link.Variant_ID,link.Source_ID,link.Qty,link.Original_Tag],[rawId,variants[0].Variant_ID,source.Source_ID,20,'首批包装完好；原文“标准版”仅作备注']);
 let lot=data.Lot_Master.find(r=>r.Lot_ID===link.Lot_ID);
 assert.deepEqual([lot.Vendor_Lot,lot.Vendor_Date,lot.Vendor_Date_Type,lot.Source_ID],['SUP-SIM-001','2026-12-30','DELIVERY',source.Source_ID]);
 assert.ok(data.Inventory_Ledger.find(r=>r.Ledger_ID===inbound.result.ledger[0].Ledger_ID).Txn_Date==='2027-01-03');

 const stockKey=inbound.result.ledger[0].Stock_Key;
 assert.ok(stockKey);
 // 4. 非关联的模拟物料出库 2 件。
 const direct=await store.mutate('recordOutbound',{Txn_Date:'2027-01-03',Location_Holder:'主仓库',Partner_ID:'PRT-004',Carrier:'自提/面交',Qty:2,Item_ID:rawId,Items:[{Item_ID:rawId,Qty:2,Lot_Spec_Tag:stockKey}]});
 assert.equal(direct.result.ledger.length,1);assert.equal(direct.result.ledger[0].Qty_Delta,-2);assert.equal(mainQty(rawId),18);assert.equal(totalQty(rawId),18);

 // 5. 主仓库调拨 3 件到实验室；总量不变，仓位守恒。
 await store.mutate('recordTransferOrAdjust',{Movement_Type:'202_INTERNAL_MOVE',Txn_Date:'2027-01-03',Item_ID:rawId,Lot_Spec_Tag:stockKey,Qty:3,From_Location:'主仓库',To_Location:'实验室',Notes:'仿真领用至实验室'});
 assert.equal(mainQty(rawId),15);assert.equal(data.Inventory_Ledger.reduce((n,r)=>n+(r.Item_ID===rawId&&r.Location_Holder==='实验室'?Number(r.Qty_Delta):0),0),3);assert.equal(totalQty(rawId),18);

 // 6. 建立关联生产订单：计划投入 4 件原材料，完工产出 2 套成品。
 const prodRes=await store.mutate('saveOrder',{order:{Order_Category:'PRODUCTION',Project_ID:'Project-Alpha',Our_DRI:'仿真制造员',Purpose_Background:'本地仿真生产订单',Status:'Open',Production_Location:'产线仓',Output_Item_ID:fgId},lines:[{Item_ID:rawId,Requested_Qty:4,Fulfilled_Qty:0,Planned_Date:'2027-01-03',Line_Status:'Open',Spec_Variant:''}]});
 const prod=prodRes.result.order;assert.equal(prod.Order_Category,'PRODUCTION');
 const prodLine=data.Order_Line.find(l=>l.Order_ID===prod.Order_ID);
 const issued=await store.mutate('recordProduction',{order:prod.Order_ID,date:'2027-01-03',op:'issue',version:prod.Record_Version,items:[{item:rawId,line:prodLine.Order_Line_ID,qty:4,tag:stockKey}]});
 assert.equal(issued.result.rows.length,2);assert.equal(mainQty(rawId),11);
 assert.equal(data.Inventory_Ledger.filter(r=>r.Ref_Order_ID===prod.Order_ID&&r.Location_Holder==='产线仓').reduce((n,r)=>n+Number(r.Qty_Delta),0),4);
 const finished=await store.mutate('recordProduction',{order:prod.Order_ID,date:'2027-01-03',op:'finishReturn',version:data.Order_Master.find(o=>o.Order_ID===prod.Order_ID).Record_Version,items:[{item:rawId,line:prodLine.Order_Line_ID,qty:4,tag:stockKey}],returns:[],output:fgId,qty:2});
 assert.ok(finished.result.rows.some(r=>r.Movement_Type==='302_ASSY_PRODUCE'||r.Movement_Type==='604_PROD_IN'||r.Qty_Delta===2));
 assert.equal(mainQty(fgId),2);assert.equal(mainQty(rawId),11);
 const closed=await store.mutate('recordProduction',{order:prod.Order_ID,date:'2027-01-03',op:'close',version:data.Order_Master.find(o=>o.Order_ID===prod.Order_ID).Record_Version,items:[]});
 assert.equal(data.Order_Master.find(o=>o.Order_ID===prod.Order_ID).Status,'Done');
 assert.equal(closed.result.rows.length,0);

 // 7. 新建正式客户订单 2 套并关联发货；成品清零，订单与明细完成。
 const soRes=await store.mutate('saveOrder',{order:{Order_Category:'SO_FORMAL',Project_ID:'Project-Alpha',Partner_ID:'PRT-001',Contact_ID:'CNT-001',Our_DRI:'仿真销售员',Default_Sender_Employee_ID:'EMP-001',Stage:'EVT',External_Order_No:'SIM-SO-20270103',Purpose_Background:'本地仿真正式订单',Status:'Open',Invoice_Status:'Pending',Payment_Amount:1000},lines:[{Item_ID:fgId,Requested_Qty:2,Fulfilled_Qty:0,Planned_Date:'2027-01-03',Line_Status:'Open',Spec_Variant:''}]});
 const so=soRes.result.order;const soLine=data.Order_Line.find(l=>l.Order_ID===so.Order_ID);assert.equal(so.Order_Category,'SO_FORMAL');
 const shipped=await store.mutate('recordOutbound',{Txn_Date:'2027-01-03',Location_Holder:'主仓库',Partner_ID:'PRT-001',Contact_ID:'CNT-001',Carrier:'顺丰',Tracking_No:'SIM-TRK-001',Items:[{Item_ID:fgId,Qty:2,Lot_Spec_Tag:'',Ref_Order_ID:so.Order_ID,Ref_Order_Line_ID:soLine.Order_Line_ID}]});
 assert.equal(shipped.result.ledger.length,1);assert.equal(shipped.result.ledger[0].Qty_Delta,-2);assert.equal(shipped.result.ledger[0].Ref_Order_ID,so.Order_ID);
 assert.equal(mainQty(fgId),0);assert.equal(data.Order_Master.find(o=>o.Order_ID===so.Order_ID).Status,'Done');assert.equal(data.Order_Line.find(l=>l.Order_Line_ID===soLine.Order_Line_ID).Fulfilled_Qty,2);

 // 全链路结束后结构化入库关联不被后续移动覆盖，原始自由备注仍可追溯。
 assert.equal(data.Inventory_Ledger.filter(r=>r.Item_ID===rawId).reduce((n,r)=>n+Number(r.Qty_Delta),0),14);
 assert.equal(data.Lot_Ledger_Link.filter(r=>r.Item_ID===rawId).length,7);
 assert.equal(data.Lot_Ledger_Link.find(r=>r.Item_ID===rawId).Original_Tag,'首批包装完好；原文“标准版”仅作备注');
});
