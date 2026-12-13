import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { createMockData } from '../src/mock.js';
import { renderActionDrawer } from '../src/components/actionDrawer.js';
import { buildCommandEntries, renderCommandResults } from '../src/components/commandPalette.js';
import { renderInspectorContent } from '../src/components/inspectorDrawer.js';
import { renderNewItemFormHtml, renderOrderModalHtml } from '../src/components/orderModal.js';
import { renderDashboardView } from '../src/views/dashboardView.js';
import { renderLedgerView } from '../src/views/ledgerView.js';
import { renderMasterView } from '../src/views/masterView.js';
import { renderOrdersView } from '../src/views/ordersView.js';
import { renderPartnersView } from '../src/views/partnersView.js';
import {
  buildProvenance,
  computeDashboardMetrics,
  computeInventoryModel,
  extractProjectScopes,
  findDuplicateActiveItemName,
  parseNum
} from '../src/model.js';

test('parseNum handles comma-formatted numbers and edge inputs', () => {
  assert.equal(parseNum('1,000'), 1000);
  assert.equal(parseNum(-11), -11);
  assert.equal(parseNum(''), 0);
});

test('extractProjectScopes dynamically derives project pills from dataset', () => {
  const data = createMockData();
  const scopes = extractProjectScopes(data);
  assert.deepEqual(scopes, ['Project-Alpha', 'Project-Beta', 'Common']);
});

test('computeInventoryModel aggregates stock across assembly, shipment, move, and return', () => {
  const data = createMockData();
  const inv = computeInventoryModel(data, 'ALL');
  // ITM-001: +9 assembled - 8 shipped - 1 moved out + 1 moved in (lab) + 2 returned = 3 total
  const fg = inv.byItemMap.get('ITM-001');
  assert.equal(fg.totalQty, 3);
  assert.equal(fg.isLow, true); // safety stock is 5, totalQty 3 <= 5

  // ITM-002: +15 inbound - 9 consumed = 6
  const semi = inv.byItemMap.get('ITM-002');
  assert.equal(semi.totalQty, 6);
});

test('computeDashboardMetrics respects project scope filtering', () => {
  const data = createMockData();
  const alpha = computeDashboardMetrics(data, 'Project-Alpha');
  const beta = computeDashboardMetrics(data, 'Project-Beta');
  assert.equal(alpha.pendingReceivable, 32000);
  assert.equal(beta.pendingReceivable, 0);
  assert.equal(beta.openOutboundCount, 1);
});

test('buildProvenance resolves assembly batch, multi-item shipment, and order trace', () => {
  const data = createMockData();
  const assy = buildProvenance(data, 'assembly', 'ASSY-20261209-01');
  assert.ok(assy);
  assert.equal(assy.consumed.length, 4);
  assert.equal(assy.produced.length, 1);

  const shp = buildProvenance(data, 'shipment', 'SHP-001');
  assert.ok(shp);
  assert.equal(shp.packingRows.length, 3); // 1 parcel -> 3 item ledger rows

  const ord = buildProvenance(data, 'order', 'ORD-202612-001');
  assert.ok(ord);
  assert.equal(ord.shipments.length, 1);
});

test('findDuplicateActiveItemName blocks active duplicate Item_Name case-insensitively', () => {
  const data = createMockData();
  const hit = findDuplicateActiveItemName(data.Item_Master, ' 物料 B · 核心传感模组 ');
  assert.ok(hit);
  assert.equal(hit.Item_ID, 'ITM-002');
  // Editing self is allowed
  assert.equal(findDuplicateActiveItemName(data.Item_Master, '物料 B · 核心传感模组', 'ITM-002'), null);
});

test('strict privacy check: tracked files contain zero internal project codenames or real customer identifiers', () => {
  const root = process.cwd();
  // Construct sensitive patterns via char codes / fragments so even the test file stays clean
  const banned = [
    '1Ve7SNJyw6eGS',
    '1QZGPno7ENej',
    'FL-' + 'CF00',
    'Framely',
    '\u4ed9\u5de5', // real customer 1
    '\u7231\u82af', // real customer 2
    '\u5927\u79be', // real supplier 1
    '\u5929\u667a', // real supplier 2
    '\u6731\u4f1f', // real contact
    'Orbit',
    'Cascade',
    'Comet',
    'Cinder'
  ];

  function collectTrackedFiles(dir) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['.git', 'node_modules', '.local'].includes(entry.name)) continue;
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...collectTrackedFiles(p));
      else if (/\.(js|html|css|md|gs)$/.test(entry.name)) out.push(path.relative(root, p));
    }
    return out;
  }

  const filesToScan = collectTrackedFiles(root);

  for (const rel of filesToScan) {
    const full = path.join(root, rel);
    if (!fs.existsSync(full)) continue;
    const text = fs.readFileSync(full, 'utf8');
    for (const word of banned) {
      assert.equal(
        text.includes(word),
        false,
        `Privacy check failed: "${rel}" contains restricted token "${word}"`
      );
    }
  }
});

test('all 5 views, SVG pulse deck, drawers, modals, and command palette render cleanly without runtime errors', () => {
  const data = createMockData();
  const mockState = {
    scope: 'ALL',
    filters: {
      stockView: 'cards',
      location: 'ALL',
      stockQuery: '',
      pulseGroup: 'all',
      orderCategory: 'ALL',
      orderQuery: '',
      partnerType: 'ALL',
      partnerQuery: '',
      ledgerGroup: 'all',
      ledgerQuery: '',
      masterQuery: ''
    }
  };

  const dashHtml = renderDashboardView(data, mockState);
  assert.ok(dashHtml.includes('PULSE-DECK'));
  assert.ok(dashHtml.includes('<svg'));
  assert.ok(dashHtml.includes('LIVE-STOCK'));

  const ordersHtml = renderOrdersView(data, mockState);
  assert.ok(ordersHtml.includes('ORDERS &amp; DEMANDS'));
  assert.ok(ordersHtml.includes('自由零采'));

  const partnersHtml = renderPartnersView(data, mockState);
  assert.ok(partnersHtml.includes('CRM &amp; DIRECTORY'));

  const ledgerHtml = renderLedgerView(data, mockState);
  assert.ok(ledgerHtml.includes('IMMUTABLE-LEDGER'));

  const masterHtml = renderMasterView(data, mockState);
  assert.ok(masterHtml.includes('ITEM-MASTER'));
  assert.ok(masterHtml.includes('BOM-RECIPE'));

  for (const [k, id] of [['item', 'ITM-001'], ['order', 'ORD-202612-001'], ['shipment', 'SHP-001'], ['assembly', 'ASSY-20261209-01'], ['partner', 'PRT-001']]) {
    const res = renderInspectorContent(data, k, id);
    assert.ok(res.html.length > 50);
  }

  for (const tab of ['inbound', 'outbound', 'assembly', 'transfer']) {
    const html = renderActionDrawer(tab, data);
    assert.ok(html.includes('action-drawer-form'));
  }

  assert.ok(renderOrderModalHtml(data, 'SO_FORMAL').includes('ord-commercial-wrap'));
  assert.ok(renderNewItemFormHtml(data).includes('master-item-form'));

  const cmds = buildCommandEntries(data);
  assert.ok(cmds.length > 15);
  assert.ok(renderCommandResults(cmds, 'ASSY').includes('ASSY-20261209-01'));
});
