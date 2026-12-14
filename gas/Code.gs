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
    deleteBomRecipe: deleteBomRecipe_,
    saveOrder: saveOrder_,
    saveShipment: saveShipment_,
    recordInbound: recordInbound_,
    recordOutbound: recordOutbound_,
    recordAssembly: recordAssembly_,
    recordTransferOrAdjust: recordTransferOrAdjust_,
    updateLedgerMeta: updateLedgerMeta_,
    reverseLedgerEntry: reverseLedgerEntry_
  };

  const handler = writeActions[req.action];
  if (!handler) fail_('UNKNOWN_ACTION', '未知操作: ' + req.action);

  const reqId = typeof req.requestId === 'string' ? req.requestId.trim().slice(0, 120) : '';
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) fail_('BUSY', '另一笔写入正在处理，请稍后重试');
  try {
    const cache = reqId ? CacheService.getScriptCache() : null;
    const cacheKey = reqId ? ('IDEMP_' + req.action + '_' + reqId) : '';
    if (cache && cacheKey) {
      const hit = cache.get(cacheKey);
      if (hit) {
        try {
          return { ...JSON.parse(hit), deduplicated: true, serverTime: nowIso_() };
        } catch (_) {}
      }
    }

    const ss = SpreadsheetApp.openById(sheetId);
    const result = handler(ss, p);

    if (cache && cacheKey) {
      try {
        const serialized = JSON.stringify(result);
        if (serialized.length < 95000) cache.put(cacheKey, serialized, 21600);
      } catch (_) {}
    }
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
  let nextNum = maxSeqNum_(sheet, 'LED');
  const saved = rows.map(r => {
    let lid = r.Ledger_ID;
    if (!lid) {
      nextNum += 1;
      lid = 'LED-' + pad3_(nextNum);
    }
    const rec = {
      Ledger_ID: lid,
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
  const itemPayload = p.item ? { ...p.item } : { ...p };
  delete itemPayload.bomLines;
  delete itemPayload.syncBom;

  const isArchiving = itemPayload.Is_Archived === true || String(itemPayload.Is_Archived).toUpperCase() === 'TRUE';
  const rec = {
    ...itemPayload,
    Item_ID: itemPayload.Item_ID || nextSeqId_(ss, 'Item_Master', 'ITM')
  };

  if (isArchiving) {
    const ledger = readTable_(ss, 'Inventory_Ledger', TABLES.Inventory_Ledger);
    const netStock = ledger
      .filter(r => String(r.Item_ID) === String(rec.Item_ID))
      .reduce((sum, r) => sum + Number(r.Qty_Delta || 0), 0);
    if (netStock !== 0) {
      fail_('ARCHIVE_BLOCKED', '当前在库数量不为 0（' + netStock + '），无法归档；请先清库或改为「已停用 (Deprecated)」');
    }
    const ordersById = {};
    readTable_(ss, 'Order_Master', TABLES.Order_Master).forEach(o => { ordersById[o.Order_ID] = o; });
    const hasOpenLine = readTable_(ss, 'Order_Line', TABLES.Order_Line).some(l => {
      if (String(l.Item_ID) !== String(rec.Item_ID)) return false;
      if (l.Line_Status === 'Done' || l.Line_Status === 'Cancelled') return false;
      const ord = ordersById[l.Order_ID];
      return ord && ord.Status !== 'Done' && ord.Status !== 'Cancelled';
    });
    if (hasOpenLine) {
      fail_('ARCHIVE_BLOCKED', '该物料存在未完结单据明细引用，请先处理单据或改为「已停用 (Deprecated)」');
    }
    rec.Is_Archived = true;
    const archived = upsertRow_(ss, 'Item_Master', 'Item_ID', rec, false);
    syncParentBom_(ss, archived.Item_ID, []);
    return { item: archived, bomLines: [] };
  }

  const name = String(rec.Item_Name || '').trim();
  if (!name) fail_('INVALID_INPUT', '物料名称不能为空');
  rec.Item_Name = name;
  const existingItems = readTable_(ss, 'Item_Master', TABLES.Item_Master);
  if (String(rec.Status || 'Active') === 'Active') {
    const dup = existingItems.find(it =>
      String(it.Item_ID) !== String(rec.Item_ID) &&
      String(it.Status || 'Active') === 'Active' &&
      String(it.Item_Name || '').trim().toLowerCase() === name.toLowerCase()
    );
    if (dup) {
      fail_('DUPLICATE_NAME', '启用态物料中已存在同名记录: ' + dup.Item_Name + ' (' + dup.Item_ID + ')，请使用微变体标签或区分世代命名');
    }
  }

  const wasNew = !existingItems.some(it => String(it.Item_ID) === String(rec.Item_ID));
  const savedItem = upsertRow_(ss, 'Item_Master', 'Item_ID', rec, Boolean(itemPayload.Item_ID));
  if (wasNew) ensureStockSummaryFormulaRow_(ss);

  let savedBom = null;
  if (p.syncBom || Array.isArray(p.bomLines)) {
    savedBom = syncParentBom_(ss, savedItem.Item_ID, Array.isArray(p.bomLines) ? p.bomLines : []);
  }
  return { item: savedItem, ...(savedBom !== null ? { bomLines: savedBom } : {}) };
}

function syncParentBom_(ss, parentItemId, incomingLines) {
  const seenChildren = {};
  incomingLines.forEach(b => {
    const cid = String(b.Child_Item_ID || '').trim();
    if (!cid) fail_('INVALID_INPUT', 'BOM 子料不能为空');
    if (cid === String(parentItemId)) fail_('INVALID_INPUT', 'BOM 子料不能引用父项物料自身');
    if (seenChildren[cid]) fail_('INVALID_INPUT', '同一父项 BOM 中不能重复添加相同子料 (' + cid + ')');
    seenChildren[cid] = true;
  });

  const sheet = ss.getSheetByName('BOM_Recipe');
  if (!sheet) fail_('MISSING_SHEET', '缺少 BOM_Recipe 工作表');
  const headers = TABLES.BOM_Recipe;
  const lastRow = sheet.getLastRow();
  const existingForParent = [];
  if (lastRow >= 2) {
    const vals = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
    for (let i = 0; i < vals.length; i++) {
      if (String(vals[i][1]) === String(parentItemId)) {
        existingForParent.push({
          rowIndex: i + 2,
          Recipe_ID: String(vals[i][0]),
          Child_Item_ID: String(vals[i][2])
        });
      }
    }
  }

  const keepRecipeIds = {};
  const normalized = incomingLines.map(b => {
    const cid = String(b.Child_Item_ID).trim();
    const matched = (b.Recipe_ID && existingForParent.find(e => e.Recipe_ID === String(b.Recipe_ID))) ||
      existingForParent.find(e => e.Child_Item_ID === cid && !keepRecipeIds[e.Recipe_ID]);
    const rid = matched ? matched.Recipe_ID : '';
    if (rid) keepRecipeIds[rid] = true;
    return {
      Recipe_ID: rid,
      Parent_Item_ID: parentItemId,
      Child_Item_ID: cid,
      Qty_Per_Unit: Math.max(1, Number(b.Qty_Per_Unit || 1)),
      Is_Optional: b.Is_Optional === true || String(b.Is_Optional).toUpperCase() === 'TRUE',
      Notes: String(b.Notes || '').trim()
    };
  });

  const rowsToDelete = existingForParent
    .filter(e => !keepRecipeIds[e.Recipe_ID])
    .map(e => e.rowIndex)
    .sort((a, b) => b - a);
  rowsToDelete.forEach(rIdx => sheet.deleteRow(rIdx));

  return normalized.map(b => {
    const rec = {
      ...b,
      Recipe_ID: b.Recipe_ID || nextSeqId_(ss, 'BOM_Recipe', 'BOM')
    };
    return upsertRow_(ss, 'BOM_Recipe', 'Recipe_ID', rec, false);
  });
}

function ensureStockSummaryFormulaRow_(ss) {
  try {
    const vSheet = ss.getSheetByName('View_Stock_Summary');
    const itemSheet = ss.getSheetByName('Item_Master');
    if (!vSheet || !itemSheet) return;
    const f4 = String(vSheet.getRange('A4').getFormula() || '');
    if (f4.indexOf('=Item_Master!A') !== 0) return;
    const r = itemSheet.getLastRow();
    if (r < 2) return;
    const vr = r + 2;
    if (!vSheet.getRange(vr, 1).getFormula()) {
      vSheet.getRange(vr, 1, 1, 9).setFormulas([[
        '=Item_Master!A' + r,
        '=Item_Master!B' + r,
        '=Item_Master!C' + r,
        '=Item_Master!G' + r,
        '=Item_Master!F' + r,
        '=Item_Master!H' + r,
        '=SUMIFS(Inventory_Ledger!$F:$F, Inventory_Ledger!$D:$D, A' + vr + ')',
        '=SUMIFS(Inventory_Ledger!$F:$F, Inventory_Ledger!$D:$D, A' + vr + ', Inventory_Ledger!$G:$G, "主仓库")',
        '=G' + vr + '-H' + vr
      ]]);
    }
  } catch (_) {}
}

function savePartner_(ss, p) {
  const isArchiving = p.Is_Archived === true || String(p.Is_Archived).toUpperCase() === 'TRUE';
  const rec = { ...p, Partner_ID: p.Partner_ID || nextSeqId_(ss, 'Partner_Master', 'PRT') };
  if (isArchiving) {
    const hasOpenOrd = readTable_(ss, 'Order_Master', TABLES.Order_Master).some(o =>
      String(o.Partner_ID) === String(rec.Partner_ID) && o.Status !== 'Done' && o.Status !== 'Cancelled'
    );
    if (hasOpenOrd) fail_('ARCHIVE_BLOCKED', '该伙伴仍有未完结单据，请先完结或取消单据后再归档');
    rec.Is_Archived = true;
    return { partner: upsertRow_(ss, 'Partner_Master', 'Partner_ID', rec, false) };
  }
  if (!rec.Partner_Name) fail_('INVALID_INPUT', '合作伙伴名称不能为空');
  return { partner: upsertRow_(ss, 'Partner_Master', 'Partner_ID', rec, Boolean(p.Partner_ID)) };
}

function saveContact_(ss, p) {
  const isArchiving = p.Is_Archived === true || String(p.Is_Archived).toUpperCase() === 'TRUE';
  const rec = { ...p, Contact_ID: p.Contact_ID || nextSeqId_(ss, 'Contact_Master', 'CNT') };
  if (isArchiving) {
    rec.Is_Archived = true;
    rec.Is_Default = false;
    return { contact: upsertRow_(ss, 'Contact_Master', 'Contact_ID', rec, false) };
  }
  if (!rec.Contact_Name || !rec.Partner_ID) fail_('INVALID_INPUT', '联系人姓名与所属公司不能为空');
  const isDef = rec.Is_Default === true || String(rec.Is_Default).toUpperCase() === 'TRUE';
  rec.Is_Default = isDef;
  const saved = upsertRow_(ss, 'Contact_Master', 'Contact_ID', rec, Boolean(p.Contact_ID));
  if (isDef) clearOtherDefaultContacts_(ss, saved.Partner_ID, saved.Contact_ID);
  return { contact: saved };
}

function clearOtherDefaultContacts_(ss, partnerId, keepContactId) {
  const sheet = ss.getSheetByName('Contact_Master');
  if (!sheet || sheet.getLastRow() < 2) return;
  const headers = TABLES.Contact_Master;
  const pIdx = headers.indexOf('Partner_ID');
  const dIdx = headers.indexOf('Is_Default');
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0]) !== String(keepContactId) &&
        String(rows[i][pIdx]) === String(partnerId) &&
        (rows[i][dIdx] === true || String(rows[i][dIdx]).toUpperCase() === 'TRUE')) {
      sheet.getRange(i + 2, dIdx + 1).setValue(false);
    }
  }
}

