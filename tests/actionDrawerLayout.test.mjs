import test from 'node:test';
import assert from 'node:assert/strict';
import {createMockData} from '../src/mock.js';
import {renderActionDrawer,renderAssyComponentRow} from '../src/components/actionDrawer.js';
import {businessDate} from '../src/dispatch.js';
import {impact} from '../src/impact.js';
import {transferItems} from '../src/transfer.js';

const data=createMockData();
for(const tab of ['inbound','outbound','assembly','transfer']){
  test(tab+' 保留关联槽、双卡、通栏备注和操作栏',()=>{
    const html=renderActionDrawer(tab,data);
    const positions=['order-link-field','drawer-primary-box','1. ','drawer-lines-head','action-add-line','aux-kit-bar','2. ','name="Notes"','dialog-actions'].map(key=>html.indexOf(key));
    assert.ok(positions.every((n,i)=>n>=0&&(!i||n>positions[i-1])),positions.join(','));
    assert.ok(html.includes('name="Txn_Date" value="'+businessDate()+'"'));
    const row=tab==='assembly'?renderAssyComponentRow(data):html;
    assert.match(row,/data-material-line[\s\S]*data-qty-step="-1"[\s\S]*data-qty-step="1"[\s\S]*line-feedback/);
    assert.match(row,/选定仓位后校验库存/);
    assert.doesNotMatch(html,/tr-today|out-notes-fold/);
  });
}
test('调拨重排后数量、批次和还料来源跟随可见行序',()=>{
  const primary={classList:{contains:()=>true}};
  const extra={classList:{contains:()=>false},dataset:{},querySelector:s=>s==='.tr-lot'?{selectedOptions:[{dataset:{tag:'B'}}]}:s.startsWith('input')?{value:'3'}:{selectedOptions:[{dataset:{},value:'B'}]}};
  const rows=transferItems({querySelectorAll:()=>[extra,primary]},{Item_ID:'A',Qty:1,Lot_Spec_Tag:'A',Loan_Source_Ledger_ID:'LB',source_1:'LA'});
  assert.deepEqual(rows.map(r=>[r.Item_ID,r.Qty,r.Lot_Spec_Tag,r.Loan_Source_Ledger_ID]),[['B',3,'B','LB'],['A',1,'A','LA']]);
});
test('批次不足时即使仓位合计为正也显示预警',()=>{
  const id=data.Item_Master[0].Item_ID;
  const html=impact({...data,Inventory_Ledger:[{Item_ID:id,Qty_Delta:9}]},[{Item_ID:id,Qty_Delta:-1}],{batchWarning:true});
  assert.match(html,/has-warning/);
  assert.match(html,/批次库存不足/);
  assert.match(html,/仓位合计 .*9 → 8/);
});
