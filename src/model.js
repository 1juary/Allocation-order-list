import {reservationPlan,requirementLabel} from './reservations.js?v=reserve56';
import {ensureStockDimensions} from './stockDimensions.js?v=reserve56';
import { businessDate } from './dispatch.js?v=reserve56';
export const MOVEMENT_META = {
  '501_SUB_SEND': {label:'501 委外发料',short:'委外发料',tone:'amber',group:'move'},
  '502_SUB_CONSUME': {label:'502 委外耗料',short:'委外耗料',tone:'signal',group:'assy'},
  '503_SUB_RECEIVE': {label:'503 委外收货',short:'委外收货',tone:'sage',group:'in'},
  '504_SUB_RETURN': {label:'504 委外退料',short:'委外退料',tone:'amber',group:'move'},
  '505_SUB_LOSS': {label:'505 委外损耗',short:'委外损耗',tone:'terracotta',group:'adjust'},
  '101_PO_IN': { label: '101 采购入库', short: '采购入库', tone: 'sage', group: 'in' },
  '102_FREE_IN': { label: '102 零采/送样', short: '零采/送样', tone: 'sage', group: 'in' },
  '103_RETURN_IN': { label: '103 客户退回', short: '退回入库', tone: 'cobalt', group: 'in' },
  '201_DIRECT_OUT': { label: '201 发货出库', short: '发货出库', tone: 'cobalt', group: 'out' },
  '601_PROD_ISSUE': {label:'601 生产领料',short:'生产领料',tone:'amber',group:'move'},
  '602_PROD_RETURN': {label:'602 生产退仓',short:'生产退仓',tone:'sage',group:'move'},
  '603_PROD_USE': {label:'603 生产耗料',short:'生产耗料',tone:'amber',group:'assy'},
  '604_PROD_IN': {label:'604 完工入库',short:'完工入库',tone:'sage',group:'assy'},
  '605_PROD_LOSS': {label:'605 生产损耗',short:'生产损耗',tone:'amber',group:'assy'},
  '202_INTERNAL_MOVE': { label: '202 内部调拨', short: '内部调拨', tone: 'amber', group: 'move' },
  '301_ASSY_CONSUME': { label: '301 组装耗料', short: '组装耗料', tone: 'signal', group: 'assy' },
  '302_ASSY_PRODUCE': { label: '302 组装产出', short: '组装产出', tone: 'signal', group: 'assy' },
  '402_SCRAP_DISPOSAL': { label: '402 报废处置', short: '报废处置', tone: 'terracotta', group: 'adjust' },
  '401_ADJUST': { label: '401 盘点修正', short: '盘点修正', tone: 'terracotta', group: 'adjust' },
  '403_CONFIG_CONVERT': { label: '403 配置转换', short: '配置转换', tone: 'cobalt', group: 'adjust' }
};

