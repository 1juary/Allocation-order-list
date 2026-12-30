import test from 'node:test';
import assert from 'node:assert/strict';
import {activeFilterCount,filterPopover,popoverPosition} from '../src/components/filterPopover.js';
import {renderOrdersView} from '../src/views/ordersView.js';
import {renderLedgerView} from '../src/views/ledgerView.js';
import {createMockData} from '../src/mock.js';

test('filter popovers expose an active count and escape their title',()=>{
  assert.equal(activeFilterCount({po:'PO-1',buyer:'',sender:'A'},['po','buyer','sender']),2);
  const html=filterPopover({id:'demo-filters',label:'更多<筛选>',active:2,body:'<div>fields</div>'});
  assert.match(html,/popovertarget="demo-filters"/);
  assert.match(html,/aria-expanded="false"/);
  assert.match(html,/aria-label="2 项已生效">2</);
  assert.match(html,/更多&lt;筛选&gt;/);
  assert.match(html,/data-filter-close/);
});

test('popover position stays inside narrow viewports',()=>{
  assert.deepEqual(popoverPosition({left:780,right:850,bottom:60},{width:390,height:844},820),{
    left:12,top:68,width:366,maxHeight:764
  });
  const pos=popoverPosition({left:180,right:260,bottom:50},{width:1280,height:720},820);
  assert.ok(pos.left>=12&&pos.left+pos.width<=1268);
  assert.ok(pos.top>=12&&pos.maxHeight>=180);
});

test('orders keep shipping filters collapsed and count shipping-only filters as active',()=>{
  const html=renderOrdersView(createMockData(),{scope:'ALL',filters:{orderView:'table',shipping:{po:'PO-TEST',receiver:'客户'}}});
  assert.match(html,/popovertarget="order-ship-filters"/);
  assert.match(html,/aria-label="2 项已生效">2</);
  assert.match(html,/data-reset-page="orders"/);
  assert.ok(html.indexOf('id="order-ship-filters"')>0);
  assert.match(html,/data-shipping="po"/);
});

test('ledger moves type and warehouse filters into the floating overlay',()=>{
  const html=renderLedgerView(createMockData(),{scope:'ALL',filters:{ledgerPlace:'实验室',ledgerGroup:'prod',ledgerQuery:''}});
  assert.match(html,/popovertarget="ledger-extra-filters"/);
  assert.match(html,/aria-label="2 项已生效">2</);
  assert.match(html,/data-ledger-group="prod" aria-pressed="true"/);
  assert.match(html,/data-warehouse="ledgerPlace"/);
});
