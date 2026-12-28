import test from 'node:test';
import assert from 'node:assert/strict';
import {bomDocument} from '../src/components/bomPrint.js';
import {compareBomRows,getBomChildPref,saveBomChildPref,sortBomChildren} from '../src/bomOrder.js';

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

test('BOM child sort and drag order persist in storage and apply consistently',()=>{
  const mem=new Map();
  const storage={getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,v),removeItem:k=>mem.delete(k)};
  const byId=new Map([
    ['ITM-010',{Item_ID:'ITM-010',Item_Name:'B组件',Notes:'备注乙'}],
    ['ITM-002',{Item_ID:'ITM-002',Item_Name:'A组件',Notes:'备注甲'}],
    ['ITM-100',{Item_ID:'ITM-100',Item_Name:'C组件',Notes:'备注丙'}]
  ]);
  const lines=[
    {Child_Item_ID:'ITM-010',Qty_Per_Unit:25,Supply_Mode:'SUPPLIER',Is_Optional:false,Notes:''},
    {Child_Item_ID:'ITM-002',Qty_Per_Unit:50,Supply_Mode:'COMPANY',Is_Optional:true,Notes:''},
    {Child_Item_ID:'ITM-100',Qty_Per_Unit:10,Supply_Mode:'COMPANY',Is_Optional:false,Notes:''}
  ];
  const byQtyAsc=lines.slice().sort((a,b)=>compareBomRows(a,b,'qty','asc',{byId}));
  assert.deepEqual(byQtyAsc.map(r=>r.Child_Item_ID),['ITM-100','ITM-010','ITM-002']);
  const byIdDesc=lines.slice().sort((a,b)=>compareBomRows(a,b,'id','desc',{byId}));
  assert.deepEqual(byIdDesc.map(r=>r.Child_Item_ID),['ITM-100','ITM-010','ITM-002']);

  saveBomChildPref('ITM-P',{ids:['ITM-100','ITM-002','ITM-010'],sortKey:'manual',sortDir:'asc'},storage);
  assert.equal(getBomChildPref('ITM-P',storage).sortKey,'manual');
  const sorted=sortBomChildren('ITM-P',[...lines,{Child_Item_ID:'ITM-999',Qty_Per_Unit:1}],storage);
  assert.deepEqual(sorted.map(r=>r.Child_Item_ID),['ITM-100','ITM-002','ITM-010','ITM-999']);
  saveBomChildPref('ITM-P',null,storage);
  assert.equal(getBomChildPref('ITM-P',storage),null);
});

test('BOM Excel preserves reordered nested quantities, supply mode and direct-only scope',async()=>{
  const {bomWorkbook}=await import('../src/bomWorkbook.js');
  const {note}=bomDocument(d,'A',4);
  note.rows.reverse();
  const xml=await bomWorkbook(note,null,'2026-12-28').text();
  assert.ok(xml.includes('BOM 物料清单')&&xml.includes('供应商自备 · 选配'));
  assert.ok(xml.includes('r="F3" s="3"><v>4</v>'));
  assert.ok(xml.includes('r="F4" s="3"><v>24</v>'));
  const direct=await bomWorkbook(bomDocument(d,'A',4,false).note,null,'2026-12-28').text();
  assert.ok(direct.includes('仅直接子件')&&!direct.includes('<v>24</v>'));
});