export const ORDER_CATEGORY_META = {
  SO_FORMAL: {
    label: '正式客户订单（我司 → 客户）',
    code: 'SO_FORMAL',
    tone: 'cobalt',
    dir: 'OUTBOUND',
    hint: '严肃商业订单：需填外部订单/合同号，追踪交付进度、开票与回款。',
    requireExtNo: true,
    requireContact: true,
    showCommercial: true,
    partnerLabel: '交付对象（签约公司由客户 PO 确定）'
  },
  RD_SAMPLE: {
    label: '研发寄送（我司 → 客户/供应商）',
    code: 'RD_SAMPLE',
    tone: 'signal',
    dir: 'OUTBOUND',
    hint: '非正式往外寄送（寄给客户或供应商联调均可）：隐藏商务字段，必填收件人与研发背景。',
    requireExtNo: false,
    requireContact: true,
    showCommercial: false,
    partnerLabel: '接收方（客户或供应商）'
  },
  SUBCONTRACT: {
    label:'委外加工（我司原料 → 加工商 → 我司成品）', code:'SUBCONTRACT', tone:'amber', dir:'INBOUND',
    hint:'填写加工成品及订购数量。保存后在委外管理中发料、收货或退料。',
    requireExtNo:false, requireContact:false, showCommercial:true, partnerLabel:'加工商'
  },
  PO_SUPPLIER: {
    label: '供应商采购（供应商 → 我司）',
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
    label: '零采待到货预登记（外部 → 我司）',
    code: 'PO_ADHOC',
    tone: 'sage',
    dir: 'INBOUND',
    hint: '电商/3D打样等自由采购（与正式 PO 隔离）；随买随到也可不建单，直接走 102 收料入库。',
    requireExtNo: false,
    requireContact: false,
    showCommercial: false,
    partnerLabel: '采购渠道 / 店铺'
  },
  PRODUCTION: {
    code:'PRODUCTION',label:'产线领料（主仓 → 产线仓）',dir:'INTERNAL',tone:'amber',partnerLabel:'生产部门',
    hint:'计划领料不扣库存。登记领料后转到产线，生产完工时从产线扣料，余料可单独退仓。',
    requireExtNo:false,requireContact:false,showCommercial:false
  },
  INTERNAL: {
    label: '内部领用（主仓 → 实验室/个人借用仓）',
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
  DEV_KIT: { label: '开发板/治具 DEV_KIT', tone: 'carbon', order: 4 },
  KIT: { label: '虚拟材料包 KIT', tone: 'signal', order: 5, isPhantom: true }
};

export function parseNum(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? '').replace(/,/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function cleanLotTag(raw) {
  const s = String(raw ?? '').trim();
  return s === '标准版' ? '' : s;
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

const INDEX_CACHE = new WeakMap();
const INV_MODEL_CACHE = new WeakMap();
const METRICS_CACHE = new WeakMap();

function dataCacheStamp(data,includeBalances=false) {
  if (!data || typeof data !== 'object') return '';
  const im = data.Item_Master || [];
  const om = data.Order_Master || [];
  const ol = data.Order_Line || [];
  const lg = data.Inventory_Ledger || [];
  const bm = data.BOM_Recipe || [];
  const pm = data.Partner_Master || [];
  const cm = data.Contact_Master || [];
  const sh = data.Shipment_Header || [];
  // Cache entries are keyed by the data object, but callers also edit rows in
  // place (cancel a middle line, change a lot quantity, rename a company).
  // Sampling only the first/last row lets those edits keep serving stale
  // inventory, reservations and names. Include every participating row; the
  // ledger can be large, so its full contents are only needed by balance models.
  return JSON.stringify({
    im, om, ol, bm, pm, cm, sh, variants:data.Item_Variant,
    lg: includeBalances ? lg : lg.length
  });
}

export function buildIndex(data) {
  const stamp = dataCacheStamp(data);
  if (data && typeof data === 'object') {
    const cached = INDEX_CACHE.get(data);
    if (cached && cached.stamp === stamp) return cached.value;
  }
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
  const customerPOsById=Object.fromEntries((data?.Customer_PO||[]).map(po=>[po.PO_ID,po]));
  const res = { Item_Variant:data.Item_Variant, itemsById, partnersById, contactsById, shipmentsById, ordersById, linesByOrder, bomByParent, customerPOsById };
  if (data && typeof data === 'object') INDEX_CACHE.set(data, { stamp, value: res });
  return res;
}

/**
 * UI-02 + D3 库存多级异常与建仓状态判定：
 * - negative:        账面总库存 < 0 或任一批次 < 0（区分仓位合计为负与单批次异常）
 * - stockout:        真实断货缺料：有待发需求(reservedQty > 0)或曾有流水消耗至0(ledgerCount > 0)，且总库存 <= 0
 * - low:             重点物料 0 < 总库存 <= 安全水位，或现货不足以覆盖待发占用(atpQty < 0)
 * - inbound_pending: 尚未入库但已有在途采购单(ledgerCount === 0 && totalQty === 0 && inboundQty > 0)
 * - uninitialized:   仅在主数据建档但从未入库也无在途/待发(isKey && totalQty === 0 && ledgerCount === 0)，后置降噪
 * - normal:          正常在库
 */
export function classifyStockSeverity({
  isKey,
  totalQty,
  safetyStock,
  lots = [],
  ledgerCount = 1,
  reservedQty = 0,
  inboundQty = 0
}) {
  const hasNegLot = lots.some(l => parseNum(l.qty) < 0);
  if (totalQty < 0 || hasNegLot) {
    return { level: 'negative', label: totalQty < 0 ? '库存为负，需对账' : '库存记录余额异常', rank: 0, isAlert: true, isCritical: true };
  }
  if ((isKey || reservedQty > 0) && totalQty <= 0) {
    if (ledgerCount === 0 && reservedQty === 0) {
      if (inboundQty > 0) {
        return { level: 'inbound_pending', label: `待首到货`, rank: 3, isAlert: false, isCritical: false };
      }
      return { level: 'uninitialized', label: '未建仓', rank: 5, isAlert: false, isCritical: false };
    }
    return { level: 'stockout', label: '缺料', rank: 1, isAlert: true, isCritical: true };
  }
  if (totalQty > 0 && totalQty - reservedQty < 0) {
    return { level: 'low', label: `待发缺口 ${Math.abs(totalQty - reservedQty)}`, rank: 2, isAlert: true, isCritical: false };
  }
  if (isKey && totalQty <= safetyStock) {
    return { level: 'low', label: `偏低 ≤${safetyStock}`, rank: 2, isAlert: true, isCritical: false };
  }
  return { level: 'normal', label: '', rank: 4, isAlert: false, isCritical: false };
}

/**
 * UI-02 单据交付与回款异常分级（已完结/已取消单据弱化日期，不显示催办式逾期警告）
 */
export function classifyOrderAlert(order, lines = [], todayStr = businessDate()) {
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
 * 1) slices: 按 Item_ID + Stock_Key + Location_Holder 切片
 * 2) byItem: 按 Item_ID 汇总总库存、批次分布、库位分布与安全库存预警状态
 */
export function computeInventoryModel(data, scope = 'ALL') {
  ensureStockDimensions(data);
  const stamp = dataCacheStamp(data,true);
  if (data && typeof data === 'object') {
    const cached = INV_MODEL_CACHE.get(data);
    if (cached && cached.stamp === stamp && cached.byScope.has(scope)) {
      return cached.byScope.get(scope);
    }
  }
  const { itemsById, ordersById, bomByParent } = buildIndex(data);
  const sliceMap = new Map();
  const ledgerCounts = new Map();
  const globalTotals = new Map();

  // 先统计全量库存（供跨项目 BOM 子件齐套计算使用）与流水条数
  for (const row of (data?.Inventory_Ledger || [])) {
    const delta = parseNum(row.Qty_Delta);
    ledgerCounts.set(row.Item_ID, (ledgerCounts.get(row.Item_ID) || 0) + 1);
    if (!row.Custodian_Partner_ID && (row.Location_Holder||"主仓库").trim()==="主仓库") globalTotals.set(row.Item_ID, (globalTotals.get(row.Item_ID) || 0) + delta);

    const item = itemsById[row.Item_ID];
    if (scope !== 'ALL' && item && !matchesScope(item.Project_Code, scope)) continue;
    const tag = cleanLotTag(row.Stock_Key??row.Lot_Spec_Tag);
    const loc = String(row.Location_Holder || '主仓库').trim() || '主仓库';
    const key = JSON.stringify([row.Item_ID,tag,loc]);
    const entry = sliceMap.get(key) || {
      Item_ID: row.Item_ID,
      item: item || { Item_ID: row.Item_ID, Item_Name: row.Item_ID, Drawing_Number: '', Unit: 'pcs', Project_Code: '', Is_Key_Focus: false, Safety_Stock: 0 },
      Stock_Key: tag,
      Stock_Label: row.Stock_Label||tag,
      Location_Holder: loc,
      Qty: 0,
      Last_Txn_Date: ''
    };
    entry.Qty += delta;
    if (row.Txn_Date && (!entry.Last_Txn_Date || parseTxnDateKey(row.Txn_Date) >= parseTxnDateKey(entry.Last_Txn_Date))) {
      entry.Last_Txn_Date = String(row.Txn_Date);
    }
    sliceMap.set(key, entry);
  }

  // D2: 统计未完结单据的在途待收(inboundQty)与待发占用(reservedQty)
  const inboundByItem = new Map();
  const reservations=reservationPlan(data);
  for (const line of (data?.Order_Line || [])) {
    if (line.Line_Status === 'Done' || line.Line_Status === 'Cancelled') continue;
    const ord = ordersById[line.Order_ID];
    if (!ord || ord.Status === 'Done' || ord.Status === 'Cancelled') continue;
    const rem = Math.max(0, parseNum(line.Requested_Qty) - parseNum(line.Fulfilled_Qty));
    if (rem <= 0) continue;
    if (ord.Order_Category === 'SUBCONTRACT' || ord.Order_Category === 'PO_SUPPLIER' || ord.Order_Category === 'PO_ADHOC') {
      inboundByItem.set(line.Item_ID, (inboundByItem.get(line.Item_ID) || 0) + rem);
    }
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
      group.lots.push({ tag: s.Stock_Key, loc: s.Location_Holder, qty: s.Qty });
    }
    if (s.Last_Txn_Date > group.lastTxnDate) group.lastTxnDate = s.Last_Txn_Date;
  }

  const items = Array.from(byItemMap.values()).map(g => {
    const ledgerCount = ledgerCounts.get(g.Item_ID) || 0;
    const inboundQty = inboundByItem.get(g.Item_ID) || 0;
    const allocation=reservations.items.get(g.Item_ID);
    const reservedQty=allocation?.demand||0;
    const localQty = globalTotals.get(g.Item_ID) || 0;
    const externalQty = g.lots.filter(l=>l.loc.startsWith('委外仓·')).reduce((n,l)=>n+l.qty,0);
    const atpQty = localQty - reservedQty;

    // D5: 计算带 BOM 成品/半成品按当前子件库存最多可齐套组装的套数
    const recipes = bomByParent[g.Item_ID] || [];
    const reqRecipes = recipes.filter(r => r.Supply_Mode !== 'SUPPLIER' && !(r.Is_Optional === true || String(r.Is_Optional).toUpperCase() === 'TRUE'));
    let assemblableQty = 0;
    if (reqRecipes.length > 0) {
      assemblableQty = Math.min(...reqRecipes.map(r => {
        const childStock = Math.max(0, (globalTotals.get(r.Child_Item_ID)||0)-(reservations.items.get(r.Child_Item_ID)?.reserved||0));
        const perUnit = Math.max(1, parseNum(r.Qty_Per_Unit));
        return Math.floor(childStock / perUnit);
      }));
    }

    const severity = classifyStockSeverity({
      ...g, totalQty: localQty, lots:g.lots.filter(l=>l.loc==='主仓库'),
      ledgerCount,
      reservedQty,
      inboundQty
    });
    const enriched = {
      ...g, localQty, externalQty, allocation,
      ledgerCount,
      inboundQty,
      reservedQty,
      atpQty,
      hasBom: recipes.length > 0,
      assemblableQty,
      severity,
      isLow: severity.isAlert
    };
    byItemMap.set(g.Item_ID, enriched);
    return enriched;
  }).sort((a, b) => {
    if (a.severity.rank !== b.severity.rank) return a.severity.rank - b.severity.rank;
    if (a.isKey !== b.isKey) return a.isKey ? -1 : 1;
    return (ITEM_TYPE_META[a.item.Item_Type]?.order || 9) - (ITEM_TYPE_META[b.item.Item_Type]?.order || 9);
  });

  const result = { slices, items, byItemMap };
  if (data && typeof data === 'object') {
    let entry = INV_MODEL_CACHE.get(data);
    if (!entry || entry.stamp !== stamp) {
      entry = { stamp, byScope: new Map() };
      INV_MODEL_CACHE.set(data, entry);
    }
    entry.byScope.set(scope, result);
  }
  return result;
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
  ensureStockDimensions(data);
  const stamp = dataCacheStamp(data,true);
  if (data && typeof data === 'object') {
    const cached = METRICS_CACHE.get(data);
    if (cached && cached.stamp === stamp && cached.byScope.has(scope)) {
      return cached.byScope.get(scope);
    }
  }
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
    (o.Order_Category === 'SUBCONTRACT' || o.Order_Category === 'PO_SUPPLIER' || o.Order_Category === 'PO_ADHOC') &&
    o.Status !== 'Done' && o.Status !== 'Cancelled'
  );
  const doneOrders = scopedOrders.filter(o => o.Status === 'Done').length;
  const orderCompletionPct = scopedOrders.length ? Math.round((doneOrders / scopedOrders.length) * 100) : 100;

  const pendingReceivable = scopedOrders
    .filter(o => o.Order_Category === 'SO_FORMAL' && o.Status !== 'Cancelled' && !o.Actual_Payment_Date && parseNum(o.Payment_Amount) > 0)
    .reduce((sum, o) => sum + parseNum(o.Payment_Amount), 0);

  const metricsResult = {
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
  if (data && typeof data === 'object') {
    let entry = METRICS_CACHE.get(data);
    if (!entry || entry.stamp !== stamp) {
      entry = { stamp, byScope: new Map() };
      METRICS_CACHE.set(data, entry);
    }
    entry.byScope.set(scope, metricsResult);
  }
  return metricsResult;
}

/**
 * D4: 提取当前项目范围内待执行的收发行动队列（未完结的发出需求与在途采购行）
 */
export function buildPendingActionQueue(data, scope = 'ALL') {
  const { itemsById, partnersById, linesByOrder } = buildIndex(data);
  const scopedOrders = filterOrdersByScope(data, scope);
  const queue = [];

  for (const ord of scopedOrders) {
    if (ord.Status === 'Done' || ord.Status === 'Cancelled') continue;
    const isInbound = ord.Order_Category === 'SUBCONTRACT' || ord.Order_Category === 'PO_SUPPLIER' || ord.Order_Category === 'PO_ADHOC';
    const isOutbound = ord.Order_Category === 'SO_FORMAL' || ord.Order_Category === 'RD_SAMPLE';
    if (!isInbound && !isOutbound) continue;

    const ptn = partnersById[ord.Partner_ID];
    for (const line of (linesByOrder[ord.Order_ID] || [])) {
      if (line.Line_Status === 'Done' || line.Line_Status === 'Cancelled') continue;
      const rem = Math.max(0, parseNum(line.Requested_Qty) - parseNum(line.Fulfilled_Qty));
      if (rem <= 0) continue;
      const it = itemsById[line.Item_ID];
      queue.push({
        direction: isInbound ? 'INBOUND' : 'OUTBOUND',
        orderId: ord.Order_ID,
        orderCategory: ord.Order_Category,
        orderLineId: line.Order_Line_ID,
        partnerName: ptn?.Partner_Name || ord.Partner_ID || '—',
        itemId: line.Item_ID,
        itemName: it?.Item_Name || line.Item_ID,
        unit: it?.Unit || 'pcs',
        specVariant: requirementLabel(data,line)||line.Spec_Variant||'',
        remainingQty: rem,
        plannedDate: line.Planned_Date || ''
      });
    }
  }

  return queue.sort((a, b) => {
    // 优先展示待发需求，其次按计划日期升序
    if (a.direction !== b.direction) return a.direction === 'OUTBOUND' ? -1 : 1;
    return String(a.plannedDate || '9999').localeCompare(String(b.plannedDate || '9999'));
  });
}
export function findDuplicateActiveItemName(items, candidateName, excludeItemId = '') {
  const norm = String(candidateName || '').trim().toLowerCase();
  if (!norm) return null;
  return (items || []).find(it =>
    String(it.Item_ID) !== String(excludeItemId) &&
    String(it.Status || 'Active') === 'Active' &&
    String(it.Item_Name || '').trim().toLowerCase() === norm
  ) || null;
}

const SAME_DAY_CAUSAL_STAGE = {
  '401_ADJUST': 1,
  '403_CONFIG_CONVERT': 2,
  '101_PO_IN': 1,
  '102_FREE_IN': 1,
  '301_ASSY_CONSUME': 2,
  '302_ASSY_PRODUCE': 3,
  '202_INTERNAL_MOVE': 4,
  '201_DIRECT_OUT': 4,
  '103_RETURN_IN': 4
};

export function parseTxnDateKey(raw) {
  if (!raw) return -Infinity;
  const s = String(raw).trim();
  const m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) {
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : -Infinity;
}

// Only use an actual timestamp. Old imports often have a date without a clock.
function recordedMs(row){
  const s=String(row.Created_At||'').trim();
  if(!/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d/.test(s))return -Infinity;
  const time=Date.parse(s.replace(' ','T')+(/(?:Z|[+-]\d\d:?\d\d)$/i.test(s)?'':'+08:00'));
  return Number.isFinite(time)?time:-Infinity;
}
export function ledgerStamp(row){
  const ms=recordedMs(row),day=String(row.Txn_Date||'');
  if(!Number.isFinite(ms))return day;
  const local=new Date(ms+28800000).toISOString().slice(0,19).replace('T',' ');
  return day===local.slice(0,10)?local:day+' · 录入 '+local;
}

/**
 * 统一解析业务记录时间戳（兼容 ISO 带时区字符串、本地时间字符串、YYYY-MM-DD 日期及 Google Sheets 序列值）
 * 输出与【库存流水】一致的上海时区时间标准：YYYY-MM-DD HH:mm:ss 或 YYYY-MM-DD
 */
export function parseRecordStamp(raw) {
  if (raw === null || raw === undefined || raw === '') return { text: '', day: '', ms: -Infinity };
  if (typeof raw === 'number' || /^\d{5}(?:\.\d+)?$/.test(String(raw).trim())) {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 25569 && n < 90000) {
      const whole = Math.floor(n);
      const frac = n - whole;
      if (frac < 1e-6) {
        const utcDayMs = Math.round((whole - 25569) * 86400000);
        const day = new Date(utcDayMs).toISOString().slice(0, 10);
        return { text: day, day, ms: Date.parse(day + 'T00:00:00+08:00') };
      }
      const exactUtcMs = Math.round((n - 25569) * 86400000);
      const text = new Date(exactUtcMs).toISOString().slice(0, 19).replace('T', ' ');
      return { text, day: text.slice(0, 10), ms: Date.parse(text.replace(' ', 'T') + '+08:00') };
    }
  }
  const s = String(raw).trim();
  if (/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d/.test(s)) {
    const ms = Date.parse(s.replace(' ', 'T') + (/(?:Z|[+-]\d\d:?\d\d)$/i.test(s) ? '' : '+08:00'));
    if (Number.isFinite(ms)) {
      const text = new Date(ms + 28800000).toISOString().slice(0, 19).replace('T', ' ');
      return { text, day: text.slice(0, 10), ms };
    }
  }
  const m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) {
    const day = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    return { text: day, day, ms: Date.parse(day + 'T00:00:00+08:00') };
  }
  return { text: '', day: '', ms: -Infinity };
}

