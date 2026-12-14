/**
 * Allocation Workbench — Google Apps Script Backend (V2.0 High-Performance Batch Engine)
 * 轻量化 SAP MM/SD/PP 模型：9 张底层数据表 + 2 张只读自动视图
 *
 * 脚本属性（项目设置 -> 脚本属性）：
 *   - SPREADSHEET_ID: 目标 Google Sheets ID
 *   - API_TOKEN:      随机生成的接口校验密钥
 *
 * 性能加速（强烈推荐）：
 *   在 Apps Script 编辑器左侧「服务 (Services) ＋」中添加「Google Sheets API」（标识符保持 Sheets），
 *   后端将自动启用 Sheets API v4 单次 batchGet / batchUpdate 原子引擎；
 *   若未启用，也将自动平滑回退至 SpreadsheetApp 批量读写模式，零报错兼容。
 */

const SCHEMA_VERSION = '2.0';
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

const DATE_FIELDS = {
  Txn_Date: true,
  Ship_Date: true,
  Planned_Date: true,
  Expected_Payment_Date: true,
  Actual_Payment_Date: true
};

const BOOL_FIELDS = {
  Is_Key_Focus: true,
  Is_Archived: true,
  Is_Default: true,
  Is_Optional: true,
  Enabled: true
};

const NUM_FIELDS = {
  Safety_Stock: true,
  Record_Version: true,
  Qty_Per_Unit: true,
  Payment_Amount: true,
  Requested_Qty: true,
  Fulfilled_Qty: true,
  Qty_Delta: true
};

function hasSheetsApi_() {
  return typeof Sheets !== 'undefined' && Sheets && Sheets.Spreadsheets;
}

function doGet() {
  return json_({
    ok: true,
    service: SERVICE_NAME,
    schemaVersion: SCHEMA_VERSION,
    engine: hasSheetsApi_() ? 'sheets-v4-batch' : 'spreadsheetapp-fallback',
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
          const cached = JSON.parse(hit);
          return {
            ...cached,
            deduplicated: true,
            serverTime: nowIso_()
          };
        } catch (_) {}
      }
    }

    const db = openDb_(sheetId);
    const result = handler(db, p);
    commitDb_(db);

    if (db.needStockSummaryFormula) {
      ensureStockSummaryFormulaRow_(sheetId, db);
    }

    if (cache && cacheKey) {
      try {
        const serialized = JSON.stringify(result);
        if (serialized.length < 95000) cache.put(cacheKey, serialized, 21600);
      } catch (_) {}
    }

    // 单次请求直接附带最新全量快照，前端无需再发第 2 次 getBootstrapData 往返！
    const snapshot = exportDbSnapshot_(db);
    return {
      ...result,
      serverTime: snapshot.serverTime,
      schemaVersion: snapshot.schemaVersion,
      engine: db.useApi ? 'sheets-v4-batch' : 'spreadsheetapp-fallback',
      data: snapshot.data
    };
  } finally {
    lock.releaseLock();
  }
}

/* ==================== 一键初始化表结构 ==================== */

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

/* ==================== 高性能内存数据库 & 批量读写引擎 ==================== */

function getBootstrapData_(sheetId) {
  const db = openDb_(sheetId, true);
  const snap = exportDbSnapshot_(db);
  return {
    schemaVersion: snap.schemaVersion,
    serverTime: snap.serverTime,
    engine: db.useApi ? 'sheets-v4-batch' : 'spreadsheetapp-fallback',
    data: snap.data
  };
}

function colLetter_(n) {
  let s = '';
  let num = n;
  while (num > 0) {
    const mod = (num - 1) % 26;
    s = String.fromCharCode(65 + mod) + s;
    num = Math.floor((num - 1) / 26);
  }
  return s;
}

function normalizeCellRead_(field, val) {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, 'Asia/Shanghai', 'yyyy-MM-dd');
  }
  if (DATE_FIELDS[field] && typeof val === 'number' && val > 25569 && val < 90000) {
    const ms = Math.round((val - 25569) * 86400000);
    return Utilities.formatDate(new Date(ms), 'UTC', 'yyyy-MM-dd');
  }
  if (BOOL_FIELDS[field]) {
    if (typeof val === 'boolean') return val;
    const s = String(val).trim().toUpperCase();
    if (s === 'TRUE') return true;
    if (s === 'FALSE') return false;
  }
  return val;
}

