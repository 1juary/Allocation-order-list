import test from 'node:test';
import assert from 'node:assert/strict';
import {helpDot} from '../src/components/helpDot.js';
import {createMockData} from '../src/mock.js';
import {renderOrderModalHtml} from '../src/components/orderModal.js';
import {formalEditor} from '../src/components/formalDelivery.js';
import {renderInspectorContent} from '../src/components/inspectorDrawer.js';

test('字段解释可键盘访问，转义引号及标签，不增加提交字段',()=>{
  const html=helpDot('A "B" <img>');
  assert.match(html,/tabindex="0"/);
  assert.match(html,/aria-label="A &quot;B&quot; &lt;img&gt;"/);
  assert.doesNotMatch(html,/<img|<input|<button/);
});

test('单据说明跟随类型，必填和日期错误仍独立展示',()=>{
  const data=createMockData();
  const out=renderOrderModalHtml(data,'SO_FORMAL');
  const po=renderOrderModalHtml(data,'PO_SUPPLIER');
  assert.match(out,/data-tip="向客户交货/);
  assert.match(po,/data-tip="按采购单收货/);
  assert.match(out,/id="ord-date-error" role="alert"/);
  assert.match(out,/id="ord-cat-select" required/);
});

test('物流及打印说明收进问号，保留编辑和明细控件',()=>{
  const ship=renderInspectorContent(createMockData(),'shipment','SHP-001').html;
  assert.match(ship,/data-tip="仅在需要补录/);
  assert.match(ship,/data-quick-ship-form/);
  const editor=formalEditor({rows:[]});
  assert.match(editor,/data-tip="本单修改仅用于打印/);
  assert.match(editor,/data-line-total/);
});
