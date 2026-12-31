import { businessDate } from './dispatch.js';
import { parseNum } from './model.js';

export const PO_TYPE_LABEL = { FORMAL: '正式 PO', TEMP: '临时订单' };

export function normalizePoNo(value) {
  return String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toUpperCase();
}

export function activePoLines(data, poId) {
  return (data.Customer_PO_Line || []).filter(l => l.PO_ID === poId && String(l.Line_Status || 'Active') === 'Active');
}

export function poLines(data, poId, includeInactive = false) {
  return (data.Customer_PO_Line || []).filter(l => l.PO_ID === poId && (includeInactive || String(l.Line_Status || 'Active') === 'Active'));
}

function poOrderLines(data, poId) {
  const orders = new Map((data.Order_Master || []).filter(o => o.Order_Category === 'SO_FORMAL' && o.PO_ID === poId).map(o => [o.Order_ID, o]));
  return { orders, lines: (data.Order_Line || []).filter(l => orders.has(l.Order_ID)) };
}

export function poMetrics(data, poId) {
  const po = (data.Customer_PO || []).find(p => p.PO_ID === poId) || null;
  const itemMap = new Map((data.Item_Master || []).map(i => [i.Item_ID, i]));
  const { orders, lines: ol } = poOrderLines(data, poId);
  const lines = activePoLines(data, poId).map(pl => {
    const bound = ol.filter(l => l.PO_Line_ID === pl.PO_Line_ID);
    let shipped = 0, reserved = 0;
    for (const l of bound) {
      const order = orders.get(l.Order_ID);
      const fulfilled = Math.max(0, parseNum(l.Fulfilled_Qty));
      shipped += fulfilled;
      if (order?.Status !== 'Cancelled') reserved += Math.max(0, parseNum(l.Requested_Qty) - fulfilled);
    }
    const ordered = Math.max(0, parseNum(pl.Ordered_Qty));
    const committed = shipped + reserved;
    return {
      ...pl, Ordered_Qty: ordered, shipped, reserved, committed,
      Unit: itemMap.get(pl.Item_ID)?.Unit || '件', Item_Name: itemMap.get(pl.Item_ID)?.Item_Name || pl.Item_ID,
      remainingToShip: Math.max(0, ordered - shipped),
      unallocated: Math.max(0, ordered - committed),
      over: Math.max(0, shipped - ordered),
      complete: ordered > 0 && shipped >= ordered,
      orders: [...new Set(bound.map(l => l.Order_ID))]
    };
  });
  const totals = lines.reduce((t, l) => {
    t.ordered += l.Ordered_Qty; t.shipped += l.shipped; t.reserved += l.reserved;
    t.committed += l.committed; t.remainingToShip += l.remainingToShip; t.unallocated += l.unallocated;
    return t;
  }, { ordered: 0, shipped: 0, reserved: 0, committed: 0, remainingToShip: 0, unallocated: 0 });
  const today = businessDate();
  const overdue = lines.filter(l => l.remainingToShip > 0 && l.Planned_Date && l.Planned_Date < today);
  const boundOrders = [...orders.values()];
  return {
    po, lines, ...totals,
    over: lines.reduce((n, l) => n + l.over, 0),
    complete: Boolean(po?.PO_Type === 'FORMAL' && lines.length && lines.every(l => l.complete)),
    overdue, overdueCount: overdue.length,
    openOrders: boundOrders.filter(o => !['Done', 'Cancelled'].includes(o.Status)).length,
    doneOrders: boundOrders.filter(o => o.Status === 'Done').length,
    orders: boundOrders
  };
}

// Orders that can actually be shipped against this customer commitment.
// Completed/cancelled orders and exhausted lines are deliberately excluded so
// the PO row never opens an empty shipment drawer.
export function openShipmentOrdersForPo(data, poId) {
  if (!poId) return [];
  const isOpen = value => !['Done', 'Cancelled'].includes(String(value || 'Open'));
  return (data.Order_Master || [])
    .filter(order => order.Order_Category === 'SO_FORMAL' && order.PO_ID === poId && isOpen(order.Status))
    .map(order => ({
      order,
      lines: (data.Order_Line || []).filter(line => line.Order_ID === order.Order_ID && isOpen(line.Line_Status) && Math.max(0, parseNum(line.Requested_Qty) - parseNum(line.Fulfilled_Qty)) > 0)
    }))
    .filter(entry => entry.lines.length)
    .sort((a, b) => {
      const earliest = entry => entry.lines.map(line => line.Planned_Date || '9999-12-31').sort()[0];
      return earliest(a).localeCompare(earliest(b)) || a.order.Order_ID.localeCompare(b.order.Order_ID);
    });
}

