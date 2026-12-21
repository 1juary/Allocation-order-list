import test from 'node:test';
import assert from 'node:assert/strict';
import {createMockData} from '../src/mock.js';
import {matches, suggestions, optionRows} from '../src/search.js';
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
  item.Part_Number='A-XYZ';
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
  item.Part_Number='Part-Custom';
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
  assert.deepEqual(suggestions('tag',d,'I').map(r=>r.value),['标准版','批次甲']);
  assert.deepEqual(suggestions('location',d).map(r=>r.value),['主仓库','实验室']);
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
    assert.match(html,/data-suggest="tag"/);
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
