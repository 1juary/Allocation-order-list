import { callGas, loadConfig, saveConfig } from './api.js';
import { createMockData } from './mock.js';
import { findDuplicateActiveItemName, parseNum } from './model.js';

const QUEUE_KEY = 'allocation_workbench_offline_queue_v2';
const SNAPSHOT_KEY = 'allocation_workbench_live_snapshot_v2';
const UI_STATE_KEY = 'allocation_workbench_ui_state_v2';

const EMPTY_DATA = {
  Item_Master: [],
  Partner_Master: [],
  Contact_Master: [],
  BOM_Recipe: [],
  Order_Master: [],
  Order_Line: [],
  Shipment_Header: [],
  Inventory_Ledger: [],
  Viewer_Access: []
};

function readStorageJson(storage, key, fallback) {
  try {
    const raw = storage?.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (_) {
    return fallback;
  }
}

function writeStorageJson(storage, key, val) {
  try {
    if (!storage) return;
    if (val === null || val === undefined) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(val));
  } catch (_) {}
}

function loadCachedSnapshot(cfg, storage = globalThis.localStorage) {
  if (!cfg || !cfg.gasUrl) return null;
  const cached = readStorageJson(storage, SNAPSHOT_KEY, null);
  if (!cached || !cached.data) return null;
  // 若更换了不同表格 ID 或 GAS 地址，不复用旧表缓存
  if (cfg.spreadsheetId && cached.spreadsheetId && cached.spreadsheetId !== cfg.spreadsheetId) {
    return null;
  }
  if (cached.gasUrl && cached.gasUrl !== cfg.gasUrl) {
    return null;
  }
  return cached;
}

function saveCachedSnapshot(cfg, data, lastSyncAt, storage = globalThis.localStorage) {
  if (!cfg || !data) return;
  writeStorageJson(storage, SNAPSHOT_KEY, {
    spreadsheetId: cfg.spreadsheetId || '',
    gasUrl: cfg.gasUrl || '',
    lastSyncAt,
    data
  });
}