export function companyPoGroups(data) {
  const companies = new Map((data.Partner_Master || []).map(p => [p.Partner_ID, p]));
  const groups = new Map();
  for (const po of (data.Customer_PO || [])) {
    if (String(po.Is_Archived).toLowerCase() === 'true' || !['Active', 'Merged'].includes(po.Status || 'Active')) continue;
    const company = companies.get(po.Company_ID);
    if (!company || !['Customer', 'Both'].includes(company.Partner_Type)) continue;
    if (!groups.has(po.Company_ID)) groups.set(po.Company_ID, { company, orders: [] });
    groups.get(po.Company_ID).orders.push({ po, metrics: poMetrics(data, po.PO_ID) });
  }
  return [...groups.values()].map(g => {
    const active = g.orders.filter(x => x.po.Status === 'Active');
    const formal = active.filter(x => x.po.PO_Type === 'FORMAL');
    const temp = active.filter(x => x.po.PO_Type === 'TEMP');
    const merged = g.orders.filter(x => x.po.Status === 'Merged');
    return {
      ...g, formal, temp, merged,
      overdueCount: active.reduce((n, x) => n + x.metrics.overdueCount, 0)
    };
  }).sort((a, b) => b.overdueCount - a.overdueCount || a.company.Partner_Name.localeCompare(b.company.Partner_Name, 'zh-CN'));
}

export function poAvailableForOrder(data, poId, excludeOrderId = '') {
  const metrics = poMetrics(data, poId);
  const result = new Map();
  for (const line of metrics.lines) {
    let current = 0;
    if (excludeOrderId) {
      for (const l of (data.Order_Line || []).filter(l => l.Order_ID === excludeOrderId && l.PO_Line_ID === line.PO_Line_ID)) {
        const fulfilled = Math.max(0, parseNum(l.Fulfilled_Qty));
        current += Math.max(parseNum(l.Requested_Qty), fulfilled);
      }
    }
    result.set(line.Item_ID, { ...line, otherCommitted: line.committed - current, available: line.Ordered_Qty - (line.committed - current) });
  }
  return result;
}

export function validateOrderAgainstPO(data, { poId, orderId = '', lines = [] }) {
  const po = (data.Customer_PO || []).find(p => p.PO_ID === poId);
  if (!po || po.Status !== 'Active') return { ok: false, code: 'PO_REQUIRED', message: '请选择有效的正式 PO 或临时订单' };
  const available = poAvailableForOrder(data, poId, orderId);
  const proposed = new Map();
  for (const line of lines) {
    const itemId = String(line.Item_ID || '').trim();
    const cap = available.get(itemId);
    if (!cap) return { ok: false, code: 'PO_ITEM_NOT_ALLOWED', itemId, message: `${itemId} 不在 ${po.PO_No} 的白名单中` };
    const fulfilled = Math.max(0, parseNum(line.Fulfilled_Qty));
    const qty = Math.max(parseNum(line.Requested_Qty), fulfilled);
    proposed.set(itemId, (proposed.get(itemId) || 0) + qty);
  }
  for (const [itemId, qty] of proposed) {
    const cap = available.get(itemId);
    if (qty > cap.available) return {
      ok: false, code: 'PO_QUOTA_EXCEEDED', itemId, requested: qty, available: cap.available, cap: cap.Ordered_Qty, otherCommitted: cap.otherCommitted,
      message: `${itemId} 超出 ${po.PO_No} 可用配额：授权 ${cap.Ordered_Qty}，其他出货单已占用/发出 ${cap.otherCommitted}，本次还可安排 ${Math.max(0, cap.available)}`
    };
  }
  return { ok: true, po, available };
}

// Split a new order's requested lines into what its chosen contract can still
// accept and what must be handled elsewhere. No source line is mutated; the
// caller uses this preview to keep both to-dos and verify the quantity balance.
export function planQuotaTransfer(data, { poId, orderId = '', lines = [] }) {
  const available = poAvailableForOrder(data, poId, orderId);
  const remaining = new Map([...available].map(([item, cap]) => [item, Math.max(0, parseNum(cap.available))]));
  const within = [], overflow = [];
  for (const line of lines) {
    const item = String(line.Item_ID || '').trim();
    const requested = Math.max(0, parseNum(line.Requested_Qty));
    if (!item || requested <= 0) continue;
    const allowed = remaining.has(item) ? remaining.get(item) : 0;
    const keep = Math.min(requested, allowed);
    const move = requested - keep;
    if (keep > 0) within.push({ ...line, Requested_Qty: keep });
    if (move > 0) overflow.push({ ...line, Requested_Qty: move });
    remaining.set(item, allowed - keep);
  }
  return { within, overflow, available };
}