function openDb_(sheetId, readOnly) {
  const useApi = hasSheetsApi_();
  const tableNames = Object.keys(TABLES);
  const db = {
    sheetId,
    useApi,
    ss: null,
    tables: {},
    requests: [],
    fallbackOps: [],
    needStockSummaryFormula: false
  };

  if (useApi) {
    // 1. 读表结构（仅写操作需要 sheetId gid；只读 getBootstrapData 可省掉这次 metadata 请求）
    const gidMap = {};
    if (!readOnly) {
      const meta = Sheets.Spreadsheets.get(sheetId, { fields: 'sheets.properties(sheetId,title)' });
      (meta.sheets || []).forEach(s => {
        if (s.properties) gidMap[s.properties.title] = s.properties.sheetId;
      });
    }

    // 2. 一次 batchGet 并发读回全部 9 张表
    const ranges = tableNames.map(name => name + '!A:' + colLetter_(TABLES[name].length));
    let batchRes;
    try {
      batchRes = Sheets.Spreadsheets.Values.batchGet(sheetId, {
        ranges,
        valueRenderOption: 'UNFORMATTED_VALUE'
      });
    } catch (err) {
      // 如果某张表尚未创建，退回 SpreadsheetApp 逐表安全读取
      db.useApi = false;
      return openDbFallback_(db);
    }

    const valueRanges = (batchRes && batchRes.valueRanges) || [];
    tableNames.forEach((name, idx) => {
      const expectedHeaders = TABLES[name];
      const rawValues = (valueRanges[idx] && valueRanges[idx].values) || [];
      db.tables[name] = buildMemoryTable_(name, gidMap[name], expectedHeaders, rawValues);
    });
    return db;
  }

  return openDbFallback_(db);
}

function openDbFallback_(db) {
  const ss = SpreadsheetApp.openById(db.sheetId);
  db.ss = ss;
  Object.keys(TABLES).forEach(name => {
    const expectedHeaders = TABLES[name];
    const sheet = ss.getSheetByName(name);
    if (!sheet) {
      db.tables[name] = buildMemoryTable_(name, null, expectedHeaders, []);
      return;
    }
    const lastRow = sheet.getLastRow();
    const rawValues = lastRow >= 1 ? sheet.getRange(1, 1, lastRow, expectedHeaders.length).getValues() : [];
    db.tables[name] = buildMemoryTable_(name, sheet.getSheetId(), expectedHeaders, rawValues);
  });
  return db;
}

function buildMemoryTable_(name, gid, expectedHeaders, rawValues) {
  const actualHeaders = rawValues.length > 0
    ? rawValues[0].map(v => String(v || '').trim())
    : expectedHeaders.slice();
  const idField = expectedHeaders[0];
  const rows = [];
  const byId = new Map();

  for (let i = 1; i < rawValues.length; i++) {
    const rowArr = rawValues[i] || [];
    if (rowArr.every(v => v === '' || v === null || v === undefined)) continue;
    const obj = {};
    for (let c = 0; c < expectedHeaders.length; c++) {
      const h = expectedHeaders[c];
      const colIdx = actualHeaders.indexOf(h);
      const val = colIdx >= 0 ? rowArr[colIdx] : rowArr[c];
      obj[h] = normalizeCellRead_(h, val);
    }
    const entry = { rowIndex: i, data: obj }; // rowIndex 为 0-based（0 是表头）
    rows.push(entry);
    const key = String(obj[idField] || '');
    if (key) byId.set(key, entry);
  }

  return {
    name,
    sheetId: gid,
    headers: expectedHeaders,
    idField,
    rows,
    byId,
    nextRowIndex: Math.max(1, rawValues.length)
  };
}

function exportDbSnapshot_(db) {
  const data = {};
  Object.keys(TABLES).forEach(name => {
    const tbl = db.tables[name];
    data[name] = tbl ? tbl.rows
      .filter(r => !(r.data.Is_Archived === true || String(r.data.Is_Archived).toUpperCase() === 'TRUE'))
      .map(r => r.data) : [];
  });
  return {
    schemaVersion: SCHEMA_VERSION,
    serverTime: nowIso_(),
    data
  };
}

function toApiCell_(field, value) {
  if (value === '' || value === undefined || value === null) return { userEnteredValue: { stringValue: '' } };
  if (typeof value === 'boolean') return { userEnteredValue: { boolValue: value } };
  if (typeof value === 'number' && !isNaN(value)) return { userEnteredValue: { numberValue: value } };
  if (NUM_FIELDS[field] && value !== '' && !isNaN(Number(value))) {
    return { userEnteredValue: { numberValue: Number(value) } };
  }
  return { userEnteredValue: { stringValue: String(value) } };
}

