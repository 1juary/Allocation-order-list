import test from 'node:test';
import assert from 'node:assert/strict';
import {createMockData} from '../src/mock.js';
import {renderInspectorContent} from '../src/components/inspectorDrawer.js';

test('取消行在前时保留后续明细的指标标题与操作列',()=>{
  const data=createMockData();
  const line=data.Order_Line[0];
  data.Order_Line.unshift({...line,Order_Line_ID:'cancel-test',Line_Status:'Cancelled'});
  const {html}=renderInspectorContent(data,'order',line.Order_ID);
  assert.match(html,/class="cancelled-metrics muted" colspan="3"/);
  assert.match(html,/data-metric="需求"/);
  assert.match(html,/<th class="num-col [^"]*">需求<\/th>/);
});