function nextId(list, field, prefix, width = 3) {
  let max = 0;
  const re = new RegExp('^' + prefix + '-(\\d+)$');
  for (const row of list || []) {
    const m = String(row[field] || '').match(re);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}-${String(max + 1).padStart(width, '0')}`;
}

function appendLog(data, eventType, sourcePoId, targetPoId, details) {
  data.PO_Change_Log ||= [];
  const row = {
    Change_ID: nextId(data.PO_Change_Log, 'Change_ID', 'PCL'), Event_Type: eventType,
    Source_PO_ID: sourcePoId || '', Target_PO_ID: targetPoId || '', Details_JSON: JSON.stringify(details || {}),
    Created_At: new Date().toISOString(), Created_By: 'LocalDemo'
  };
  data.PO_Change_Log.push(row);
  return row;
}

function nextTempNo(data) {
  const prefix = `TMP-${businessDate().slice(2, 7).replace('-', '')}-`;
  let max = 0;
  for (const p of data.Customer_PO || []) {
    const no = String(p.PO_No || '');
    const n = no.startsWith(prefix) ? Number(no.slice(prefix.length)) : 0;
    if (Number.isInteger(n)) max = Math.max(max, n);
  }
  return prefix + String(max + 1).padStart(2, '0');
}

export function saveCustomerPOLocal(data, payload) {
  data.Customer_PO ||= []; data.Customer_PO_Line ||= []; data.PO_Change_Log ||= [];
  const raw = { ...(payload.po || payload) };
  const old = raw.PO_ID ? data.Customer_PO.find(p => p.PO_ID === raw.PO_ID) : null;
  if (raw.PO_ID && !old) throw Error('客户 PO 不存在');
  if (old && old.Status !== 'Active') throw Error('只有有效订单可以修改');
  const type = old ? old.PO_Type : String(raw.PO_Type || '').toUpperCase();
  if (!['FORMAL', 'TEMP'].includes(type)) throw Error('请选择正式 PO 或临时订单');
  const companyId = old ? old.Company_ID : String(raw.Company_ID || '');
  const company = (data.Partner_Master || []).find(p => p.Partner_ID === companyId);
  if (!company || !['Customer', 'Both'].includes(company.Partner_Type)) throw Error('请选择有效的客户公司');
  const projectId = String(raw.Project_ID ?? old?.Project_ID ?? '').trim();
  if (type === 'FORMAL' && !projectId) throw Error('正式 PO 必须填写归属项目');
  let poNo = old ? old.PO_No : '';
  if (type === 'FORMAL') {
    poNo = String(raw.PO_No ?? old?.PO_No ?? '').trim();
    if (!normalizePoNo(poNo)) throw Error('请填写正式合同号');
    if (data.Customer_PO.some(p => p.PO_ID !== old?.PO_ID && p.PO_Type === 'FORMAL' && p.Company_ID === companyId && normalizePoNo(p.PO_No) === normalizePoNo(poNo))) throw Error('该公司已存在相同正式 PO 号');
  } else if (!old) poNo = nextTempNo(data);
  let ref = '';
  if (type === 'TEMP' && raw.Reference_PO_ID) {
    const r = data.Customer_PO.find(p => p.PO_ID === raw.Reference_PO_ID);
    if (!r || r.PO_Type !== 'FORMAL' || r.Status !== 'Active' || r.Company_ID !== companyId) throw Error('参考 PO 必须是同一公司的有效正式 PO');
    ref = r.PO_ID;
  }
  const incoming = (payload.lines || []).filter(l => String(l.Line_Status || 'Active') === 'Active');
  if (!incoming.length) throw Error('白名单至少需要一项物料');
  const poId = old?.PO_ID || nextId(data.Customer_PO, 'PO_ID', 'CPO');
  const saved = { ...(old || {}), PO_ID: poId, Company_ID: companyId, PO_Type: type, PO_No: poNo, Project_ID: projectId, Reference_PO_ID: ref, Resolved_PO_ID: old?.Resolved_PO_ID || '', Status: 'Active', Purpose_Background: String(raw.Purpose_Background ?? old?.Purpose_Background ?? '').trim(), Attachment_URL: String(raw.Attachment_URL ?? old?.Attachment_URL ?? '').trim(), Is_Archived: false, Record_Version: parseNum(old?.Record_Version || 0) + 1 };
  if (old) data.Customer_PO[data.Customer_PO.indexOf(old)] = saved; else data.Customer_PO.unshift(saved);
  if (old && old.PO_Type === 'FORMAL' && old.PO_No !== poNo) for (const o of data.Order_Master || []) if (o.PO_ID === poId) o.External_Order_No = poNo;
  const existing = data.Customer_PO_Line.filter(l => l.PO_ID === poId);
  const committed = new Map(poMetrics(data, poId).lines.map(l => [l.PO_Line_ID, l.committed]));
  const kept = new Set(), items = new Set();
  for (const input of incoming) {
    const itemId = String(input.Item_ID || '').trim();
    if (!itemId || items.has(itemId)) throw Error('白名单物料不能为空或重复');
    items.add(itemId);
    const qty = Number(input.Ordered_Qty);
    if (!Number.isSafeInteger(qty) || qty <= 0) throw Error(`${itemId} 的授权数量必须是正整数`);
    let line = input.PO_Line_ID ? existing.find(l => l.PO_Line_ID === input.PO_Line_ID) : existing.find(l => l.Item_ID === itemId);
    const lineId = line?.PO_Line_ID || nextId(data.Customer_PO_Line, 'PO_Line_ID', 'CPL');
    if (line && line.Item_ID !== itemId && parseNum(committed.get(lineId)) > 0) throw Error(`${line.Item_ID} 已被出货单占用或发出，不能换成其他物料`);
    if (qty < parseNum(committed.get(lineId))) throw Error(`${itemId} 已被出货单占用或发出 ${committed.get(lineId)}，授权量不能降低`);
    const next = { ...(line || {}), PO_Line_ID: lineId, PO_ID: poId, Item_ID: itemId, Ordered_Qty: qty, Planned_Date: String(input.Planned_Date || ''), Line_Status: 'Active', Notes: String(input.Notes ?? line?.Notes ?? '') };
    if (line) data.Customer_PO_Line[data.Customer_PO_Line.indexOf(line)] = next; else data.Customer_PO_Line.push(next);
    kept.add(lineId);
  }
  for (const line of existing) {
    if (String(line.Line_Status || 'Active') !== 'Active' || kept.has(line.PO_Line_ID)) continue;
    if (parseNum(committed.get(line.PO_Line_ID)) > 0) throw Error(`${line.Item_ID} 已被出货单占用或已有发货，不能移除`);
    line.Line_Status = 'Cancelled';
  }
  appendLog(data, old ? 'UPDATE' : 'CREATE', poId, poId, { PO_Type: type, PO_No: poNo });
  return { po: saved, lines: activePoLines(data, poId) };
}

export function convertCustomerPOLocal(data, payload) {
  data.Customer_PO ||= []; data.Customer_PO_Line ||= []; data.PO_Change_Log ||= [];
  const sources = [...new Set(payload.sourcePoIds || [])].map(id => data.Customer_PO.find(p => p.PO_ID === id));
  if (!sources.length || sources.some(p => !p || p.PO_Type !== 'TEMP' || p.Status !== 'Active')) throw Error('请选择有效的临时订单');
  if (new Set(sources.map(p => p.Company_ID)).size !== 1) throw Error('只能合并同一家公司的临时订单');
  const companyId = sources[0].Company_ID;
  const official = String(payload.officialPoNo || '').trim();
  if (payload.mode === 'promote') {
    if (sources.length !== 1) throw Error('独立转正只能选择一张临时订单');
    const source = sources[0], projectId = String(payload.projectId || source.Project_ID || '').trim();
    if (!normalizePoNo(official)) throw Error('请填写正式 PO 号');
    if (!projectId) throw Error('独立转正必须填写归属项目');
    if (data.Customer_PO.some(p => p.PO_ID !== source.PO_ID && p.PO_Type === 'FORMAL' && p.Company_ID === companyId && normalizePoNo(p.PO_No) === normalizePoNo(official))) throw Error('该公司已有相同正式 PO 号');
    const oldPoNo = source.PO_No;
    const previousReference = source.Reference_PO_ID || '';
    Object.assign(source, { PO_Type: 'FORMAL', PO_No: official, Project_ID: projectId, Reference_PO_ID: '', Record_Version: parseNum(source.Record_Version || 0) + 1 });
    const moved = data.Order_Master.filter(o => o.PO_ID === source.PO_ID); moved.forEach(o => { o.External_Order_No = official; o.Contract_Company_ID = companyId; });
    appendLog(data, 'PROMOTE', source.PO_ID, source.PO_ID, { oldPoNo, newPoNo: official, previousReference, movedOrders: moved.map(o => o.Order_ID) });
    return { po: source, lines: activePoLines(data, source.PO_ID), movedOrders: moved.map(o => o.Order_ID) };
  }
  let target = payload.targetPoId ? data.Customer_PO.find(p => p.PO_ID === payload.targetPoId) : null;
  if (target && (target.PO_Type !== 'FORMAL' || target.Status !== 'Active' || target.Company_ID !== companyId)) throw Error('目标必须是同一公司的有效正式 PO');
  if (!target) {
    if (!normalizePoNo(official)) throw Error('合并为新正式 PO 必须填写正式 PO 号');
    if (data.Customer_PO.some(p => p.PO_Type === 'FORMAL' && p.Company_ID === companyId && normalizePoNo(p.PO_No) === normalizePoNo(official))) throw Error('该公司已有相同正式 PO 号');
    const projectId = String(payload.projectId || [...new Set(sources.map(s => s.Project_ID).filter(Boolean))][0] || '').trim();
    if (!projectId) throw Error('合并为新正式 PO 必须指定归属项目');
    target = { PO_ID: nextId(data.Customer_PO, 'PO_ID', 'CPO'), Company_ID: companyId, PO_Type: 'FORMAL', PO_No: official, Project_ID: projectId, Reference_PO_ID: '', Resolved_PO_ID: '', Status: 'Active', Purpose_Background: String(payload.purpose || ''), Attachment_URL: '', Record_Version: 1 };
    data.Customer_PO.push(target);
    appendLog(data, 'CREATE', target.PO_ID, target.PO_ID, { via: 'COMBINE', PO_No: official });
  }
  const mapping = new Map(), moved = [];
  for (const source of sources) {
    for (const srcLine of activePoLines(data, source.PO_ID)) {
      let dst = data.Customer_PO_Line.find(l => l.PO_ID === target.PO_ID && l.Item_ID === srcLine.Item_ID);
      if (!dst) { dst = { PO_Line_ID: nextId(data.Customer_PO_Line, 'PO_Line_ID', 'CPL'), PO_ID: target.PO_ID, Item_ID: srcLine.Item_ID, Ordered_Qty: parseNum(srcLine.Ordered_Qty), Planned_Date: srcLine.Planned_Date || '', Line_Status: 'Active', Notes: srcLine.Notes || '' }; data.Customer_PO_Line.push(dst); }
      else { dst.Ordered_Qty = (String(dst.Line_Status) === 'Active' ? parseNum(dst.Ordered_Qty) : 0) + parseNum(srcLine.Ordered_Qty); dst.Line_Status = 'Active'; if (srcLine.Planned_Date && (!dst.Planned_Date || srcLine.Planned_Date < dst.Planned_Date)) dst.Planned_Date = srcLine.Planned_Date; }
      mapping.set(`${source.PO_ID}|${srcLine.Item_ID}`, dst.PO_Line_ID);
    }
    const orders = data.Order_Master.filter(o => o.PO_ID === source.PO_ID);
    for (const o of orders) {
      for (const l of data.Order_Line.filter(l => l.Order_ID === o.Order_ID)) l.PO_Line_ID = mapping.get(`${source.PO_ID}|${l.Item_ID}`);
      o.PO_ID = target.PO_ID; o.External_Order_No = target.PO_No; o.Contract_Company_ID = companyId; moved.push(o.Order_ID);
    }
    for (const l of data.Customer_PO_Line.filter(l => l.PO_ID === source.PO_ID && String(l.Line_Status || 'Active') === 'Active')) l.Line_Status = 'Transferred';
    source.Status = 'Merged'; source.Resolved_PO_ID = target.PO_ID; source.Record_Version = parseNum(source.Record_Version || 0) + 1;
    appendLog(data, 'MERGE', source.PO_ID, target.PO_ID, { movedOrders: orders.map(o => o.Order_ID) });
  }
  return { po: target, lines: activePoLines(data, target.PO_ID), movedOrders: moved };
}