function upsertDbRow_(db, tableName, record, checkVersion) {
  const tbl = db.tables[tableName];
  if (!tbl || (db.useApi && tbl.sheetId === undefined)) {
    fail_('MISSING_SHEET', '缺少工作表: ' + tableName + '，请先执行初始化建表');
  }
  const headers = tbl.headers;
  const idField = tbl.idField;
  const key = String(record[idField] || '');
  const existingEntry = key ? tbl.byId.get(key) : null;
  const existing = existingEntry ? existingEntry.data : null;

  if (existing && checkVersion && headers.includes('Record_Version')) {
    const expected = Number(record.Record_Version || 0);
    const actual = Number(existing.Record_Version || 1);
    if (expected && expected !== actual) {
      fail_('VERSION_CONFLICT', '数据已被其他人更新，请刷新后重试');
    }
  }

  const now = nowIso_();
  const merged = existing ? { ...existing, ...record } : { ...record };
  if (headers.includes('Created_At') && !merged.Created_At) merged.Created_At = now;
  if (headers.includes('Created_By') && !merged.Created_By) merged.Created_By = ACTOR;
  if (headers.includes('Updated_At')) merged.Updated_At = now;
  if (headers.includes('Updated_By')) merged.Updated_By = ACTOR;
  if (headers.includes('Record_Version')) merged.Record_Version = existing ? Number(existing.Record_Version || 1) + 1 : 1;
  if (headers.includes('Is_Archived') && merged.Is_Archived === undefined) merged.Is_Archived = false;

  if (existingEntry) {
    existingEntry.data = merged;
    if (db.useApi) {
      const values = headers.map(h => toApiCell_(h, merged[h]));
      db.requests.push({
        updateCells: {
          start: { sheetId: tbl.sheetId, rowIndex: existingEntry.rowIndex, columnIndex: 0 },
          rows: [{ values }],
          fields: 'userEnteredValue'
        }
      });
    } else {
      db.fallbackOps.push({
        type: 'updateRow',
        tableName,
        rowNum: existingEntry.rowIndex + 1,
        values: headers.map(h => merged[h] === undefined || merged[h] === null ? '' : merged[h])
      });
    }
  } else {
    const newEntry = { rowIndex: tbl.nextRowIndex, data: merged };
    tbl.nextRowIndex += 1;
    tbl.rows.push(newEntry);
    if (key) tbl.byId.set(key, newEntry);
    if (db.useApi) {
      const values = headers.map(h => toApiCell_(h, merged[h]));
      db.requests.push({
        appendCells: {
          sheetId: tbl.sheetId,
          rows: [{ values }],
          fields: 'userEnteredValue'
        }
      });
    } else {
      db.fallbackOps.push({
        type: 'appendRows',
        tableName,
        matrix: [headers.map(h => merged[h] === undefined || merged[h] === null ? '' : merged[h])]
      });
    }
  }
  return merged;
}

function patchDbCells_(db, tableName, entry, patchFields) {
  const tbl = db.tables[tableName];
  if (!tbl || !entry) return;
  const headers = tbl.headers;
  Object.keys(patchFields).forEach(field => {
    entry.data[field] = patchFields[field];
    const colIndex = headers.indexOf(field);
    if (colIndex < 0) return;
    if (db.useApi) {
      db.requests.push({
        updateCells: {
          start: { sheetId: tbl.sheetId, rowIndex: entry.rowIndex, columnIndex: colIndex },
          rows: [{ values: [toApiCell_(field, patchFields[field])] }],
          fields: 'userEnteredValue'
        }
      });
    } else {
      db.fallbackOps.push({
        type: 'updateCell',
        tableName,
        rowNum: entry.rowIndex + 1,
        colNum: colIndex + 1,
        value: patchFields[field] === undefined || patchFields[field] === null ? '' : patchFields[field]
      });
    }
  });
}

function deleteDbRows_(db, tableName, entriesToDelete) {
  if (!entriesToDelete || !entriesToDelete.length) return;
  const tbl = db.tables[tableName];
  // 必须按行号降序删除，避免后续行号偏移
  const sorted = entriesToDelete.slice().sort((a, b) => b.rowIndex - a.rowIndex);
  const delSet = new Set(sorted);
  tbl.rows = tbl.rows.filter(r => !delSet.has(r));
  sorted.forEach(entry => {
    const key = String(entry.data[tbl.idField] || '');
    if (key) tbl.byId.delete(key);
    if (db.useApi) {
      db.requests.push({
        deleteDimension: {
          range: {
            sheetId: tbl.sheetId,
            dimension: 'ROWS',
            startIndex: entry.rowIndex,
            endIndex: entry.rowIndex + 1
          }
        }
      });
    } else {
      db.fallbackOps.push({
        type: 'deleteRow',
        tableName,
        rowNum: entry.rowIndex + 1
      });
    }
  });
}

