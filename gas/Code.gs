/**
 * Allocation Workbench — Google Apps Script Backend (V1.0)
 * 轻量化 SAP MM/SD/PP 模型：9 张底层数据表 + 2 张只读自动视图
 *
 * 脚本属性（项目设置 -> 脚本属性）：
 *   - SPREADSHEET_ID: 目标 Google Sheets ID
 *   - API_TOKEN:      随机生成的接口校验密钥
 */

const SCHEMA_VERSION = '1.0';
const SERVICE_NAME = 'Allocation Workbench';
const ACTOR = 'WebWorkbench';

const TABLES = {
  Item_Master: [
    'Item_ID', 'Part_Number', 'Item_Name', 'Alias_Names', 'Item_Type', 'Unit',
    'Project_Code', 'Is_Key_Focus', 'Safety_Stock', 'Status', 'Notes',
    'Created_At', 'Created_By', 'Updated_At', 'Updated_By', 'Record_Version', 'Is_Archived'
  ],
  Partner_Master: [
    'Partner_ID', 'Partner_Name', 'Partner_Type', 'Category', 'Our_Account_DRI', 'Notes',
    'Created_At', 'Created_By', 'Updated_At', 'Updated_By', 'Record_Version', 'Is_Archived'
  ],
  Contact_Master: [
    'Contact_ID', 'Partner_ID', 'Contact_Name', 'Role_Title', 'Phone', 'Shipping_Address',
    'Is_Default', 'Notes',
    'Created_At', 'Created_By', 'Updated_At', 'Updated_By', 'Record_Version', 'Is_Archived'
  ],
  BOM_Recipe: [
    'Recipe_ID', 'Parent_Item_ID', 'Child_Item_ID', 'Qty_Per_Unit', 'Is_Optional', 'Notes'
  ],
  Order_Master: [
    'Order_ID', 'Order_Category', 'Project_ID', 'Partner_ID', 'Contact_ID', 'Our_DRI',
    'Stage', 'External_Order_No', 'Attachment_URL', 'Purpose_Background', 'Status',
    'Invoice_Status', 'Invoice_No', 'Expected_Payment_Date', 'Actual_Payment_Date', 'Payment_Amount',
    'Created_At', 'Created_By', 'Updated_At', 'Updated_By', 'Record_Version', 'Is_Archived'
  ],
  Order_Line: [
    'Order_Line_ID', 'Order_ID', 'Item_ID', 'Spec_Variant', 'Requested_Qty',
    'Fulfilled_Qty', 'Planned_Date', 'Line_Status', 'Notes'
  ],
  Shipment_Header: [
    'Shipment_ID', 'Direction', 'Carrier', 'Tracking_No', 'Ship_Date', 'Partner_ID',
    'Contact_ID', 'Shipping_Address_Snapshot', 'Logistics_Status', 'Notes',
    'Created_At', 'Created_By', 'Updated_At', 'Updated_By', 'Record_Version', 'Is_Archived'
  ],
  Inventory_Ledger: [
    'Ledger_ID', 'Txn_Date', 'Movement_Type', 'Item_ID', 'Lot_Spec_Tag', 'Qty_Delta',
    'Location_Holder', 'Ref_Order_ID', 'Ref_Order_Line_ID', 'Shipment_ID',
    'Assembly_Batch_ID', 'Unit_Cost', 'Source_Channel', 'Notes', 'Created_At', 'Created_By'
  ],
  Viewer_Access: [
    'Google_Email', 'Project_ID', 'Enabled'
  ]
};

function doGet() {
  return json_({
    ok: true,
    service: SERVICE_NAME,
    schemaVersion: SCHEMA_VERSION,
    tables: Object.keys(TABLES)
  });
}

function doPost(event) {
  try {
    const raw = event && event.postData && event.postData.contents;
    if (!raw || raw.length > 7600000) fail_('INVALID_INPUT', '请求为空或超过大小上限');
    let req;
    try { req = JSON.parse(raw); } catch (_) { fail_('INVALID_INPUT', '请求必须为 JSON'); }
    if (!req || typeof req !== 'object' || Array.isArray(req)) fail_('INVALID_INPUT', '请求必须为对象');
    return json_({ ok: true, ...dispatch_(req) });
  } catch (error) {
    if (!error.code) console.error('Allocation Workbench failed:', error);
    return json_({
      ok: false,
      code: error.code || 'SERVICE_ERROR',
      error: error.code ? error.message : ('Google 服务操作失败: ' + (error.message || error.name))
    });
  }
}

