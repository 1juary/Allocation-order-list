export const MOVEMENT_META = {
  '101_PO_IN': { label: '101 采购入库', short: '采购入库', tone: 'sage', group: 'in' },
  '102_FREE_IN': { label: '102 零采/送样', short: '零采/送样', tone: 'sage', group: 'in' },
  '103_RETURN_IN': { label: '103 客户退回', short: '退回入库', tone: 'cobalt', group: 'in' },
  '201_DIRECT_OUT': { label: '201 发货出库', short: '发货出库', tone: 'cobalt', group: 'out' },
  '202_INTERNAL_MOVE': { label: '202 内部调拨', short: '内部调拨', tone: 'amber', group: 'move' },
  '301_ASSY_CONSUME': { label: '301 组装耗料', short: '组装耗料', tone: 'signal', group: 'assy' },
  '302_ASSY_PRODUCE': { label: '302 组装产出', short: '组装产出', tone: 'signal', group: 'assy' },
  '401_ADJUST': { label: '401 盘点修正', short: '盘点修正', tone: 'terracotta', group: 'adjust' }
};

export const ORDER_CATEGORY_META = {
  SO_FORMAL: {
    label: '正式客户订单',
    code: 'SO_FORMAL',
    tone: 'cobalt',
    dir: 'OUTBOUND',
    hint: '严肃商业订单：需填外部订单/合同号，追踪交付进度、开票与回款。',
    requireExtNo: true,
    requireContact: true,
    showCommercial: true,
    partnerLabel: '客户公司'
  },
  RD_SAMPLE: {
    label: '研发寄送需求',
    code: 'RD_SAMPLE',
    tone: 'signal',
    dir: 'OUTBOUND',
    hint: '非正式往外寄送（寄给客户或供应商联调均可）：隐藏商务字段，必填收件人与研发背景。',
    requireExtNo: false,
    requireContact: true,
    showCommercial: false,
    partnerLabel: '接收方（客户或供应商）'
  },
  PO_SUPPLIER: {
    label: '供应商采购单',
    code: 'PO_SUPPLIER',
    tone: 'amber',
    dir: 'INBOUND',
    hint: '正式向供应商下达采购订单：追踪 PO 单号、分批到货进度与对账金额。',
    requireExtNo: true,
    requireContact: false,
    showCommercial: true,
    partnerLabel: '供货商'
  },
  PO_ADHOC: {
    label: '自由零采申请',
    code: 'PO_ADHOC',
    tone: 'sage',
    dir: 'INBOUND',
    hint: '电商/3D打样等自由采购（与正式 PO 隔离）；随买随到也可不建单，直接走 102 收料入库。',
    requireExtNo: false,
    requireContact: false,
    showCommercial: false,
    partnerLabel: '采购渠道 / 店铺'
  },
  INTERNAL: {
    label: '内部领用单',
    code: 'INTERNAL',
    tone: 'carbon',
    dir: 'INTERNAL',
    hint: '内部实验室借测或同事领用：仅追踪保管人/库位与用途，不涉及外部快递与开票。',
    requireExtNo: false,
    requireContact: false,
    showCommercial: false,
    partnerLabel: '内部目标库位 / 部门'
  }
};

export const ITEM_TYPE_META = {
  FG: { label: '成品 FG', tone: 'cobalt', order: 1 },
  SEMI: { label: '半成品/模组 SEMI', tone: 'sage', order: 2 },
  RAW: { label: '散料/原材 RAW', tone: 'amber', order: 3 },
  DEV_KIT: { label: '开发板/治具 KIT', tone: 'carbon', order: 4 }
};

