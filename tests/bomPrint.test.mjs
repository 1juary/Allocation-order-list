import test from 'node:test';
import assert from 'node:assert/strict';
import {bomDocument} from '../src/components/bomPrint.js';

const d={Item_Master:['A','B','C'].map(Item_ID=>({Item_ID,Item_Name:Item_ID,Unit:'pcs'})),
  BOM_Recipe:[
    {Parent_Item_ID:'A',Child_Item_ID:'B',Qty_Per_Unit:2,Is_Optional:true},
    {Parent_Item_ID:'B',Child_Item_ID:'C',Qty_Per_Unit:3,Supply_Mode:'SUPPLIER'},
    {Parent_Item_ID:'A',Child_Item_ID:'C',Qty_Per_Unit:1}
  ]};
test('BOM print scales nested quantities, preserves paths and does not change source',()=>{
  const snapshot=structuredClone(d);
  const {rows}=bomDocument(d,'A',4).note;
  assert.deepEqual(rows.map(r=>[r[6],r[3]]),[['B','8'],['C','24'],['C','4']]);
  assert.match(rows[1][2],/供应商自备.*选配/s);
  assert.deepEqual(bomDocument(d,'A',4,false).note.rows.map(r=>r[3]),['8','4']);
  assert.equal(bomDocument(d,'B').note.rows[0][3],'3');
  assert.deepEqual(d,snapshot);

  const kitDoc=bomDocument({
    Item_Master:[
      {Item_ID:'ITM-K1',Item_Name:'测试虚拟包',Item_Type:'KIT',Unit:'套'},
      {Item_ID:'ITM-P1',Item_Name:'测试子板',Item_Type:'SEMI',Drawing_Number:'DRW-01',Unit:'pcs',Notes:'主数据物料备注'}
    ],
    BOM_Recipe:[{Parent_Item_ID:'ITM-K1',Child_Item_ID:'ITM-P1',Qty_Per_Unit:2,Notes:''}]
  },'ITM-K1',1).note;
  assert.equal(kitDoc.rows[0][7],'测试虚拟包');
  assert.equal(kitDoc.rows[0][0],'');
  assert.equal(kitDoc.rows[0][1],'测试子板');
  assert.equal(kitDoc.rows[0][8],'主数据物料备注');
  assert.ok(!kitDoc.bom.info.includes('ITM-K1'));
});
test('printing blocks incomplete or circular BOMs and invalid quantities',()=>{
  assert.throws(()=>bomDocument(d,'A',0),/正整数/);
  assert.throws(()=>bomDocument({...d,Item_Master:d.Item_Master.slice(0,2)},'A'),/找不到/);
  assert.throws(()=>bomDocument({...d,BOM_Recipe:[...d.BOM_Recipe,{Parent_Item_ID:'C',Child_Item_ID:'A',Qty_Per_Unit:1}]},'A'),/循环/);
});