function dispatch_(req) {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('API_TOKEN');
  const sheetId = props.getProperty('SPREADSHEET_ID');
  if (!token || typeof req.token !== 'string' || req.token.length > 512 ||
      !equalDigest_(hash_(req.token), hash_(token))) {
    fail_('UNAUTHORIZED', 'API Token 无效');
  }
  if (!sheetId) fail_('CONFIGURATION', '服务端未配置 SPREADSHEET_ID 脚本属性');
  if (req.spreadsheetId && req.spreadsheetId !== sheetId) {
    fail_('TARGET_MISMATCH', '浏览器配置的表格 ID 与服务端 SPREADSHEET_ID 不一致');
  }

  const p = req.payload || {};
  if (typeof p !== 'object' || Array.isArray(p)) fail_('INVALID_INPUT', 'payload 必须为对象');

  if (req.action === 'getBootstrapData') {
    return getBootstrapData_(sheetId);
  }
  if (req.action === 'initSchema') {
    return initSchema_(sheetId);
  }

  const writeActions = {
    saveItem: saveItem_,
    savePartner: savePartner_,
    saveContact: saveContact_,
    saveBomRecipe: saveBomRecipe_,
    saveOrder: saveOrder_,
    recordInbound: recordInbound_,
    recordOutbound: recordOutbound_,
    recordAssembly: recordAssembly_,
    recordTransferOrAdjust: recordTransferOrAdjust_
  };

  const handler = writeActions[req.action];
  if (!handler) fail_('UNKNOWN_ACTION', '未知操作: ' + req.action);

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) fail_('BUSY', '另一笔写入正在处理，请稍后重试');
  try {
    const ss = SpreadsheetApp.openById(sheetId);
    const result = handler(ss, p);
    return { ...result, serverTime: nowIso_() };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 一键初始化 9 张底层表 + 2 张只读视图（可在 Apps Script 编辑器直接运行或由前端触发）
 */
function setupSheetsManually() {
  const sheetId = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!sheetId) throw new Error('请先在脚本属性中配置 SPREADSHEET_ID');
  return initSchema_(sheetId);
}

function initSchema_(sheetId) {
  const ss = SpreadsheetApp.openById(sheetId);
  const created = [];
  Object.keys(TABLES).forEach(name => {
    let sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
      created.push(name);
    }
    const headers = TABLES[name];
    const current = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
    const isEmpty = current.every(v => v === '' || v === null);
    if (isEmpty) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#eef2f7');
    }
  });

  // 只读视图 1：View_Stock_Summary
  if (!ss.getSheetByName('View_Stock_Summary')) {
    const v1 = ss.insertSheet('View_Stock_Summary');
    v1.getRange('A1:E1').setValues([['Item_ID', 'Lot_Spec_Tag', 'Location_Holder', 'Current_Qty', 'Last_Txn_Date']]);
    v1.getRange('A2').setFormula(
      '=IFERROR(QUERY(Inventory_Ledger!A2:P,"select D, E, G, sum(F), max(B) where D is not null group by D, E, G label sum(F) \'\', max(B) \'\'",0),"暂无流水")'
    );
    v1.setFrozenRows(1);
    v1.getRange('A1:E1').setFontWeight('bold').setBackground('#e6f4ea');
    created.push('View_Stock_Summary');
  }

  // 只读视图 2：View_Order_Fulfillment
  if (!ss.getSheetByName('View_Order_Fulfillment')) {
    const v2 = ss.insertSheet('View_Order_Fulfillment');
    v2.getRange('A1:H1').setValues([['Order_ID', 'Order_Category', 'Project_ID', 'Partner_ID', 'Status', 'Invoice_Status', 'Payment_Amount', 'Updated_At']]);
    v2.getRange('A2').setFormula(
      '=IFERROR(QUERY(Order_Master!A2:V,"select A, B, C, D, K, L, P, S where A is not null and V <> TRUE",0),"暂无订单")'
    );
    v2.setFrozenRows(1);
    v2.getRange('A1:H1').setFontWeight('bold').setBackground('#e8f0fe');
    created.push('View_Order_Fulfillment');
  }

  return { initialized: true, createdSheets: created };
}