export function createStore(onChange, options = {}) {
  const localStore = options.localStorage ?? globalThis.localStorage;
  const sessionStore = options.sessionStorage ?? globalThis.sessionStorage;
  const gasCaller = options.callGas ?? callGas;

  const initialCfg = options.initialConfig !== undefined ? options.initialConfig : loadConfig();
  const cachedSnap = loadCachedSnapshot(initialCfg, localStore);
  const savedUi = readStorageJson(sessionStore, UI_STATE_KEY, {});

  // 当已配置 GAS 连接时：优先立即渲染上次真实业务快照（Stale-While-Revalidate），绝不闪现本地抽象样例数据
  const hasGasConfig = Boolean(initialCfg && initialCfg.gasUrl && initialCfg.token);

  const state = {
    route: savedUi.route || 'dashboard',
    scope: savedUi.scope || 'ALL',
    mode: hasGasConfig ? 'live' : 'demo',
    initialLoading: hasGasConfig && !cachedSnap,
    syncing: false,
    lastSyncAt: cachedSnap?.lastSyncAt || '',
    lastError: '',
    inspected: null,
    config: initialCfg,
    queue: readStorageJson(localStore, QUEUE_KEY, []),
    data: hasGasConfig ? (cachedSnap?.data || structuredClone(EMPTY_DATA)) : createMockData(),
    filters: {
      stockScope: 'focus',
      stockView: 'cards',
      location: 'ALL',
      stockQuery: '',
      pulseGroup: 'all',
      pulseWindow: '30d',
      pulseCollapsed: false,
      orderCategory: 'ALL',
      orderStatus: 'ALL',
      orderSortField: 'smart',
      orderSortDir: 'asc',
      orderQuery: '',
      partnerType: 'ALL',
      partnerQuery: '',
      ledgerGroup: 'all',
      ledgerQuery: '',
      masterQuery: '',
      ...(savedUi.filters || {})
    }
  };

  let lastDataSig = JSON.stringify(state.data);

  function persistUiState() {
    writeStorageJson(sessionStore, UI_STATE_KEY, {
      route: state.route,
      scope: state.scope,
      filters: state.filters
    });
  }

  function notify(meta = {}) {
    persistUiState();
    if (typeof onChange === 'function') onChange(state, meta);
  }

  async function refresh() {
    if (state.config && state.config.gasUrl && state.config.token) {
      const wasInitial = state.initialLoading;
      state.syncing = true;
      state.mode = 'live';
      // S0: 请求进行中仅更新顶栏同步状态，绝不触碰或清空主界面排版
      notify({ syncStatusOnly: !wasInitial });
      try {
        const res = await gasCaller(state.config, 'getBootstrapData');
        const nextSig = JSON.stringify(res.data);
        const unchanged = !wasInitial && nextSig === lastDataSig;
        state.data = res.data;
        lastDataSig = nextSig;
        state.mode = 'live';
        state.initialLoading = false;
        state.lastSyncAt = new Date().toLocaleTimeString('zh-CN', { hour12: false });
        state.lastError = '';
        state.syncing = false;
        saveCachedSnapshot(state.config, state.data, state.lastSyncAt, localStore);
        // S0: 若快照内容完全未变，仅更新顶栏同步状态与时间戳，0 主区 DOM 重绘
        notify({ syncStatusOnly: unchanged, unchanged });
        return { ok: true, mode: 'live', unchanged };
      } catch (err) {
        state.syncing = false;
        state.initialLoading = false;
        state.lastError = err.message || '连接失败';
        state.mode = 'live';
        notify({ syncStatusOnly: !wasInitial });
        return { ok: false, mode: 'live', error: state.lastError };
      }
    }
    state.mode = 'demo';
    state.initialLoading = false;
    lastDataSig = JSON.stringify(state.data);
    notify();
    return { ok: true, mode: 'demo' };
  }

  function applyLocalMutation(action, payload) {
    const uid = prefix => `${prefix}-${Date.now().toString().slice(-5)}-${Math.floor(Math.random() * 90 + 10)}`;
    const today = new Date().toISOString().slice(0, 10);

    if (action === 'saveItem') {
      const dup = findDuplicateActiveItemName(state.data.Item_Master, payload.Item_Name, payload.Item_ID);
      if (dup) throw new Error(`启用态已存在同名物料「${dup.Item_Name} (${dup.Item_ID})」，请使用批次标签或区分世代命名`);
      state.data.Item_Master.push({ ...payload, Item_ID: payload.Item_ID || uid('ITM'), Record_Version: 1 });
    } else if (action === 'savePartner') {
      state.data.Partner_Master.push({ ...payload, Partner_ID: payload.Partner_ID || uid('PRT'), Record_Version: 1 });
    } else if (action === 'saveContact') {
      const cid = payload.Contact_ID || uid('CNT');
      const idx = state.data.Contact_Master.findIndex(c => c.Contact_ID === cid);
      const rec = { ...payload, Contact_ID: cid, Record_Version: 1 };
      if (idx >= 0) state.data.Contact_Master[idx] = { ...state.data.Contact_Master[idx], ...rec };
      else state.data.Contact_Master.push(rec);
    } else if (action === 'saveBomRecipe') {
      state.data.BOM_Recipe.push({ ...payload, Recipe_ID: payload.Recipe_ID || uid('BOM') });
    } else if (action === 'saveOrder') {
      const ordIn = payload.order || payload;
      const oid = ordIn.Order_ID || uid('ORD');
      const existingIdx = state.data.Order_Master.findIndex(o => o.Order_ID === oid);
      if (existingIdx >= 0) {
        const prev = state.data.Order_Master[existingIdx];
        state.data.Order_Master[existingIdx] = {
          ...prev,
          ...ordIn,
          Order_ID: oid,
          Record_Version: parseNum(prev.Record_Version || 1) + 1
        };
      } else {
        state.data.Order_Master.unshift({ ...ordIn, Order_ID: oid, Record_Version: 1 });
      }
      if (Array.isArray(payload.lines)) {
        for (const line of payload.lines) {
          const lid = line.Order_Line_ID || uid('OL');
          const lIdx = state.data.Order_Line.findIndex(l => l.Order_Line_ID === lid);
          const req = Math.max(1, parseNum(line.Requested_Qty || 1));
          const ful = parseNum(line.Fulfilled_Qty ?? (lIdx >= 0 ? state.data.Order_Line[lIdx].Fulfilled_Qty : 0));
          const computedStatus = line.Line_Status === 'Cancelled'
            ? 'Cancelled'
            : (ful >= req ? 'Done' : (ful > 0 ? 'Partial' : 'Open'));
          const nextLine = {
            ...(lIdx >= 0 ? state.data.Order_Line[lIdx] : {}),
            ...line,
            Order_Line_ID: lid,
            Order_ID: oid,
            Requested_Qty: req,
            Fulfilled_Qty: ful,
            Line_Status: computedStatus
          };
          if (lIdx >= 0) state.data.Order_Line[lIdx] = nextLine;
          else state.data.Order_Line.push(nextLine);
        }
        rollupLocalOrderStatus(state.data, oid);
      }
    } else if (action === 'recordInbound') {
      const items = normalizeLocalParcelItems(payload);
      let shpId = '';
      if (payload.Tracking_No || items.length > 1) {
        shpId = uid('SHP');
        state.data.Shipment_Header.push({
          Shipment_ID: shpId, Direction: 'INBOUND', Carrier: payload.Carrier || '顺丰',
          Tracking_No: payload.Tracking_No || '', Ship_Date: payload.Txn_Date || today,
          Partner_ID: payload.Partner_ID || '', Shipping_Address_Snapshot: payload.Location_Holder || '主仓库',
          Logistics_Status: 'Delivered', Notes: payload.Notes || ''
        });
      }
      for (const it of items) {
        state.data.Inventory_Ledger.push({
          Ledger_ID: uid('LED'), Txn_Date: payload.Txn_Date || today,
          Movement_Type: payload.Movement_Type || '101_PO_IN',
          Item_ID: it.Item_ID, Lot_Spec_Tag: it.Lot_Spec_Tag || '标准版',
          Qty_Delta: it.Qty, Location_Holder: it.Location_Holder || payload.Location_Holder || '主仓库',
          Ref_Order_ID: it.Ref_Order_ID || '', Ref_Order_Line_ID: it.Ref_Order_Line_ID || '',
          Shipment_ID: shpId, Source_Channel: payload.Source_Channel || '', Notes: payload.Notes || ''
        });
        bumpLocalOrderLine(state.data, it.Ref_Order_Line_ID, it.Qty);
      }
    } else if (action === 'recordOutbound') {
      const items = normalizeLocalParcelItems(payload);
      const shpId = uid('SHP');
      state.data.Shipment_Header.push({
        Shipment_ID: shpId, Direction: 'OUTBOUND', Carrier: payload.Carrier || '顺丰',
        Tracking_No: payload.Tracking_No || '', Ship_Date: payload.Txn_Date || today,
        Partner_ID: payload.Partner_ID || '', Contact_ID: payload.Contact_ID || '',
        Shipping_Address_Snapshot: payload.Shipping_Address_Snapshot || '',
        Logistics_Status: payload.Tracking_No ? 'In_Transit' : 'Pending', Notes: payload.Notes || ''
      });
      for (const it of items) {
        const loc = it.Location_Holder || payload.Location_Holder || '主仓库';
        if (payload.Auto_Zero_In) {
          state.data.Inventory_Ledger.push({
            Ledger_ID: uid('LED'), Txn_Date: payload.Txn_Date || today, Movement_Type: '102_FREE_IN',
            Item_ID: it.Item_ID, Lot_Spec_Tag: it.Lot_Spec_Tag || '标准版',
            Qty_Delta: it.Qty, Location_Holder: loc,
            Shipment_ID: shpId, Source_Channel: '无源直发自动补录', Notes: '[系统防呆自动补录] ' + (payload.Notes || '')
          });
        }
        state.data.Inventory_Ledger.push({
          Ledger_ID: uid('LED'), Txn_Date: payload.Txn_Date || today, Movement_Type: '201_DIRECT_OUT',
          Item_ID: it.Item_ID, Lot_Spec_Tag: it.Lot_Spec_Tag || '标准版',
          Qty_Delta: -it.Qty, Location_Holder: loc,
          Ref_Order_ID: it.Ref_Order_ID || '', Ref_Order_Line_ID: it.Ref_Order_Line_ID || '',
          Shipment_ID: shpId, Source_Channel: '发货出库', Notes: payload.Notes || ''
        });
        bumpLocalOrderLine(state.data, it.Ref_Order_Line_ID, it.Qty);
      }
    } else if (action === 'recordAssembly') {
      const batchId = 'ASSY-' + (payload.Txn_Date || today).replace(/-/g, '') + '-' + Math.floor(Math.random() * 89 + 10);
      for (const comp of (payload.Components || [])) {
        state.data.Inventory_Ledger.push({
          Ledger_ID: uid('LED'), Txn_Date: payload.Txn_Date || today, Movement_Type: '301_ASSY_CONSUME',
          Item_ID: comp.Item_ID, Lot_Spec_Tag: comp.Lot_Spec_Tag || '标准版',
          Qty_Delta: -Math.abs(parseNum(comp.Qty || 1)), Location_Holder: payload.Location_Holder || '主仓库',
          Assembly_Batch_ID: batchId, Source_Channel: '内部组装', Notes: '组装耗料'
        });
      }
      state.data.Inventory_Ledger.push({
        Ledger_ID: uid('LED'), Txn_Date: payload.Txn_Date || today, Movement_Type: '302_ASSY_PRODUCE',
        Item_ID: payload.Parent_Item_ID, Lot_Spec_Tag: payload.Lot_Spec_Tag || '标准版',
        Qty_Delta: Math.abs(parseNum(payload.Produce_Qty || 1)), Location_Holder: payload.Location_Holder || '主仓库',
        Assembly_Batch_ID: batchId, Source_Channel: '内部组装', Notes: payload.Notes || '组装完工'
      });
    } else if (action === 'recordTransferOrAdjust') {
      const qty = parseNum(payload.Qty || 0);
      if (payload.Movement_Type === '202_INTERNAL_MOVE') {
        const abs = Math.abs(qty);
        state.data.Inventory_Ledger.push({
          Ledger_ID: uid('LED'), Txn_Date: payload.Txn_Date || today, Movement_Type: '202_INTERNAL_MOVE',
          Item_ID: payload.Item_ID, Lot_Spec_Tag: payload.Lot_Spec_Tag || '标准版',
          Qty_Delta: -abs, Location_Holder: payload.From_Location || '主仓库',
          Source_Channel: '内部调拨', Notes: '调拨转出至 ' + (payload.To_Location || '实验室')
        });
        state.data.Inventory_Ledger.push({
          Ledger_ID: uid('LED'), Txn_Date: payload.Txn_Date || today, Movement_Type: '202_INTERNAL_MOVE',
          Item_ID: payload.Item_ID, Lot_Spec_Tag: payload.Lot_Spec_Tag || '标准版',
          Qty_Delta: abs, Location_Holder: payload.To_Location || '实验室',
          Source_Channel: '内部调拨', Notes: payload.Notes || '调拨接收'
        });
      } else {
        state.data.Inventory_Ledger.push({
          Ledger_ID: uid('LED'), Txn_Date: payload.Txn_Date || today, Movement_Type: '401_ADJUST',
          Item_ID: payload.Item_ID, Lot_Spec_Tag: payload.Lot_Spec_Tag || '标准版',
          Qty_Delta: qty, Location_Holder: payload.Location_Holder || '主仓库',
          Source_Channel: '盘点修正', Notes: payload.Notes || '盘点盈亏修正'
        });
      }
    }
  }

  async function mutate(action, payload, label = action) {
    if (action === 'saveItem') {
      const dup = findDuplicateActiveItemName(state.data.Item_Master, payload.Item_Name, payload.Item_ID);
      if (dup) throw new Error(`启用态已存在同名物料「${dup.Item_Name} (${dup.Item_ID})」`);
    }

    if (state.mode === 'live' && state.config) {
      try {
        state.syncing = true;
        notify({ syncStatusOnly: true });
        const gasRes = await gasCaller(state.config, action, payload);
        await refresh();
        return { ok: true, live: true, result: gasRes };
      } catch (err) {
        state.syncing = false;
        const item = { id: 'Q-' + Date.now(), action, payload, label, error: err.message, createdAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }) };
        state.queue.push(item);
        writeStorageJson(localStore, QUEUE_KEY, state.queue);
        applyLocalMutation(action, payload);
        saveCachedSnapshot(state.config, state.data, state.lastSyncAt, localStore);
        notify();
        return { ok: false, queued: true, error: err.message };
      }
    }

    applyLocalMutation(action, payload);
    notify();
    return { ok: true, live: false };
  }

  async function flushQueue() {
    if (!state.config || !state.queue.length) return { flushed: 0 };
    let flushed = 0;
    const remaining = [];
    for (const item of state.queue) {
      try {
        await gasCaller(state.config, item.action, item.payload);
        flushed++;
      } catch (err) {
        remaining.push({ ...item, error: err.message });
      }
    }
    state.queue = remaining;
    writeStorageJson(localStore, QUEUE_KEY, state.queue);
    if (flushed > 0) await refresh();
    else notify();
    return { flushed, remaining: remaining.length };
  }

  function clearQueueItem(id) {
    state.queue = state.queue.filter(q => q.id !== id);
    writeStorageJson(localStore, QUEUE_KEY, state.queue);
    notify();
  }

  function updateConfig(cfg) {
    saveConfig(cfg);
    state.config = loadConfig();
    if (!state.config) {
      writeStorageJson(localStore, SNAPSHOT_KEY, null);
      state.mode = 'demo';
      state.initialLoading = false;
      state.data = createMockData();
      lastDataSig = JSON.stringify(state.data);
      state.scope = 'ALL';
      state.lastError = '';
    } else {
      const snap = loadCachedSnapshot(state.config, localStore);
      state.mode = 'live';
      state.initialLoading = !snap;
      state.data = snap?.data || structuredClone(EMPTY_DATA);
      lastDataSig = JSON.stringify(state.data);
    }
    notify();
  }

  return { state, refresh, mutate, flushQueue, clearQueueItem, updateConfig, persistUiState, notify };
}

