import test from 'node:test';
import assert from 'node:assert/strict';
import {createMockData} from '../src/mock.js';
import {matches, suggestions, optionRows, inStockLots, resolveDeductLotTag, validateBatchDeductions} from '../src/search.js';
import {renderOrdersView} from '../src/views/ordersView.js';
import {renderLedgerView} from '../src/views/ledgerView.js';
import {buildCommandEntries,renderCommandResults} from '../src/components/commandPalette.js';
import {renderActionDrawer} from '../src/components/actionDrawer.js';
import {importedChild,renderItemBomInputRow,renderOrderModalHtml} from '../src/components/orderModal.js';

test('project-aware lookups match full-width, mixed case and multiple words',()=>{
  assert.ok(matches('BOLT 机身 - 123','１２３ bolt'));
  assert.ok(!matches('BOLT 机身','bolt 镜头'));
  const d=createMockData();
  const item=d.Item_Master[0];
  item.Alias_Names='独有别称';
  item.Drawing_Number='A-XYZ';
  const opt={value:item.Item_ID,label:'短名称',matches:()=>false,closest:()=>null};
  const rows=optionRows('item',[opt,{...opt,matches:()=>true}],d);
  assert.equal(rows.length,1);
  assert.ok(matches(rows[0].text,'独有 xyz'));
  assert.equal(rows[0].value,item.Item_ID);
  assert.equal(suggestions('master-q',d,'','不存在').some(r=>r.value===item.Item_Name),item.Project_Code==='Common');
});

test('orders, ledger and global commands index material references and contacts',()=>{
  const d=createMockData();
  const l=d.Order_Line[0], item=d.Item_Master.find(i=>i.Item_ID===l.Item_ID);
  item.Drawing_Number='Part-Custom';
  item.Alias_Names='特殊昵称';
  d.Inventory_Ledger[0].Item_ID=item.Item_ID;
  const filters={orderQuery:'特殊昵称 custom',ledgerQuery:item.Item_ID+' 特殊昵称'};
  assert.ok(renderOrdersView(d,{filters}).includes('data-inspect-id="'+l.Order_ID+'"'));
  assert.ok(renderLedgerView(d,{filters}).includes(d.Inventory_Ledger[0].Ledger_ID));
  const commands=buildCommandEntries(d);
  assert.ok(renderCommandResults(commands,filters.orderQuery).includes(l.Order_ID));
  assert.ok(renderCommandResults(commands,d.Contact_Master[0].Phone).includes(d.Contact_Master[0].Contact_Name));
});

test('suggested addresses and lot tags do not leak across partners or items',()=>{
  const d=createMockData();
  d.Contact_Master=[{Partner_ID:'P',Shipping_Address:'甲地址'},{Partner_ID:'Q',Shipping_Address:'乙地址'}];
  d.Inventory_Ledger=[{Item_ID:'I',Lot_Spec_Tag:'批次甲',Location_Holder:'实验室'},
    {Item_ID:'J',Lot_Spec_Tag:'批次乙',Location_Holder:'代管',Custodian_Partner_ID:'Q'}];
  assert.deepEqual(suggestions('address',d,'','ALL','P').map(r=>r.value),['甲地址']);
  assert.deepEqual(suggestions('address',d),[]);
  assert.deepEqual(suggestions('tag',d,'I').map(r=>r.value),['批次甲']);
  assert.deepEqual(suggestions('location',d).map(r=>r.value),['主仓库','实验室','个人借用仓']);
});

test('all order categories and operational drawers support searchable references',()=>{
  const d=createMockData();
  for(const cat of ['RD_SAMPLE','SO_FORMAL','PO_SUPPLIER','PO_ADHOC','SUBCONTRACT','INTERNAL']){
    const html=renderOrderModalHtml(d,cat);
    for(const field of ['data-lookup="partner"','data-lookup="contact"','data-lookup="item"','data-pick-many=".ol-item"','data-suggest="project"','data-suggest="dri"'])assert.ok(html.includes(field),cat+' '+field);
  }
  for(const tab of ['inbound','outbound','assembly','transfer']){
    const html=renderActionDrawer(tab,d);
    assert.match(html,/data-lookup="item"/);
    assert.equal(html.includes('data-suggest="tag"'),false,'旧规格备注不再使用自由输入或历史联想');
    if(tab==='inbound')assert.match(html,/aria-label="入库备注"/);
    else if(tab!=='assembly')assert.match(html,/<select[^>]*class="pi-tag"|<select[^>]*id="tr-tag"/);
    if(tab!=='transfer')assert.match(html,/data-pick-many/);
  }
});

test('BOM import preserves supplier ownership and optional status without copying row identity',()=>{
  const row=importedChild({Recipe_ID:'old',Parent_Item_ID:'old',Child_Item_ID:'B',Qty_Per_Unit:2,Supply_Mode:'SUPPLIER',Is_Optional:true,Notes:'配置'});
  assert.equal(row.Recipe_ID,undefined);
  assert.equal(row.Parent_Item_ID,undefined);
  const html=renderItemBomInputRow(createMockData(),row);
  assert.match(html,/value="SUPPLIER" selected/);
  assert.match(html,/value="true" selected/);
  assert.match(html,/data-lookup="item"/);
});