function saveBomRecipe_(ss, p) {
  if (!p.Parent_Item_ID || !p.Child_Item_ID) fail_('INVALID_INPUT', '成品与子料不能为空');
  if (String(p.Parent_Item_ID) === String(p.Child_Item_ID)) fail_('INVALID_INPUT', 'BOM 子料不能引用父项自身');
  const existing = readTable_(ss, 'BOM_Recipe', TABLES.BOM_Recipe);
  const dup = existing.find(b =>
    String(b.Recipe_ID) !== String(p.Recipe_ID || '') &&
    String(b.Parent_Item_ID) === String(p.Parent_Item_ID) &&
    String(b.Child_Item_ID) === String(p.Child_Item_ID)
  );
  if (dup) fail_('DUPLICATE_BOM', '该父项下已存在相同子料配方 (' + dup.Recipe_ID + ')，请直接编辑原定额');
  const rec = {
    ...p,
    Recipe_ID: p.Recipe_ID || nextSeqId_(ss, 'BOM_Recipe', 'BOM'),
    Qty_Per_Unit: Math.max(1, Number(p.Qty_Per_Unit || 1)),
    Is_Optional: p.Is_Optional === true || String(p.Is_Optional).toUpperCase() === 'TRUE'
  };
  return { recipe: upsertRow_(ss, 'BOM_Recipe', 'Recipe_ID', rec, false) };
}

