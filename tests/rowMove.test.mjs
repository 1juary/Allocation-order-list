import test from 'node:test';
import assert from 'node:assert/strict';
import {rememberRows,lineView,sortedRows} from '../src/rowMove.js';

test('manual sequence preserves document identities, other orders and source data',()=>{
  const saved=new Map();
  globalThis.localStorage={getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)};
  const cfg={spreadsheetId:'test'};
  const data={Order_Line:['a','x','b','c'].map(id=>({Order_ID:id==='x'?'other':'one',Order_Line_ID:id,Item_ID:'same',Lot_Spec_Tag:id}))};
  rememberRows(cfg,'lines:one',['b','a']);
  assert.deepEqual(lineView(data,cfg).Order_Line.map(l=>l.Lot_Spec_Tag),['b','x','a','c']);
  assert.equal(lineView(data,{spreadsheetId:'elsewhere'}),data);
  assert.equal(data.Order_Line[0].Order_Line_ID,'a');
  assert.deepEqual(sortedRows(['a','b'],'lines:one',v=>v,cfg),['b','a']);
  rememberRows(cfg,'lines:one',[]);
  assert.equal(lineView(data,cfg),data);
});
