import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { createMockData } from '../src/mock.js';
import { createStore } from '../src/store.js';
import { renderActionDrawer } from '../src/components/actionDrawer.js';
import { buildCommandEntries, renderCommandResults } from '../src/components/commandPalette.js';
import { renderInspectorContent } from '../src/components/inspectorDrawer.js';
import {
  buildPartnerContactOptions,
  defaultPlannedDateFor,
  renderNewItemFormHtml,
  renderOrderModalHtml
} from '../src/components/orderModal.js';
import { renderDashboardView } from '../src/views/dashboardView.js';
import { renderLedgerView } from '../src/views/ledgerView.js';
import { renderMasterView } from '../src/views/masterView.js';
import { renderOrdersView } from '../src/views/ordersView.js';
import { renderPartnersView } from '../src/views/partnersView.js';
import {
  buildPendingActionQueue,
  buildProvenance,
  classifyOrderAlert,
  classifyStockSeverity,
  computeDashboardMetrics,
  computeInventoryModel,
  extractProjectScopes,
  findDuplicateActiveItemName,
  parseNum,
  sortLedgerDesc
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

test('UI-02 classifyStockSeverity distinguishes normal, low, stockout, and negative stock', () => {
  // Normal key item above safety stock
  assert.equal(classifyStockSeverity({ isKey: true, totalQty: 12, safetyStock: 5, lots: [{ qty: 12 }], ledgerCount: 2 }).level, 'normal');
  // Key item touching or below safety stock (but > 0) -> amber "low" (偏低), not red frame
  assert.equal(classifyStockSeverity({ isKey: true, totalQty: 3, safetyStock: 5, lots: [{ qty: 3 }], ledgerCount: 2 }).level, 'low');
  // Key item depleted after activity (ledgerCount > 0) -> terracotta "stockout" (缺料)
  assert.equal(classifyStockSeverity({ isKey: true, totalQty: 0, safetyStock: 5, lots: [], ledgerCount: 3 }).level, 'stockout');
  // D3: Brand-new key item with 0 ledger history and 0 demand -> "uninitialized" (未建仓), not false-alarm red stockout
  const uninit = classifyStockSeverity({ isKey: true, totalQty: 0, safetyStock: 5, lots: [], ledgerCount: 0, reservedQty: 0, inboundQty: 0 });
  assert.equal(uninit.level, 'uninitialized');
  assert.equal(uninit.isAlert, false);
  // D3: Brand-new item with open inbound PO -> "inbound_pending" (待首到货)
  const pendingIn = classifyStockSeverity({ isKey: true, totalQty: 0, safetyStock: 5, lots: [], ledgerCount: 0, reservedQty: 0, inboundQty: 10 });
  assert.equal(pendingIn.level, 'inbound_pending');
  assert.equal(pendingIn.isAlert, false);
  // Any item with negative total or negative lot -> "negative" (负库存需对账)
  assert.equal(classifyStockSeverity({ isKey: false, totalQty: 2, safetyStock: 0, lots: [{ qty: 5 }, { qty: -3 }], ledgerCount: 2 }).level, 'negative');
});

test('UI-02 classifyOrderAlert grades due today, overdue, stale overdue, payment overdue, and suppresses closed orders', () => {
  const today = '2026-12-13';
  // Closed/Cancelled order never shows overdue nagging even if planned date was in the past
  const closedAlert = classifyOrderAlert(
    { Status: 'Done', Order_Category: 'RD_SAMPLE' },
    [{ Planned_Date: '2026-12-01', Line_Status: 'Done' }],
    today
  );
  assert.equal(closedAlert.deliveryLevel, 'closed');

  const cancelledAlert = classifyOrderAlert(
    { Status: 'Cancelled', Order_Category: 'SO_FORMAL', Expected_Payment_Date: '2026-12-01', Payment_Amount: 10000 },
    [{ Planned_Date: '2026-12-01', Line_Status: 'Open' }],
    today
  );
  assert.equal(cancelledAlert.deliveryLevel, 'closed');
  assert.equal(cancelledAlert.paymentOverdue, false);

  // Due today -> amber
  const dueToday = classifyOrderAlert(
    { Status: 'Open', Order_Category: 'RD_SAMPLE' },
    [{ Planned_Date: '2026-12-13', Line_Status: 'Open' }],
    today
  );
  assert.equal(dueToday.deliveryLevel, 'today');

  // Overdue < 7 days -> dark red text ("逾期")
  const recentOverdue = classifyOrderAlert(
    { Status: 'Partial', Order_Category: 'RD_SAMPLE' },
    [{ Planned_Date: '2026-12-10', Line_Status: 'Partial' }],
    today
  );
  assert.equal(recentOverdue.deliveryLevel, 'overdue');

  // Overdue >= 7 days -> soft red background ("逾期 9 天")
  const staleOverdue = classifyOrderAlert(
    { Status: 'Open', Order_Category: 'SO_FORMAL' },
    [{ Planned_Date: '2026-12-04', Line_Status: 'Open' }],
    today
  );
  assert.equal(staleOverdue.deliveryLevel, 'stale_overdue');
  assert.equal(staleOverdue.overdueDays, 9);

  // Formal order delivered (Done) but payment past Expected_Payment_Date -> paymentOverdue = true
  const payOverdue = classifyOrderAlert(
    { Status: 'Done', Order_Category: 'SO_FORMAL', Expected_Payment_Date: '2026-12-10', Actual_Payment_Date: '', Payment_Amount: 20000 },
    [{ Planned_Date: '2026-12-05', Line_Status: 'Done' }],
    today
  );
  assert.equal(payOverdue.deliveryLevel, 'closed');
  assert.equal(payOverdue.paymentOverdue, true);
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

test('UI-01/02/03 rendered markup uses denoised status dots, 3.5px fulfill bars, graded alerts, and zero row entry animations', () => {
  const data = createMockData();
  const state = {
    scope: 'ALL',
    inspected: { kind: 'order', id: 'ORD-202612-001' },
    filters: {
      stockView: 'table',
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

  // UI-01: Orders view uses status-dot + title-link + is-closed + data-selected
  const ordersHtml = renderOrdersView(data, state);
  assert.ok(ordersHtml.includes('class="status-dot"'));
  assert.ok(ordersHtml.includes('class="title-link"'));
  assert.ok(ordersHtml.includes('is-closed'));
  assert.ok(ordersHtml.includes('data-selected="true"'));
  assert.ok(ordersHtml.includes('fulfill-nums'));

  // UI-02: ITM-001 has qty 3 <= safety 5 -> "low" amber alert-text, NOT red critical frame
  const cardsState = { ...state, filters: { ...state.filters, stockView: 'cards' } };
  const dashCardsHtml = renderDashboardView(data, cardsState);
  assert.ok(dashCardsHtml.includes('data-level="low"'));
  assert.ok(dashCardsHtml.includes('偏低 ≤5'));

  // UI-03: CSS contains no row/panel fade-in animation and enforces prefers-reduced-motion
  const baseCss = fs.readFileSync(path.join(process.cwd(), 'styles/base.css'), 'utf8');
  const layoutCss = fs.readFileSync(path.join(process.cwd(), 'styles/layout.css'), 'utf8');
  const viewsCss = fs.readFileSync(path.join(process.cwd(), 'styles/views.css'), 'utf8');
  assert.ok(baseCss.includes('prefers-reduced-motion: reduce'));
  assert.ok(layoutCss.includes('data-animate-in="true"'));
  assert.ok(!viewsCss.includes('transition: width'));
});

test('browser F5 reload preserves live GAS snapshot, route, scope, and filters without flashing demo data', async () => {
  function memStorage() {
    const m = new Map();
    return {
      getItem: k => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => m.set(k, String(v)),
      removeItem: k => m.delete(k)
    };
  }
  const localStore = memStorage();
  const sessionStore = memStorage();
  const cfg = { spreadsheetId: 'sheet-test-1', gasUrl: 'https://example.com/exec', token: 'tok' };
  const livePayload = {
    data: {
      ...createMockData(),
      Item_Master: [{
        Item_ID: 'ITM-900', Part_Number: 'PN-900', Item_Name: '真实线上测试物料',
        Item_Type: 'FG', Unit: '套', Project_Code: 'Live-Proj', Is_Key_Focus: true, Safety_Stock: 2, Status: 'Active'
      }]
    }
  };

  // Session 1: connected to GAS, user switches to orders + Live-Proj + table view
  const s1 = createStore(null, {
    initialConfig: cfg,
    localStorage: localStore,
    sessionStorage: sessionStore,
    callGas: async () => livePayload
  });
  // Before first ever fetch completes, when config exists, it must NOT show Project-Alpha demo items
  assert.equal(s1.state.mode, 'live');
  assert.equal(s1.state.data.Item_Master.length, 0);

  await s1.refresh();
  s1.state.route = 'orders';
  s1.state.scope = 'Live-Proj';
  s1.state.filters.stockView = 'table';
  s1.persistUiState();

  // Session 2 (Simulating F5 browser refresh): before async refresh resolves, cached live data & UI state are already rendered!
  let resolveNetwork;
  const slowGas = () => new Promise(res => { resolveNetwork = res; });
  const s2 = createStore(null, {
    initialConfig: cfg,
    localStorage: localStore,
    sessionStorage: sessionStore,
    callGas: slowGas
  });

  const refreshPromise = s2.refresh();
  // While syncing === true (the exact moment in user's screenshot 2):
  assert.equal(s2.state.syncing, true);
  assert.equal(s2.state.mode, 'live');
  assert.equal(s2.state.route, 'orders');
  assert.equal(s2.state.scope, 'Live-Proj');
  assert.equal(s2.state.filters.stockView, 'table');
  assert.equal(s2.state.data.Item_Master[0].Item_Name, '真实线上测试物料');

  resolveNetwork(livePayload);
  await refreshPromise;
  assert.equal(s2.state.syncing, false);

  // Even on transient network failure during refresh, keep live cached view instead of falling back to demo
  const s3 = createStore(null, {
    initialConfig: cfg,
    localStorage: localStore,
    sessionStorage: sessionStore,
    callGas: async () => { throw new Error('Network timeout'); }
  });
  const failRes = await s3.refresh();
  assert.equal(failRes.ok, false);
  assert.equal(s3.state.mode, 'live');
  assert.equal(s3.state.data.Item_Master[0].Item_Name, '真实线上测试物料');
});

test('S0 + D1-D5: refresh fingerprint freeze, ATP/inbound/reserved calculation, BOM assemblable sets, holder subbar, and KPI drilldowns', async () => {
  const data = createMockData();
  const inv = computeInventoryModel(data, 'ALL');

  // D2: ITM-002 has +5 inbound from OL-003; ITM-004 has 7 on-hand and 3 reserved from OL-002 -> ATP = 4
  assert.equal(inv.byItemMap.get('ITM-002').inboundQty, 5);
  assert.equal(inv.byItemMap.get('ITM-004').reservedQty, 3);
  assert.equal(inv.byItemMap.get('ITM-004').atpQty, 4);

  // D5: ITM-001 BOM requires ITM-002(6), ITM-003(6), ITM-005(21) -> assemblableQty = 6 sets
  const fg = inv.byItemMap.get('ITM-001');
  assert.equal(fg.hasBom, true);
  assert.equal(fg.assemblableQty, 6);

  // D4: Pending action queue picks up open outbound (OL-002) and open inbound (OL-003)
  const pq = buildPendingActionQueue(data, 'ALL');
  assert.equal(pq.length, 2);
  assert.equal(pq[0].direction, 'OUTBOUND');
  assert.equal(pq[1].direction, 'INBOUND');

  // D1, D4, D5 Dashboard markup checks (including PERSONAL holder subbar & collapsed pulse deck)
  const dashHtml = renderDashboardView(data, {
    scope: 'ALL',
    filters: { stockScope: 'focus', stockView: 'cards', location: 'PERSONAL', pulseGroup: 'all', pulseWindow: '14d', pulseCollapsed: false }
  });
  assert.ok(dashHtml.includes('data-kpi-action="alert"'));
  assert.ok(dashHtml.includes('TODAY-QUEUE'));
  assert.ok(dashHtml.includes('holder-subbar'));
  assert.ok(dashHtml.includes('⚙组装'));
  assert.ok(dashHtml.includes('data-pulse-win="14d"'));

  const collapsedHtml = renderDashboardView(data, {
    scope: 'ALL',
    filters: { stockScope: 'in_stock', stockView: 'cards', location: 'ALL', pulseCollapsed: true }
  });
  assert.ok(collapsedHtml.includes('展开脉搏图'));

  // D1 Orders drilldown filter check
  const drillOrdersHtml = renderOrdersView(data, {
    scope: 'ALL',
    filters: { orderCategory: 'OUTBOUND_OPEN', orderQuery: '' }
  });
  assert.ok(drillOrdersHtml.includes('驾驶舱下钻：待发货单据'));

  // S0: Unchanged refresh emits syncStatusOnly: true so main layout never rebuilds
  const events = [];
  const cfg = { spreadsheetId: 's1', gasUrl: 'https://example.com/exec', token: 't1' };
  const mem = (() => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; })();
  // Seed initial cached snapshot
  const sInit = createStore(null, { initialConfig: cfg, localStorage: mem, sessionStorage: mem, callGas: async () => ({ data }) });
  await sInit.refresh();

  const sReloaded = createStore((_, meta) => events.push(meta), {
    initialConfig: cfg,
    localStorage: mem,
    sessionStorage: mem,
    callGas: async () => ({ data: structuredClone(data) })
  });
  const rSame = await sReloaded.refresh();
  assert.equal(rSame.unchanged, true);
  assert.ok(events.every(e => e.syncStatusOnly === true));
});

test('O1-O6: order lifecycle edit/convert/settle, smart partner->contact & stock modal, status/sort filters, readiness hints, and multi-item parcel batching', async () => {
  const mem = (() => {
    const m = new Map();
    return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
  })();
  const store = createStore(null, { initialConfig: null, localStorage: mem, sessionStorage: mem });
  const { data } = store.state;

  // O2 & O6: Partner -> default contact linkage, smart future planned date, live stock/ATP in item options, inline contact creator
  const contactHtml = buildPartnerContactOptions(data.Contact_Master, 'PRT-003');
  assert.ok(contactHtml.includes('当前所选伙伴联系人 (1)'));
  assert.ok(contactHtml.includes('value="CNT-003" selected'));
  assert.ok(defaultPlannedDateFor('SO_FORMAL') > defaultPlannedDateFor('RD_SAMPLE'));

  const newModalHtml = renderOrderModalHtml(data, 'RD_SAMPLE');
  assert.ok(newModalHtml.includes('在库 7 / 可分 4 pcs')); // ITM-004 live stock + ATP
  assert.ok(newModalHtml.includes('id="inline-contact-box"'));

  // O1: Edit mode & RD_SAMPLE -> SO_FORMAL conversion mode in modal and inspector
  const ord2 = data.Order_Master.find(o => o.Order_ID === 'ORD-202612-002');
  const ord2Lines = data.Order_Line.filter(l => l.Order_ID === 'ORD-202612-002');
  const editModalHtml = renderOrderModalHtml(data, 'RD_SAMPLE', { editOrder: { order: ord2, lines: ord2Lines } });
  assert.ok(editModalHtml.includes('data-edit-order-id="ORD-202612-002"'));
  assert.ok(editModalHtml.includes('disabled title="已有收发流水，不可移除"'));

  const convModalHtml = renderOrderModalHtml(data, 'SO_FORMAL', { convertFrom: { order: ord2, lines: ord2Lines } });
  assert.ok(convModalHtml.includes('data-convert-from="ORD-202612-002"'));
  assert.ok(convModalHtml.includes('由研发需求 ORD-202612-002 转化'));

  const inspFormal = renderInspectorContent(data, 'order', 'ORD-202612-001').html;
  assert.ok(inspFormal.includes('data-quick-comm-form="ORD-202612-001"'));
  assert.ok(inspFormal.includes('data-settle-today="ORD-202612-001"'));
  const inspRd = renderInspectorContent(data, 'order', 'ORD-202612-002').html;
  assert.ok(inspRd.includes('data-convert-order="ORD-202612-002"'));
  assert.ok(inspRd.includes('data-cancel-order="ORD-202612-002"'));

  // O1: Mutating saveOrder on an existing order increments Record_Version and settles payment
  const ord1 = data.Order_Master.find(o => o.Order_ID === 'ORD-202612-001');
  await store.mutate('saveOrder', {
    order: { ...ord1, Invoice_Status: 'Paid', Actual_Payment_Date: '2026-12-13' },
    lines: data.Order_Line.filter(l => l.Order_ID === 'ORD-202612-001')
  });
  const updatedOrd1 = data.Order_Master.find(o => o.Order_ID === 'ORD-202612-001');
  assert.equal(updatedOrd1.Record_Version, 2);
  assert.equal(updatedOrd1.Invoice_Status, 'Paid');
  assert.equal(updatedOrd1.Actual_Payment_Date, '2026-12-13');

  // O4 & O5: Create a 2-line outbound order covering assemblable FG (ITM-001 req 5: 3 on-hand + 6 assemblable) and shortage item (ITM-003 req 10: 6 on-hand -> short 4)
  await store.mutate('saveOrder', {
    order: {
      Order_ID: 'ORD-TEST-MULTI',
      Order_Category: 'SO_FORMAL',
      Project_ID: 'Project-Alpha',
      Partner_ID: 'PRT-001',
      Contact_ID: 'CNT-001',
      Our_DRI: '张经理',
      Stage: 'DVT',
      External_Order_No: 'SO-MULTI-01',
      Purpose_Background: '一单两料齐套提示与一票多料并发出库验证',
      Status: 'Open',
      Invoice_Status: 'Pending',
      Payment_Amount: 15000
    },
    lines: [
      { Order_Line_ID: 'OL-TM-1', Item_ID: 'ITM-001', Spec_Variant: '标准版', Requested_Qty: 5, Fulfilled_Qty: 0, Planned_Date: '2026-12-20', Line_Status: 'Open' },
      { Order_Line_ID: 'OL-TM-2', Item_ID: 'ITM-003', Spec_Variant: '标准固件', Requested_Qty: 10, Fulfilled_Qty: 0, Planned_Date: '2026-12-20', Line_Status: 'Open' }
    ]
  });

  // O3, O4, O5: Verify secondary status filtering (ACTIVE hides closed ORD-202612-001), sortable headers, readiness hints, and multi-line batch actions
  const activeOrdersHtml = renderOrdersView(data, {
    scope: 'ALL',
    filters: { orderCategory: 'ALL', orderStatus: 'ACTIVE', orderSortField: 'amount', orderSortDir: 'desc', orderQuery: '' }
  });
  assert.ok(activeOrdersHtml.includes('data-order-status="ACTIVE" aria-pressed="true"'));
  assert.ok(activeOrdersHtml.includes('data-order-sort="amount"'));
  assert.ok(!activeOrdersHtml.includes('data-inspect-id="ORD-202612-001"')); // Done order hidden in ACTIVE filter
  assert.ok(activeOrdersHtml.includes('现货充足(7)')); // ORD-202612-002 ITM-004 (7 on hand >= 3 remaining)
  assert.ok(activeOrdersHtml.includes('现存3·可组6套')); // ORD-TEST-MULTI line 1 (ITM-001)
  assert.ok(activeOrdersHtml.includes('现存6·缺4')); // ORD-TEST-MULTI line 2 (ITM-003)
  assert.ok(activeOrdersHtml.includes('批量发货(2)'));
  assert.ok(activeOrdersHtml.includes('data-exec-out="OL-TM-1"'));
  assert.ok(activeOrdersHtml.includes('data-exec-out="OL-TM-2"'));

  // O4: Action drawer renders multi-item parcel rows and single recordOutbound mutation writes 1 Shipment_Header + 2 Inventory_Ledger rows + rolls up Order_Master to Done
  const drawerHtml = renderActionDrawer('outbound', data, {
    Ref_Order_ID: 'ORD-TEST-MULTI',
    Items: [
      { Item_ID: 'ITM-001', Lot_Spec_Tag: '标准版', Qty: 5, Ref_Order_ID: 'ORD-TEST-MULTI', Ref_Order_Line_ID: 'OL-TM-1' },
      { Item_ID: 'ITM-003', Lot_Spec_Tag: '标准固件', Qty: 10, Ref_Order_ID: 'ORD-TEST-MULTI', Ref_Order_Line_ID: 'OL-TM-2' }
    ]
  });
  assert.equal((drawerHtml.match(/class="bom-edit-row parcel-item-row"/g) || []).length, 2);

  const prevShipCount = data.Shipment_Header.length;
  const prevLedgerCount = data.Inventory_Ledger.length;
  await store.mutate('recordOutbound', {
    Partner_ID: 'PRT-001',
    Carrier: '顺丰',
    Tracking_No: 'TRK-MULTI-888',
    Location_Holder: '主仓库',
    Items: [
      { Item_ID: 'ITM-001', Lot_Spec_Tag: '标准版', Qty: 5, Ref_Order_ID: 'ORD-TEST-MULTI', Ref_Order_Line_ID: 'OL-TM-1' },
      { Item_ID: 'ITM-003', Lot_Spec_Tag: '标准固件', Qty: 10, Ref_Order_ID: 'ORD-TEST-MULTI', Ref_Order_Line_ID: 'OL-TM-2' }
    ]
  });

  assert.equal(data.Shipment_Header.length, prevShipCount + 1);
  assert.equal(data.Inventory_Ledger.length, prevLedgerCount + 2);
  const newShp = data.Shipment_Header[data.Shipment_Header.length - 1];
  const newLedgers = data.Inventory_Ledger.slice(-2);
  assert.equal(newLedgers[0].Shipment_ID, newShp.Shipment_ID);
  assert.equal(newLedgers[1].Shipment_ID, newShp.Shipment_ID);
  assert.equal(data.Order_Master.find(o => o.Order_ID === 'ORD-TEST-MULTI').Status, 'Done');
});

test('UI Polish 1-5: grouped filter trays, aligned stock card bands, hero stock inspector, and strict chronological ledger sorting across backfilled dates', () => {
  const data = createMockData();

  // Simulate backfilled historical rows appended at the bottom of Inventory_Ledger (e.g. 11-25 appended after 12-11)
  data.Inventory_Ledger.push(
    {
      Ledger_ID: 'LED-BACKFILL-OUT',
      Txn_Date: '2026-11-25',
      Movement_Type: '201_DIRECT_OUT',
      Item_ID: 'ITM-005',
      Lot_Spec_Tag: '标准端子',
      Qty_Delta: -4,
      Location_Holder: '主仓库',
      Notes: '补录11月发货'
    },
    {
      Ledger_ID: 'LED-BACKFILL-IN',
      Txn_Date: '2026-11-25',
      Movement_Type: '101_PO_IN',
      Item_ID: 'ITM-005',
      Lot_Spec_Tag: '标准端子',
      Qty_Delta: 10,
      Location_Holder: '主仓库',
      Notes: '补录11月同日先入库'
    }
  );

  // ⑤ Verify buildProvenance(item) sorts strictly by Txn_Date DESC, and same-day causal order puts 201_DIRECT_OUT above 101_PO_IN even when 101 was appended later!
  const prov = buildProvenance(data, 'item', 'ITM-005');
  const dates = prov.itemLedger.map(r => r.Txn_Date);
  assert.deepEqual(dates, ['2026-12-09', '2026-12-05', '2026-11-25', '2026-11-25']);
  assert.equal(prov.itemLedger[2].Ledger_ID, 'LED-BACKFILL-OUT');
  assert.equal(prov.itemLedger[3].Ledger_ID, 'LED-BACKFILL-IN');

  // ⑤ Verify sortLedgerDesc also handles slash/single-digit dates accurately
  const mixed = sortLedgerDesc([
    { Ledger_ID: 'A', Txn_Date: '2026/9/5', Movement_Type: '101_PO_IN' },
    { Ledger_ID: 'B', Txn_Date: '2026-11-25', Movement_Type: '101_PO_IN' },
    { Ledger_ID: 'C', Txn_Date: '2026-12-11', Movement_Type: '201_DIRECT_OUT' }
  ]);
  assert.deepEqual(mixed.map(r => r.Ledger_ID), ['C', 'B', 'A']);

  // ① & ② Verify grouped filter trays and 4-band aligned stock-tile structure in Dashboard
  const dashHtml = renderDashboardView(data, {
    scope: 'ALL',
    filters: { stockScope: 'focus', stockView: 'cards', location: 'ALL', pulseGroup: 'all', pulseWindow: '30d', pulseCollapsed: false }
  });
  assert.ok(dashHtml.includes('class="filter-group"'));
  assert.ok(dashHtml.includes('<span class="filter-group-label">目录</span>'));
  assert.ok(dashHtml.includes('<span class="filter-group-label">库位</span>'));
  assert.ok(dashHtml.includes('<span class="filter-group-label">视图</span>'));
  assert.ok(dashHtml.includes('class="stock-meta-row"'));
  assert.ok(dashHtml.includes('class="stock-tile-body"'));

  // ④ Verify Item Inspector Drawer renders enlarged hero stock panel & 3-column metrics
  const itemInspHtml = renderInspectorContent(data, 'item', 'ITM-001').html;
  assert.ok(itemInspHtml.includes('class="insp-stock-hero"'));
  assert.ok(itemInspHtml.includes('class="insp-stock-big mono"'));
  assert.ok(itemInspHtml.includes('齐套可组装'));
  assert.ok(itemInspHtml.includes('可自由分配'));
});