function deleteBomRecipe_(ss, p) {
  if (!p.Recipe_ID) fail_('INVALID_INPUT', '缺少 Recipe_ID');
  const sheet = ss.getSheetByName('BOM_Recipe');
  if (!sheet || sheet.getLastRow() < 2) return { deleted: false };
  const ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (let i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]) === String(p.Recipe_ID)) {
      sheet.deleteRow(i + 2);
      return { deleted: true, Recipe_ID: p.Recipe_ID };
    }
  }
  return { deleted: false };
}

function saveOrder_(ss, p) {
  const rawOrd = p.order || p;
  const existingId = rawOrd.Order_ID || p.Order_ID || '';
  const orderRec = {
    ...rawOrd,
    Order_ID: existingId || nextOrderId_(ss)
  };
  if (orderRec.Is_Archived === true || String(orderRec.Is_Archived).toUpperCase() === 'TRUE') {
    orderRec.Is_Archived = true;
    return { order: upsertRow_(ss, 'Order_Master', 'Order_ID', orderRec, false), lines: [] };
  }
  if (!orderRec.Order_Category) fail_('INVALID_INPUT', '单据类型不能为空');
  if (!orderRec.Status) orderRec.Status = 'Open';
  const savedOrder = upsertRow_(ss, 'Order_Master', 'Order_ID', orderRec, Boolean(existingId));

  const lines = Array.isArray(p.lines) ? p.lines : [];
  const olSheet = ss.getSheetByName('Order_Line');
  let nextOlNum = olSheet ? maxSeqNum_(olSheet, 'OL') : 0;
  const savedLines = lines.map(line => {
    let lid = line.Order_Line_ID;
    if (!lid) {
      nextOlNum += 1;
      lid = 'OL-' + pad3_(nextOlNum);
    }
    const lRec = {
      ...line,
      Order_Line_ID: lid,
      Order_ID: savedOrder.Order_ID,
      Requested_Qty: Number(line.Requested_Qty || 0),
      Fulfilled_Qty: Number(line.Fulfilled_Qty || 0),
      Line_Status: line.Line_Status || 'Open'
    };
    return upsertRow_(ss, 'Order_Line', 'Order_Line_ID', lRec, false);
  });
  return { order: savedOrder, lines: savedLines };
}