function appendDbLedgerRows_(db, rows) {
  const tbl = db.tables.Inventory_Ledger;
  if (!tbl || (db.useApi && tbl.sheetId === undefined)) {
    fail_('MISSING_SHEET', '缺少 Inventory_Ledger 工作表');
  }
  const headers = tbl.headers;
  const now = nowIso_();
  let nextNum = maxSeqNumDb_(db, 'Inventory_Ledger', 'LED');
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
    const entry = { rowIndex: tbl.nextRowIndex, data: rec };
    tbl.nextRowIndex += 1;
    tbl.rows.push(entry);
    tbl.byId.set(lid, entry);
    return rec;
  });

  if (db.useApi) {
    db.requests.push({
      appendCells: {
        sheetId: tbl.sheetId,
        rows: saved.map(rec => ({ values: headers.map(h => toApiCell_(h, rec[h])) })),
        fields: 'userEnteredValue'
      }
    });
  } else {
    db.fallbackOps.push({
      type: 'appendRows',
      tableName: 'Inventory_Ledger',
      matrix: saved.map(rec => headers.map(h => rec[h] === undefined || rec[h] === null ? '' : rec[h]))
    });
  }
  return saved;
}

function commitDb_(db) {
  if (db.useApi) {
    if (db.requests.length > 0) {
      Sheets.Spreadsheets.batchUpdate({ requests: db.requests }, db.sheetId);
      db.requests = [];
    }
    return;
  }

  // Fallback 模式：合并同表连续 appendRows，减少 SpreadsheetApp RPC 次数
  const ss = db.ss || SpreadsheetApp.openById(db.sheetId);
  const ops = db.fallbackOps;
  let i = 0;
  while (i < ops.length) {
    const op = ops[i];
    const sheet = ss.getSheetByName(op.tableName);
    if (!sheet) fail_('MISSING_SHEET', '缺少工作表: ' + op.tableName);

    if (op.type === 'appendRows') {
      const mergedMatrix = op.matrix.slice();
      let j = i + 1;
      while (j < ops.length && ops[j].type === 'appendRows' && ops[j].tableName === op.tableName) {
        ops[j].matrix.forEach(r => mergedMatrix.push(r));
        j++;
      }
      const startRow = sheet.getLastRow() + 1;
      sheet.getRange(startRow, 1, mergedMatrix.length, mergedMatrix[0].length).setValues(mergedMatrix);
      i = j;
      continue;
    }
    if (op.type === 'updateRow') {
      sheet.getRange(op.rowNum, 1, 1, op.values.length).setValues([op.values]);
    } else if (op.type === 'updateCell') {
      sheet.getRange(op.rowNum, op.colNum).setValue(op.value);
    } else if (op.type === 'deleteRow') {
      sheet.deleteRow(op.rowNum);
    }
    i++;
  }
  db.fallbackOps = [];
}

/* ==================== 业务写入接口（全内存校验 + 单次原子落盘） ==================== */

function saveItem_(db, p) {
  const itemPayload = p.item ? { ...p.item } : { ...p };
  delete itemPayload.bomLines;
  delete itemPayload.syncBom;

  const isArchiving = itemPayload.Is_Archived === true || String(itemPayload.Is_Archived).toUpperCase() === 'TRUE';
  const rec = {
    ...itemPayload,
    Item_ID: itemPayload.Item_ID || nextSeqIdDb_(db, 'Item_Master', 'ITM')
  };

  if (isArchiving) {
    const netStock = db.tables.Inventory_Ledger.rows
      .filter(r => String(r.data.Item_ID) === String(rec.Item_ID))
      .reduce((sum, r) => sum + Number(r.data.Qty_Delta || 0), 0);
    if (netStock !== 0) {
      fail_('ARCHIVE_BLOCKED', '当前在库数量不为 0（' + netStock + '），无法归档；请先清库或改为「已停用 (Deprecated)」');
    }
    const hasOpenLine = db.tables.Order_Line.rows.some(l => {
      if (String(l.data.Item_ID) !== String(rec.Item_ID)) return false;
      if (l.data.Line_Status === 'Done' || l.data.Line_Status === 'Cancelled') return false;
      const ordEntry = db.tables.Order_Master.byId.get(String(l.data.Order_ID));
      return ordEntry && ordEntry.data.Status !== 'Done' && ordEntry.data.Status !== 'Cancelled';
    });
    if (hasOpenLine) {
      fail_('ARCHIVE_BLOCKED', '该物料存在未完结单据明细引用，请先处理单据或改为「已停用 (Deprecated)」');
    }
    rec.Is_Archived = true;
    const archived = upsertDbRow_(db, 'Item_Master', rec, false);
    syncParentBomDb_(db, archived.Item_ID, []);
    return { item: archived, bomLines: [] };
  }

  const name = String(rec.Item_Name || '').trim();
  if (!name) fail_('INVALID_INPUT', '物料名称不能为空');
  rec.Item_Name = name;

  const activeItems = db.tables.Item_Master.rows
    .filter(r => !(r.data.Is_Archived === true || String(r.data.Is_Archived).toUpperCase() === 'TRUE'));
  if (String(rec.Status || 'Active') === 'Active') {
    const dup = activeItems.find(it =>
      String(it.data.Item_ID) !== String(rec.Item_ID) &&
      String(it.data.Status || 'Active') === 'Active' &&
      String(it.data.Item_Name || '').trim().toLowerCase() === name.toLowerCase()
    );
    if (dup) {
      fail_('DUPLICATE_NAME', '启用态物料中已存在同名记录: ' + dup.data.Item_Name + ' (' + dup.data.Item_ID + ')，请使用微变体标签或区分世代命名');
    }
  }

  const wasNew = !db.tables.Item_Master.byId.has(String(rec.Item_ID));
  const savedItem = upsertDbRow_(db, 'Item_Master', rec, Boolean(itemPayload.Item_ID));
  if (wasNew) db.needStockSummaryFormula = true;

  let savedBom = null;
  if (p.syncBom || Array.isArray(p.bomLines)) {
    savedBom = syncParentBomDb_(db, savedItem.Item_ID, Array.isArray(p.bomLines) ? p.bomLines : []);
  }
  return { item: savedItem, ...(savedBom !== null ? { bomLines: savedBom } : {}) };
}

