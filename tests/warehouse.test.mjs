import test from 'node:test';
import assert from 'node:assert/strict';
import {createMockData} from '../src/mock.js';
import {matchesPlace,placeQty,places} from '../src/warehouse.js';
import {renderLedgerView} from '../src/views/ledgerView.js';
import {renderInspectorContent} from '../src/components/inspectorDrawer.js';
import {renderMasterView} from '../src/views/masterView.js';

test('warehouse buckets partition lots, including laboratory aliases and supplier custody',()=>{
  const lots=['主仓库','内部实验室','实验室','产线仓二','委外仓·A','保管人','报废仓'].map((loc,i)=>({loc,qty:i+1}));
  assert.deepEqual(places.map(([k])=>placeQty({lots},k)),[1,5,4,5,6,7,28]);
  assert.ok(matchesPlace('内部实验室','exact:内部实验室'));
  assert.ok(!matchesPlace('实验室','exact:内部实验室'));
  assert.ok(matchesPlace('','主仓库'));
});

test('paired issues stay intact and filtered quantities agree in ledger, item, order and matrix',()=>{
  const d=createMockData(),item=d.Item_Master[0].Item_ID,o=d.Order_Master[0];
  o.Order_Category='PRODUCTION';
  d.Inventory_Ledger=[7,-3,3].map((n,i)=>({Item_ID:item,Ledger_ID:'WH-'+i,Txn_Date:'2026-01-01',
    Movement_Type:i?'601_PROD_ISSUE':'101_PO_IN',Location_Holder:i===2?'产线仓':'主仓库',Qty_Delta:n,
    Lot_Spec_Tag:'T',Ref_Order_ID:i?o.Order_ID:''}));
  const before=JSON.stringify(d);
  for(const [place,qty,count,net] of [[undefined,4,1,'-3'],['PROD',3,1,'+3'],['ALL',7,2,'0']]){
    const ledger=renderLedgerView(d,{filters:{ledgerPlace:place,ledgerGroup:'prod'}});
    assert.ok(ledger.includes('净变动 <strong>'+net+'</strong>'));
    assert.equal(ledger.includes('WH-1'),place!=='PROD');
    assert.equal(ledger.includes('WH-2'),!!place);
    const detail=renderInspectorContent(d,'item',item,place).html;
    assert.ok(detail.includes('<span>'+qty+'</span>'));
    assert.ok(detail.includes('库存流水 ('+(place==='PROD'?1:count+1)+')'));
    assert.ok(renderInspectorContent(d,'order',o.Order_ID,place).html.includes('生产领料记录 ('+count+')'));
  }
  const matrix=renderMasterView(d,{filters:{masterMatrix:true},scope:'ALL'});
  assert.ok(matrix.includes('data-stock-place="PROD">3</button>'));
  assert.equal(JSON.stringify(d),before);
});

test('a wrong lot shows the exact deficit without treating positive warehouse stock as negative',()=>{
  const data=createMockData(),id=data.Item_Master[0].Item_ID;
  const move=(n,tag,loc='主仓库')=>({Item_ID:id,Qty_Delta:n,Lot_Spec_Tag:tag,Location_Holder:loc,Movement_Type:'202_INTERNAL_MOVE',Txn_Date:'2026-12-21'});
  data.Inventory_Ledger=[move(78,'批次A'),move(-11,'批次A'),move(-6,'批次A'),move(-1,''),move(1,'','实验室')];
  const view=place=>renderInspectorContent(data,'item',id,place).html;
  assert.match(view(),/库存记录余额异常/);
  assert.match(view(),/主仓库 · 未填写备注　-1/);
  assert.match(view(),/<span>60<\/span>/);
  assert.doesNotMatch(view(),/库存为负/);
  for(const r of data.Inventory_Ledger)r.Lot_Spec_Tag='批次A';
  assert.doesNotMatch(view(),/库存记录余额异常|库存为负/);
  assert.match(view('ALL'),/<span>61<\/span>/);
  data.Inventory_Ledger.push(move(-2,'批次A','实验室'));
  assert.doesNotMatch(view(),/库存记录余额异常|库存为负/);
  assert.match(view('实验室'),/库存为负/);
  assert.match(view('ALL'),/库存记录余额异常/);
});