function saveShipment_(ss, p) {
  if (!p.Shipment_ID && !p.Tracking_No && !p.Carrier) {
    fail_('INVALID_INPUT', '包裹信息不完整');
  }
  const rec = {
    ...p,
    Shipment_ID: p.Shipment_ID || nextSeqId_(ss, 'Shipment_Header', 'SHP')
  };
  if (rec.Is_Archived === true || String(rec.Is_Archived).toUpperCase() === 'TRUE') {
    rec.Is_Archived = true;
    return { shipment: upsertRow_(ss, 'Shipment_Header', 'Shipment_ID', rec, false) };
  }
  if (rec.Tracking_No && (!rec.Logistics_Status || rec.Logistics_Status === 'Pending')) {
    rec.Logistics_Status = 'In_Transit';
  }
  return { shipment: upsertRow_(ss, 'Shipment_Header', 'Shipment_ID', rec, false) };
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
      Shipment_ID: nextSeqId_(ss, 'Shipment_Header', 'SHP'),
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
    Shipment_ID: nextSeqId_(ss, 'Shipment_Header', 'SHP'),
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
      Ref_Order_ID: p.Ref_Order_ID || '',
      Ref_Order_Line_ID: p.Ref_Order_Line_ID || '',
      Source_Channel: '内部调拨',
      Notes: '调拨转出至 ' + (p.To_Location || '实验室') + (p.Notes ? ' | ' + p.Notes : '')
    });
    rows.push({
      Txn_Date: txnDate,
      Movement_Type: '202_INTERNAL_MOVE',
      Item_ID: p.Item_ID,
      Lot_Spec_Tag: p.Lot_Spec_Tag || '标准版',
      Qty_Delta: absQty,
      Location_Holder: p.To_Location || '实验室',
      Ref_Order_ID: p.Ref_Order_ID || '',
      Ref_Order_Line_ID: p.Ref_Order_Line_ID || '',
      Source_Channel: '内部调拨',
      Notes: '调拨接收自 ' + (p.From_Location || '主仓库') + (p.Notes ? ' | ' + p.Notes : '')
    });
    const ledger = appendLedgerRows_(ss, rows);
    if (p.Ref_Order_Line_ID) updateOrderLineFulfilled_(ss, p.Ref_Order_Line_ID, absQty);
    return { ledger };
  }
  rows.push({
    Txn_Date: txnDate,
    Movement_Type: '401_ADJUST',
    Item_ID: p.Item_ID,
    Lot_Spec_Tag: p.Lot_Spec_Tag || '标准版',
    Qty_Delta: qty,
    Location_Holder: p.Location_Holder || '主仓库',
    Source_Channel: '盘点修正',
    Notes: p.Notes || '盘点修正'
  });
  return { ledger: appendLedgerRows_(ss, rows) };
}