function getBootstrapData_(sheetId) {
  const ss = SpreadsheetApp.openById(sheetId);
  const data = {};
  Object.keys(TABLES).forEach(name => {
    data[name] = readTable_(ss, name, TABLES[name]);
  });
  return {
    schemaVersion: SCHEMA_VERSION,
    serverTime: nowIso_(),
    data
  };
}

function readTable_(ss, sheetName, headers) {
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const values = sheet.getRange(1, 1, lastRow, headers.length).getValues();
  const actualHeaders = values[0].map(v => String(v || '').trim());
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const rowArr = values[i];
    if (rowArr.every(v => v === '' || v === null)) continue;
    const obj = {};
    headers.forEach((h, idx) => {
      const colIdx = actualHeaders.indexOf(h);
      const val = colIdx >= 0 ? rowArr[colIdx] : rowArr[idx];
      obj[h] = val instanceof Date ? Utilities.formatDate(val, 'Asia/Shanghai', 'yyyy-MM-dd') : val;
    });
    if (obj.Is_Archived === true || String(obj.Is_Archived).toUpperCase() === 'TRUE') continue;
    rows.push(obj);
  }
  return rows;
}

function upsertRow_(ss, sheetName, idField, record, checkVersion) {
  const headers = TABLES[sheetName];
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) fail_('MISSING_SHEET', '缺少工作表: ' + sheetName + '，请先执行初始化建表');
  const lastRow = sheet.getLastRow();
  const now = nowIso_();
  let targetRowIndex = -1;
  let existing = null;

  if (lastRow >= 2 && record[idField]) {
    const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) === String(record[idField])) {
        targetRowIndex = i + 2;
        const rowVals = sheet.getRange(targetRowIndex, 1, 1, headers.length).getValues()[0];
        existing = {};
        headers.forEach((h, idx) => { existing[h] = rowVals[idx]; });
        break;
      }
    }
  }

  if (existing && checkVersion && headers.includes('Record_Version')) {
    const expected = Number(record.Record_Version || 0);
    const actual = Number(existing.Record_Version || 1);
    if (expected && expected !== actual) {
      fail_('VERSION_CONFLICT', '数据已被其他人更新，请刷新后重试');
    }
  }

  const merged = existing ? { ...existing, ...record } : { ...record };
  if (headers.includes('Created_At') && !merged.Created_At) merged.Created_At = now;
  if (headers.includes('Created_By') && !merged.Created_By) merged.Created_By = ACTOR;
  if (headers.includes('Updated_At')) merged.Updated_At = now;
  if (headers.includes('Updated_By')) merged.Updated_By = ACTOR;
  if (headers.includes('Record_Version')) merged.Record_Version = existing ? Number(existing.Record_Version || 1) + 1 : 1;
  if (headers.includes('Is_Archived') && merged.Is_Archived === undefined) merged.Is_Archived = false;

  const rowValues = headers.map(h => merged[h] === undefined || merged[h] === null ? '' : merged[h]);
  if (targetRowIndex > 0) {
    sheet.getRange(targetRowIndex, 1, 1, headers.length).setValues([rowValues]);
  } else {
    sheet.appendRow(rowValues);
  }
  return merged;
}