function syncParentBomDb_(db, parentItemId, incomingLines) {
  const seenChildren = {};
  incomingLines.forEach(b => {
    const cid = String(b.Child_Item_ID || '').trim();
    if (!cid) fail_('INVALID_INPUT', 'BOM 子料不能为空');
    if (cid === String(parentItemId)) fail_('INVALID_INPUT', 'BOM 子料不能引用父项物料自身');
    if (seenChildren[cid]) fail_('INVALID_INPUT', '同一父项 BOM 中不能重复添加相同子料 (' + cid + ')');
    seenChildren[cid] = true;
  });

  const existingForParent = db.tables.BOM_Recipe.rows.filter(
    r => String(r.data.Parent_Item_ID) === String(parentItemId)
  );

  const keepRecipeIds = {};
  const normalized = incomingLines.map(b => {
    const cid = String(b.Child_Item_ID).trim();
    const matched = (b.Recipe_ID && existingForParent.find(e => String(e.data.Recipe_ID) === String(b.Recipe_ID))) ||
      existingForParent.find(e => String(e.data.Child_Item_ID) === cid && !keepRecipeIds[e.data.Recipe_ID]);
    const rid = matched ? String(matched.data.Recipe_ID) : '';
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

  const toDelete = existingForParent.filter(e => !keepRecipeIds[e.data.Recipe_ID]);
  deleteDbRows_(db, 'BOM_Recipe', toDelete);

  let nextBomNum = maxSeqNumDb_(db, 'BOM_Recipe', 'BOM');
  return normalized.map(b => {
    let rid = b.Recipe_ID;
    if (!rid) {
      nextBomNum += 1;
      rid = 'BOM-' + pad3_(nextBomNum);
    }
    return upsertDbRow_(db, 'BOM_Recipe', { ...b, Recipe_ID: rid }, false);
  });
}

function ensureStockSummaryFormulaRow_(sheetId, db) {
  try {
    const ss = db.ss || SpreadsheetApp.openById(sheetId);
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

function savePartner_(db, p) {
  const isArchiving = p.Is_Archived === true || String(p.Is_Archived).toUpperCase() === 'TRUE';
  const rec = { ...p, Partner_ID: p.Partner_ID || nextSeqIdDb_(db, 'Partner_Master', 'PRT') };
  if (isArchiving) {
    const hasOpenOrd = db.tables.Order_Master.rows.some(o =>
      !(o.data.Is_Archived === true || String(o.data.Is_Archived).toUpperCase() === 'TRUE') &&
      String(o.data.Partner_ID) === String(rec.Partner_ID) &&
      o.data.Status !== 'Done' && o.data.Status !== 'Cancelled'
    );
    if (hasOpenOrd) fail_('ARCHIVE_BLOCKED', '该伙伴仍有未完结单据，请先完结或取消单据后再归档');
    rec.Is_Archived = true;
    return { partner: upsertDbRow_(db, 'Partner_Master', rec, false) };
  }
  if (!rec.Partner_Name) fail_('INVALID_INPUT', '合作伙伴名称不能为空');
  return { partner: upsertDbRow_(db, 'Partner_Master', rec, Boolean(p.Partner_ID)) };
}

function saveContact_(db, p) {
  const isArchiving = p.Is_Archived === true || String(p.Is_Archived).toUpperCase() === 'TRUE';
  const rec = { ...p, Contact_ID: p.Contact_ID || nextSeqIdDb_(db, 'Contact_Master', 'CNT') };
  if (isArchiving) {
    rec.Is_Archived = true;
    rec.Is_Default = false;
    return { contact: upsertDbRow_(db, 'Contact_Master', rec, false) };
  }
  if (!rec.Contact_Name || !rec.Partner_ID) fail_('INVALID_INPUT', '联系人姓名与所属公司不能为空');
  const isDef = rec.Is_Default === true || String(rec.Is_Default).toUpperCase() === 'TRUE';
  rec.Is_Default = isDef;
  const saved = upsertDbRow_(db, 'Contact_Master', rec, Boolean(p.Contact_ID));
  if (isDef) {
    db.tables.Contact_Master.rows.forEach(entry => {
      if (String(entry.data.Contact_ID) !== String(saved.Contact_ID) &&
          String(entry.data.Partner_ID) === String(saved.Partner_ID) &&
          (entry.data.Is_Default === true || String(entry.data.Is_Default).toUpperCase() === 'TRUE')) {
        patchDbCells_(db, 'Contact_Master', entry, { Is_Default: false });
      }
    });
  }
  return { contact: saved };
}

function saveBomRecipe_(db, p) {
  if (!p.Parent_Item_ID || !p.Child_Item_ID) fail_('INVALID_INPUT', '成品与子料不能为空');
  if (String(p.Parent_Item_ID) === String(p.Child_Item_ID)) fail_('INVALID_INPUT', 'BOM 子料不能引用父项自身');
  const dup = db.tables.BOM_Recipe.rows.find(b =>
    String(b.data.Recipe_ID) !== String(p.Recipe_ID || '') &&
    String(b.data.Parent_Item_ID) === String(p.Parent_Item_ID) &&
    String(b.data.Child_Item_ID) === String(p.Child_Item_ID)
  );
  if (dup) fail_('DUPLICATE_BOM', '该父项下已存在相同子料配方 (' + dup.data.Recipe_ID + ')，请直接编辑原定额');
  const rec = {
    ...p,
    Recipe_ID: p.Recipe_ID || nextSeqIdDb_(db, 'BOM_Recipe', 'BOM'),
    Qty_Per_Unit: Math.max(1, Number(p.Qty_Per_Unit || 1)),
    Is_Optional: p.Is_Optional === true || String(p.Is_Optional).toUpperCase() === 'TRUE'
  };
  return { recipe: upsertDbRow_(db, 'BOM_Recipe', rec, false) };
}

function deleteBomRecipe_(db, p) {
  if (!p.Recipe_ID) fail_('INVALID_INPUT', '缺少 Recipe_ID');
  const entry = db.tables.BOM_Recipe.byId.get(String(p.Recipe_ID));
  if (!entry) return { deleted: false };
  deleteDbRows_(db, 'BOM_Recipe', [entry]);
  return { deleted: true, Recipe_ID: p.Recipe_ID };
}

/**
 * 复合建单事务：支持在同一锁和同一次 batchUpdate 中完成
 * inlinePartner + inlineContact + Order_Master + 多行 Order_Line + convertFromOrderId 源单自动关闭
 */
function saveOrder_(db, p) {
  const rawOrd = { ...(p.order || p) };
  let createdPartner = null;
  let createdContact = null;

  if (p.inlinePartner && p.inlinePartner.Partner_Name) {
    const pRes = savePartner_(db, p.inlinePartner);
    createdPartner = pRes.partner;
    rawOrd.Partner_ID = createdPartner.Partner_ID;
  }

  if (p.inlineContact && p.inlineContact.Contact_Name) {
    const cPayload = {
      ...p.inlineContact,
      Partner_ID: p.inlineContact.Partner_ID || rawOrd.Partner_ID
    };
    const cRes = saveContact_(db, cPayload);
    createdContact = cRes.contact;
    rawOrd.Contact_ID = createdContact.Contact_ID;
  }

  const existingId = rawOrd.Order_ID || p.Order_ID || '';
  const orderRec = {
    ...rawOrd,
    Order_ID: existingId || nextOrderIdDb_(db)
  };
  if (orderRec.Is_Archived === true || String(orderRec.Is_Archived).toUpperCase() === 'TRUE') {
    orderRec.Is_Archived = true;
    return { order: upsertDbRow_(db, 'Order_Master', orderRec, false), lines: [] };
  }
  if (!orderRec.Order_Category) fail_('INVALID_INPUT', '单据类型不能为空');
  if (!orderRec.Status) orderRec.Status = 'Open';
  const savedOrder = upsertDbRow_(db, 'Order_Master', orderRec, Boolean(existingId));

  const lines = Array.isArray(p.lines) ? p.lines : [];
  let nextOlNum = maxSeqNumDb_(db, 'Order_Line', 'OL');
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
    return upsertDbRow_(db, 'Order_Line', lRec, false);
  });

  if (p.convertFromOrderId) {
    const srcEntry = db.tables.Order_Master.byId.get(String(p.convertFromOrderId));
    if (srcEntry && srcEntry.data.Status !== 'Cancelled') {
      const prevBg = String(srcEntry.data.Purpose_Background || '').trim();
      const tag = '[已转化为正式订单 ' + savedOrder.Order_ID + ']';
      const nextBg = prevBg.indexOf(tag) >= 0 ? prevBg : (prevBg ? (prevBg + ' ' + tag) : tag);
      upsertDbRow_(db, 'Order_Master', {
        ...srcEntry.data,
        Status: 'Cancelled',
        Purpose_Background: nextBg
      }, false);
    }
  }

  return {
    order: savedOrder,
    lines: savedLines,
    ...(createdPartner ? { partner: createdPartner } : {}),
    ...(createdContact ? { contact: createdContact } : {})
  };
}

function saveShipment_(db, p) {
  if (!p.Shipment_ID && !p.Tracking_No && !p.Carrier) {
    fail_('INVALID_INPUT', '包裹信息不完整');
  }
  const rec = {
    ...p,
    Shipment_ID: p.Shipment_ID || nextSeqIdDb_(db, 'Shipment_Header', 'SHP')
  };
  if (rec.Is_Archived === true || String(rec.Is_Archived).toUpperCase() === 'TRUE') {
    rec.Is_Archived = true;
    return { shipment: upsertDbRow_(db, 'Shipment_Header', rec, false) };
  }
  if (rec.Tracking_No && (!rec.Logistics_Status || rec.Logistics_Status === 'Pending')) {
    rec.Logistics_Status = 'In_Transit';
  }
  return { shipment: upsertDbRow_(db, 'Shipment_Header', rec, false) };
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

function recordInbound_(db, p) {
  const items = normalizeParcelItems_(p);
  if (!items.length) fail_('INVALID_INPUT', '至少需要一项有效的入库物料与数量');
  let shipment = null;
  if (p.Tracking_No || p.Carrier || items.length > 1) {
    shipment = upsertDbRow_(db, 'Shipment_Header', {
      Shipment_ID: nextSeqIdDb_(db, 'Shipment_Header', 'SHP'),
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
  const ledger = appendDbLedgerRows_(db, ledgerRows);
  items.forEach(it => {
    if (it.Ref_Order_Line_ID) updateOrderLineFulfilledDb_(db, it.Ref_Order_Line_ID, it.Qty);
  });
  return { shipment, ledger };
}

function recordOutbound_(db, p) {
  const items = normalizeParcelItems_(p);
  if (!items.length) fail_('INVALID_INPUT', '至少需要一项有效的出库物料与数量');
  const shipment = upsertDbRow_(db, 'Shipment_Header', {
    Shipment_ID: nextSeqIdDb_(db, 'Shipment_Header', 'SHP'),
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

  const ledger = appendDbLedgerRows_(db, rows);
  items.forEach(it => {
    if (it.Ref_Order_Line_ID) updateOrderLineFulfilledDb_(db, it.Ref_Order_Line_ID, it.Qty);
  });
  return { shipment, ledger };
}

function recordAssembly_(db, p) {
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

  const ledger = appendDbLedgerRows_(db, rows);
  return { assemblyBatchId: batchId, ledger };
}

function recordTransferOrAdjust_(db, p) {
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
    const ledger = appendDbLedgerRows_(db, rows);
    if (p.Ref_Order_Line_ID) updateOrderLineFulfilledDb_(db, p.Ref_Order_Line_ID, absQty);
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
  return { ledger: appendDbLedgerRows_(db, rows) };
}

function updateLedgerMeta_(db, p) {
  if (!p.Ledger_ID) fail_('INVALID_INPUT', '缺少 Ledger_ID');
  const entry = db.tables.Inventory_Ledger.byId.get(String(p.Ledger_ID));
  if (!entry) fail_('NOT_FOUND', '未找到流水凭证: ' + p.Ledger_ID);
  const patch = {};
  if (p.Lot_Spec_Tag !== undefined) patch.Lot_Spec_Tag = String(p.Lot_Spec_Tag || '标准版').trim() || '标准版';
  if (p.Source_Channel !== undefined) patch.Source_Channel = String(p.Source_Channel || '').trim();
  if (p.Notes !== undefined) patch.Notes = String(p.Notes || '').trim();
  patchDbCells_(db, 'Inventory_Ledger', entry, patch);
  return { updated: true, Ledger_ID: p.Ledger_ID };
}

function reverseLedgerEntry_(db, p) {
  if (!p.Ledger_ID) fail_('INVALID_INPUT', '缺少待冲销的 Ledger_ID');
  const allEntries = db.tables.Inventory_Ledger.rows;
  const tIdx = allEntries.findIndex(e => String(e.data.Ledger_ID) === String(p.Ledger_ID));
  if (tIdx < 0) fail_('NOT_FOUND', '未找到流水凭证: ' + p.Ledger_ID);
  const targetEntry = allEntries[tIdx];
  const target = targetEntry.data;
  if (String(target.Notes || '').indexOf('[已冲销]') >= 0 || String(target.Source_Channel || '').indexOf('红字冲销') >= 0) {
    fail_('ALREADY_REVERSED', '该流水已被冲销或本身即为冲销凭证，请勿重复操作');
  }

  let group = [targetEntry];
  if (target.Assembly_Batch_ID) {
    group = allEntries.filter(e => String(e.data.Assembly_Batch_ID) === String(target.Assembly_Batch_ID));
  } else if (target.Movement_Type === '202_INTERNAL_MOVE') {
    const candidates = [allEntries[tIdx - 1], allEntries[tIdx + 1]].filter(Boolean);
    const mate = candidates.find(c =>
      c.data.Movement_Type === '202_INTERNAL_MOVE' &&
      String(c.data.Item_ID) === String(target.Item_ID) &&
      String(c.data.Txn_Date) === String(target.Txn_Date) &&
      Number(c.data.Qty_Delta) === -Number(target.Qty_Delta) &&
      String(c.data.Notes || '').indexOf('[已冲销]') < 0
    );
    if (mate) group = [targetEntry, mate];
  }

  const reasonText = p.Reason ? (' · 原因: ' + String(p.Reason).trim()) : '';
  const revDate = todayStr_();
  const revRows = group.map(entry => {
    const orig = entry.data;
    return {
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
    };
  });

  const savedReversals = appendDbLedgerRows_(db, revRows);

  group.forEach(entry => {
    const nextNote = (String(entry.data.Notes || '').trim() + ' [已冲销]').trim();
    patchDbCells_(db, 'Inventory_Ledger', entry, { Notes: nextNote });
  });

  const rolledLines = {};
  group.forEach(entry => {
    const orig = entry.data;
    const lid = String(orig.Ref_Order_Line_ID || '');
    if (lid && !rolledLines[lid]) {
      rolledLines[lid] = true;
      updateOrderLineFulfilledDb_(db, lid, -Math.abs(Number(orig.Qty_Delta || 0)));
    }
  });

  return { reversedCount: savedReversals.length, ledger: savedReversals };
}

function updateOrderLineFulfilledDb_(db, orderLineId, deltaQty) {
  const lineEntry = db.tables.Order_Line.byId.get(String(orderLineId));
  if (!lineEntry) return;
  const line = lineEntry.data;
  const nextFul = Math.max(0, Number(line.Fulfilled_Qty || 0) + Number(deltaQty || 0));
  const reqQty = Number(line.Requested_Qty || 0);
  const nextStatus = nextFul >= reqQty ? 'Done' : (nextFul > 0 ? 'Partial' : 'Open');
  patchDbCells_(db, 'Order_Line', lineEntry, {
    Fulfilled_Qty: nextFul,
    Line_Status: nextStatus
  });

  const parentOrderId = String(line.Order_ID || '');
  if (!parentOrderId) return;
  const siblings = db.tables.Order_Line.rows.filter(
    r => String(r.data.Order_ID) === parentOrderId && String(r.data.Line_Status) !== 'Cancelled'
  );
  if (!siblings.length) return;
  const allDone = siblings.every(r => String(r.data.Line_Status) === 'Done');
  const anyProgress = siblings.some(r => Number(r.data.Fulfilled_Qty || 0) > 0 || String(r.data.Line_Status) === 'Done');
  const nextOrdStatus = allDone ? 'Done' : (anyProgress ? 'Partial' : 'Open');
  const ordEntry = db.tables.Order_Master.byId.get(parentOrderId);
  if (ordEntry && ordEntry.data.Status !== 'Cancelled' && ordEntry.data.Status !== nextOrdStatus) {
    patchDbCells_(db, 'Order_Master', ordEntry, { Status: nextOrdStatus });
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

function maxSeqNumDb_(db, tableName, prefix) {
  const tbl = db.tables[tableName];
  if (!tbl) return 0;
  const re = new RegExp('^' + prefix + '-(\\d{1,6})$');
  let max = 0;
  for (let i = 0; i < tbl.rows.length; i++) {
    const m = String(tbl.rows[i].data[tbl.idField] || '').trim().match(re);
    if (m) {
      const n = Number(m[1]);
      if (n > max) max = n;
    }
  }
  return max;
}

function nextSeqIdDb_(db, tableName, prefix) {
  return prefix + '-' + pad3_(maxSeqNumDb_(db, tableName, prefix) + 1);
}

function nextOrderIdDb_(db) {
  const tbl = db.tables.Order_Master;
  const ym = Utilities.formatDate(new Date(), 'Asia/Shanghai', 'yyyyMM');
  const prefix = 'ORD-' + ym + '-';
  let max = 0;
  if (tbl) {
    for (let i = 0; i < tbl.rows.length; i++) {
      const s = String(tbl.rows[i].data.Order_ID || '').trim();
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