function updateLedgerMeta_(ss, p) {
  if (!p.Ledger_ID) fail_('INVALID_INPUT', '缺少 Ledger_ID');
  const sheet = ss.getSheetByName('Inventory_Ledger');
  if (!sheet || sheet.getLastRow() < 2) fail_('NOT_FOUND', '未找到对应流水记录');
  const headers = TABLES.Inventory_Ledger;
  const tagIdx = headers.indexOf('Lot_Spec_Tag');
  const srcIdx = headers.indexOf('Source_Channel');
  const noteIdx = headers.indexOf('Notes');
  const ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(p.Ledger_ID)) {
      const r = i + 2;
      if (p.Lot_Spec_Tag !== undefined) sheet.getRange(r, tagIdx + 1).setValue(String(p.Lot_Spec_Tag || '标准版').trim() || '标准版');
      if (p.Source_Channel !== undefined) sheet.getRange(r, srcIdx + 1).setValue(String(p.Source_Channel || '').trim());
      if (p.Notes !== undefined) sheet.getRange(r, noteIdx + 1).setValue(String(p.Notes || '').trim());
      return { updated: true, Ledger_ID: p.Ledger_ID };
    }
  }
  fail_('NOT_FOUND', '未找到流水凭证: ' + p.Ledger_ID);
}