function appendLedgerRows_(ss, rows) {
  const sheet = ss.getSheetByName('Inventory_Ledger');
  if (!sheet) fail_('MISSING_SHEET', '缺少 Inventory_Ledger 工作表');
  const headers = TABLES.Inventory_Ledger;
  const now = nowIso_();
  const saved = rows.map((r, idx) => {
    const rec = {
      Ledger_ID: r.Ledger_ID || genId_('LDG', idx),
      Txn_Date: r.Txn_Date || todayStr_(),
      Movement_Type: r.Movement_Type,
      Item_ID: r.Item_ID,
      Lot_Spec_Tag: r.Lot_Spec_Tag || '标准版',
      Qty_Delta: Number(r.Qty_Delta || 0),
      Location_Holder: r.Location_Holder || '主仓库',
      Ref_Order_ID: r.Ref_Order_ID || '',
      Ref_Order_Line_ID: r.Ref_Order_Line_ID || '',
      Shipment_ID: r.Shipment_ID || '',
      Assembly_Batch_ID: r.Assembly_Batch_ID || '',
      Unit_Cost: r.Unit_Cost || '',
      Source_Channel: r.Source_Channel || '',
      Notes: r.Notes || '',
      Created_At: now,
      Created_By: ACTOR
    };
    return rec;
  });
  const matrix = saved.map(rec => headers.map(h => rec[h] === undefined ? '' : rec[h]));
  const startRow = sheet.getLastRow() + 1;
  sheet.getRange(startRow, 1, matrix.length, headers.length).setValues(matrix);
  return saved;
}

/* ==================== 业务写入接口 ==================== */

function saveItem_(ss, p) {
  const rec = { ...p, Item_ID: p.Item_ID || genId_('ITM') };
  const name = String(rec.Item_Name || '').trim();
  if (!name) fail_('INVALID_INPUT', '物料名称不能为空');
  rec.Item_Name = name;
  const existingItems = readTable_(ss, 'Item_Master', TABLES.Item_Master);
  const dup = existingItems.find(it =>
    String(it.Item_ID) !== String(rec.Item_ID) &&
    String(it.Status || 'Active') === 'Active' &&
    String(it.Item_Name || '').trim().toLowerCase() === name.toLowerCase()
  );
  if (dup) {
    fail_('DUPLICATE_NAME', '启用态物料中已存在同名记录: ' + dup.Item_Name + ' (' + dup.Item_ID + ')，请使用微变体标签或区分世代命名');
  }
  return { item: upsertRow_(ss, 'Item_Master', 'Item_ID', rec, true) };
}

function savePartner_(ss, p) {
  const rec = { ...p, Partner_ID: p.Partner_ID || genId_('PTN') };
  if (!rec.Partner_Name) fail_('INVALID_INPUT', '合作伙伴名称不能为空');
  return { partner: upsertRow_(ss, 'Partner_Master', 'Partner_ID', rec, true) };
}

function saveContact_(ss, p) {
  const rec = { ...p, Contact_ID: p.Contact_ID || genId_('CNT') };
  if (!rec.Contact_Name || !rec.Partner_ID) fail_('INVALID_INPUT', '联系人姓名与所属公司不能为空');
  return { contact: upsertRow_(ss, 'Contact_Master', 'Contact_ID', rec, true) };
}

function saveBomRecipe_(ss, p) {
  const rec = { ...p, Recipe_ID: p.Recipe_ID || genId_('BOM') };
  if (!rec.Parent_Item_ID || !rec.Child_Item_ID) fail_('INVALID_INPUT', '成品与子料不能为空');
  return { recipe: upsertRow_(ss, 'BOM_Recipe', 'Recipe_ID', rec, false) };
}

function saveOrder_(ss, p) {
  const orderRec = { ...(p.order || p), Order_ID: (p.order && p.order.Order_ID) || p.Order_ID || genId_('ORD') };
  if (!orderRec.Order_Category) fail_('INVALID_INPUT', '单据类型不能为空');
  if (!orderRec.Status) orderRec.Status = 'Open';
  const savedOrder = upsertRow_(ss, 'Order_Master', 'Order_ID', orderRec, true);

  const lines = Array.isArray(p.lines) ? p.lines : [];
  const savedLines = lines.map((line, idx) => {
    const lRec = {
      ...line,
      Order_Line_ID: line.Order_Line_ID || genId_('ORL', idx),
      Order_ID: savedOrder.Order_ID,
      Requested_Qty: Number(line.Requested_Qty || 0),
      Fulfilled_Qty: Number(line.Fulfilled_Qty || 0),
      Line_Status: line.Line_Status || 'Open'
    };
    return upsertRow_(ss, 'Order_Line', 'Order_Line_ID', lRec, false);
  });
  return { order: savedOrder, lines: savedLines };
}