export function parseNum(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? '').replace(/,/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 拆分项目标签（支持 "ProjectA / ProjectB" 多项目共用物料）
 */
export function splitProjectTokens(raw) {
  const s = String(raw || '').trim();
  if (!s) return [];
  return s.split(/[\/,，]+/).map(part => {
    // 兼容如 "P001 (ProjectA)" 取主标识或保留原词
    return part.trim();
  }).filter(Boolean);
}

/**
 * 动态提取当前数据集中的所有项目范围胶囊
 */
export function extractProjectScopes(data) {
  const set = new Set();
  for (const item of (data?.Item_Master || [])) {
    for (const token of splitProjectTokens(item.Project_Code)) set.add(token);
  }
  for (const ord of (data?.Order_Master || [])) {
    for (const token of splitProjectTokens(ord.Project_ID)) set.add(token);
  }
  const arr = Array.from(set);
  // Common 放最后，其余按出现顺序
  const regular = arr.filter(x => x.toLowerCase() !== 'common');
  const common = arr.filter(x => x.toLowerCase() === 'common');
  return [...regular, ...common];
}

export function matchesScope(rawProjectField, scope, includeCommon = true) {
  if (!scope || scope === 'ALL') return true;
  const tokens = splitProjectTokens(rawProjectField);
  if (!tokens.length) return false;
  if (tokens.some(t => t.toLowerCase() === scope.toLowerCase())) return true;
  if (includeCommon && scope.toLowerCase() !== 'common' && tokens.some(t => t.toLowerCase() === 'common')) {
    return false;
  }
  return false;
}

export function buildIndex(data) {
  const itemsById = Object.fromEntries((data?.Item_Master || []).map(i => [i.Item_ID, i]));
  const partnersById = Object.fromEntries((data?.Partner_Master || []).map(p => [p.Partner_ID, p]));
  const contactsById = Object.fromEntries((data?.Contact_Master || []).map(c => [c.Contact_ID, c]));
  const shipmentsById = Object.fromEntries((data?.Shipment_Header || []).map(s => [s.Shipment_ID, s]));
  const ordersById = Object.fromEntries((data?.Order_Master || []).map(o => [o.Order_ID, o]));
  const linesByOrder = {};
  for (const line of (data?.Order_Line || [])) {
    (linesByOrder[line.Order_ID] ||= []).push(line);
  }
  const bomByParent = {};
  for (const b of (data?.BOM_Recipe || [])) {
    (bomByParent[b.Parent_Item_ID] ||= []).push(b);
  }
  return { itemsById, partnersById, contactsById, shipmentsById, ordersById, linesByOrder, bomByParent };
}

/**
 * UI-02 库存 4 级异常判定：
 * - negative: 账面总库存 < 0 或任一批次 < 0（浅红底 + 暗红字「负库存需对账」+ 3px 红左线）
 * - stockout: 重点物料且总库存 <= 0（浅红底 + 暗红字「缺料」+ 3px 红左线）
 * - low:      重点物料且 0 < 总库存 <= 安全水位（仅琥珀色数字与「偏低」文字，不套整卡红框）
 * - normal:   正常在库
 */
export function classifyStockSeverity({ isKey, totalQty, safetyStock, lots = [] }) {
  const hasNegLot = lots.some(l => parseNum(l.qty) < 0);
  if (totalQty < 0 || hasNegLot) {
    return { level: 'negative', label: '负库存需对账', rank: 0 };
  }
  if (isKey && totalQty <= 0) {
    return { level: 'stockout', label: '缺料', rank: 1 };
  }
  if (isKey && totalQty <= safetyStock) {
    return { level: 'low', label: `偏低 ≤${safetyStock}`, rank: 2 };
  }
  return { level: 'normal', label: '', rank: 3 };
}

/**
 * UI-02 单据交付与回款异常分级（已完结/已取消单据弱化日期，不显示催办式逾期警告）
 */
export function classifyOrderAlert(order, lines = [], todayStr = new Date().toISOString().slice(0, 10)) {
  const status = String(order?.Status || 'Open');
  const isClosed = status === 'Done' || status === 'Cancelled';
  const todayMs = Date.parse(todayStr);

  // 回款超期判定：仅针对未取消的正式商业单、有待收金额、未填实际到款日、且预计回款日已过
  const expPay = String(order?.Expected_Payment_Date || '').slice(0, 10);
  const hasUnpaid = order?.Order_Category === 'SO_FORMAL' &&
    status !== 'Cancelled' &&
    !order?.Actual_Payment_Date &&
    parseNum(order?.Payment_Amount) > 0 &&
    /^\d{4}-\d{2}-\d{2}$/.test(expPay);

  const paymentDueToday = Boolean(hasUnpaid && expPay === todayStr);
  const paymentOverdue = Boolean(hasUnpaid && expPay < todayStr);

  if (isClosed) {
    return {
      isClosed: true,
      deliveryLevel: 'closed',
      earliestPlanned: lines[0]?.Planned_Date || '',
      overdueDays: 0,
      paymentDueToday,
      paymentOverdue
    };
  }

  const openDates = lines
    .filter(l => l.Line_Status !== 'Done' && l.Line_Status !== 'Cancelled' && /^\d{4}-\d{2}-\d{2}$/.test(String(l.Planned_Date || '').slice(0, 10)))
    .map(l => String(l.Planned_Date).slice(0, 10))
    .sort();

  const earliest = openDates[0] || '';
  if (!earliest) {
    return { isClosed: false, deliveryLevel: 'normal', earliestPlanned: '', overdueDays: 0, paymentDueToday, paymentOverdue };
  }

  if (earliest === todayStr) {
    return { isClosed: false, deliveryLevel: 'today', earliestPlanned: earliest, overdueDays: 0, paymentDueToday, paymentOverdue };
  }

  if (earliest < todayStr && Number.isFinite(todayMs)) {
    const days = Math.max(1, Math.round((todayMs - Date.parse(earliest)) / 86400000));
    return {
      isClosed: false,
      deliveryLevel: days >= 7 ? 'stale_overdue' : 'overdue',
      earliestPlanned: earliest,
      overdueDays: days,
      paymentDueToday,
      paymentOverdue
    };
  }

  return { isClosed: false, deliveryLevel: 'normal', earliestPlanned: earliest, overdueDays: 0, paymentDueToday, paymentOverdue };
}

/**
 * 聚合库存：
 * 1) slices: 按 Item_ID + Lot_Spec_Tag + Location_Holder 切片
 * 2) byItem: 按 Item_ID 汇总总库存、批次分布、库位分布与安全库存预警状态
 */
export function computeInventoryModel(data, scope = 'ALL') {
  const { itemsById } = buildIndex(data);
  const sliceMap = new Map();

  for (const row of (data?.Inventory_Ledger || [])) {
    const item = itemsById[row.Item_ID];
    if (scope !== 'ALL' && item && !matchesScope(item.Project_Code, scope)) continue;
    const tag = String(row.Lot_Spec_Tag || '标准版').trim() || '标准版';
    const loc = String(row.Location_Holder || '主仓库').trim() || '主仓库';
    const key = `${row.Item_ID}__${tag}__${loc}`;
    const entry = sliceMap.get(key) || {
      Item_ID: row.Item_ID,
      item: item || { Item_ID: row.Item_ID, Item_Name: row.Item_ID, Part_Number: '', Unit: 'pcs', Project_Code: '', Is_Key_Focus: false, Safety_Stock: 0 },
      Lot_Spec_Tag: tag,
      Location_Holder: loc,
      Qty: 0,
      Last_Txn_Date: ''
    };
    entry.Qty += parseNum(row.Qty_Delta);
    if (row.Txn_Date && String(row.Txn_Date) > entry.Last_Txn_Date) {
      entry.Last_Txn_Date = String(row.Txn_Date);
    }
    sliceMap.set(key, entry);
  }

  const slices = Array.from(sliceMap.values());
  const byItemMap = new Map();

  for (const it of (data?.Item_Master || [])) {
    if (scope !== 'ALL' && !matchesScope(it.Project_Code, scope)) continue;
    byItemMap.set(it.Item_ID, {
      Item_ID: it.Item_ID,
      item: it,
      totalQty: 0,
      safetyStock: parseNum(it.Safety_Stock),
      isKey: it.Is_Key_Focus === true || String(it.Is_Key_Focus).toUpperCase() === 'TRUE',
      lots: [],
      lastTxnDate: ''
    });
  }

  for (const s of slices) {
    let group = byItemMap.get(s.Item_ID);
    if (!group) {
      group = {
        Item_ID: s.Item_ID,
        item: s.item,
        totalQty: 0,
        safetyStock: 0,
        isKey: false,
        lots: [],
        lastTxnDate: ''
      };
      byItemMap.set(s.Item_ID, group);
    }
    group.totalQty += s.Qty;
    if (s.Qty !== 0) {
      group.lots.push({ tag: s.Lot_Spec_Tag, loc: s.Location_Holder, qty: s.Qty });
    }
    if (s.Last_Txn_Date > group.lastTxnDate) group.lastTxnDate = s.Last_Txn_Date;
  }

  const items = Array.from(byItemMap.values()).map(g => {
    const severity = classifyStockSeverity(g);
    const enriched = {
      ...g,
      severity,
      isLow: severity.level !== 'normal'
    };
    byItemMap.set(g.Item_ID, enriched);
    return enriched;
  }).sort((a, b) => {
    if (a.severity.rank !== b.severity.rank) return a.severity.rank - b.severity.rank;
    if (a.isKey !== b.isKey) return a.isKey ? -1 : 1;
    return (ITEM_TYPE_META[a.item.Item_Type]?.order || 9) - (ITEM_TYPE_META[b.item.Item_Type]?.order || 9);
  });

  return { slices, items, byItemMap };
}

export function filterOrdersByScope(data, scope = 'ALL') {
  const { itemsById, linesByOrder } = buildIndex(data);
  return (data?.Order_Master || []).filter(ord => {
    if (!scope || scope === 'ALL') return true;
    if (matchesScope(ord.Project_ID, scope)) return true;
    const lines = linesByOrder[ord.Order_ID] || [];
    return lines.some(l => matchesScope(itemsById[l.Item_ID]?.Project_Code, scope));
  });
}

export function filterLedgerByScope(data, scope = 'ALL') {
  if (!scope || scope === 'ALL') return [...(data?.Inventory_Ledger || [])];
  const { itemsById, ordersById } = buildIndex(data);
  return (data?.Inventory_Ledger || []).filter(row => {
    const it = itemsById[row.Item_ID];
    if (it && matchesScope(it.Project_Code, scope)) return true;
    const ord = row.Ref_Order_ID ? ordersById[row.Ref_Order_ID] : null;
    return Boolean(ord && matchesScope(ord.Project_ID, scope));
  });
}

export function computeDashboardMetrics(data, scope = 'ALL') {
  const inv = computeInventoryModel(data, scope);
  const { linesByOrder } = buildIndex(data);
  const keyItems = inv.items.filter(x => x.isKey);
  const criticalItems = inv.items.filter(x => x.severity.level === 'negative' || x.severity.level === 'stockout');
  const lowOnlyItems = inv.items.filter(x => x.severity.level === 'low');
  const lowStockItems = [...criticalItems, ...lowOnlyItems];

  const scopedOrders = filterOrdersByScope(data, scope);
  const openOutbound = scopedOrders.filter(o =>
    (o.Order_Category === 'SO_FORMAL' || o.Order_Category === 'RD_SAMPLE') &&
    o.Status !== 'Done' && o.Status !== 'Cancelled'
  );
  const overdueOutboundCount = openOutbound.filter(o => {
    const al = classifyOrderAlert(o, linesByOrder[o.Order_ID] || []);
    return al.deliveryLevel === 'overdue' || al.deliveryLevel === 'stale_overdue';
  }).length;

  const openInbound = scopedOrders.filter(o =>
    (o.Order_Category === 'PO_SUPPLIER' || o.Order_Category === 'PO_ADHOC') &&
    o.Status !== 'Done' && o.Status !== 'Cancelled'
  );
  const doneOrders = scopedOrders.filter(o => o.Status === 'Done').length;
  const orderCompletionPct = scopedOrders.length ? Math.round((doneOrders / scopedOrders.length) * 100) : 100;

  const pendingReceivable = scopedOrders
    .filter(o => o.Order_Category === 'SO_FORMAL' && o.Status !== 'Cancelled' && !o.Actual_Payment_Date && parseNum(o.Payment_Amount) > 0)
    .reduce((sum, o) => sum + parseNum(o.Payment_Amount), 0);

  return {
    keyCount: keyItems.length,
    lowCount: lowStockItems.length,
    criticalCount: criticalItems.length,
    lowOnlyCount: lowOnlyItems.length,
    openOutboundCount: openOutbound.length,
    overdueOutboundCount,
    openInboundCount: openInbound.length,
    pendingReceivable,
    orderCompletionPct,
    doneOrders,
    totalOrders: scopedOrders.length,
    inventory: inv
  };
}

/**
 * 检查启用态物料重名（防呆）
 */
export function findDuplicateActiveItemName(items, candidateName, excludeItemId = '') {
  const norm = String(candidateName || '').trim().toLowerCase();
  if (!norm) return null;
  return (items || []).find(it =>
    String(it.Item_ID) !== String(excludeItemId) &&
    String(it.Status || 'Active') === 'Active' &&
    String(it.Item_Name || '').trim().toLowerCase() === norm
  ) || null;
}

/**
 * 二级检视抽屉正反向溯源图构建
 */
export function buildProvenance(data, kind, id) {
  const idx = buildIndex(data);
  const ledger = data?.Inventory_Ledger || [];

  if (kind === 'item') {
    const item = idx.itemsById[id];
    if (!item) return null;
    const itemLedger = ledger.filter(r => r.Item_ID === id).slice().reverse();
    const bomChildren = idx.bomByParent[id] || [];
    const usedInParents = (data?.BOM_Recipe || []).filter(b => b.Child_Item_ID === id);
    const relatedLines = (data?.Order_Line || []).filter(l => l.Item_ID === id);
    return { kind, item, itemLedger, bomChildren, usedInParents, relatedLines, idx };
  }

  if (kind === 'order') {
    const order = idx.ordersById[id];
    if (!order) return null;
    const lines = idx.linesByOrder[id] || [];
    const orderLedger = ledger.filter(r => r.Ref_Order_ID === id || lines.some(l => l.Order_Line_ID === r.Ref_Order_Line_ID));
    const shipmentIds = Array.from(new Set(orderLedger.map(r => r.Shipment_ID).filter(Boolean)));
    const shipments = shipmentIds.map(sid => idx.shipmentsById[sid]).filter(Boolean);
    return { kind, order, lines, orderLedger, shipments, idx };
  }

  if (kind === 'shipment') {
    const shipment = idx.shipmentsById[id];
    if (!shipment) return null;
    const packingRows = ledger.filter(r => r.Shipment_ID === id);
    return { kind, shipment, packingRows, idx };
  }

  if (kind === 'assembly') {
    const batchRows = ledger.filter(r => r.Assembly_Batch_ID === id);
    if (!batchRows.length) return null;
    const consumed = batchRows.filter(r => parseNum(r.Qty_Delta) < 0);
    const produced = batchRows.filter(r => parseNum(r.Qty_Delta) > 0);
    return { kind, batchId: id, txnDate: batchRows[0]?.Txn_Date || '', consumed, produced, idx };
  }

  if (kind === 'partner') {
    const partner = idx.partnersById[id];
    if (!partner) return null;
    const contacts = (data?.Contact_Master || []).filter(c => c.Partner_ID === id);
    const orders = (data?.Order_Master || []).filter(o => o.Partner_ID === id);
    const shipments = (data?.Shipment_Header || []).filter(s => s.Partner_ID === id);
    return { kind, partner, contacts, orders, shipments, idx };
  }

  return null;
}
