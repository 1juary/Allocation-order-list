import test from 'node:test';
import assert from 'node:assert/strict';
import { stockReport } from '../src/stockExport.js';
import { masterSelection, renderMasterView } from '../src/views/masterView.js';
import { stockWorkbook } from '../src/stockWorkbook.js';

const data = {
  Item_Master:['A','B','C','KIT'].map((Item_ID,i)=>({Item_ID,Item_Type:i===3?'KIT':'RAW',
    Item_Name:'接口 & '+i,Drawing_Number:'00'+i,Project_Code:'Bolt',Unit:'pcs'})),
  Inventory_Ledger:[['A','主仓库',7],['A','主仓库',-3],['A','产线仓',3],['B','主仓库',-1]]
    .map(([Item_ID,Location_Holder,Qty_Delta])=>({Item_ID,Location_Holder,Qty_Delta}))
};
const state={scope:'Bolt',filters:{masterQuery:'接口'}};
const selected=masterSelection(data,state);
test('stock report respects scope, stock signs, numeric sorting and warehouse moves',()=>{
  assert.match(renderMasterView(data,state),/data-stock-export/);
  assert.deepEqual(stockReport(selected,'主仓库','全部库存').rows.map(r=>r[6]),[-1,0,4]);
  assert.deepEqual(stockReport(selected,'matrix','有库存 (> 0)').rows[0].slice(6),[7,4,0,3,0,0,0]);
  assert.equal(stockReport(selected,'PROD','非零库存').rows[0][6],3);
  assert.equal(stockReport(selected,'主仓库','负库存').rows[0][0],'B');
  assert.equal(stockReport(selected,'主仓库','零库存').rows.length,1);
  assert.deepEqual(stockReport(selected,'ALL','全部库存',1,-1).rows.map(r=>r[1]),['002','001','000']);
  assert.equal(stockReport(masterSelection(data,{filters:{masterQuery:'不存在'}}),'ALL','全部库存').rows.length,0);
});
test('workbook keeps text inert and enables filtering and A4 output',async()=>{
  const {columns,rows}=stockReport(selected,'主仓库','全部库存');
  const xml=await stockWorkbook(columns,rows,'=A1 & B1').text();
  assert.match(xml,/autoFilter ref="A2:H5"/);
  assert.match(xml,/paperSize="9"/);
  assert.match(xml,/=A1 &amp; B1/);
  assert.doesNotMatch(xml,/<f>/);
});