export function orderStampInfo(order, orderLedgers = [], lines = []) {
  const created = parseRecordStamp(order?.Created_At);
  const updated = parseRecordStamp(order?.Updated_At);
  let latestLedgerText = '';
  let latestLedgerMs = -Infinity;
  if (Array.isArray(orderLedgers) && orderLedgers.length) {
    const sorted = sortLedgerDesc(orderLedgers);
    const top = sorted[0];
    if (top) {
      latestLedgerText = ledgerStamp(top);
      const rMs = recordedMs(top);
      latestLedgerMs = Number.isFinite(rMs) ? rMs : parseTxnDateKey(top.Txn_Date);
    }
  }
  let primary = created.text || updated.text || latestLedgerText || '';
  let basis = created.text ? 'created' : (updated.text ? 'updated' : (latestLedgerText ? 'ledger' : ''));
  let sortMs = Number.isFinite(created.ms) ? created.ms
    : (Number.isFinite(updated.ms) ? updated.ms : latestLedgerMs);

  if (!primary) {
    const closed = parseRecordStamp(order?.Closed_Date);
    if (closed.text) {
      primary = closed.text;
      sortMs = closed.ms;
      basis = 'closed';
    }
  }
  if (!primary && Array.isArray(lines) && lines.length) {
    const dates = lines.map(l => String(l.Planned_Date || '').trim()).filter(Boolean).sort();
    if (dates[0]) {
      primary = dates[0];
      sortMs = parseTxnDateKey(dates[0]);
      basis = 'planned';
    }
  }
  if (!primary) {
    const idMatch = String(order?.Order_ID || '').match(/ORD-(\d{4})(\d{2})-/);
    if (idMatch) { primary = `${idMatch[1]}-${idMatch[2]}`; basis = 'id'; }
  }
  const latest = (Number.isFinite(latestLedgerMs) && (!Number.isFinite(updated.ms) || latestLedgerMs >= updated.ms))
    ? (latestLedgerText || updated.text)
    : (updated.text || latestLedgerText);
  return {
    primary: primary || '—',
    basis: basis || 'none',
    label: ({created:'业务时间',updated:'最近更新',ledger:'最近流水',closed:'结案日期',planned:'计划交期',id:'单据月份',none:'业务时间'})[basis || 'none'],
    day: primary ? primary.slice(0, 10) : '',
    latest: latest && latest !== primary ? latest : '',
    sortMs: Number.isFinite(sortMs) ? sortMs : -Infinity
  };
}