function reverseLedgerEntry_(ss, p) {
  if (!p.Ledger_ID) fail_('INVALID_INPUT', '缺少待冲销的 Ledger_ID');
  const sheet = ss.getSheetByName('Inventory_Ledger');
  if (!sheet || sheet.getLastRow() < 2) fail_('NOT_FOUND', '流水表为空');
  const headers = TABLES.Inventory_Ledger;
  const noteIdx = headers.indexOf('Notes');
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();

  const allRows = values.map((arr, idx) => {
    const obj = { _rowIndex: idx + 2, _arrIdx: idx };
    headers.forEach((h, cIdx) => {
      const v = arr[cIdx];
      obj[h] = v instanceof Date ? Utilities.formatDate(v, 'Asia/Shanghai', 'yyyy-MM-dd') : v;
    });
    return obj;
  });

  const target = allRows.find(r => String(r.Ledger_ID) === String(p.Ledger_ID));
  if (!target) fail_('NOT_FOUND', '未找到流水凭证: ' + p.Ledger_ID);
  if (String(target.Notes || '').indexOf('[已冲销]') >= 0 || String(target.Source_Channel || '').indexOf('红字冲销') >= 0) {
    fail_('ALREADY_REVERSED', '该流水已被冲销或本身即为冲销凭证，请勿重复操作');
  }

  let group = [target];
  if (target.Assembly_Batch_ID) {
    group = allRows.filter(r => String(r.Assembly_Batch_ID) === String(target.Assembly_Batch_ID));
  } else if (target.Movement_Type === '202_INTERNAL_MOVE') {
    const candidates = [allRows[target._arrIdx - 1], allRows[target._arrIdx + 1]].filter(Boolean);
    const mate = candidates.find(c =>
      c.Movement_Type === '202_INTERNAL_MOVE' &&
      String(c.Item_ID) === String(target.Item_ID) &&
      String(c.Txn_Date) === String(target.Txn_Date) &&
      Number(c.Qty_Delta) === -Number(target.Qty_Delta) &&
      String(c.Notes || '').indexOf('[已冲销]') < 0
    );
    if (mate) group = [target, mate];
  }

  const reasonText = p.Reason ? (' · 原因: ' + String(p.Reason).trim()) : '';
  const revDate = todayStr_();
  const revRows = group.map(orig => ({
    Txn_Date: revDate,
    Movement_Type: orig.Movement_Type,
    Item_ID: orig.Item_ID,
    Lot_Spec_Tag: orig.Lot_Spec_Tag || '标准版',
    Qty_Delta: -Number(orig.Qty_Delta || 0),
    Location_Holder: orig.Location_Holder || '主仓库',
    Ref_Order_ID: orig.Ref_Order_ID || '',
    Ref_Order_Line_ID: orig.Ref_Order_Line_ID || '',
    Shipment_ID: orig.Shipment_ID || '',
    Assembly_Batch_ID: orig.Assembly_Batch_ID ? (orig.Assembly_Batch_ID + '-REV') : '',
    Source_Channel: '红字冲销',
    Notes: '[冲销 ' + orig.Ledger_ID + ']' + reasonText
  }));

  const savedReversals = appendLedgerRows_(ss, revRows);

  group.forEach(orig => {
    const nextNote = (String(orig.Notes || '').trim() + ' [已冲销]').trim();
    sheet.getRange(orig._rowIndex, noteIdx + 1).setValue(nextNote);
  });

  // 回退关联订单明细已执行数量（202 调拨成对行只回退一次）
  const rolledLines = {};
  group.forEach(orig => {
    const lid = String(orig.Ref_Order_Line_ID || '');
    if (lid && !rolledLines[lid]) {
      rolledLines[lid] = true;
      updateOrderLineFulfilled_(ss, lid, -Math.abs(Number(orig.Qty_Delta || 0)));
    }
  });

  return { reversedCount: savedReversals.length, ledger: savedReversals };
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
      const nextFul = Math.max(0, Number(rows[i][fulIdx] || 0) + Number(deltaQty || 0));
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

function pad3_(n) {
  return String(n).padStart(3, '0');
}

function maxSeqNum_(sheet, prefix) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;
  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  const re = new RegExp('^' + prefix + '-(\\d{1,6})$');
  let max = 0;
  for (let i = 0; i < ids.length; i++) {
    const m = String(ids[i][0] || '').trim().match(re);
    if (m) {
      const n = Number(m[1]);
      if (n > max) max = n;
    }
  }
  return max;
}

function nextSeqId_(ss, sheetName, prefix) {
  const sheet = ss.getSheetByName(sheetName);
  const next = (sheet ? maxSeqNum_(sheet, prefix) : 0) + 1;
  return prefix + '-' + pad3_(next);
}

function nextOrderId_(ss) {
  const sheet = ss.getSheetByName('Order_Master');
  const ym = Utilities.formatDate(new Date(), 'Asia/Shanghai', 'yyyyMM');
  const prefix = 'ORD-' + ym + '-';
  let max = 0;
  if (sheet && sheet.getLastRow() >= 2) {
    const ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      const s = String(ids[i][0] || '').trim();
      if (s.indexOf(prefix) === 0) {
        const tail = Number(s.slice(prefix.length));
        if (tail > 0 && tail < 100000 && tail > max) max = tail;
      }
    }
  }
  return prefix + pad3_(max + 1);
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