function normalizeParcelItems_(p) {
  if (Array.isArray(p.Items) && p.Items.length > 0) {
    return p.Items.map(it => ({
      Item_ID: it.Item_ID,
      Lot_Spec_Tag: it.Lot_Spec_Tag || '标准版',
      Qty: Math.abs(Number(it.Qty || 0)),
      Location_Holder: it.Location_Holder || p.Location_Holder || '主仓库',
      Ref_Order_ID: it.Ref_Order_ID || p.Ref_Order_ID || '',
      Ref_Order_Line_ID: it.Ref_Order_Line_ID || p.Ref_Order_Line_ID || '',
      Unit_Cost: it.Unit_Cost !== undefined ? it.Unit_Cost : (p.Unit_Cost || '')
    })).filter(it => it.Item_ID && it.Qty > 0);
  }
  const singleQty = Math.abs(Number(p.Qty || 0));
  if (!p.Item_ID || singleQty <= 0) return [];
  return [{
    Item_ID: p.Item_ID,
    Lot_Spec_Tag: p.Lot_Spec_Tag || '标准版',
    Qty: singleQty,
    Location_Holder: p.Location_Holder || '主仓库',
    Ref_Order_ID: p.Ref_Order_ID || '',
    Ref_Order_Line_ID: p.Ref_Order_Line_ID || '',
    Unit_Cost: p.Unit_Cost || ''
  }];
}

function recordInbound_(ss, p) {
  const items = normalizeParcelItems_(p);
  if (!items.length) fail_('INVALID_INPUT', '至少需要一项有效的入库物料与数量');
  let shipment = null;
  if (p.Tracking_No || p.Carrier || items.length > 1) {
    shipment = upsertRow_(ss, 'Shipment_Header', 'Shipment_ID', {
      Shipment_ID: genId_('SHP'),
      Direction: 'INBOUND',
      Carrier: p.Carrier || '顺丰',
      Tracking_No: p.Tracking_No || '',
      Ship_Date: p.Txn_Date || todayStr_(),
      Partner_ID: p.Partner_ID || '',
      Contact_ID: p.Contact_ID || '',
      Shipping_Address_Snapshot: p.Shipping_Address_Snapshot || (p.Location_Holder || '主仓库'),
      Logistics_Status: 'Delivered',
      Notes: p.Notes || ''
    }, false);
  }
  const ledgerRows = items.map(it => ({
    Txn_Date: p.Txn_Date || todayStr_(),
    Movement_Type: p.Movement_Type || '101_PO_IN',
    Item_ID: it.Item_ID,
    Lot_Spec_Tag: it.Lot_Spec_Tag,
    Qty_Delta: it.Qty,
    Location_Holder: it.Location_Holder,
    Ref_Order_ID: it.Ref_Order_ID,
    Ref_Order_Line_ID: it.Ref_Order_Line_ID,
    Shipment_ID: shipment ? shipment.Shipment_ID : '',
    Unit_Cost: it.Unit_Cost,
    Source_Channel: p.Source_Channel || '',
    Notes: p.Notes || ''
  }));
  const ledger = appendLedgerRows_(ss, ledgerRows);
  items.forEach(it => {
    if (it.Ref_Order_Line_ID) updateOrderLineFulfilled_(ss, it.Ref_Order_Line_ID, it.Qty);
  });
  return { shipment, ledger };
}