test('deduction batch tags auto-fill single in-stock lot, filter out zero-stock lots with balances, and block mismatched tags',()=>{
  const d=createMockData();
  d.Item_Master=[
    {Item_ID:'ITM-A',Item_Name:'通用接口件',Unit:'pcs',Status:'Active'},
    {Item_ID:'ITM-B',Item_Name:'双规格板卡',Unit:'套',Status:'Active'}
  ];
  d.Inventory_Ledger=[
    {Item_ID:'ITM-A',Lot_Spec_Tag:'标准接口批次',Qty_Delta:'60',Location_Holder:'主仓库'},
    {Item_ID:'ITM-A',Lot_Spec_Tag:'历史耗尽批次',Qty_Delta:'10',Location_Holder:'主仓库'},
    {Item_ID:'ITM-A',Lot_Spec_Tag:'历史耗尽批次',Qty_Delta:'-10',Location_Holder:'主仓库'},
    {Item_ID:'ITM-A',Lot_Spec_Tag:'实验批次',Qty_Delta:'2',Location_Holder:'实验室'},
    {Item_ID:'ITM-B',Lot_Spec_Tag:'版本V1',Qty_Delta:'5',Location_Holder:'主仓库'},
    {Item_ID:'ITM-B',Lot_Spec_Tag:'版本V2',Qty_Delta:'12',Location_Holder:'主仓库'}
  ];

  // 1) 仅列出当前调出仓位库存 > 0 的真实批次并附带可用余量（过滤 0 库存历史批次与无关默认标准版）
  const mainSuggestions=suggestions('tag',d,'ITM-A','ALL','',{deduct:true,location:'主仓库'});
  assert.deepEqual(mainSuggestions.map(r=>r.value),['标准接口批次']);
  assert.match(mainSuggestions[0].detail,/主仓库可用 60 pcs/);

  // 2) 单一有货批次自动带出真实批次（即便旧逻辑传入默认 '标准版' 也会自动纠偏为 '标准接口批次'）
  assert.equal(resolveDeductLotTag(d,'ITM-A','主仓库',''),'标准接口批次');
  assert.equal(resolveDeductLotTag(d,'ITM-A','主仓库','标准版'),'标准接口批次');
  const trHtml=renderActionDrawer('transfer',d,{Item_ID:'ITM-A',From_Location:'主仓库'});
  // 浏览仓位不能代替业务选仓。选仓后再按上面的规则解析唯一批次。
  assert.match(trHtml,/<select[^>]*id="tr-tag"[^>]*>.*?请先选择调出仓位/);
  assert.match(trHtml,/选定仓位后校验库存/);

  // 3) 多个在库批次时不盲猜 '标准版'，强制提示用户点选具体批次
  assert.equal(resolveDeductLotTag(d,'ITM-B','主仓库',''),'');
  const multiFail=validateBatchDeductions(d,[{Item_ID:'ITM-B',Lot_Spec_Tag:'',Qty:1}],'主仓库');
  assert.equal(multiFail.ok,false);
  assert.match(multiFail.message,/多个在库批次/);

  // 4) 手误输入 0 库存的 '标准版' 或超额扣减时，前端 0ms 秒级拦截并提示当前真实可用批次
  const wrongTag=validateBatchDeductions(d,[{Item_ID:'ITM-A',Lot_Spec_Tag:'标准版',Qty:1}],'主仓库');
  assert.equal(wrongTag.ok,false);
  assert.match(wrongTag.message,/当前可用批次：标准接口批次 ×60/);

  // 5) 单一在库批次留空提交时自动补全为该真实批次并通过校验
  const autoItem={Item_ID:'ITM-A',Lot_Spec_Tag:'',Qty:3};
  const okRes=validateBatchDeductions(d,[autoItem],'主仓库');
  assert.equal(okRes.ok,true);
  assert.equal(autoItem.Lot_Spec_Tag,'标准接口批次');

  // 6) 常规无批次物料（Lot_Spec_Tag 为空）不弹出冗余下拉选项、留空直接扣减通过
  d.Item_Master.push({Item_ID:'ITM-U',Item_Name:'常规线束',Unit:'根',Status:'Active'});
  d.Inventory_Ledger.push({Item_ID:'ITM-U',Lot_Spec_Tag:'',Qty_Delta:'17',Location_Holder:'主仓库'});
  assert.equal(resolveDeductLotTag(d,'ITM-U','主仓库',''),'');
  assert.deepEqual(suggestions('tag',d,'ITM-U','ALL','',{deduct:true,location:'主仓库'}),[]);
  const untaggedItem={Item_ID:'ITM-U',Lot_Spec_Tag:'',Qty:4};
  assert.equal(validateBatchDeductions(d,[untaggedItem],'主仓库').ok,true);
  assert.equal(untaggedItem.Lot_Spec_Tag,'');
});

test('命令面板使用分类胶囊并保留搜索、跳转标识与转义',()=>{
  const entries=[
    {kind:'inspect',inspectKind:'shipment',title:'包裹：<测试>',id:'SHP-X',sub:'A&B',icon:'outbound'},
    {kind:'route',title:'跳转：订单',id:'orders',sub:'NAVIGATION · #orders',icon:'orders'}
  ];
  const html=renderCommandResults(entries,'包裹');
  assert.match(html,/data-type="shipment"/);
  assert.match(html,/data-cmd-id="SHP-X"/);
  assert.match(html,/&lt;测试&gt;/);
  assert.match(html,/A&amp;B/);
  assert.doesNotMatch(html,/data-cmd-kind="route"/);
  assert.match(renderCommandResults(entries,'跳转'),/data-type="route"/);
});
