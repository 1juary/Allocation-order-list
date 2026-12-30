import {businessDate} from '../src/dispatch.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createMockData} from '../src/mock.js';
import {renderOrderModalHtml} from '../src/components/orderModal.js';
import {renderActionDrawer} from '../src/components/actionDrawer.js';

const data=createMockData();
function options(html,name){
  return html.split('name="'+name+'"')[1].split('</select>')[0];
}
function blank(html,name){
  const s=options(html,name);
  assert.match(s,/>\s*<option value="">请选择/);
  assert.doesNotMatch(s,/\sselected/);
}
test('新建与复制重新选仓，编辑保留实际仓位',()=>{
  const source={order:{Order_Category:'INTERNAL',Partner_ID:'个人借用仓'},lines:[]};
  blank(renderOrderModalHtml(data,'INTERNAL'),'Internal_Location');
  blank(renderOrderModalHtml(data,'INTERNAL',{copy:source}),'Internal_Location');
  assert.match(options(renderOrderModalHtml(data,'INTERNAL',{editOrder:source}),'Internal_Location'),/个人借用仓" selected/);
  blank(renderOrderModalHtml(data,'PRODUCTION'),'Production_Location');
  blank(renderOrderModalHtml(data,'RD_SAMPLE'),'Partner_ID');
});
test('浏览仓位不代替业务选仓',()=>{
  for(const tab of ['inbound','outbound','assembly','transfer']){
    const html=renderActionDrawer(tab,data,{Location_Holder:'主仓库',From_Location:'主仓库',To_Location:'实验室'});
    blank(html,'Location_Holder');
    if(tab==='transfer'){
      blank(html,'From_Location');
      blank(html,'To_Location');
    }
  }
});

test('调拨数量需明确填写，发生日期默认当天',()=>{
  const html=renderActionDrawer('transfer',data,{Qty:1});
  assert.match(html,/变动数量 <span class="req-star"/);
  assert.match(html,/id="tr-qty"[^>]*placeholder="数量" required/);
  assert.doesNotMatch(html,/id="tr-qty"[^>]*value=/);
  assert.ok(html.includes(`name="Txn_Date" value="${businessDate()}"`));
  assert.doesNotMatch(html,/tr-today/);
});