function recordOutbound_(ss, p) {
  const items = normalizeParcelItems_(p);
  if (!items.length) fail_('INVALID_INPUT', '至少需要一项有效的出库物料与数量');
  const shipment = upsertRow_(ss, 'Shipment_Header', 'Shipment_ID', {
    Shipment_ID: genId_('SHP'),
    Direction: 'OUTBOUND',
    Carrier: p.Carrier || '顺丰',
    Tracking_No: p.Tracking_No || '',
    Ship_Date: p.Txn_Date || todayStr_(),
    Partner_ID: p.Partner_ID || '',
    Contact_ID: p.Contact_ID || '',
    Shipping_Address_Snapshot: p.Shipping_Address_Snapshot || '',
    Logistics_Status: p.Tracking_No ? 'In_Transit' : 'Pending',
    Notes: p.Notes || ''
  }, false);

  const rows = [];
  items.forEach(it => {
    if (p.Auto_Zero_In) {
      rows.push({
        Txn_Date: p.Txn_Date || todayStr_(),
        Movement_Type: '102_FREE_IN',
        Item_ID: it.Item_ID,
        Lot_Spec_Tag: it.Lot_Spec_Tag,
        Qty_Delta: it.Qty,
        Location_Holder: it.Location_Holder,
        Shipment_ID: shipment.Shipment_ID,
        Source_Channel: p.Source_Channel || '无源直发自动补录',
        Notes: '[系统自动补录] ' + (p.Notes || '')
      });
    }
    rows.push({
      Txn_Date: p.Txn_Date || todayStr_(),
      Movement_Type: '201_DIRECT_OUT',
      Item_ID: it.Item_ID,
      Lot_Spec_Tag: it.Lot_Spec_Tag,
      Qty_Delta: -it.Qty,
      Location_Holder: it.Location_Holder,
      Ref_Order_ID: it.Ref_Order_ID,
      Ref_Order_Line_ID: it.Ref_Order_Line_ID,
      Shipment_ID: shipment.Shipment_ID,
      Notes: p.Notes || ''
    });
  });

  const ledger = appendLedgerRows_(ss, rows);
  items.forEach(it => {
    if (it.Ref_Order_Line_ID) updateOrderLineFulfilled_(ss, it.Ref_Order_Line_ID, it.Qty);
  });
  return { shipment, ledger };
}

function recordAssembly_(ss, p) {
  const produceQty = Math.abs(Number(p.Produce_Qty || 0));
  if (!p.Parent_Item_ID || produceQty <= 0) fail_('INVALID_INPUT', '成品与组装数量必须有效');
  const components = Array.isArray(p.Components) ? p.Components : [];
  if (!components.length) fail_('INVALID_INPUT', '至少需要一项消耗散料');

  const batchId = p.Assembly_Batch_ID || ('ASSY-' + Utilities.formatDate(new Date(), 'Asia/Shanghai', 'yyyyMMdd-HHmmss'));
  const txnDate = p.Txn_Date || todayStr_();
  const rows = components.map(c => ({
    Txn_Date: txnDate,
    Movement_Type: '301_ASSY_CONSUME',
    Item_ID: c.Item_ID,
    Lot_Spec_Tag: c.Lot_Spec_Tag || '标准版',
    Qty_Delta: -Math.abs(Number(c.Qty || 0)),
    Location_Holder: c.Location_Holder || p.Location_Holder || '主仓库',
    Assembly_Batch_ID: batchId,
    Notes: '组装耗料 -> ' + p.Parent_Item_ID + (p.Notes ? ' | ' + p.Notes : '')
  }));
  rows.push({
    Txn_Date: txnDate,
    Movement_Type: '302_ASSY_PRODUCE',
    Item_ID: p.Parent_Item_ID,
    Lot_Spec_Tag: p.Lot_Spec_Tag || '标准版',
    Qty_Delta: produceQty,
    Location_Holder: p.Location_Holder || '主仓库',
    Assembly_Batch_ID: batchId,
    Notes: '组装完工' + (p.Notes ? ' | ' + p.Notes : '')
  });

  const ledger = appendLedgerRows_(ss, rows);
  return { assemblyBatchId: batchId, ledger };
}

