import { callGas, loadConfig, saveConfig } from './api.js';
import { createMockData } from './mock.js';
import { findDuplicateActiveItemName, parseNum } from './model.js';

const QUEUE_KEY = 'allocation_workbench_offline_queue_v2';

function loadQueue() {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (_) {
    return [];
  }
}

function persistQueue(queue) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch (_) {}
}

export function createStore(onChange) {
  const state = {
    route: 'dashboard',
    scope: 'ALL',
    mode: 'demo',
    syncing: false,
    lastSyncAt: '',
    lastError: '',
    inspected: null,
    config: loadConfig(),
    queue: loadQueue(),
    data: createMockData(),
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

  function notify() {
    if (typeof onChange === 'function') onChange(state);
  }

  async function refresh() {
    if (state.config && state.config.gasUrl && state.config.token) {
      state.syncing = true;
      notify();
      try {
        const res = await callGas(state.config, 'getBootstrapData');
        state.data = res.data;
        state.mode = 'live';
        state.lastSyncAt = new Date().toLocaleTimeString('zh-CN', { hour12: false });
        state.lastError = '';
        state.syncing = false;
        notify();
        return { ok: true, mode: 'live' };
      } catch (err) {
        state.syncing = false;
        state.lastError = err.message || '连接失败';
        state.mode = 'demo';
        notify();
        return { ok: false, error: state.lastError };
      }
    }
    state.mode = 'demo';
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
      state.data.Contact_Master.push({ ...payload, Contact_ID: payload.Contact_ID || uid('CNT'), Record_Version: 1 });
    } else if (action === 'saveBomRecipe') {
      state.data.BOM_Recipe.push({ ...payload, Recipe_ID: payload.Recipe_ID || uid('BOM') });
    } else if (action === 'saveOrder') {
      const oid = payload.order?.Order_ID || uid('ORD');
      state.data.Order_Master.unshift({ ...payload.order, Order_ID: oid, Record_Version: 1 });
      for (const line of (payload.lines || [])) {
        state.data.Order_Line.push({ ...line, Order_Line_ID: uid('OL'), Order_ID: oid });
      }
    } else if (action === 'recordInbound') {
      const qty = Math.abs(parseNum(payload.Qty || 1));
      let shpId = '';
      if (payload.Tracking_No) {
        shpId = uid('SHP');
        state.data.Shipment_Header.push({
          Shipment_ID: shpId, Direction: 'INBOUND', Carrier: payload.Carrier || '顺丰',
          Tracking_No: payload.Tracking_No, Ship_Date: payload.Txn_Date || today,
          Partner_ID: payload.Partner_ID || '', Shipping_Address_Snapshot: payload.Location_Holder || '主仓库',
          Logistics_Status: 'Delivered', Notes: payload.Notes || ''
        });
      }
      state.data.Inventory_Ledger.push({
        Ledger_ID: uid('LED'), Txn_Date: payload.Txn_Date || today,
        Movement_Type: payload.Movement_Type || '101_PO_IN',
        Item_ID: payload.Item_ID, Lot_Spec_Tag: payload.Lot_Spec_Tag || '标准版',
        Qty_Delta: qty, Location_Holder: payload.Location_Holder || '主仓库',
        Ref_Order_ID: payload.Ref_Order_ID || '', Ref_Order_Line_ID: payload.Ref_Order_Line_ID || '',
        Shipment_ID: shpId, Source_Channel: payload.Source_Channel || '', Notes: payload.Notes || ''
      });
      bumpLocalOrderLine(state.data, payload.Ref_Order_Line_ID, qty);
    } else if (action === 'recordOutbound') {
      const qty = Math.abs(parseNum(payload.Qty || 1));
      const shpId = uid('SHP');
      state.data.Shipment_Header.push({
        Shipment_ID: shpId, Direction: 'OUTBOUND', Carrier: payload.Carrier || '顺丰',
        Tracking_No: payload.Tracking_No || '', Ship_Date: payload.Txn_Date || today,
        Partner_ID: payload.Partner_ID || '', Contact_ID: payload.Contact_ID || '',
        Shipping_Address_Snapshot: payload.Shipping_Address_Snapshot || '',
        Logistics_Status: payload.Tracking_No ? 'In_Transit' : 'Pending', Notes: payload.Notes || ''
      });
      if (payload.Auto_Zero_In) {
        state.data.Inventory_Ledger.push({
          Ledger_ID: uid('LED'), Txn_Date: payload.Txn_Date || today, Movement_Type: '102_FREE_IN',
          Item_ID: payload.Item_ID, Lot_Spec_Tag: payload.Lot_Spec_Tag || '标准版',
          Qty_Delta: qty, Location_Holder: payload.Location_Holder || '主仓库',
          Shipment_ID: shpId, Source_Channel: '无源直发自动补录', Notes: '[系统防呆自动补录] ' + (payload.Notes || '')
        });
      }
      state.data.Inventory_Ledger.push({
        Ledger_ID: uid('LED'), Txn_Date: payload.Txn_Date || today, Movement_Type: '201_DIRECT_OUT',
        Item_ID: payload.Item_ID, Lot_Spec_Tag: payload.Lot_Spec_Tag || '标准版',
        Qty_Delta: -qty, Location_Holder: payload.Location_Holder || '主仓库',
        Ref_Order_ID: payload.Ref_Order_ID || '', Ref_Order_Line_ID: payload.Ref_Order_Line_ID || '',
        Shipment_ID: shpId, Source_Channel: '发货出库', Notes: payload.Notes || ''
      });
      bumpLocalOrderLine(state.data, payload.Ref_Order_Line_ID, qty);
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
    // 启用态物料重名校验在两种模式下均先拦截
    if (action === 'saveItem') {
      const dup = findDuplicateActiveItemName(state.data.Item_Master, payload.Item_Name, payload.Item_ID);
      if (dup) throw new Error(`启用态已存在同名物料「${dup.Item_Name} (${dup.Item_ID})」`);
    }

    if (state.mode === 'live' && state.config) {
      try {
        state.syncing = true;
        notify();
        await callGas(state.config, action, payload);
        await refresh();
        return { ok: true, live: true };
      } catch (err) {
        state.syncing = false;
        // 放入离线待同步队列并乐观应用到本地视图
        const item = { id: 'Q-' + Date.now(), action, payload, label, error: err.message, createdAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }) };
        state.queue.push(item);
        persistQueue(state.queue);
        applyLocalMutation(action, payload);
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
        await callGas(state.config, item.action, item.payload);
        flushed++;
      } catch (err) {
        remaining.push({ ...item, error: err.message });
      }
    }
    state.queue = remaining;
    persistQueue(state.queue);
    if (flushed > 0) await refresh();
    else notify();
    return { flushed, remaining: remaining.length };
  }

  function clearQueueItem(id) {
    state.queue = state.queue.filter(q => q.id !== id);
    persistQueue(state.queue);
    notify();
  }

  function updateConfig(cfg) {
    saveConfig(cfg);
    state.config = loadConfig();
    if (!state.config) {
      state.mode = 'demo';
      state.data = createMockData();
      state.lastError = '';
    }
    notify();
  }

  return { state, refresh, mutate, flushQueue, clearQueueItem, updateConfig, notify };
}

function bumpLocalOrderLine(data, lineId, delta) {
  if (!lineId) return;
  const line = (data.Order_Line || []).find(l => l.Order_Line_ID === lineId);
  if (!line) return;
  line.Fulfilled_Qty = parseNum(line.Fulfilled_Qty) + parseNum(delta);
  line.Line_Status = line.Fulfilled_Qty >= parseNum(line.Requested_Qty) ? 'Done' : 'Partial';
  const order = (data.Order_Master || []).find(o => o.Order_ID === line.Order_ID);
  if (order) {
    const siblings = (data.Order_Line || []).filter(l => l.Order_ID === order.Order_ID);
    order.Status = siblings.every(l => l.Line_Status === 'Done') ? 'Done' : 'Partial';
  }
}