/**
 * ⑤ 按业务发生日期倒序排列流水（最新日期在上，最早日期在下）；
 * 同一业务日期内按录入时间倒序，同一时间或缺少时间时按「入库/期初 → 组装耗料 → 组装产出 → 出库/调拨」因果阶段及写入顺序倒序排列，
 * 彻底解决跨期补录历史流水（如 12 月补录 11 月流水追加在表尾）导致的时间乱序。
 */
export function sortLedgerDesc(rows = []) {
  return rows
    .map((row, idx) => ({
      row,
      idx,
      ts: parseTxnDateKey(row.Txn_Date), recorded: recordedMs(row),
      stage: SAME_DAY_CAUSAL_STAGE[row.Movement_Type] ?? 2
    }))
    .sort((a, b) => {
      if (b.ts !== a.ts) return b.ts - a.ts;
      if (b.recorded !== a.recorded) return b.recorded - a.recorded;
      if (b.stage !== a.stage) return b.stage - a.stage;
      return b.idx - a.idx;
    })
    .map(x => x.row);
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
    const itemLedger = sortLedgerDesc(ledger.filter(r => r.Item_ID === id));
    const bomChildren = idx.bomByParent[id] || [];
    const usedInParents = (data?.BOM_Recipe || []).filter(b => b.Child_Item_ID === id);
    const relatedLines = (data?.Order_Line || []).filter(l => l.Item_ID === id);
    return { kind, item, itemLedger, bomChildren, usedInParents, relatedLines, idx };
  }

  if (kind === 'order') {
    const order = idx.ordersById[id];
    if (!order) return null;
    const lines = idx.linesByOrder[id] || [];
    const orderLedger = sortLedgerDesc(
      ledger.filter(r => r.Ref_Order_ID === id || lines.some(l => l.Order_Line_ID === r.Ref_Order_Line_ID))
    );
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
    const shipments = (data?.Shipment_Header || [])
      .filter(s => s.Partner_ID === id)
      .slice()
      .sort((a, b) => parseTxnDateKey(b.Ship_Date) - parseTxnDateKey(a.Ship_Date));
    return { kind, partner, contacts, orders, shipments, idx };
  }

  return null;
}