function normalizeLocalParcelItems(p) {
  if (Array.isArray(p.Items) && p.Items.length > 0) {
    return p.Items.map(it => ({
      Item_ID: it.Item_ID,
      Lot_Spec_Tag: it.Lot_Spec_Tag || '标准版',
      Qty: Math.abs(parseNum(it.Qty || 1)),
      Location_Holder: it.Location_Holder || p.Location_Holder || '主仓库',
      Ref_Order_ID: it.Ref_Order_ID || p.Ref_Order_ID || '',
      Ref_Order_Line_ID: it.Ref_Order_Line_ID || p.Ref_Order_Line_ID || ''
    })).filter(it => it.Item_ID && it.Qty > 0);
  }
  return [{
    Item_ID: p.Item_ID,
    Lot_Spec_Tag: p.Lot_Spec_Tag || '标准版',
    Qty: Math.abs(parseNum(p.Qty || 1)),
    Location_Holder: p.Location_Holder || '主仓库',
    Ref_Order_ID: p.Ref_Order_ID || '',
    Ref_Order_Line_ID: p.Ref_Order_Line_ID || ''
  }];
}

function rollupLocalOrderStatus(data, orderId) {
  const order = (data.Order_Master || []).find(o => o.Order_ID === orderId);
  if (!order || order.Status === 'Cancelled') return;
  const siblings = (data.Order_Line || []).filter(l => l.Order_ID === orderId && l.Line_Status !== 'Cancelled');
  if (!siblings.length) return;
  const allDone = siblings.every(l => l.Line_Status === 'Done');
  const anyProg = siblings.some(l => parseNum(l.Fulfilled_Qty) > 0 || l.Line_Status === 'Done');
  order.Status = allDone ? 'Done' : (anyProg ? 'Partial' : 'Open');
}

function bumpLocalOrderLine(data, lineId, delta) {
  if (!lineId) return;
  const line = (data.Order_Line || []).find(l => l.Order_Line_ID === lineId);
  if (!line) return;
  line.Fulfilled_Qty = parseNum(line.Fulfilled_Qty) + parseNum(delta);
  line.Line_Status = line.Fulfilled_Qty >= parseNum(line.Requested_Qty) ? 'Done' : 'Partial';
  rollupLocalOrderStatus(data, line.Order_ID);
}
