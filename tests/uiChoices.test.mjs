import test from 'node:test';
import assert from 'node:assert/strict';
import {showChoices,ensureChoice,materialChoice} from '../src/ui/choices.js';

function listBox(){
  return {scrollHeight:1800,clientHeight:320,children:[],scrollTop:0,
    set innerHTML(value){this.children=[];this.empty=value},
    insertAdjacentHTML(where,html){assert.equal(where,'beforeend');this.children.push(...JSON.parse('['+html.slice(0,-1)+']'))}};
}
const rows=Array.from({length:123},(_,i)=>'ITM-'+i);
const render=(id,i)=>JSON.stringify([id,i])+',';

test('选择器按需追加，键盘跨页和跳至末项保持候选 ID 与位置一致',()=>{
  const list=listBox();
  showChoices(list,rows,render);
  assert.equal(list.children.length,40);
  list.scrollTop=1450;
  list.onscroll();
  assert.equal(list.children.length,80);
  ensureChoice(list,80);
  assert.equal(list.children.length,120);
  ensureChoice(list,-1);
  assert.deepEqual(list.children,rows.map((id,i)=>[id,i]));
});

test('多选重绘保留进度，重新搜索清空旧候选与滚动回调',()=>{
  const list=listBox();
  showChoices(list,rows,render);
  ensureChoice(list,81);
  list.scrollTop=1240;
  showChoices(list,rows,render,'',true);
  assert.equal(list.scrollTop,1240);
  assert.equal(list.children.length,120);
  showChoices(list,['B'],render);
  assert.equal(list.scrollTop,0);
  assert.deepEqual(list.children,[['B',0]]);
  showChoices(list,[],null,'空');
  ensureChoice(list,-1);
  assert.equal(list.empty,'空');
  assert.equal(list.onscroll,null);
});

test('物料选项转义名称及批次信息，保留停用标识',()=>{
  const html=materialChoice({Item_ID:'ABC',Item_Name:'<img>',Status:'Deprecated'},'A&B');
  assert.match(html,/&lt;img&gt;（停用）/);
  assert.match(html,/ABC · A&amp;B/);
});