function recordTransferOrAdjust_(ss, p) {
  const qty = Number(p.Qty || 0);
  if (!p.Item_ID || !qty) fail_('INVALID_INPUT', '物料与数量不能为空');
  const txnDate = p.Txn_Date || todayStr_();
  const rows = [];
  if (p.Movement_Type === '202_INTERNAL_MOVE') {
    const absQty = Math.abs(qty);
    rows.push({
      Txn_Date: txnDate,
      Movement_Type: '202_INTERNAL_MOVE',
      Item_ID: p.Item_ID,
      Lot_Spec_Tag: p.Lot_Spec_Tag || '标准版',
      Qty_Delta: -absQty,
      Location_Holder: p.From_Location || '主仓库',
      Notes: '调拨转出至 ' + (p.To_Location || '实验室') + (p.Notes ? ' | ' + p.Notes : '')
    });
    rows.push({
      Txn_Date: txnDate,
      Movement_Type: '202_INTERNAL_MOVE',
      Item_ID: p.Item_ID,
      Lot_Spec_Tag: p.Lot_Spec_Tag || '标准版',
      Qty_Delta: absQty,
      Location_Holder: p.To_Location || '实验室',
      Notes: '调拨接收自 ' + (p.From_Location || '主仓库') + (p.Notes ? ' | ' + p.Notes : '')
    });
  } else {
    rows.push({
      Txn_Date: txnDate,
      Movement_Type: '401_ADJUST',
      Item_ID: p.Item_ID,
      Lot_Spec_Tag: p.Lot_Spec_Tag || '标准版',
      Qty_Delta: qty,
      Location_Holder: p.Location_Holder || '主仓库',
      Notes: p.Notes || '盘点修正'
    });
  }
  return { ledger: appendLedgerRows_(ss, rows) };
}

function updateOrderLineFulfilled_(ss, orderLineId, deltaQty) {
  const sheet = ss.getSheetByName('Order_Line');
  if (!sheet || sheet.getLastRow() < 2) return;
  const headers = TABLES.Order_Line;
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();
  const ordIdx = headers.indexOf('Order_ID');
  const reqIdx = headers.indexOf('Requested_Qty');
  const fulIdx = headers.indexOf('Fulfilled_Qty');
  const stIdx = headers.indexOf('Line_Status');
  let parentOrderId = '';

  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0]) === String(orderLineId)) {
      parentOrderId = String(rows[i][ordIdx] || '');
      const nextFul = Number(rows[i][fulIdx] || 0) + Number(deltaQty || 0);
      const reqQty = Number(rows[i][reqIdx] || 0);
      const nextStatus = nextFul >= reqQty ? 'Done' : (nextFul > 0 ? 'Partial' : 'Open');
      rows[i][fulIdx] = nextFul;
      rows[i][stIdx] = nextStatus;
      sheet.getRange(i + 2, fulIdx + 1).setValue(nextFul);
      sheet.getRange(i + 2, stIdx + 1).setValue(nextStatus);
      break;
    }
  }

  // 自动回写父单据 Order_Master.Status (Open / Partial / Done)
  if (parentOrderId) {
    const siblingLines = rows.filter(r => String(r[ordIdx]) === parentOrderId && String(r[stIdx]) !== 'Cancelled');
    if (siblingLines.length > 0) {
      const allDone = siblingLines.every(r => String(r[stIdx]) === 'Done');
      const anyProgress = siblingLines.some(r => Number(r[fulIdx] || 0) > 0 || String(r[stIdx]) === 'Done');
      const nextOrdStatus = allDone ? 'Done' : (anyProgress ? 'Partial' : 'Open');
      const ordSheet = ss.getSheetByName('Order_Master');
      if (ordSheet && ordSheet.getLastRow() >= 2) {
        const ordHeaders = TABLES.Order_Master;
        const ordStIdx = ordHeaders.indexOf('Status');
        const ordIds = ordSheet.getRange(2, 1, ordSheet.getLastRow() - 1, 1).getValues();
        for (let j = 0; j < ordIds.length; j++) {
          if (String(ordIds[j][0]) === parentOrderId) {
            ordSheet.getRange(j + 2, ordStIdx + 1).setValue(nextOrdStatus);
            break;
          }
        }
      }
    }
  }
}

/* ==================== 工具函数 ==================== */

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function fail_(code, message) {
  const err = new Error(message);
  err.code = code;
  throw err;
}

function nowIso_() {
  return new Date().toISOString();
}

function todayStr_() {
  return Utilities.formatDate(new Date(), 'Asia/Shanghai', 'yyyy-MM-dd');
}

function genId_(prefix, salt) {
  const ts = Utilities.formatDate(new Date(), 'Asia/Shanghai', 'yyMMddHHmmss');
  const rnd = Math.floor(Math.random() * 900 + 100);
  return prefix + '-' + ts + '-' + (salt !== undefined ? salt : rnd);
}

function hash_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
}

function equalDigest_(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] ^ b[i]);
  return diff === 0;
}
