/**
 * Allocation Workbench — Google Apps Script Backend (GAS 5.3 High-Performance Batch Engine)
 * 轻量化 SAP MM/SD/PP 模型：库存、订单与借用管理
 *
 * 脚本属性（项目设置 -> 脚本属性）：
 *   - SPREADSHEET_ID: 目标 Google Sheets ID
 *   - API_TOKEN:      随机生成的接口校验密钥
 *
 * 性能加速（强烈推荐）：
 *   在 Apps Script 编辑器左侧「服务 (Services) ＋」中添加「Google Sheets API」（标识符保持 Sheets），
 *   后端将自动启用 Sheets API v4 单次 batchGet / batchUpdate 原子引擎；
 *   委外业务要求启用 Sheets API。普通业务可回退至 SpreadsheetApp。
 */

const SCHEMA_VERSION = '5.4';
const SERVICE_NAME = 'Allocation Workbench';
const ACTOR = 'WebWorkbench';

const LOT_TABLES={
  Item_Lot_Policy:'Item_ID Designer_ID Delegate_ID Enabled',
  Item_Variant:'Variant_ID Item_ID Name Parameter Is_Default Enabled',
  Item_Approved_Source:'Source_ID Item_ID Partner_ID Manufacturer Vendor_Part Approval Enabled',
  Lot_Master:'Lot_ID Item_ID Origin Source_ID Vendor_Lot',
  Lot_Ledger_Link:'Link_ID Item_ID Lot_ID Ledger_ID Variant_ID Qty Quality Receipt_Date Original_Tag Enabled Void_Reason'
};
for(const name of Object.keys(LOT_TABLES))
  LOT_TABLES[name]=(LOT_TABLES[name]+' Operator_ID Created_At Updated_At Record_Version').split(' ');
LOT_TABLES.Item_Lot_Policy.push('Variant_Enabled','Source_Enabled','Lot_Enabled','Note_Enabled');
LOT_TABLES.Lot_Master.push('Vendor_Date','Vendor_Date_Type');
LOT_TABLES.Lot_Ledger_Link.push('Source_ID');
const LOT_HEADERS_5_3 = {
  Item_Lot_Policy:'Item_ID Designer_ID Delegate_ID Enabled Operator_ID Created_At Updated_At Record_Version'.split(' '),
  Lot_Master:'Lot_ID Item_ID Origin Source_ID Vendor_Lot Operator_ID Created_At Updated_At Record_Version'.split(' '),
  Lot_Ledger_Link:'Link_ID Item_ID Lot_ID Ledger_ID Variant_ID Qty Quality Receipt_Date Original_Tag Enabled Void_Reason Operator_ID Created_At Updated_At Record_Version'.split(' ')
};

const TABLES = {
  ...LOT_TABLES,
  Customer_PO: [
    'PO_ID', 'Company_ID', 'PO_Type', 'PO_No', 'Project_ID', 'Reference_PO_ID',
    'Resolved_PO_ID', 'Status', 'Purpose_Background', 'Attachment_URL',
    'Created_At', 'Created_By', 'Updated_At', 'Updated_By', 'Record_Version', 'Is_Archived'
  ],
  Customer_PO_Line: [
    'PO_Line_ID', 'PO_ID', 'Item_ID', 'Ordered_Qty', 'Planned_Date',
    'Line_Status', 'Notes', 'Created_At', 'Updated_At'
  ],
  PO_Change_Log: [
    'Change_ID', 'Event_Type', 'Source_PO_ID', 'Target_PO_ID', 'Details_JSON', 'Created_At', 'Created_By'
  ],
  Attachment_Master: 'Attachment_ID Entity_Type Entity_ID File_ID File_URL File_Name Image_Type Description Sort_Order Is_Cover Created_At Created_By Record_Version Is_Archived'.split(' '),
  Item_Master: [
    'Item_ID', 'Drawing_Number', 'Item_Name', 'Alias_Names', 'Item_Type', 'Unit',
    'Project_Code', 'Is_Key_Focus', 'Safety_Stock', 'Status', 'Notes',
    'Created_At', 'Created_By', 'Updated_At', 'Updated_By', 'Record_Version', 'Is_Archived'
  ],
  UI_Sort_Preference:'Preference_ID Module Scope_ID Sort_Order_JSON Updated_At Updated_By Record_Version'.split(' '),
  Employee_Master: 'Employee_ID Employee_Name Department Company Phone Sender_Address Status Created_At Created_By Updated_At Updated_By Record_Version Is_Archived'.split(' '),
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
    'Recipe_ID', 'Parent_Item_ID', 'Child_Item_ID', 'Qty_Per_Unit', 'Is_Optional', 'Notes', 'Supply_Mode'
  ],
  Order_Master: [
    'Order_ID', 'Order_Category', 'Project_ID', 'Partner_ID', 'Contact_ID', 'Our_DRI',
    'Stage', 'External_Order_No', 'Attachment_URL', 'Purpose_Background', 'Status',
    'Invoice_Status', 'Invoice_No', 'Expected_Payment_Date', 'Actual_Payment_Date', 'Payment_Amount',
    'Created_At', 'Created_By', 'Updated_At', 'Updated_By', 'Record_Version', 'Is_Archived',
    'Production_Location','Output_Item_ID','Production_Status','Closed_Date','Default_Sender_Employee_ID','PO_ID','Contract_Company_ID'
  ],
  Order_Line: [
    'Order_Line_ID', 'Order_ID', 'Item_ID', 'Spec_Variant', 'Requested_Qty',
    'Fulfilled_Qty', 'Planned_Date', 'Line_Status', 'Notes', 'Original_Requested_Qty', 'Line_Type', 'Parent_Order_Line_ID', 'PO_Line_ID'
  ],
  Shipment_Header: [
    'Shipment_ID', 'Direction', 'Carrier', 'Tracking_No', 'Ship_Date', 'Partner_ID',
    'Contact_ID', 'Shipping_Address_Snapshot', 'Logistics_Status', 'Notes',
    'Created_At', 'Created_By', 'Updated_At', 'Updated_By', 'Record_Version', 'Is_Archived',
    'Ship_To_Partner_ID','Ship_To_Company','Ship_To_Name','Ship_To_Phone',
    'Sender_Company','Sender_Name','Sender_Phone','Sender_Address'
  ],
  Loan_Change_Log:'Change_ID Source_Ledger_ID Change_Type Old_Loan_Type New_Loan_Type Old_Return_Date New_Return_Date Reason Change_Version Request_ID Created_At Created_By Operator_Person'.split(' '),
  Inventory_Ledger: [
    'Ledger_ID', 'Txn_Date', 'Movement_Type', 'Item_ID', 'Lot_Spec_Tag', 'Qty_Delta',
    'Location_Holder', 'Ref_Order_ID', 'Ref_Order_Line_ID', 'Shipment_ID',
    'Assembly_Batch_ID', 'Unit_Cost', 'Source_Channel', 'Notes', 'Created_At', 'Created_By', 'Custodian_Partner_ID', 'Related_Ledger_ID','Movement_Group_ID', 'Holder_Person', 'Business_Type', 'Reason_Code','Operator_Person','Loan_Type','Expected_Return_Date','Loan_Purpose'
  ],
  Inventory_Allocation:['Allocation_ID','Source_Ledger_ID','Target_Ledger_ID','Allocated_Qty','Allocation_Type','Created_At','Created_By','Notes'],
  Location_Master:['Location_ID','Location_Name','Location_Type','Is_Available','Enabled'],
  Subcontract_BOM: ['Order_Line_ID','Item_ID','Recipe_JSON','Created_At'],
  Delivery_Note: ['Note_ID','Request_ID','Partner_ID','Print_Date','Document_JSON','Created_At'],
  Viewer_Access: [
    'Google_Email', 'Project_ID', 'Enabled'
  ]
};

const DATE_FIELDS = {
  Txn_Date: true,Expected_Return_Date:true,Old_Return_Date:true,New_Return_Date:true,
  Receipt_Date: true,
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
  Enabled: true,
  Variant_Enabled: true, Source_Enabled: true, Lot_Enabled: true, Note_Enabled: true
};

const NUM_FIELDS = {
  Safety_Stock: true,
  Record_Version: true,
  Qty_Per_Unit: true,
  Payment_Amount: true,
  Requested_Qty: true,
  Fulfilled_Qty: true,
  Ordered_Qty: true,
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

  if(req.action==='readPhoto')return readPhoto_(sheetId,p);
  if (req.action === 'getBootstrapData') {
    return getBootstrapData_(sheetId);
  }

  const writeActions = {
    saveLotCatalog: saveLotCatalog_,
    saveCustomerPO: saveCustomerPO_,
    convertCustomerPO: convertCustomerPO_,
    assignOrdersToCustomerPO: assignOrdersToCustomerPO_,
    savePhotos: savePhotos_,
    saveItem: saveItem_,
    savePartner: savePartner_,
    saveEmployee: saveEmployee_,
    saveSortPreferences: saveSortPreferences_,
    saveContact: saveContact_,
    saveBomRecipe: saveBomRecipe_,
    deleteBomRecipe: deleteBomRecipe_,
    saveOrder: saveOrder_,
    saveShipment: saveShipment_,
    recordInbound: recordInbound_,
    recordOutbound: recordOutbound_,
    archiveNote: archiveNote_,
    recordSubcontract: recordSubcontract_,
    recordProduction: recordProduction_,
    recordAssembly: recordAssembly_,
    recordTransferOrAdjust: recordTransferOrAdjust_,
    changeLoanTerms:changeLoanTerms_,
    recordTransferBatch: recordTransferBatch_,
    disposeScrap: disposeScrap_,
    updateLedgerMeta: updateLedgerMeta_,
    reverseLedgerEntry: reverseLedgerEntry_
  };

  const handler = writeActions[req.action];
  if (!Object.prototype.hasOwnProperty.call(writeActions,req.action)) fail_('UNKNOWN_ACTION', '未知操作: ' + req.action);

  const reqId = typeof req.requestId === 'string' ? req.requestId.trim().slice(0, 120) : '';
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) fail_('BUSY', '另一笔写入正在处理，请稍后重试');
  try {
    if(!reqId || req.requestId.length>120)fail_('INVALID_INPUT','请提供有效请求编号');
    const guards=p._guards;
    delete p._guards;
    const lotActor=req.action==='saveLotCatalog'?identifyLotActor_(props,p):null;
    const digest=Utilities.base64EncodeWebSafe(hash_(JSON.stringify(p)));
    const photos=req.action==='savePhotos';
    const db=openDb_(sheetId,false,photos?photoTables_(p.kind):null);
    if(!db.useApi)fail_('CONFIGURATION','写入需要 Sheets 高级服务，请检查服务和表头');
    const pos=db.receipts.findIndex(row=>row[0]===req.action && row[1]===reqId);
    const previous=db.receipts[pos];
    if(previous){
      if(previous[2]!==digest)fail_('REQUEST_CONFLICT','该请求已保存其他内容，请刷新核对');
      const receipt=Sheets.Spreadsheets.Values.get(sheetId,'Write_Receipts!D'+(pos+2));
      const prior=JSON.parse(receipt.values[0][0]);
      if(prior.noteId)prior.note=db.tables.Delivery_Note.byId.get(prior.noteId)?.data;
      if(photos)return {photos:photoRows_(db,p.kind,p.id),deduplicated:true};
      return {...prior,...exportDbSnapshot_(db),deduplicated:true};
    }
    checkWriteGuards_(db,guards);
    if (['archiveNote','changeLoanTerms'].includes(req.action)) p.requestId=reqId;
    if (req.action === 'recordSubcontract') p.batch = 'SUB-' + (reqId || Utilities.getUuid());
    if (req.action === 'recordProduction') p.group='PROD-'+(reqId||Utilities.getUuid());
    const result = lotActor?handler(db,p,lotActor):handler(db,p);
    appendReceipt_(db,req.action,reqId,digest,result);
    commitDb_(db);

    if(photos)return result;
    if (db.needStockSummaryFormula) {
      ensureStockSummaryFormulaRow_(sheetId, db);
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

/* ==================== 编辑器手工数据库维护 ==================== */
// These functions stay in the same Apps Script project as the Web App runtime,
// but are never registered as web actions. Run them manually from the editor.
// Legacy 3.1–4.2 migration chains were removed; new workbooks use setupSheetsManually.

// GAS 5.0: add the company-owned formal/temporary PO ledger. Existing rows stay untouched.
function migrateAllocation50(){
  const lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try{
    const book=SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID'));
    const changes=[];
    const ensureTable=name=>{
      const expected=TABLES[name];
      let sheet=book.getSheetByName(name);
      if(!sheet){sheet=book.insertSheet(name);changes.push({name,created:true});}
      const actual=sheet.getLastColumn()?sheet.getRange(1,1,1,sheet.getLastColumn()).getValues()[0]:[];
      const used=actual.slice(0,expected.length);
      if(used.some((value,i)=>String(value||'').trim()&&String(value).trim()!==expected[i]))
        throw Error(name+' 表头顺序不符，已停止迁移');
      if(sheet.getMaxColumns()<expected.length)
        sheet.insertColumnsAfter(sheet.getMaxColumns(),expected.length-sheet.getMaxColumns());
      const missing=expected.filter((field,i)=>String(actual[i]||'').trim()!==field);
      if(missing.length){
        sheet.getRange(1,1,1,expected.length).setValues([expected]);
        changes.push({name,headers:expected.length});
      }
    };
    ['Customer_PO','Customer_PO_Line','PO_Change_Log'].forEach(ensureTable);
    const appendOne=(name,min,field)=>{
      const sheet=book.getSheetByName(name);
      const expected=TABLES[name];
      if(!sheet)throw Error('缺少 '+name);
      const width=sheet.getLastColumn();
      const actual=width?sheet.getRange(1,1,1,width).getValues()[0]:[];
      if(width<min||expected.slice(0,min).some((h,i)=>actual[i]!==h))
        throw Error(name+' 原表头或列顺序不符，已停止迁移');
      const idx=expected.indexOf(field);
      if(actual.slice(idx+1).some((value,j)=>String(value||'').trim()&&value!==expected[idx+1+j]))
        throw Error(name+' 在 '+field+' 后存在未知列，已停止迁移');
      if(!String(actual[idx]||'').trim()){
        if(sheet.getMaxColumns()<idx+1)sheet.insertColumnsAfter(sheet.getMaxColumns(),idx+1-sheet.getMaxColumns());
        sheet.getRange(1,idx+1).setValue(field);
        changes.push({name,column:idx+1,header:field});
      }else if(actual[idx]!==field)throw Error(name+' 第 '+(idx+1)+' 列不是 '+field);
    };
    appendOne('Order_Master',27,'PO_ID');
    appendOne('Order_Line',12,'PO_Line_ID');
    SpreadsheetApp.flush();
    return {migrated:true,schemaVersion:'5.0',changes};
  }finally{lock.releaseLock()}
}

// GAS 5.1: keep contract ownership explicit while Partner_ID on a sales ORD remains the delivery party.
function migrateAllocation51(){
  const lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try{
    const book=SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID'));
    const sheet=book.getSheetByName('Order_Master');
    if(!sheet)throw Error('缺少 Order_Master');
    const expected=TABLES.Order_Master;
    let width=sheet.getLastColumn();
    let actual=width?sheet.getRange(1,1,1,width).getValues()[0]:[];
    if(width<28||expected.slice(0,28).some((h,i)=>actual[i]!==h))
      throw Error('Order_Master 原表头或列顺序不符，请先完成 GAS 5.0 迁移');
    if(width>=29&&String(actual[28]||'').trim()&&actual[28]!==expected[28])
      throw Error('Order_Master 第 29 列不是 Contract_Company_ID，已停止迁移');
    const poSheet=book.getSheetByName('Customer_PO');
    if(!poSheet)throw Error('缺少 Customer_PO，请先完成 GAS 5.0 迁移');
    const poValues=poSheet.getLastRow()>1?poSheet.getRange(2,1,poSheet.getLastRow()-1,TABLES.Customer_PO.length).getValues():[];
    const companyByPo=new Map(poValues.filter(r=>String(r[0]||'').trim()).map(r=>[String(r[0]).trim(),String(r[1]||'').trim()]));
    const rows=sheet.getLastRow()>1?sheet.getRange(2,1,sheet.getLastRow()-1,width).getValues():[];
    const backups=[];
    for(let i=0;i<rows.length;i++){
      const row=rows[i],oid=String(row[0]||'').trim(),poId=String(row[27]||'').trim(),current=String(row[28]||'').trim();
      if(!oid)continue;
      if(!poId){
        if(current)backups.push({row:i+2,value:''});
        continue;
      }
      if(row[1]!=='SO_FORMAL')throw Error(oid+' 不是正式客户订单，却存在 PO_ID');
      const company=companyByPo.get(poId);
      if(!company)throw Error(oid+' 引用的客户 PO 不存在: '+poId);
      if(current&&current!==company)throw Error(oid+' 已填写不同的 Contract_Company_ID，已停止迁移');
      if(current!==company)backups.push({row:i+2,value:company});
    }
    if(!String(actual[28]||'').trim()){
      if(sheet.getMaxColumns()<29)sheet.insertColumnsAfter(sheet.getMaxColumns(),29-sheet.getMaxColumns());
      sheet.getRange(1,29).setValue('Contract_Company_ID');
    }
    backups.forEach(item=>sheet.getRange(item.row,29).setValue(item.value));
    SpreadsheetApp.flush();
    return {migrated:true,schemaVersion:'5.1',sheet:'Order_Master',column:29,header:'Contract_Company_ID',backfilled:backups.filter(x=>x.value).length};
  }finally{lock.releaseLock()}
}

/* ==================== 一次性订单清理 V1（仅编辑器手工运行） ==================== */
// Set Script Property ORDER_REMOVAL_V1_IDS to a comma-separated list or JSON array.
// Preview first. removeApprovedOrdersV1 physically deletes only the exact IDs listed there.
const ORDER_REMOVAL_V1_PROPERTY='ORDER_REMOVAL_V1_IDS';

function approvedOrderRemovalIdsV1_(){
  const raw=String(PropertiesService.getScriptProperties().getProperty(ORDER_REMOVAL_V1_PROPERTY)||'').trim();
  if(!raw)fail_('CONFIGURATION','请先在脚本属性设置 '+ORDER_REMOVAL_V1_PROPERTY+' 为要清理的订单号');
  let parsed;
  try{parsed=JSON.parse(raw)}catch(_){parsed=raw.split(/[\s,，]+/)}
  if(!Array.isArray(parsed))fail_('INVALID_INPUT',ORDER_REMOVAL_V1_PROPERTY+' 必须是 JSON 数组或逗号分隔订单号');
  const ids=Array.from(new Set(parsed.map(v=>String(v||'').trim()).filter(Boolean)));
  if(!ids.length||ids.some(id=>!/^ORD-\d{6}-\d{3,}$/.test(id)))
    fail_('INVALID_INPUT','订单号列表格式无效，只允许精确的 ORD-YYMMDD-NNN 格式');
  return ids;
}

function receiptRowsForOrderRemovalV1_(sheetId){
  const sheet=SpreadsheetApp.openById(sheetId).getSheetByName('Write_Receipts');
  if(!sheet||sheet.getLastRow()<2)return [];
  const values=sheet.getRange(2,1,sheet.getLastRow()-1,4).getValues();
  return values.map((r,i)=>({rowIndex:i+1,action:String(r[0]||''),requestId:String(r[1]||''),result:String(r[3]||'')})).filter(r=>r.action);
}

function planOrderRemovalV1_(db,receiptRows,orderIds){
  const targets=new Set(orderIds);
  const rowsOf=name=>db.tables[name].rows;
  const orderEntries=rowsOf('Order_Master').filter(r=>targets.has(String(r.data.Order_ID||'')));
  const found=orderEntries.map(r=>String(r.data.Order_ID));
  const missing=orderIds.filter(id=>!found.includes(id));
  const lineEntries=rowsOf('Order_Line').filter(r=>targets.has(String(r.data.Order_ID||'')));
  const lineIds=new Set(lineEntries.map(r=>String(r.data.Order_Line_ID||'')));
  let grew=true;
  while(grew){
    grew=false;
    for(const r of rowsOf('Order_Line')){
      const lid=String(r.data.Order_Line_ID||''),parent=String(r.data.Parent_Order_Line_ID||'');
      if(!lineIds.has(lid)&&lineIds.has(parent)){lineEntries.push(r);lineIds.add(lid);grew=true;}
    }
  }
  const ledgerEntries=rowsOf('Inventory_Ledger').filter(r=>targets.has(String(r.data.Ref_Order_ID||''))||lineIds.has(String(r.data.Ref_Order_Line_ID||'')));
  const ledgerIds=new Set(ledgerEntries.map(r=>String(r.data.Ledger_ID||'')));
  const allocationEntries=rowsOf('Inventory_Allocation').filter(r=>ledgerIds.has(String(r.data.Source_Ledger_ID||''))||ledgerIds.has(String(r.data.Target_Ledger_ID||'')));
  const loanEntries=rowsOf('Loan_Change_Log').filter(r=>ledgerIds.has(String(r.data.Source_Ledger_ID||'')));
  const subcontractEntries=rowsOf('Subcontract_BOM').filter(r=>lineIds.has(String(r.data.Order_Line_ID||'')));
  const attachmentEntries=rowsOf('Attachment_Master').filter(r=>targets.has(String(r.data.Entity_ID||''))||lineIds.has(String(r.data.Entity_ID||'')));
  const tokens=orderIds.concat(Array.from(lineIds));
  const snapshotRefs=[];
  for(const [table,field] of [['PO_Change_Log','Details_JSON'],['Delivery_Note','Document_JSON']]){
    for(const r of rowsOf(table))if(tokens.some(t=>String(r.data[field]||'').includes(t)))
      snapshotRefs.push({table,id:String(r.data[Object.keys(r.data)[0]]||''),row:r.rowIndex+1});
  }
  const preferenceDeletes=[],preferenceUpdates=[];
  for(const r of rowsOf('UI_Sort_Preference')){
    const d=r.data,module=String(d.Module||''),scope=String(d.Scope_ID||''),prefId=String(d.Preference_ID||'');
    const direct=targets.has(scope)||Array.from(targets).some(id=>prefId==='lines:'+id);
    let list=[];let valid=true;try{list=JSON.parse(String(d.Sort_Order_JSON||'[]'))}catch(_){valid=false}
    const kept=Array.isArray(list)?list.filter(id=>!targets.has(String(id))):list;
    const hadIds=Array.isArray(list)&&kept.length!==list.length;
    if(direct){preferenceDeletes.push(r);continue;}
    if(hadIds){
      if(kept.length===0)preferenceDeletes.push(r);
      else preferenceUpdates.push({entry:r,sortOrder:JSON.stringify(kept),removed:list.length-kept.length});
    }
  }
  const receiptDeletes=receiptRows.filter(r=>tokens.some(t=>r.result.includes(t)));
  const blockers=[];
  if(ledgerEntries.length)blockers.push('发现 '+ledgerEntries.length+' 条关联库存流水；V1 不对已有库存变动的订单做物理删除');
  if(allocationEntries.length)blockers.push('发现 '+allocationEntries.length+' 条关联库存分摊');
  if(loanEntries.length)blockers.push('发现 '+loanEntries.length+' 条关联借用变更历史');
  if(snapshotRefs.length)blockers.push('发现 '+snapshotRefs.length+' 条快照/审计 JSON 引用，需人工确认归属');
  return {targets:orderIds.slice(),found,missing,orderEntries,lineEntries,lineIds:Array.from(lineIds),ledgerEntries,attachmentEntries,subcontractEntries,preferenceDeletes,preferenceUpdates,receiptDeletes,snapshotRefs,blockers,
    counts:{Order_Master:orderEntries.length,Order_Line:lineEntries.length,Attachment_Master:attachmentEntries.length,Subcontract_BOM:subcontractEntries.length,UI_Sort_Preference:preferenceDeletes.length,Write_Receipts:receiptDeletes.length,preferencesUpdated:preferenceUpdates.length,inventoryLedger:ledgerEntries.length}};
}

function orderRemovalReportV1_(plan){
  return {targets:plan.targets,found:plan.found,missing:plan.missing,deleteCounts:plan.counts,blockers:plan.blockers,
    orderLineIds:plan.lineIds,preferenceDeletes:plan.preferenceDeletes.map(r=>String(r.data.Preference_ID||'')),preferenceUpdates:plan.preferenceUpdates.map(x=>({preference:String(x.entry.data.Preference_ID||''),removed:x.removed})),receiptRequestIds:plan.receiptDeletes.map(r=>r.requestId),inventoryImpact:plan.ledgerEntries.length?'BLOCKED':0};
}

function previewApprovedOrderRemovalV1(){
  const ids=approvedOrderRemovalIdsV1_();
  const sheetId=PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if(!sheetId)fail_('CONFIGURATION','缺少 SPREADSHEET_ID');
  const db=openDb_(sheetId,true);
  const report=orderRemovalReportV1_(planOrderRemovalV1_(db,receiptRowsForOrderRemovalV1_(sheetId),ids));
  console.log(JSON.stringify(report,null,2));
  return report;
}

function removeApprovedOrdersV1(){
  const ids=approvedOrderRemovalIdsV1_();
  const props=PropertiesService.getScriptProperties(),sheetId=props.getProperty('SPREADSHEET_ID');
  if(!sheetId)fail_('CONFIGURATION','缺少 SPREADSHEET_ID');
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(15000))fail_('BUSY','有业务写入进行中，请稍后重试');
  try{
    const db=openDb_(sheetId,false);
    if(!db.useApi)fail_('CONFIGURATION','物理清理需要 Sheets API v4');
    const plan=planOrderRemovalV1_(db,receiptRowsForOrderRemovalV1_(sheetId),ids);
    if(plan.blockers.length)fail_('BLOCKED',plan.blockers.join('；'));
    for(const change of plan.preferenceUpdates){
      upsertDbRow_(db,'UI_Sort_Preference',{...change.entry.data,Sort_Order_JSON:change.sortOrder},false);
    }
    deleteDbRows_(db,'Order_Line',plan.lineEntries);
    deleteDbRows_(db,'Attachment_Master',plan.attachmentEntries);
    deleteDbRows_(db,'Subcontract_BOM',plan.subcontractEntries);
    deleteDbRows_(db,'Order_Master',plan.orderEntries);
    deleteDbRows_(db,'UI_Sort_Preference',plan.preferenceDeletes);
    if(plan.receiptDeletes.length){
      if(db.receiptId==null)fail_('MISSING_SHEET','缺少 Write_Receipts，无法清理关联回执');
      for(const r of plan.receiptDeletes.slice().sort((a,b)=>b.rowIndex-a.rowIndex)){
        db.requests.push({deleteDimension:{range:{sheetId:db.receiptId,dimension:'ROWS',startIndex:r.rowIndex,endIndex:r.rowIndex+1}}});
      }
    }
    commitDb_(db);
    const report=orderRemovalReportV1_(plan);
    console.log(JSON.stringify(report,null,2));
    return report;
  }finally{lock.releaseLock()}
}

/* ==================== 一次性履约归集 V1（仅编辑器手工运行） ==================== */
const FULFILLMENT_RECONCILIATION_V1_PROPERTY='FULFILLMENT_RECONCILIATION_V1';
const FULFILLMENT_RECONCILIATION_V1_EVENT='RECONCILE_FULFILLMENT_V1';

function fulfillmentReconciliationConfigV1_(){
  const raw=String(PropertiesService.getScriptProperties().getProperty(FULFILLMENT_RECONCILIATION_V1_PROPERTY)||'').trim();
  if(!raw)fail_('CONFIGURATION','请先设置脚本属性 '+FULFILLMENT_RECONCILIATION_V1_PROPERTY);
  let cfg;try{cfg=JSON.parse(raw)}catch(_){fail_('INVALID_INPUT','履约归集配置必须是有效 JSON')}
  if(!cfg||typeof cfg!=='object'||Array.isArray(cfg)||!cfg.contractPoId||!cfg.companyId||!cfg.projectId||!Array.isArray(cfg.cancelPoLineIds)||!Array.isArray(cfg.wholeFormalOrderIds)||!Array.isArray(cfg.splits)||!cfg.returnReversal)
    fail_('INVALID_INPUT','履约归集配置结构不完整');
  return cfg;
}

function cloneDbForMaintenanceV1_(db){
  const copy={useApi:false,ss:null,requests:[],fallbackOps:[],receipts:[],receiptId:null,tables:{}};
  for(const [name,t] of Object.entries(db.tables)){
    const rows=t.rows.map(e=>({rowIndex:e.rowIndex,data:{...e.data}}));
    copy.tables[name]={name:t.name,sheetId:t.sheetId,headers:t.headers.slice(),idField:t.idField,rows,byId:new Map(rows.map(e=>[String(e.data[t.idField]||''),e])),nextRowIndex:t.nextRowIndex};
  }
  return copy;
}

function reconcileFulfillmentV1_(db,cfg,now){
  if(db.tables.PO_Change_Log.rows.some(r=>r.data.Event_Type===FULFILLMENT_RECONCILIATION_V1_EVENT))
    return {alreadyApplied:true,event:FULFILLMENT_RECONCILIATION_V1_EVENT};
  const po=db.tables.Customer_PO.byId.get(cfg.contractPoId)?.data;
  if(!po||po.PO_Type!=='FORMAL'||po.Status!=='Active'||po.Company_ID!==cfg.companyId||po.Project_ID!==cfg.projectId)
    fail_('BLOCKED','目标正式 PO、公司或项目与清单不符');
  validateCompany_(db,po.Company_ID);
  const activeBefore=poLinesFor_(db,po.PO_ID,true);
  const release=activeBefore.filter(l=>cfg.cancelPoLineIds.includes(l.PO_Line_ID));
  if(release.length!==cfg.cancelPoLineIds.length)fail_('BLOCKED','待取消白名单行不存在或已失效');
  const hasRefs=new Set(db.tables.Order_Line.rows.filter(r=>r.data.PO_Line_ID).map(r=>String(r.data.PO_Line_ID)));
  if(release.some(l=>hasRefs.has(l.PO_Line_ID)))fail_('BLOCKED','待取消白名单行已经被订单明细引用');
  const remaining=activeBefore.filter(l=>!cfg.cancelPoLineIds.includes(l.PO_Line_ID));
  if(remaining.some(l=>Number(l.Ordered_Qty)!==10)||remaining.length!==3||remaining.map(l=>l.Item_ID).sort().join()!=='ITM-005,ITM-006,ITM-151')
    fail_('BLOCKED','现有正式白名单与已确认的三项各 10 不符');
  const formalByItem=new Map(remaining.map(l=>[l.Item_ID,l]));
  const master=id=>db.tables.Order_Master.byId.get(id)?.data;
  const linesOf=id=>db.tables.Order_Line.rows.map(r=>r.data).filter(l=>l.Order_ID===id);
  const delivery=order=>{
    const p=db.tables.Partner_Master.byId.get(String(order.Partner_ID||''))?.data;
    if(!p||isArchivedValue_(p.Is_Archived)||p.Partner_Type==='Internal_Loc')fail_('BLOCKED',order.Order_ID+' 缺少有效交付对象');
  };
  const whole=cfg.wholeFormalOrderIds.map(id=>{
    const o=master(id),ls=linesOf(id).filter(l=>l.Line_Status!=='Cancelled');
    if(!o||o.Order_Category!=='SO_FORMAL'||o.Is_Archived||o.Status==='Cancelled'||o.PO_ID||!ls.length)fail_('BLOCKED',id+' 不是可绑定的未归属正式订单');
    delivery(o);
    if(ls.some(l=>!formalByItem.has(l.Item_ID)))fail_('BLOCKED',id+' 含正式 PO 白名单外物料');
    return {o,ls};
  });
  const splits=cfg.splits.map(s=>{
    const o=master(s.sourceOrderId),all=linesOf(s.sourceOrderId),active=all.filter(l=>l.Line_Status!=='Cancelled');
    if(!o||o.Order_Category!=='SO_FORMAL'||o.Is_Archived||o.Status==='Cancelled'||o.PO_ID||!active.length)fail_('BLOCKED',s.sourceOrderId+' 不是可拆分的未归属正式订单');
    delivery(o);
    const formalSet=new Set(s.formalLineIds),formal=active.filter(l=>formalSet.has(l.Order_Line_ID)),moved=active.filter(l=>!formalSet.has(l.Order_Line_ID));
    if(formal.length!==formalSet.size||!moved.length||formal.some(l=>!formalByItem.has(l.Item_ID))||moved.some(l=>l.Line_Status!=='Done'||Number(l.Requested_Qty)<=0||Number(l.Fulfilled_Qty)!==Number(l.Requested_Qty)))fail_('BLOCKED',s.sourceOrderId+' 的正式/临时明细划分与当前状态不符');
    if(master(s.derivedOrderId))fail_('BLOCKED','派生订单号已存在: '+s.derivedOrderId);
    if(db.tables.Customer_PO.byId.has(s.tempPoId))fail_('BLOCKED','临时订单 ID 已存在: '+s.tempPoId);
    if(db.tables.Customer_PO.rows.some(r=>normalizePoNo_(r.data.PO_No)===normalizePoNo_(s.tempPoNo)))fail_('BLOCKED','临时单号已存在: '+s.tempPoNo);
    const movedIds=new Set(moved.map(l=>l.Order_Line_ID)),ledgers=db.tables.Inventory_Ledger.rows.map(r=>r.data).filter(r=>movedIds.has(String(r.Ref_Order_Line_ID||'')));
    if(!ledgers.length||ledgers.some(r=>String(r.Ref_Order_ID||'')!==s.sourceOrderId))fail_('BLOCKED',s.sourceOrderId+' 的派生明细缺少可改挂到派生单的库存流水');
    return {s,o,formal,moved,ledgers};
  });
  const rr=cfg.returnReversal,ro=master(rr.orderId),rl=db.tables.Order_Line.byId.get(rr.lineId)?.data,out=db.tables.Inventory_Ledger.byId.get(rr.outboundLedgerId)?.data,ret=db.tables.Inventory_Ledger.byId.get(rr.returnLedgerId)?.data,ship=db.tables.Shipment_Header.byId.get(rr.shipmentId)?.data;
  if(!ro||ro.Order_Category!=='SO_FORMAL'||ro.Status!=='Done'||ro.PO_ID||!rl||rl.Order_ID!==rr.orderId||rl.Item_ID!=='ITM-151'||Number(rl.Requested_Qty)!==1||Number(rl.Fulfilled_Qty)!==1||rl.Line_Status!=='Done')fail_('BLOCKED','待作废订单/明细已变化');
  if(!out||out.Movement_Type!=='201_DIRECT_OUT'||out.Item_ID!=='ITM-151'||Number(out.Qty_Delta)!==-1||out.Ref_Order_ID!==rr.orderId||out.Ref_Order_Line_ID!==rr.lineId||!ret||ret.Movement_Type!=='103_RETURN_IN'||ret.Item_ID!=='ITM-151'||Number(ret.Qty_Delta)!==1||ret.Related_Ledger_ID||ret.Ref_Order_ID||String(ret.Notes||'').includes('[冲销'))fail_('BLOCKED','错发与已退回流水不符合“沿用现有退回作为冲销”的前置状态');
  if(!ship||ship.Direction!=='OUTBOUND'||ship.Partner_ID!==ro.Partner_ID)fail_('BLOCKED','错发包裹状态不符');

  const report={event:FULFILLMENT_RECONCILIATION_V1_EVENT,poId:po.PO_ID,cancelledPoLines:release.map(l=>l.PO_Line_ID),formalOrders:[],temporaryOrders:[],movedLines:{},movedLedgers:0,returnReversal:{outbound:out.Ledger_ID,reusedReturn:ret.Ledger_ID,newStockRows:0,stockDelta:0}};
  upsertDbRow_(db,'Customer_PO',{...po},false);
  for(const l of release)upsertDbRow_(db,'Customer_PO_Line',{...l,Line_Status:'Cancelled'},false);
  for(const {o,ls} of whole){
    upsertDbRow_(db,'Order_Master',{...o,PO_ID:po.PO_ID,Contract_Company_ID:po.Company_ID,External_Order_No:po.PO_No},false);
    for(const l of ls)upsertDbRow_(db,'Order_Line',{...l,PO_Line_ID:formalByItem.get(l.Item_ID).PO_Line_ID},false);
    report.formalOrders.push({orderId:o.Order_ID,action:'BOUND',lines:ls.length});
  }
  for(const {s,o,formal,moved,ledgers} of splits){
    const grouped=new Map();
    for(const l of moved){const g=grouped.get(l.Item_ID)||{item:l.Item_ID,qty:0,dates:[]};g.qty+=Number(l.Requested_Qty);if(l.Planned_Date)g.dates.push(l.Planned_Date);grouped.set(l.Item_ID,g);}
    const temp=upsertDbRow_(db,'Customer_PO',{PO_ID:s.tempPoId,Company_ID:po.Company_ID,PO_Type:'TEMP',PO_No:s.tempPoNo,Project_ID:po.Project_ID,Reference_PO_ID:po.PO_ID,Resolved_PO_ID:'',Status:'Active',Purpose_Background:'[历史临时订单归集自 '+s.sourceOrderId+'] 待补签',Attachment_URL:'',Is_Archived:false},false);
    const tempByItem=new Map();
    for(const g of grouped.values()){
      const line=upsertDbRow_(db,'Customer_PO_Line',{PO_Line_ID:nextSeqIdDb_(db,'Customer_PO_Line','CPL'),PO_ID:temp.PO_ID,Item_ID:g.item,Ordered_Qty:g.qty,Planned_Date:g.dates.sort()[0]||'',Line_Status:'Active',Notes:'历史归集自 '+s.sourceOrderId},false);
      tempByItem.set(g.item,line);
    }
    const derived=upsertDbRow_(db,'Order_Master',{...o,Order_ID:s.derivedOrderId,Order_Category:'SO_FORMAL',PO_ID:temp.PO_ID,Contract_Company_ID:po.Company_ID,External_Order_No:temp.PO_No,Status:'Done',Invoice_Status:'Pending',Invoice_No:'',Expected_Payment_Date:'',Actual_Payment_Date:'',Payment_Amount:0,Purpose_Background:'[历史TMP归集自 '+s.sourceOrderId+'] '+(o.Purpose_Background||''),Created_At:now,Created_By:'GASMaintenanceV1',Is_Archived:false},false);
    for(const l of moved)upsertDbRow_(db,'Order_Line',{...l,Order_ID:derived.Order_ID,PO_Line_ID:tempByItem.get(l.Item_ID).PO_Line_ID},false);
    for(const ledger of ledgers)upsertDbRow_(db,'Inventory_Ledger',{...ledger,Ref_Order_ID:derived.Order_ID},false);
    for(const l of formal)upsertDbRow_(db,'Order_Line',{...l,PO_Line_ID:formalByItem.get(l.Item_ID).PO_Line_ID},false);
    const formalDone=formal.every(l=>l.Line_Status==='Done');
    upsertDbRow_(db,'Order_Master',{...o,PO_ID:po.PO_ID,Contract_Company_ID:po.Company_ID,External_Order_No:po.PO_No,Status:formalDone?'Done':o.Status},false);
    appendPoChange_(db,'CREATE',temp.PO_ID,temp.PO_ID,{via:FULFILLMENT_RECONCILIATION_V1_EVENT,sourceOrderId:s.sourceOrderId,derivedOrderId:s.derivedOrderId,lines:Array.from(grouped.values(),g=>({Item_ID:g.item,Ordered_Qty:g.qty}))});
    report.formalOrders.push({orderId:s.sourceOrderId,action:'SPLIT_FORMAL',lines:formal.map(l=>l.Order_Line_ID)});
    report.temporaryOrders.push({poId:temp.PO_ID,poNo:temp.PO_No,orderId:s.derivedOrderId,lines:moved.length,items:Array.from(grouped.values(),g=>[g.item,g.qty])});
    report.movedLines[s.sourceOrderId]=moved.map(l=>l.Order_Line_ID);report.movedLedgers+=ledgers.length;
  }
  upsertDbRow_(db,'Inventory_Ledger',{...out,Notes:(String(out.Notes||'').trim()+' [已冲销]').trim()},false);
  upsertDbRow_(db,'Inventory_Ledger',{...ret,Ref_Order_ID:rr.orderId,Ref_Order_Line_ID:rr.lineId,Shipment_ID:out.Shipment_ID,Related_Ledger_ID:out.Ledger_ID,Business_Type:'REVERSAL',Reason_Code:'CORRECTION',Source_Channel:'红字冲销',Notes:'[冲销 '+out.Ledger_ID+'] · 原因: 误操作错发后实际退回；沿用原退回入库流水'},false);
  upsertDbRow_(db,'Order_Line',{...rl,Requested_Qty:0,Fulfilled_Qty:0,Original_Requested_Qty:1,Line_Status:'Cancelled',Notes:(String(rl.Notes||'').trim()+' 【取消交付】误操作作废：'+out.Ledger_ID+' 已由原退回流水 '+ret.Ledger_ID+' 冲销，不计入正式 PO 履约。').trim()},false);
  upsertDbRow_(db,'Order_Master',{...ro,Status:'Cancelled',Purpose_Background:(String(ro.Purpose_Background||'').trim()+' [误操作作废：出库已由退回流水冲销，不占用正式 PO 上限]').trim()},false);
  upsertDbRow_(db,'Shipment_Header',{...ship,Notes:(String(ship.Notes||'').trim()+' [误发已退回并冲销；不计有效履约]').trim()},false);
  appendPoChange_(db,FULFILLMENT_RECONCILIATION_V1_EVENT,po.PO_ID,po.PO_ID,{report:report,createdAtNote:'one-time fulfillment reconciliation V1'});
  return report;
}

function previewFulfillmentReconciliationV1(){
  const cfg=fulfillmentReconciliationConfigV1_(),sheetId=PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if(!sheetId)fail_('CONFIGURATION','缺少 SPREADSHEET_ID');
  const db=openDb_(sheetId,true),copy=cloneDbForMaintenanceV1_(db),report=reconcileFulfillmentV1_(copy,cfg,nowIso_());
  console.log(JSON.stringify(report,null,2));return report;
}

function applyFulfillmentReconciliationV1(){
  const cfg=fulfillmentReconciliationConfigV1_(),sheetId=PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if(!sheetId)fail_('CONFIGURATION','缺少 SPREADSHEET_ID');
  const lock=LockService.getScriptLock();if(!lock.tryLock(15000))fail_('BUSY','有业务写入进行中，请稍后重试');
  try{
    const db=openDb_(sheetId,false);if(!db.useApi)fail_('CONFIGURATION','履约归集需要 Sheets API v4');
    const report=reconcileFulfillmentV1_(db,cfg,nowIso_());
    if(!report.alreadyApplied)commitDb_(db);
    console.log(JSON.stringify(report,null,2));return report;
  }finally{lock.releaseLock()}
}

function setupSheetsManually() {
  const sheetId = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!sheetId) throw new Error('请先在脚本属性中配置 SPREADSHEET_ID');
  return initSchema_(sheetId);
}

function initSchema_(sheetId) {
  const ss = SpreadsheetApp.openById(sheetId);
  const created = [];
  Object.keys(TABLES).forEach(name => {
    if(LOT_TABLES[name])return; // Created and protected together by migrateAllocation53.
    let sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
      created.push(name);
    }
    const headers = name==='Item_Master'?['Part_Number',...TABLES[name].slice(1)]:TABLES[name];
    const current = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
    const isEmpty = current.every(v => v === '' || v === null);
    if (isEmpty) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#eef2f7');
      if (name === 'Location_Master') {
        sheet.getRange(2, 1, 5, 5).setValues([
          ['LOC-001', '主仓库', 'MAIN', true, true],
          ['LOC-002', '实验室', 'LAB', false, true],
          ['LOC-003', '产线仓', 'PRODUCTION', false, true],
          ['LOC-004', '个人借用仓', 'PERSONAL', false, true],
          ['LOC-005', '报废仓', 'SCRAP', false, true]
        ]);
      }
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

  SpreadsheetApp.flush();
  created.push(...migrateAllocation53().created);
  migrateAllocation54();
  return { initialized: true, createdSheets: created };
}

function configureAllocationPhotos(){
  ScriptApp.requireScopes(ScriptApp.AuthMode.FULL, [
    'https://www.googleapis.com/auth/spreadsheets',
    'https://www.googleapis.com/auth/drive'
  ]);
  const props=PropertiesService.getScriptProperties();
  const sheetId=props.getProperty('SPREADSHEET_ID');
  const database=DriveApp.getFileById(sheetId).getParents().next();
  const root=database.getParents().next();
  if(database.getName()!=='01. Database'||root.getName()!=='Allocation-Workbench')throw Error('请检查工作簿位置');
  const folder=photoChild_(root,'03. Attachments');
  Object.values(PHOTO_DIRS).forEach(name=>photoChild_(folder,name));
  const sheet=SpreadsheetApp.openById(sheetId).getSheetByName('Attachment_Master');
  if(!sheet||sheet.getRange(1,1,1,14).getValues()[0].join()!==TABLES.Attachment_Master.join())throw Error('请检查附件表头');
  const probe=photoChild_(folder,'Items').createFolder('配置自检-'+Utilities.getUuid());
  try {
    const test=probe.createFile(Utilities.newBlob('ok','text/plain','write-check.txt'));
    if(DriveApp.getFileById(test.getId()).getBlob().getDataAsString()!=='ok')throw Error('附件读回失败');
  } finally {
    probe.setTrashed(true);
  }
  props.setProperty('ALLOCATION_ATTACHMENTS_ID',folder.getId());
  console.log('附件目录及索引校验成功，Drive 建目录、写入和读回成功');
}

/* ==================== 高性能内存数据库 & 批量读写引擎 ==================== */

function getBootstrapData_(sheetId) {
  const db = openDb_(sheetId, true);
  const snap = exportDbSnapshot_(db);
  return {
    spreadsheetId: sheetId,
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

function openDb_(sheetId, readOnly,subset) {
  const useApi = hasSheetsApi_();
  const tableNames = subset||Object.keys(TABLES);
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
    db.receiptId=gidMap.Write_Receipts;
    if(db.receiptId!=null)ranges.push('Write_Receipts!A:C');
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
    db.receipts=db.receiptId==null?[]:(valueRanges[tableNames.length]?.values||[]).slice(1);
    tableNames.forEach((name, idx) => {
      const expectedHeaders = TABLES[name];
      const rawValues = (valueRanges[idx] && valueRanges[idx].values) || [];
      db.tables[name] = readSheetTable_(name, gidMap[name], expectedHeaders, rawValues);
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
      db.tables[name] = readSheetTable_(name, null, expectedHeaders, []);
      return;
    }
    const lastRow = sheet.getLastRow();
    const rawValues = lastRow >= 1 ? sheet.getRange(1, 1, lastRow, expectedHeaders.length).getValues() : [];
    db.tables[name] = readSheetTable_(name, sheet.getSheetId(), expectedHeaders, rawValues);
  });
  return db;
}

function readSheetTable_(name, gid, expectedHeaders, rawValues) {
  if(LOT_TABLES[name]&&(!rawValues.length||expectedHeaders.some((h,i)=>rawValues[0][i]!==h)))
    fail_('CONFIGURATION',name+' 缺少表或列顺序不符，请核对 migrateAllocation53');
  const actualHeaders = rawValues.length > 0
    ? rawValues[0].map(v => String(v || '').trim())
    : expectedHeaders.slice();
  // A is always the stable key. Never resolve the historical B name against new A.
  if(name==='Item_Master' && rawValues.length){
    const pair=actualHeaders.slice(0,2).join('|');
    if(!['Item_ID|Part_Number','Part_Number|Drawing_Number'].includes(pair) ||
       expectedHeaders.slice(2).some((field,i)=>actualHeaders[i+2]!==field))
      fail_('CONFIGURATION','Item_Master 表头不匹配，请核对 A:Q 列顺序');
    actualHeaders.splice(0,2,'Item_ID','Drawing_Number');
  }
  if(['Order_Master','Order_Line','Inventory_Ledger','Inventory_Allocation','Shipment_Header','Employee_Master','UI_Sort_Preference','Loan_Change_Log'].includes(name)&&
    (!rawValues.length||expectedHeaders.some((field,i)=>actualHeaders[i]!==field)))
    fail_('CONFIGURATION',name+' 表头与 GAS 5.0 不一致，请先备份并核对当前表结构');
  return buildMemoryTable_(name,gid,expectedHeaders,rawValues,actualHeaders);
}

function buildMemoryTable_(name,gid,expectedHeaders,rawValues,actualHeaders=expectedHeaders){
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
      .map(r => name==='Item_Master'?{...r.data,Part_Number:r.data.Drawing_Number}:r.data) : [];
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

function cleanLotTag_(v) {
  const s = String(v == null ? '' : v).trim();
  return s === '标准版' ? '' : s;
}

function enabledStandardLocations_(db) {
  const rows = (db.tables.Location_Master?.rows || [])
    .map(e => e.data)
    .filter(r => r.Location_Name && r.Location_Type !== 'PRODUCTION' && String(r.Enabled).toLowerCase() === 'true')
    .map(r => String(r.Location_Name).trim());
  const standard=['主仓库','实验室','个人借用仓'];
  return db.tables.Location_Master?.rows.length ? standard.filter(n=>rows.includes(n)) : standard;
}

function internalDestination_(db,id) {
  const partner=db.tables.Partner_Master?.byId.get(id)?.data;
  const name=partner?.Partner_Type==='Internal_Loc' ? partner.Partner_Name : id;
  const target=name==='内部实验室'?'实验室':name;
  if(!['实验室','个人借用仓'].includes(target)||!enabledStandardLocations_(db).includes(target))
    fail_('INVALID_INPUT','请选择启用的实验室或个人借用仓');
  return target;
}

// Run once in the Apps Script editor, before deploying 5.2. Never moves stock.
function migrateAllocation52(){
  const lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try{
    const id=PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
    const book=SpreadsheetApp.openById(id);
    const loc=book.getSheetByName('Location_Master'),view=book.getSheetByName('View_Stock_Summary');
    if(!loc||!view)throw Error('缺少仓位或库存看板');
    const rows=loc.getDataRange().getValues();
    if(rows[0].join('|')!==TABLES.Location_Master.join('|'))throw Error('仓位表头不符');
    const expected=['LOC-005','报废仓','SCRAP',false,true];
    const existing=rows.filter(r=>r[0]===expected[0]||r[1]===expected[1]||r[2]===expected[2]);
    if(existing.length>1||existing.some(r=>r.join('|')!==expected.join('|')))throw Error('报废仓编号或配置冲突');
    const requests=[];
    const write=(sheet,row,col,values)=>requests.push({updateCells:{
      start:{sheetId:sheet.getSheetId(),rowIndex:row-1,columnIndex:col-1},
      rows:[{values:values.map(v=>({userEnteredValue:typeof v==='boolean'?{boolValue:v}:
        v.startsWith('=')?{formulaValue:v}:{stringValue:v}}))}],fields:'userEnteredValue'
    }});
    const headers=view.getRange('G3:Q3').getValues()[0];
    const before='=ARRAYFORMULA(IF(A4:A="","",G4:G-H4:H))';
    const after='=ARRAYFORMULA(IF(A4:A="","",G4:G-H4:H-Q4:Q))';
    const formula='=MAP(A4:A,LAMBDA(id,IF(id="","",SUMIFS(Inventory_Ledger!F$2:F,Inventory_Ledger!D$2:D,id,Inventory_Ledger!G$2:G,"报废仓"))))';
    const current=view.getRange('I4').getFormula();
    if(headers[0]!=='Total_Stock'||headers[1]!=='Main_Warehouse_Stock'||headers[2]!=='External_Or_Lab_Stock'||
       headers[9]!=='Personal_Stock'||![before,after].includes(current))throw Error('看板表头或 I4 公式已变化，未写入');
    if(headers[10]==='Scrap_Stock'){
      if(view.getRange('Q4').getFormula()!==formula)throw Error('Q4 公式已变化，未写入');
    }else{
      if(!view.getRange('Q3:Q').isBlank())throw Error('看板 Q 列已占用，未写入');
      write(view,3,17,['Scrap_Stock']);
      write(view,4,17,[formula]);
    }
    if(current!==after)write(view,4,9,[after]);
    if(!existing.length)write(loc,rows.length+1,1,expected);
    if(requests.length)Sheets.Spreadsheets.batchUpdate({requests},id);
    return {schemaVersion:'5.2',changes:requests.length};
  }finally{lock.releaseLock()}
}

function scrapEnabled_(db){
  return db.tables.Location_Master.rows.some(({data:r})=>r.Location_Name==='报废仓'&&r.Location_Type==='SCRAP'&&
    String(r.Enabled).toLowerCase()==='true'&&String(r.Is_Available).toLowerCase()==='false');
}

function disposeScrap_(db,p){
  const src=db.tables.Inventory_Ledger.byId.get(p.Ledger_ID)?.data;
  const reason=String(p.Reason||'').trim(),qty=Number(p.Qty);
  if(!src||src.Business_Type!=='SCRAP_MOVE'||src.Location_Holder!=='报废仓'||!reason||!Number.isSafeInteger(qty)||qty<=0)
    fail_('INVALID_INPUT','请核对报废入仓凭证、处置数量和原因');
  const remaining=db.tables.Inventory_Ledger.rows.reduce((n,{data:r})=>
    r.Related_Ledger_ID===src.Ledger_ID&&['SCRAP_DISPOSAL','REVERSAL'].includes(r.Business_Type)?n+Number(r.Qty_Delta):n,Number(src.Qty_Delta));
  if(qty>remaining)fail_('INVALID_INPUT','超出该报废凭证可处置数量');
  return {ledger:appendDbLedgerRows_(db,[{
    Movement_Type:'402_SCRAP_DISPOSAL',Business_Type:'SCRAP_DISPOSAL',Related_Ledger_ID:src.Ledger_ID,
    Item_ID:src.Item_ID,Lot_Spec_Tag:src.Lot_Spec_Tag,Location_Holder:'报废仓',Qty_Delta:-qty,
    Source_Channel:'报废处置',Notes:src.Ledger_ID+' | '+reason
  }],false,'dispose')};
}

function appendDbLedgerRows_(db, rows, production=false, scrapAction='') {
  const tbl = db.tables.Inventory_Ledger;
  if (!tbl || (db.useApi && tbl.sheetId === undefined)) {
    fail_('MISSING_SHEET', '缺少 Inventory_Ledger 工作表');
  }
  const allowedLocs = enabledStandardLocations_(db);
  // Normal stock actions cannot consume supplier custody or impersonate a subcontract entry.
  const balance = new Map();
  const stockKey=r=>JSON.stringify([r.Item_ID,r.Location_Holder||'主仓库',cleanLotTag_(r.Lot_Spec_Tag),
    r.Location_Holder==='个人借用仓'?String(r.Holder_Person||'').trim():'']);
  for(const {data:r} of tbl.rows)if(!r.Custodian_Partner_ID){
    const key=stockKey(r);
    balance.set(key,(balance.get(key)||0)+Number(r.Qty_Delta));
  }
  for (const r of rows) {
    if(r.Business_Type!=='REVERSAL'&&db.tables.Item_Master?.byId.get(r.Item_ID)?.data.Item_Type==='KIT')
      fail_('INVALID_INPUT','虚拟材料包不能直接记库存，请先展开子料');
    if(!production && (String(r.Location_Holder||'').trim().startsWith('产线仓') || /^60[1-5]_/.test(r.Movement_Type) ||
        db.tables.Order_Master?.byId.get(r.Ref_Order_ID)?.data.Order_Category==='PRODUCTION' ||
        db.tables.Order_Master?.byId.get(db.tables.Order_Line?.byId.get(r.Ref_Order_Line_ID)?.data.Order_ID)?.data.Order_Category==='PRODUCTION'))
      fail_('INVALID_INPUT','请通过生产管理操作产线库存');
    const scrap=String(r.Location_Holder||'').trim()==='报废仓';
    if(scrap&&(!scrapEnabled_(db)||r.Custodian_Partner_ID||!(
      (scrapAction==='move'&&r.Business_Type==='SCRAP_MOVE'&&r.Qty_Delta>0)||
      (scrapAction==='reverse'&&r.Business_Type==='REVERSAL'&&r.Qty_Delta<0)||
      (scrapAction==='dispose'&&r.Business_Type==='SCRAP_DISPOSAL'&&r.Qty_Delta<0)
    )))fail_('INVALID_INPUT','报废仓仅支持报废调入、原组冲销和专用处置');
    if (r.Custodian_Partner_ID) continue;
    if (String(r.Location_Holder||'').startsWith('委外仓·')) fail_('INVALID_INPUT','请通过委外管理操作代管仓');
    const locName = String(r.Location_Holder || '主仓库').trim() || '主仓库';
    r.Location_Holder=locName;
    if(locName==='个人借用仓' && !String(r.Holder_Person||'').trim()) fail_('INVALID_INPUT','个人借用仓必须填写领用人');
    if (!production && !scrap && !allowedLocs.includes(locName)) {
      fail_('INVALID_INPUT', '请选择固定标准仓位（' + allowedLocs.join(' / ') + '），领用人请填写在领用人栏');
    }
    const key=stockKey(r);
    const n=(balance.get(key)||0)+Number(r.Qty_Delta);
    if(n<0 && r.Qty_Delta<0) fail_('INVALID_INPUT','当前仓位对应批次库存不足：'+r.Item_ID);
    balance.set(key,n);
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
      Lot_Spec_Tag: cleanLotTag_(r.Lot_Spec_Tag),
      Qty_Delta: Number(r.Qty_Delta || 0),
      Location_Holder: r.Location_Holder || '主仓库',
      Ref_Order_ID: r.Ref_Order_ID || '',
      Ref_Order_Line_ID: r.Ref_Order_Line_ID || '',
      Shipment_ID: r.Shipment_ID || '',
      Assembly_Batch_ID: r.Assembly_Batch_ID || '',
      Unit_Cost: r.Unit_Cost || '',
      Custodian_Partner_ID: r.Custodian_Partner_ID || '',
      Related_Ledger_ID: r.Related_Ledger_ID || '',
      Business_Type:r.Business_Type||r.Movement_Type,
      Reason_Code:r.Reason_Code||'',
      Movement_Group_ID:r.Movement_Group_ID||'',
      Loan_Type:r.Loan_Type||'',Expected_Return_Date:r.Expected_Return_Date||'',Loan_Purpose:r.Loan_Purpose||'',
      Operator_Person:String(r.Operator_Person||"").trim(),
      Holder_Person: String(r.Holder_Person || '').trim(),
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
  delete db.loansCache;
  const links=personalAllocations(tbl.rows.map(e=>e.data),saved);
  if(links.length){
    let next=maxSeqNumDb_(db,'Inventory_Allocation','AL');
    for(const link of links)upsertDbRow_(db,'Inventory_Allocation',{...link,Allocation_ID:'AL-'+pad3_(++next)},false);
  }
  return saved;
}

function checkWriteGuards_(db,guards){
  for(const [table,id,expected] of guards||[]){
    let match;
    if(table==='stock'){
      const rows=db.tables.Inventory_Ledger.rows.filter(e=>e.data.Item_ID===id);
      match=rows.length===expected[0]&&(rows[rows.length-1]?.data.Ledger_ID||'')===expected[1];
    }else{
      const t=db.tables[table],r=t.byId.get(id)?.data;
      match=r&&(t.headers.includes('Record_Version')?Number(r.Record_Version||1)===expected:
        t.headers.every(k=>String(r[k]??'')===String(expected[k]??'')));
    }
    if(!match)
      fail_('VERSION_CONFLICT',table+' '+id+' 已变化，请刷新核对后再提交');
  }
}
function appendReceipt_(db,action,id,digest,result){
  const rows=[];
  if(db.receiptId==null){
    db.receiptId=100000000+Math.floor(Math.random()*900000000);
    db.requests.push({addSheet:{properties:{sheetId:db.receiptId,title:'Write_Receipts',hidden:true,gridProperties:{columnCount:4,rowCount:1000}}}});
    rows.push(['Action','Request_ID','Digest','Result']);
  }
  const compact=result.note?{noteId:result.note.Note_ID}:action==='savePhotos'?{}:{...result};
  delete compact.ledger;delete compact.lines;delete compact.bomLines;
  const json=JSON.stringify(compact);
  if(json.length>49000)fail_('INVALID_INPUT','单据回执过大，请拆分提交');
  rows.push([action,id,digest,json]);
  db.requests.push({appendCells:{sheetId:db.receiptId,fields:'userEnteredValue',
    rows:rows.map(row=>({values:row.map(stringValue=>({userEnteredValue:{stringValue}}))}))}});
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
  // Old deployed clients send the drawing under the historical wire name.
  if ('Part_Number' in itemPayload && !('Drawing_Number' in itemPayload))
    itemPayload.Drawing_Number=itemPayload.Part_Number;
  delete itemPayload.Part_Number;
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
  if (p.bomBaseline) {
    const current=recipeLines({BOM_Recipe:db.tables.BOM_Recipe.rows.map(e=>e.data)},rec.Item_ID);
    if (!db.useApi || wasNew) fail_('INVALID_INPUT','请使用 Sheets API 并确保主料仍然存在');
    if (JSON.stringify(current)!==JSON.stringify(p.bomBaseline)) fail_('VERSION_CONFLICT','配方已更新，请刷新后重试');
  }
  const savedItem = upsertDbRow_(db, 'Item_Master', rec, Boolean(itemPayload.Item_ID));
  if (wasNew) db.needStockSummaryFormula = true;

  let savedBom = null;
  if (p.syncBom || Array.isArray(p.bomLines)) {
    savedBom = syncParentBomDb_(db, savedItem.Item_ID, Array.isArray(p.bomLines) ? p.bomLines : []);
  }
  return { item: savedItem, ...(savedBom !== null ? { bomLines: savedBom } : {}) };
}

function syncParentBomDb_(db, parentItemId, incomingLines) {
  validateRecipe(parentItemId,incomingLines,db.tables.BOM_Recipe.rows.map(e=>e.data));
  for (const line of incomingLines) {
    const child=db.tables.Item_Master.byId.get(line.Child_Item_ID)?.data;
    if (!child || String(child.Is_Archived).toLowerCase()==='true') fail_('INVALID_INPUT','子料已不存在，请刷新配方');
  }

  const existingForParent = db.tables.BOM_Recipe.rows.filter(
    r => String(r.data.Parent_Item_ID) === String(parentItemId)
  );

  const keepRecipeIds = {};
  const normalized = incomingLines.map(b => {
    const cid = String(b.Child_Item_ID).trim();
    const matched = existingForParent.find(e => String(e.data.Child_Item_ID) === cid);
    const rid = matched ? String(matched.data.Recipe_ID) : '';
    if (rid) keepRecipeIds[rid] = true;
    return {
      Recipe_ID: rid,
      Parent_Item_ID: parentItemId,
      Child_Item_ID: cid,
      Supply_Mode: b.Supply_Mode || matched?.data.Supply_Mode || 'COMPANY',
      Qty_Per_Unit: Math.max(1, Number(b.Qty_Per_Unit || 1)),
      Is_Optional: b.Is_Optional === true || String(b.Is_Optional).toUpperCase() === 'TRUE',
      Notes: String(b.Notes || '').trim()
    };
  });

  const toDelete = existingForParent.filter(e => !keepRecipeIds[e.data.Recipe_ID]);
  // Sheet row indexes must remain unchanged until all updates are applied.

  let nextBomNum = maxSeqNumDb_(db, 'BOM_Recipe', 'BOM');
  const saved = normalized.map(b => {
    let rid = b.Recipe_ID;
    if (!rid) {
      nextBomNum += 1;
      rid = 'BOM-' + pad3_(nextBomNum);
    }
    return upsertDbRow_(db, 'BOM_Recipe', { ...b, Recipe_ID: rid }, false);
  });
  deleteDbRows_(db,'BOM_Recipe',toDelete);
  return saved;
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
      if (vSheet.getRange('M3').getValue() === 'Local_Available') {
        vSheet.getRange(vr,10,1,2).setFormulas([['=Item_Master!I' + r,
          '=IF(F'+vr+'=FALSE,"非重点",IF(M'+vr+'<J'+vr+',"⚠️ 低于安全库存","✅ 正常"))']]);
      }
    }
  } catch (_) {}
}

// Sorting is display metadata only. Validate the whole batch before staging writes.
function saveSortPreferences_(db,p){
  const table='UI_Sort_Preference', seen=new Set();
  if(!Array.isArray(p.changes)||!p.changes.length)fail_('INVALID_INPUT','缺少排序内容');
  const records=p.changes.map(({key,ids,version})=>{
    if(typeof key!=='string'||! /^(orders|partners|bom-roots|bom-table|(?:lines|bom-children):[\w.-]+)$/.test(key)||seen.has(key))
      fail_('INVALID_INPUT','排序范围无效');
    seen.add(key);
    const [module,scope='']=key.split(':');
    const existing=db.tables[table].byId.get(key)?.data;
    if(Number(existing?.Record_Version||0)!==version)
      fail_('VERSION_CONFLICT','排序已由其他人更新，请刷新后核对：'+key);
    if(!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!id||id.length>180))
      fail_('INVALID_INPUT','排序编号无效或重复');
    const json=JSON.stringify(ids);
    if(json.length>48000)fail_('INVALID_INPUT','排序清单过长');
    return {Preference_ID:key,Module:module,Scope_ID:scope,Sort_Order_JSON:json,Record_Version:version};
  });
  for(const row of records)upsertDbRow_(db,table,row,true);
  return {sorted:records.length};
}

function saveEmployee_(db,p){
  const id=String(p.Employee_ID||'').trim();
  const old=id&&db.tables.Employee_Master.byId.get(id);
  if(id&&(!old||!Number(p.Record_Version)))fail_('VERSION_CONFLICT','员工资料已变化，请刷新');
  const row={Employee_ID:id||nextSeqIdDb_(db,'Employee_Master','EMP'),Record_Version:p.Record_Version};
  for(const k of ['Employee_Name','Department','Company','Phone','Sender_Address','Status']){
    row[k]=String(p[k]||'').trim();
    if(row[k].length>180||row[k].startsWith('='))fail_('INVALID_INPUT','请检查员工字段内容');
  }
  if(!row.Employee_Name||!['Active','Deprecated'].includes(row.Status))fail_('INVALID_INPUT','请核对员工姓名及状态');
  return {employee:upsertDbRow_(db,'Employee_Master',row,Boolean(id))};
}

function senderSnapshot_(p){
  const snapshot={};
  for(const k of ['Sender_Company','Sender_Name','Sender_Phone','Sender_Address']){
    snapshot[k]=String(p[k]||'').trim();
    if(snapshot[k].length>180||snapshot[k].startsWith('='))fail_('INVALID_INPUT','请检查送货方资料');
  }
  return snapshot;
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
  validateRecipe(p.Parent_Item_ID,[p],db.tables.BOM_Recipe.rows.map(e=>e.data).filter(r=>r.Recipe_ID!==p.Recipe_ID));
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

/* ==================== GAS 5.0 · 客户 PO / TMP 履约层 ==================== */

function normalizePoNo_(value) {
  return String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toUpperCase();
}

function isArchivedValue_(value) {
  return value === true || String(value || '').trim().toUpperCase() === 'TRUE';
}

function poLinesFor_(db, poId, activeOnly = true) {
  return db.tables.Customer_PO_Line.rows.map(r => r.data).filter(l =>
    String(l.PO_ID || '') === String(poId || '') &&
    (!activeOnly || String(l.Line_Status || 'Active') === 'Active')
  );
}

function poCommittedByLine_(db, poId, excludeOrderId = '') {
  const excluded = excludeOrderId instanceof Set ? excludeOrderId : new Set(excludeOrderId ? [String(excludeOrderId)] : []);
  const totals = new Map();
  const linesByOrder = new Map();
  for (const entry of db.tables.Order_Line.rows) {
    const l = entry.data;
    const oid = String(l.Order_ID || '');
    if (!linesByOrder.has(oid)) linesByOrder.set(oid, []);
    linesByOrder.get(oid).push(l);
  }
  for (const master of db.tables.Order_Master.rows) {
    const o = master.data;
    if (excluded.has(String(o.Order_ID || ''))) continue;
    if (String(o.PO_ID || '') !== String(poId || '')) continue;
    if (o.Order_Category !== 'SO_FORMAL') continue;
    for (const l of (linesByOrder.get(String(o.Order_ID)) || [])) {
      if (!l.PO_Line_ID) continue;
      const fulfilled = Math.max(0, Number(l.Fulfilled_Qty || 0));
      const requested = Math.max(0, Number(l.Requested_Qty || 0));
      const effective = o.Status === 'Cancelled' ? fulfilled : Math.max(requested, fulfilled);
      const key = String(l.PO_Line_ID);
      totals.set(key, (totals.get(key) || 0) + effective);
    }
  }
  return totals;
}

function appendPoChange_(db, eventType, sourcePoId, targetPoId, details) {
  return upsertDbRow_(db, 'PO_Change_Log', {
    Change_ID: nextSeqIdDb_(db, 'PO_Change_Log', 'PCL'),
    Event_Type: eventType,
    Source_PO_ID: sourcePoId || '',
    Target_PO_ID: targetPoId || '',
    Details_JSON: JSON.stringify(details || {}),
    Created_At: nowIso_(),
    Created_By: ACTOR
  }, false);
}

function validateCompany_(db, companyId) {
  const company = db.tables.Partner_Master.byId.get(String(companyId || ''))?.data;
  if (!company || isArchivedValue_(company.Is_Archived) || !['Customer', 'Both'].includes(company.Partner_Type))
    fail_('INVALID_INPUT', '请选择有效的客户公司（客户或双向伙伴）');
  return company;
}

function validatePoReference_(db, companyId, referencePoId, selfId) {
  const id = String(referencePoId || '').trim();
  if (!id) return '';
  if (id === String(selfId || '')) fail_('INVALID_INPUT', '参考 PO 不能指向当前订单自身');
  const ref = db.tables.Customer_PO.byId.get(id)?.data;
  if (!ref || ref.PO_Type !== 'FORMAL' || ref.Status !== 'Active' || isArchivedValue_(ref.Is_Archived))
    fail_('INVALID_INPUT', '参考 PO 必须是有效的正式 PO');
  if (String(ref.Company_ID || '') !== String(companyId || ''))
    fail_('INVALID_INPUT', '参考 PO 必须属于同一家公司');
  return id;
}

function nextTempPoNo_(db) {
  const ym = Utilities.formatDate(new Date(), 'Asia/Shanghai', 'yyMM');
  const prefix = 'TMP-' + ym + '-';
  let max = 0;
  for (const entry of db.tables.Customer_PO.rows) {
    const no = String(entry.data.PO_No || '');
    if (!no.startsWith(prefix)) continue;
    const n = Number(no.slice(prefix.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return prefix + String(max + 1).padStart(2, '0');
}

function saveCustomerPO_(db, p) {
  const raw = { ...(p.po || p) };
  const existingId = String(raw.PO_ID || '').trim();
  const oldEntry = existingId ? db.tables.Customer_PO.byId.get(existingId) : null;
  const old = oldEntry?.data || null;
  if (existingId && !old) fail_('INVALID_INPUT', '客户 PO 不存在，请刷新核对');
  if (old && (old.Status !== 'Active' || isArchivedValue_(old.Is_Archived)))
    fail_('INVALID_INPUT', '只有有效客户 PO 可以修改');
  const type = old ? old.PO_Type : String(raw.PO_Type || '').trim().toUpperCase();
  if (!['FORMAL', 'TEMP'].includes(type)) fail_('INVALID_INPUT', '请选择正式 PO 或临时订单');
  if (old && raw.PO_Type && String(raw.PO_Type).toUpperCase() !== old.PO_Type)
    fail_('INVALID_INPUT', '正式与临时的转换请使用转正或合并操作');
  const companyId = String(old ? old.Company_ID : raw.Company_ID || '').trim();
  if (old && raw.Company_ID && String(raw.Company_ID).trim() !== companyId)
    fail_('INVALID_INPUT', '订单归属公司不可直接修改，请保留原单并新建');
  validateCompany_(db, companyId);
  const projectId = String(raw.Project_ID ?? old?.Project_ID ?? '').trim();
  if (type === 'FORMAL' && !projectId) fail_('INVALID_INPUT', '正式 PO 必须填写归属项目');
  let poNo = old ? String(old.PO_No || '').trim() : '';
  if (type === 'FORMAL') {
    poNo = String(raw.PO_No ?? old?.PO_No ?? '').trim();
    const canonical = normalizePoNo_(poNo);
    if (!canonical) fail_('INVALID_INPUT', '请填写正式合同号 / 客户 PO 号');
    const duplicate = db.tables.Customer_PO.rows.some(r =>
      r.data.PO_ID !== existingId && r.data.PO_Type === 'FORMAL' &&
      String(r.data.Company_ID || '') === companyId && normalizePoNo_(r.data.PO_No) === canonical
    );
    if (duplicate) fail_('DUPLICATE_PO', '该公司已存在相同正式 PO 号，请直接引用原 PO 或核对号码');
  } else if (!old) poNo = nextTempPoNo_(db);
  const referencePoId = type === 'TEMP'
    ? validatePoReference_(db, companyId, raw.Reference_PO_ID ?? old?.Reference_PO_ID ?? '', existingId)
    : '';
  const incomingLines = Array.isArray(p.lines) ? p.lines : [];
  const activeIncoming = incomingLines.filter(l => String(l.Line_Status || 'Active') === 'Active');
  if (!activeIncoming.length) fail_('INVALID_INPUT', '白名单至少需要一项物料');
  const saved = upsertDbRow_(db, 'Customer_PO', {
    ...(old || {}),
    PO_ID: existingId || nextSeqIdDb_(db, 'Customer_PO', 'CPO'),
    Company_ID: companyId, PO_Type: type, PO_No: poNo, Project_ID: projectId,
    Reference_PO_ID: referencePoId, Resolved_PO_ID: old?.Resolved_PO_ID || '',
    Status: 'Active', Purpose_Background: String(raw.Purpose_Background ?? old?.Purpose_Background ?? '').trim(),
    Attachment_URL: String(raw.Attachment_URL ?? old?.Attachment_URL ?? '').trim(),
    Is_Archived: false
  }, Boolean(old));
  if (old && old.PO_Type === 'FORMAL' && old.PO_No !== saved.PO_No) {
    for (const entry of db.tables.Order_Master.rows) {
      if (String(entry.data.PO_ID || '') === saved.PO_ID)
        upsertDbRow_(db, 'Order_Master', { ...entry.data, External_Order_No: saved.PO_No }, false);
    }
  }
  const existingLines = poLinesFor_(db, saved.PO_ID, false);
  const committed = poCommittedByLine_(db, saved.PO_ID);
  const seenItems = new Set();
  const kept = new Set();
  for (const input of activeIncoming) {
    const itemId = String(input.Item_ID || '').trim();
    if (!itemId || seenItems.has(itemId)) fail_('INVALID_INPUT', '白名单物料不能为空或重复');
    seenItems.add(itemId);
    const item = db.tables.Item_Master.byId.get(itemId)?.data;
    if (!item || item.Item_Type === 'KIT') fail_('INVALID_INPUT', '白名单只能选择已建档的实物物料: ' + itemId);
    const qty = Number(input.Ordered_Qty);
    if (!Number.isSafeInteger(qty) || qty <= 0) fail_('INVALID_INPUT', itemId + ' 的授权数量必须是正整数');
    const planned = String(input.Planned_Date || '').trim();
    if (planned && !/^\d{4}-\d{2}-\d{2}$/.test(planned)) fail_('INVALID_INPUT', itemId + ' 的计划日期格式无效');
    let existing = input.PO_Line_ID ? db.tables.Customer_PO_Line.byId.get(String(input.PO_Line_ID))?.data : null;
    if (existing && existing.PO_ID !== saved.PO_ID) fail_('INVALID_INPUT', '白名单明细不属于当前客户 PO');
    if (!existing) existing = existingLines.find(l => l.Item_ID === itemId) || null;
    const lid = existing?.PO_Line_ID || nextSeqIdDb_(db, 'Customer_PO_Line', 'CPL');
    const used = Number(committed.get(lid) || 0);
    if (existing && existing.Item_ID !== itemId && used > 0)
      fail_('INVALID_INPUT', existing.Item_ID + ' 已被出货单占用或发出，不能换成其他物料');
    if (qty < used) fail_('PO_QUOTA_BELOW_COMMITTED', itemId + ' 已由出货单占用或发出 ' + used + '，授权量不能降到 ' + qty);
    upsertDbRow_(db, 'Customer_PO_Line', {
      ...(existing || {}), PO_Line_ID: lid, PO_ID: saved.PO_ID, Item_ID: itemId,
      Ordered_Qty: qty, Planned_Date: planned, Line_Status: 'Active',
      Notes: String(input.Notes ?? existing?.Notes ?? '').trim()
    }, false);
    kept.add(lid);
  }
  for (const line of existingLines) {
    if (String(line.Line_Status || 'Active') !== 'Active' || kept.has(line.PO_Line_ID)) continue;
    if (Number(committed.get(line.PO_Line_ID) || 0) > 0)
      fail_('PO_LINE_IN_USE', line.Item_ID + ' 已有出货单占用或历史发货，不能从白名单移除');
    upsertDbRow_(db, 'Customer_PO_Line', { ...line, Line_Status: 'Cancelled' }, false);
  }
  appendPoChange_(db, old ? 'UPDATE' : 'CREATE', saved.PO_ID, saved.PO_ID, {
    before: old ? { PO_Type: old.PO_Type, PO_No: old.PO_No, Project_ID: old.Project_ID, Reference_PO_ID: old.Reference_PO_ID } : null,
    after: { PO_Type: saved.PO_Type, PO_No: saved.PO_No, Project_ID: saved.Project_ID, Reference_PO_ID: saved.Reference_PO_ID },
    lines: poLinesFor_(db, saved.PO_ID, true).map(l => ({ PO_Line_ID: l.PO_Line_ID, Item_ID: l.Item_ID, Ordered_Qty: Number(l.Ordered_Qty), Planned_Date: l.Planned_Date }))
  });
  return { po: saved, lines: poLinesFor_(db, saved.PO_ID, true) };
}

function convertCustomerPO_(db, p) {
  const mode = String(p.mode || '').trim().toLowerCase();
  const sourceIds = Array.from(new Set((p.sourcePoIds || []).map(v => String(v || '').trim()).filter(Boolean)));
  if (!sourceIds.length) fail_('INVALID_INPUT', '请选择要转正或合并的临时订单');
  if (mode === 'promote' && sourceIds.length !== 1) fail_('INVALID_INPUT', '独立转正只能选择一张临时订单');
  if (!['promote', 'combine'].includes(mode)) fail_('INVALID_INPUT', '未知的转正方式');
  const sources = sourceIds.map(id => db.tables.Customer_PO.byId.get(id)?.data);
  if (sources.some(s => !s || s.PO_Type !== 'TEMP' || s.Status !== 'Active' || isArchivedValue_(s.Is_Archived)))
    fail_('INVALID_INPUT', '只有有效的临时订单可以转正或合并');
  if (new Set(sources.map(s => s.Company_ID)).size !== 1) fail_('INVALID_INPUT', '只能合并同一家公司的临时订单');
  const companyId = sources[0].Company_ID;
  validateCompany_(db, companyId);
  const now = nowIso_();
  if (mode === 'promote') {
    const source = sources[0];
    const official = String(p.officialPoNo || '').trim();
    const canonical = normalizePoNo_(official);
    if (!canonical) fail_('INVALID_INPUT', '请填写客户给出的正式 PO 号');
    const dup = db.tables.Customer_PO.rows.some(r => r.data.PO_ID !== source.PO_ID && r.data.PO_Type === 'FORMAL' &&
      String(r.data.Company_ID) === String(companyId) && normalizePoNo_(r.data.PO_No) === canonical);
    if (dup) fail_('DUPLICATE_PO', '该公司已有相同正式 PO 号，请选择并入已有正式单');
    const projectId = String(p.projectId || source.Project_ID || '').trim();
    if (!projectId) fail_('INVALID_INPUT', '独立转正为正式 PO 前必须填写归属项目');
    const saved = upsertDbRow_(db, 'Customer_PO', { ...source, PO_Type: 'FORMAL', PO_No: official, Project_ID: projectId, Reference_PO_ID: '', Status: 'Active' }, false);
    let movedOrders = 0;
    for (const entry of db.tables.Order_Master.rows) {
      if (String(entry.data.PO_ID || '') !== source.PO_ID) continue;
      upsertDbRow_(db, 'Order_Master', { ...entry.data, External_Order_No: official, Contract_Company_ID: companyId }, false);
      movedOrders += 1;
    }
    appendPoChange_(db, 'PROMOTE', source.PO_ID, saved.PO_ID, {
      oldPoNo: source.PO_No, newPoNo: official, oldType: 'TEMP', newType: 'FORMAL', previousReference: source.Reference_PO_ID || '', movedOrders
    });
    return { po: saved, lines: poLinesFor_(db, saved.PO_ID, true), mode, movedOrders };
  }
  let targetId = String(p.targetPoId || '').trim();
  let target = targetId ? db.tables.Customer_PO.byId.get(targetId)?.data : null;
  if (targetId) {
    if (!target || target.PO_Type !== 'FORMAL' || target.Status !== 'Active' || isArchivedValue_(target.Is_Archived))
      fail_('INVALID_INPUT', '目标必须是有效的正式 PO');
    if (String(target.Company_ID) !== String(companyId)) fail_('INVALID_INPUT', '来源与目标必须属于同一家公司');
    if (sourceIds.includes(targetId)) fail_('INVALID_INPUT', '目标正式 PO 不能同时作为临时来源');
  } else {
    const official = String(p.officialPoNo || '').trim();
    const canonical = normalizePoNo_(official);
    if (!canonical) fail_('INVALID_INPUT', '合并为新正式 PO 时必须填写正式 PO 号');
    if (db.tables.Customer_PO.rows.some(r => r.data.PO_Type === 'FORMAL' && String(r.data.Company_ID) === String(companyId) && normalizePoNo_(r.data.PO_No) === canonical))
      fail_('DUPLICATE_PO', '该公司已有相同正式 PO 号，请选择并入已有正式单');
    const distinctProjects = Array.from(new Set(sources.map(s => String(s.Project_ID || '').trim()).filter(Boolean)));
    const projectId = String(p.projectId || (distinctProjects.length === 1 ? distinctProjects[0] : '') || '').trim();
    if (!projectId) fail_('INVALID_INPUT', '合并为新正式 PO 时必须指定归属项目');
    targetId = nextSeqIdDb_(db, 'Customer_PO', 'CPO');
    target = upsertDbRow_(db, 'Customer_PO', {
      PO_ID: targetId, Company_ID: companyId, PO_Type: 'FORMAL', PO_No: official, Project_ID: projectId,
      Reference_PO_ID: '', Resolved_PO_ID: '', Status: 'Active', Purpose_Background: String(p.purpose || '').trim(),
      Attachment_URL: String(p.attachmentUrl || '').trim(), Is_Archived: false
    }, false);
    appendPoChange_(db, 'CREATE', targetId, targetId, { via: 'COMBINE', PO_No: official, Company_ID: companyId });
  }
  const targetLines = poLinesFor_(db, targetId, false);
  const targetByItem = new Map(targetLines.map(l => [l.Item_ID, l]));
  const mapping = new Map();
  for (const source of sources) {
    for (const line of poLinesFor_(db, source.PO_ID, true)) {
      let dst = targetByItem.get(line.Item_ID);
      if (!dst) {
        dst = upsertDbRow_(db, 'Customer_PO_Line', {
          PO_Line_ID: nextSeqIdDb_(db, 'Customer_PO_Line', 'CPL'), PO_ID: targetId, Item_ID: line.Item_ID,
          Ordered_Qty: Number(line.Ordered_Qty || 0), Planned_Date: line.Planned_Date || '', Line_Status: 'Active', Notes: line.Notes || ''
        }, false);
        targetByItem.set(line.Item_ID, dst);
      } else {
        const prior = String(dst.Line_Status || 'Active') === 'Active' ? Number(dst.Ordered_Qty || 0) : 0;
        const earliest = [dst.Planned_Date, line.Planned_Date].filter(Boolean).sort()[0] || '';
        dst = upsertDbRow_(db, 'Customer_PO_Line', { ...dst, Ordered_Qty: prior + Number(line.Ordered_Qty || 0), Planned_Date: earliest, Line_Status: 'Active' }, false);
        targetByItem.set(line.Item_ID, dst);
      }
      mapping.set(source.PO_ID + '|' + line.Item_ID, dst.PO_Line_ID);
    }
  }
  target = db.tables.Customer_PO.byId.get(targetId).data;
  const moved = [];
  for (const source of sources) {
    const movedOrders = [];
    for (const entry of db.tables.Order_Master.rows) {
      if (String(entry.data.PO_ID || '') !== source.PO_ID) continue;
      const oid = entry.data.Order_ID;
      let mappedLines = 0;
      for (const lineEntry of db.tables.Order_Line.rows) {
        if (String(lineEntry.data.Order_ID || '') !== String(oid)) continue;
        const dstLine = mapping.get(source.PO_ID + '|' + lineEntry.data.Item_ID);
        if (!dstLine) fail_('INVALID_INPUT', '来源明细缺少可转移的目标: ' + lineEntry.data.Item_ID);
        upsertDbRow_(db, 'Order_Line', { ...lineEntry.data, PO_Line_ID: dstLine }, false);
        mappedLines += 1;
      }
      upsertDbRow_(db, 'Order_Master', { ...entry.data, PO_ID: targetId, External_Order_No: target.PO_No, Contract_Company_ID: companyId }, false);
      movedOrders.push(oid);
      moved.push(oid);
    }
    for (const lineEntry of db.tables.Customer_PO_Line.rows) {
      if (String(lineEntry.data.PO_ID || '') === source.PO_ID && String(lineEntry.data.Line_Status || 'Active') === 'Active')
        patchDbCells_(db, 'Customer_PO_Line', lineEntry, { Line_Status: 'Transferred' });
    }
    const archived = upsertDbRow_(db, 'Customer_PO', { ...source, Status: 'Merged', Resolved_PO_ID: targetId }, false);
    appendPoChange_(db, 'MERGE', source.PO_ID, targetId, {
      sourcePoNo: source.PO_No, targetPoNo: target.PO_No, movedOrders,
      lines: poLinesFor_(db, source.PO_ID, false).filter(l => l.Line_Status === 'Transferred').map(l => ({ Item_ID: l.Item_ID, Ordered_Qty: Number(l.Ordered_Qty), targetPoLineId: mapping.get(source.PO_ID + '|' + l.Item_ID) }))
    });
  }
  return { po: db.tables.Customer_PO.byId.get(targetId).data, lines: poLinesFor_(db, targetId, true), mode, movedOrders: moved };
}

/**
 * Assign existing unbound formal sales orders to one company-owned PO/TMP.
 * Accounting ownership comes from Customer_PO.Company_ID; Order_Master.Partner_ID
 * stays the planned delivery party and is never rewritten to the contract company.
 */
function assignOrdersToCustomerPO_(db, p) {
  const poId=String(p.poId||'').trim();
  const orderIds=Array.from(new Set((p.orderIds||[]).map(v=>String(v||'').trim()).filter(Boolean)));
  if(!poId||!orderIds.length)fail_('INVALID_INPUT','请选择客户 PO 和待分配的历史订单');
  const po=db.tables.Customer_PO.byId.get(poId)?.data;
  if(!po||!['FORMAL','TEMP'].includes(po.PO_Type)||po.Status!=='Active'||isArchivedValue_(po.Is_Archived))
    fail_('INVALID_INPUT','请选择有效的客户 PO 或临时订单');
  validateCompany_(db,po.Company_ID);
  const whitelist=new Map(poLinesFor_(db,poId,true).map(l=>[l.Item_ID,l]));
  const linesByOrder=new Map();
  for(const entry of db.tables.Order_Line.rows){
    const oid=String(entry.data.Order_ID||'');
    if(!linesByOrder.has(oid))linesByOrder.set(oid,[]);
    linesByOrder.get(oid).push(entry.data);
  }
  const targets=[],skipped=[];
  for(const oid of orderIds){
    const order=db.tables.Order_Master.byId.get(oid)?.data;
    if(!order)fail_('INVALID_INPUT','找不到历史订单 '+oid);
    if(order.Order_Category!=='SO_FORMAL'||order.Status==='Cancelled')
      fail_('INVALID_INPUT',oid+' 不是有效的正式客户订单，不能分配客户 PO');
    if(order.PO_ID){
      if(order.PO_ID===poId){skipped.push(oid);continue;}
      fail_('INVALID_INPUT',oid+' 已绑定其他客户 PO，不能直接改绑');
    }
    if(order.Contract_Company_ID&&order.Contract_Company_ID!==po.Company_ID)
      fail_('INVALID_INPUT',oid+' 的契约公司与目标 PO 不一致');
    const delivery=db.tables.Partner_Master.byId.get(String(order.Partner_ID||''))?.data;
    if(!delivery||isArchivedValue_(delivery.Is_Archived)||delivery.Partner_Type==='Internal_Loc')
      fail_('INVALID_INPUT',oid+' 缺少有效的交付对象');
    const active=(linesByOrder.get(oid)||[]).filter(l=>String(l.Line_Status||'')!=='Cancelled');
    if(!active.length)fail_('INVALID_INPUT',oid+' 没有可作为履约依据的有效明细');
    for(const line of active){
      if(!whitelist.has(line.Item_ID))
        fail_('PO_ITEM_NOT_ALLOWED',oid+' 的 '+line.Item_ID+' 不在 '+po.PO_No+' 白名单中');
    }
    targets.push(order);
  }
  if(!targets.length)return {po,assigned:[],skipped,orders:skipped.map(id=>db.tables.Order_Master.byId.get(id).data)};
  const newIds=new Set(targets.map(o=>o.Order_ID));
  const other=poCommittedByLine_(db,poId,newIds);
  const proposed=new Map();
  for(const order of targets){
    for(const line of (linesByOrder.get(order.Order_ID)||[]).filter(l=>String(l.Line_Status||'')!=='Cancelled')){
      const wl=whitelist.get(line.Item_ID);
      proposed.set(wl.PO_Line_ID,(proposed.get(wl.PO_Line_ID)||0)+Math.max(Number(line.Requested_Qty||0),Number(line.Fulfilled_Qty||0)));
    }
  }
  for(const [itemId,wl] of whitelist){
    const total=Number(other.get(wl.PO_Line_ID)||0)+Number(proposed.get(wl.PO_Line_ID)||0);
    if(total>Number(wl.Ordered_Qty||0))
      fail_('PO_QUOTA_EXCEEDED',itemId+' 分配后合计 '+total+'，超过 '+po.PO_No+' 授权量 '+wl.Ordered_Qty);
  }
  const assigned=[];
  for(const order of targets){
    upsertDbRow_(db,'Order_Master',{
      ...order,PO_ID:poId,Contract_Company_ID:po.Company_ID,External_Order_No:po.PO_No
    },false);
    for(const line of linesByOrder.get(order.Order_ID)||[]){
      const wl=whitelist.get(line.Item_ID);
      if(wl)upsertDbRow_(db,'Order_Line',{...line,PO_Line_ID:wl.PO_Line_ID},false);
    }
    assigned.push(order.Order_ID);
  }
  appendPoChange_(db,'ASSIGN_ORDERS',poId,poId,{
    contractCompany:po.Company_ID,assigned,skipped,
    deliveryParties:Object.fromEntries(targets.map(o=>[o.Order_ID,o.Partner_ID||''])),
    lines:Array.from(proposed,([poLineId,qty])=>({poLineId,committed:qty}))
  });
  return {po,assigned,skipped,orders:assigned.concat(skipped).map(id=>db.tables.Order_Master.byId.get(id).data)};
}

/**
 * 复合建单事务：支持在同一锁和同一次 batchUpdate 中完成
 * inlinePartner + inlineContact + Order_Master + 多行 Order_Line + convertFromOrderId 源单自动关闭
 */
function saveOrder_(db, p) {
  const rawOrd = { ...(p.order || p) };
  const allowedPartnerRoles = cat => ({
    SO_FORMAL:['Customer','Supplier','Both'], RD_SAMPLE:['Customer','Supplier','Both'],
    PO_SUPPLIER:['Supplier','Both'], PO_ADHOC:['Supplier','Both'], SUBCONTRACT:['Supplier','Both']
  })[cat] || [];
  const roles=allowedPartnerRoles(rawOrd.Order_Category);
  if(p.inlinePartner&&p.inlinePartner.Partner_Name&&roles.length&&!roles.includes(p.inlinePartner.Partner_Type||'Customer'))
    fail_('INVALID_INPUT','当前单据方向不能选择该商业角色的新伙伴');
  if(rawOrd.Order_Category==='INTERNAL'){
    internalDestination_(db,rawOrd.Partner_ID);
    if(!String(rawOrd.Our_DRI||'').trim()||p.inlinePartner||p.inlineContact)
      fail_('INVALID_INPUT','内部领用须指定领用人，不能新增外部伙伴或联系人');
    rawOrd.Contact_ID='';
  }
  let createdPartner = null;
  let createdContact = null;

  if (p.inlinePartner && p.inlinePartner.Partner_Name) {
    const pRes = savePartner_(db, p.inlinePartner);
    createdPartner = pRes.partner;
    rawOrd.Partner_ID = createdPartner.Partner_ID;
  }

  if(roles.length){
    const rolePartner=db.tables.Partner_Master.byId.get(String(rawOrd.Partner_ID||''))?.data;
    if(!rolePartner||isArchivedValue_(rolePartner.Is_Archived)||!roles.includes(String(rolePartner.Partner_Type||'')))
      fail_('INVALID_INPUT','交易对手的商业角色与当前单据方向不符，请重新选择');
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
  const old = db.tables.Order_Master.byId.get(existingId)?.data;
  const defaultSenderId=String(orderRec.Default_Sender_Employee_ID||'').trim();
  const outboundDispatch=['SO_FORMAL','RD_SAMPLE'].includes(orderRec.Order_Category);
  if(outboundDispatch&&!defaultSenderId)fail_('INVALID_INPUT','请选择默认发货人');
  if(defaultSenderId){
    const senderEmployee=db.tables.Employee_Master.byId.get(defaultSenderId)?.data;
    if(!senderEmployee||senderEmployee.Status!=='Active'||String(senderEmployee.Is_Archived).toLowerCase()==='true')fail_('INVALID_INPUT','默认发货人不存在、已停用或已归档，请重新选择');
    orderRec.Default_Sender_Employee_ID=defaultSenderId;
  }else orderRec.Default_Sender_Employee_ID='';
  if(old?.Order_Category==='PRODUCTION' || orderRec.Order_Category==='PRODUCTION'){
    if(!db.useApi)fail_('INVALID_INPUT','生产业务需要 Sheets API');
    if(old && (orderRec.Order_Category!=='PRODUCTION'||!['INTERNAL','PRODUCTION'].includes(old.Order_Category)||
      old.Status!=='Open'||db.tables.Inventory_Ledger.rows.some(e=>e.data.Ref_Order_ID===existingId&&/^60/.test(e.data.Movement_Type))||
      db.tables.Order_Line.rows.some(e=>e.data.Order_ID===existingId&&Number(e.data.Fulfilled_Qty))))
      fail_('INVALID_INPUT','仅未执行内部单可转生产单，领料后请走生产管理');
    const loc=orderRec.Production_Location||'产线仓';
    if(!validProductionLocation_(db,loc))fail_('INVALID_INPUT','请选择启用的产线仓');
    if((p.lines||[]).some(l=>Number(l.Fulfilled_Qty||0)||l.Line_Status==='Done'||db.tables.Item_Master.byId.get(l.Item_ID)?.data.Item_Type==='KIT'))
      fail_('INVALID_INPUT','请使用实际物料，生产进度由领料流水计算');
    Object.assign(orderRec,{Production_Location:loc,Production_Status:'待领料',Closed_Date:'',Partner_ID:'',Contact_ID:'',
      Status:orderRec.Status==='Cancelled'?'Cancelled':'Open'});
  }
  if (old && old.Order_Category !== orderRec.Order_Category && [old.Order_Category,orderRec.Order_Category].includes('SUBCONTRACT'))
    fail_('INVALID_INPUT','请单独创建委外加工单，不可切换原单类型');
  if (orderRec.Order_Category === 'SUBCONTRACT' && !orderRec.Partner_ID) fail_('INVALID_INPUT','请选择加工商');
  if (old?.Order_Category === 'SUBCONTRACT') {
    const history = db.tables.Inventory_Ledger.rows.filter(e => e.data.Ref_Order_ID === existingId && /^50[1-5]_/.test(e.data.Movement_Type));
    if (history.length && (orderRec.Partner_ID !== old.Partner_ID || orderRec.Order_Category !== old.Order_Category))
      fail_('INVALID_INPUT','已有委外流水，不能变更加工商或单据类型');
    if (history.some(e => e.data.Custodian_Partner_ID) &&
        history.reduce((n,e) => n + (e.data.Custodian_Partner_ID ? Number(e.data.Qty_Delta) : 0),0) > 0 &&
        (String(orderRec.Is_Archived).toLowerCase() === 'true' || orderRec.Status === 'Cancelled'))
      fail_('INVALID_INPUT','请先处理委外余料');
    for (const l of p.lines || []) {
      const prev = db.tables.Order_Line.byId.get(l.Order_Line_ID)?.data;
      if (prev && history.some(e => e.data.Ref_Order_Line_ID === l.Order_Line_ID) &&
          (l.Item_ID !== prev.Item_ID || Number(l.Fulfilled_Qty || 0) !== Number(prev.Fulfilled_Qty) || l.Requested_Qty < Number(prev.Fulfilled_Qty)))
        fail_('INVALID_INPUT','已有委外流水，请刷新并保留原物料及履约数量');
    }
  }
  if (orderRec.Is_Archived === true || String(orderRec.Is_Archived).toUpperCase() === 'TRUE') {
    orderRec.Is_Archived = true;
    return { order: upsertDbRow_(db, 'Order_Master', orderRec, false), lines: [] };
  }
  const contactId=String(orderRec.Contact_ID||'').trim();
  if(contactId&&!['INTERNAL','PRODUCTION'].includes(orderRec.Order_Category)){
    const contact=db.tables.Contact_Master.byId.get(contactId)?.data;
    if(!contact||isArchivedValue_(contact.Is_Archived)||String(contact.Partner_ID||'')!==String(orderRec.Partner_ID||''))
      fail_('INVALID_INPUT','所选联系人不属于当前交付对象，请重新选择联系人');
  }
  if (!orderRec.Order_Category) fail_('INVALID_INPUT', '单据类型不能为空');
  if (!orderRec.Status) orderRec.Status = 'Open';
  const poEnforced = db.tables.Customer_PO.rows.length > 0;
  let customerPo = null;
  let legacyUnbound = false;
  if (old?.PO_ID && orderRec.Order_Category !== 'SO_FORMAL')
    fail_('INVALID_INPUT', '已绑定客户 PO 的出货单不能切换为其他单据类型');
  if (orderRec.Order_Category === 'SO_FORMAL') {
    const requestedPoId = String(orderRec.PO_ID || old?.PO_ID || '').trim();
    if (old?.PO_ID && requestedPoId && requestedPoId !== old.PO_ID)
      fail_('INVALID_INPUT', '已建立的出货单不能直接换绑另一张客户 PO，请保留历史并新建出货单');
    if (requestedPoId) {
      customerPo = db.tables.Customer_PO.byId.get(requestedPoId)?.data;
      if (!customerPo || customerPo.PO_Type !== 'FORMAL' && customerPo.PO_Type !== 'TEMP' ||
          customerPo.Status !== 'Active' || isArchivedValue_(customerPo.Is_Archived))
        fail_('INVALID_INPUT', '请选择有效的正式 PO 或临时订单');
      const deliveryPartner=db.tables.Partner_Master.byId.get(String(orderRec.Partner_ID||''))?.data;
      if(!deliveryPartner||isArchivedValue_(deliveryPartner.Is_Archived)||deliveryPartner.Partner_Type==='Internal_Loc')
        fail_('INVALID_INPUT','请选择有效的交付对象；签约公司由客户 PO 确定');
      orderRec.PO_ID = customerPo.PO_ID;
      orderRec.External_Order_No = customerPo.PO_No;
      orderRec.Contract_Company_ID = customerPo.Company_ID;
    } else {
      legacyUnbound = Boolean(old && old.Order_Category === 'SO_FORMAL' && !old.PO_ID) || !poEnforced;
      if (!legacyUnbound) fail_('PO_REQUIRED', '正式客户出货单必须绑定一张已有的正式 PO 或临时订单');
      orderRec.PO_ID = old?.PO_ID || '';
      orderRec.Contract_Company_ID = old?.Contract_Company_ID || '';
    }
  } else if (orderRec.Order_Category !== 'SO_FORMAL') {
    orderRec.PO_ID = old?.PO_ID || orderRec.PO_ID || '';
    orderRec.Contract_Company_ID = old?.Contract_Company_ID || '';
  }
  const savedOrder = upsertDbRow_(db, 'Order_Master', orderRec, Boolean(existingId));

  const lines = Array.isArray(p.lines) ? p.lines : [];
  let nextOlNum = maxSeqNumDb_(db, 'Order_Line', 'OL');
  const poLineByItem = customerPo ? new Map(poLinesFor_(db, customerPo.PO_ID, true).map(l => [l.Item_ID, l])) : new Map();
  const prepared = lines.map(line => {
    const originalLine = line.Order_Line_ID ? db.tables.Order_Line.byId.get(String(line.Order_Line_ID))?.data : null;
    if (originalLine && originalLine.Order_ID !== savedOrder.Order_ID) fail_('INVALID_INPUT', '明细不属于此单');
    const legacySpec=String(originalLine?.Spec_Variant||'').trim(),proposedSpec=String(line.Spec_Variant||'').trim();
    if(originalLine?proposedSpec&&proposedSpec!==legacySpec:Boolean(proposedSpec))
      fail_('INVALID_INPUT','旧规格微变体已停用：新订单不能填写，历史明细只能保留原只读备注');
    const itemId = String(line.Item_ID || '').trim();
    const fulfilled = originalLine ? Math.max(0, Number(originalLine.Fulfilled_Qty || 0)) : 0;
    if (originalLine && fulfilled > 0 && itemId !== originalLine.Item_ID)
      fail_('INVALID_INPUT', '已有实际发货的明细不能更换物料');
    const whitelist = customerPo ? poLineByItem.get(itemId) : null;
    if (customerPo && !whitelist)
      fail_('PO_ITEM_NOT_ALLOWED', itemId + ' 不在 ' + customerPo.PO_No + ' 的白名单中，请转临时订单或先修订 PO');
    const requested = Math.max(0, Number(line.Requested_Qty || 0));
    return { line, originalLine, itemId, fulfilled, requested, whitelist };
  });
  if (customerPo) {
    const otherCommitted = poCommittedByLine_(db, customerPo.PO_ID, savedOrder.Order_ID);
    const proposed = new Map();
    const add = (poLineId, qty) => proposed.set(poLineId, (proposed.get(poLineId) || 0) + Math.max(0, Number(qty || 0)));
    for (const row of prepared) {
      if (!row.whitelist) continue;
      add(row.whitelist.PO_Line_ID, orderRec.Status === 'Cancelled' ? row.fulfilled : Math.max(row.requested, row.fulfilled));
    }
    const editedIds = new Set(prepared.map(r => r.originalLine?.Order_Line_ID).filter(Boolean));
    for (const entry of db.tables.Order_Line.rows) {
      const l = entry.data;
      if (String(l.Order_ID || '') !== String(savedOrder.Order_ID) || editedIds.has(l.Order_Line_ID) || !l.PO_Line_ID) continue;
      const fulfilled = Math.max(0, Number(l.Fulfilled_Qty || 0));
      add(l.PO_Line_ID, orderRec.Status === 'Cancelled' ? fulfilled : Math.max(Number(l.Requested_Qty || 0), fulfilled));
    }
    for (const whitelist of poLineByItem.values()) {
      const cap = Number(whitelist.Ordered_Qty || 0);
      const other = Number(otherCommitted.get(whitelist.PO_Line_ID) || 0);
      const total = other + Number(proposed.get(whitelist.PO_Line_ID) || 0);
      if (total > cap)
        fail_('PO_QUOTA_EXCEEDED', whitelist.Item_ID + ' 超出 ' + customerPo.PO_No + ' 授权量：上限 ' + cap + '，其他出货单已占用/发出 ' + other + '，本次后合计 ' + total);
    }
  }
  const savedLines = lines.map(line => {
    let lid = line.Order_Line_ID;
    if (!lid) {
      nextOlNum += 1;
      lid = 'OL-' + pad3_(nextOlNum);
    }
    const originalLine=db.tables.Order_Line.byId.get(lid)?.data;
    if(originalLine && originalLine.Order_ID!==savedOrder.Order_ID)fail_('INVALID_INPUT','明细不属于此单');
    if (savedOrder.Order_Category === 'SUBCONTRACT' && line.Line_Status !== 'Cancelled') {
      if (!db.useApi) fail_('INVALID_INPUT','冻结配方需要 Sheets API');
      const previous = db.tables.Order_Line.byId.get(lid)?.data;
      if (Number(line.Fulfilled_Qty||0)!==Number(previous?.Fulfilled_Qty||0))
        fail_('INVALID_INPUT','委外完成数量由收货流水更新');
      const snapshot = db.tables.Subcontract_BOM.byId.get(lid)?.data;
      if ((previous && previous.Order_ID !== savedOrder.Order_ID) || (snapshot && snapshot.Item_ID !== line.Item_ID))
        fail_('INVALID_INPUT','委外明细已冻结，请新增明细');
      if (!snapshot) {
        if (db.tables.Inventory_Ledger.rows.some(e=>e.data.Ref_Order_Line_ID===lid))
          fail_('INVALID_INPUT','历史单已发料，需先核对原始配方，不能套用当前 BOM');
        const recipe = db.tables.BOM_Recipe.rows.map(e=>e.data).filter(r=>r.Parent_Item_ID===line.Item_ID);
        if (!recipe.length || recipe.some(r=>!Number.isSafeInteger(Number(r.Qty_Per_Unit)) || Number(r.Qty_Per_Unit)<1 || !['COMPANY','SUPPLIER'].includes(r.Supply_Mode||'COMPANY')))
          fail_('INVALID_INPUT','请先配置有效的委外成品 BOM');
        if(!recipe.some(r=>String(r.Is_Optional).toLowerCase()!=='true'&&(r.Supply_Mode||'COMPANY')==='COMPANY'))
          fail_('INVALID_INPUT','委外成品 BOM 至少需要一个我司供料必选子件');
        upsertDbRow_(db,'Subcontract_BOM',{Order_Line_ID:lid,Item_ID:line.Item_ID,Recipe_JSON:JSON.stringify(recipe)},false);
      }
    }
    const prevOrig = originalLine && originalLine.Original_Requested_Qty !== '' && originalLine.Original_Requested_Qty != null
      ? Number(originalLine.Original_Requested_Qty)
      : (line.Original_Requested_Qty !== '' && line.Original_Requested_Qty != null ? Number(line.Original_Requested_Qty) : '');
    const whitelist = customerPo ? poLineByItem.get(String(line.Item_ID || '').trim()) : null;
    const nextFul = originalLine ? Math.max(0, Number(originalLine.Fulfilled_Qty || 0)) : 0;
    const nextReq = Math.max(0, Number(line.Requested_Qty || 0));
    const nextStatus = line.Line_Status === 'Cancelled' ? 'Cancelled' : (nextFul >= nextReq && nextReq > 0 ? 'Done' : (nextFul > 0 ? 'Partial' : 'Open'));
    const lRec = {
      ...line,
      Order_Line_ID: lid,
      Order_ID: savedOrder.Order_ID,
      Spec_Variant: originalLine?.Spec_Variant || '',
      Requested_Qty: nextReq,
      Fulfilled_Qty: nextFul,
      Line_Status: nextStatus,
      Line_Type:originalLine?.Line_Type||'ORIGINAL',
      Parent_Order_Line_ID:originalLine?.Parent_Order_Line_ID||'',
      Original_Requested_Qty: prevOrig,
      PO_Line_ID: customerPo ? whitelist?.PO_Line_ID || '' : (originalLine?.PO_Line_ID || '')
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
      Lot_Spec_Tag: cleanLotTag_(it.Lot_Spec_Tag),
      Qty: Math.abs(Number(it.Qty || 0)),
      Location_Holder: it.Location_Holder || p.Location_Holder || '主仓库',
      Ref_Order_ID: it.Ref_Order_ID || p.Ref_Order_ID || '',
      Ref_Order_Line_ID: it.Ref_Order_Line_ID || p.Ref_Order_Line_ID || '',
      Unit_Cost: it.Unit_Cost !== undefined ? it.Unit_Cost : (p.Unit_Cost || ''),
      Structured_Receipt: it.Structured_Receipt === true,
      Receipt_Note: String(it.Receipt_Note || '').trim(),
      Variant_ID: String(it.Variant_ID || '').trim(), Source_ID: String(it.Source_ID || '').trim(),
      Lot_ID: String(it.Lot_ID || '').trim(), Vendor_Lot: String(it.Vendor_Lot || '').trim(),
      Vendor_Date: String(it.Vendor_Date || '').trim(), Vendor_Date_Type: String(it.Vendor_Date_Type || '').trim()
    })).filter(it => it.Item_ID && it.Qty > 0);
  }
  const singleQty = Math.abs(Number(p.Qty || 0));
  if (!p.Item_ID || singleQty <= 0) return [];
  return [{
    Item_ID: p.Item_ID,
    Lot_Spec_Tag: cleanLotTag_(p.Lot_Spec_Tag),
    Qty: singleQty,
    Location_Holder: p.Location_Holder || '主仓库',
    Ref_Order_ID: p.Ref_Order_ID || '',
    Ref_Order_Line_ID: p.Ref_Order_Line_ID || '',
    Unit_Cost: p.Unit_Cost || '',
    Structured_Receipt: p.Structured_Receipt === true,
    Receipt_Note: String(p.Receipt_Note || '').trim(),
    Variant_ID: String(p.Variant_ID || '').trim(), Source_ID: String(p.Source_ID || '').trim(),
    Lot_ID: String(p.Lot_ID || '').trim(), Vendor_Lot: String(p.Vendor_Lot || '').trim(),
    Vendor_Date: String(p.Vendor_Date || '').trim(), Vendor_Date_Type: String(p.Vendor_Date_Type || '').trim()
  }];
}

// Shared with GAS. Validate the complete receipt before writing any rows.
function checkReceipt(data,p){
  const items=Array.isArray(p.Items)?p.Items:[p];
  if(!items.length)throw Error('请添加收料物料');
  const totals=new Map();
  for(const item of items){
    const qty=Number(item.Qty);
    if(!item.Item_ID||!Number.isSafeInteger(qty)||qty<=0)throw Error('请核对入库物料和数量，数量须为正整数');
    const id=item.Ref_Order_Line_ID, orderId=item.Ref_Order_ID;
    if(items.length>1&&((p.Ref_Order_Line_ID&&!id)||(p.Ref_Order_ID&&!orderId)))
      throw Error('多行入库请逐行核对采购关联，未关联行请勿继承首行单号');
    const lineId=id||p.Ref_Order_Line_ID, oid=orderId||p.Ref_Order_ID;
    if(!lineId&&!oid)continue;
    if(!['101_PO_IN','102_FREE_IN'].includes(p.Movement_Type||'101_PO_IN'))throw Error('退回入库不能计入采购到货，请先解除关联');
    const order=data.Order_Master.find(o=>o.Order_ID===oid);
    const line=data.Order_Line.find(l=>l.Order_Line_ID===lineId);
    if(!order||!['PO_SUPPLIER','PO_ADHOC'].includes(order.Order_Category)||!line||
      line.Order_ID!==oid||line.Item_ID!==item.Item_ID||
      [order.Status,line.Line_Status].some(s=>['Done','Cancelled'].includes(s))||
      [order,line].some(r=>String(r.Is_Archived).toLowerCase()==='true'))
      throw Error('采购单、明细或物料不匹配，或该行已收齐、已取消，请刷新核对');
    if(order.Partner_ID&&order.Partner_ID!==p.Partner_ID)throw Error('来料方与采购单不一致，请核对供应商');
    const total=(totals.get(lineId)||0)+qty;
    const pending=Number(line.Requested_Qty)-Number(line.Fulfilled_Qty||0);
    if(!(total<=pending))throw Error(oid+' · '+lineId+' 待收 '+pending+'，本次合计 '+total+'，请核对是否重复入库');
    totals.set(lineId,total);
  }
}

function recordInbound_(db, p) {
  if (/^5/.test(p.Movement_Type)) fail_('INVALID_INPUT','请从委外单操作');
  const data={Order_Master:db.tables.Order_Master.rows.map(r=>r.data),Order_Line:db.tables.Order_Line.rows.map(r=>r.data)};
  try{checkReceipt(data,p)}catch(e){fail_('INVALID_INPUT',e.message)}
  const items = normalizeParcelItems_(p);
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
    Lot_Spec_Tag: it.Structured_Receipt ? '' : it.Lot_Spec_Tag,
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
  const inboundLinks = appendInboundTraces_(db,items,ledger,p);
  items.forEach(it => {
    if (it.Ref_Order_Line_ID) updateOrderLineFulfilledDb_(db, it.Ref_Order_Line_ID, it.Qty);
  });
  return { shipment, ledger, ...(inboundLinks.length?{inboundLinks}:{}) };
}

// Structured receiving fields are captured only here, alongside the physical receipt row.
function appendInboundTraces_(db,items,ledger,p){
  const data=exportDbSnapshot_(db).data,links=[],now=nowIso_();
  const clean=v=>String(v??'').trim();
  const bad=message=>fail_('INVALID_INPUT',message);
  for(let i=0;i<items.length;i++){
    const it=items[i];
    if(!it.Structured_Receipt)continue;
    const item=data.Item_Master.find(r=>r.Item_ID===it.Item_ID);
    if(!item||item.Item_Type==='KIT'||item.Is_Archived)bad('入库字段只能登记在有效实物料号上');
    const policy=(data.Item_Lot_Policy||[]).find(r=>r.Item_ID===it.Item_ID);
    const open=!policy||policy.Enabled!==false;
    const allowed=name=>open&&(!policy||policy[name]!==false);
    const note=clean(it.Receipt_Note);
    if(note.length>1000)bad(it.Item_ID+' 入库备注不能超过 1000 字符');
    if(note&&!allowed('Note_Enabled'))bad(it.Item_ID+' 当前料号未启用来料备注字段');
    if(it.Variant_ID&&!allowed('Variant_Enabled'))bad(it.Item_ID+' 当前料号未启用配置字段');
    if(it.Source_ID&&!allowed('Source_Enabled'))bad(it.Item_ID+' 当前料号未启用来料来源字段');
    if((it.Vendor_Lot||it.Lot_ID||it.Vendor_Date)&&!allowed('Lot_Enabled'))bad(it.Item_ID+' 当前料号未启用供应商批次字段');
    const variant=it.Variant_ID?(data.Item_Variant||[]).find(r=>r.Variant_ID===it.Variant_ID&&r.Item_ID===it.Item_ID&&r.Enabled):null;
    if(it.Variant_ID&&!variant)bad(it.Item_ID+' 的入库配置不属于该料号或未启用');
    const source=it.Source_ID?(data.Item_Approved_Source||[]).find(r=>r.Source_ID===it.Source_ID&&r.Item_ID===it.Item_ID&&r.Enabled&&r.Approval==='APPROVED'):null;
    if(it.Source_ID&&!source)bad(it.Item_ID+' 的来料来源不属于该料号或未获批准');
    let lot=null,effectiveSource=it.Source_ID;
    if(it.Lot_ID){
      lot=(data.Lot_Master||[]).find(r=>r.Lot_ID===it.Lot_ID&&r.Item_ID===it.Item_ID);
      if(!lot)bad(it.Item_ID+' 选择的供应商批次不属于该料号');
      if(it.Source_ID&&lot.Source_ID&&it.Source_ID!==lot.Source_ID)bad(it.Item_ID+' 所选来源与批次登记的来源不一致');
      effectiveSource=effectiveSource||lot.Source_ID||'';
    }else if(it.Vendor_Lot){
      if(it.Vendor_Lot.length>160)bad(it.Item_ID+' 供方批号过长');
      if(!it.Vendor_Date&&it.Vendor_Date_Type||it.Vendor_Date&&!['PRODUCTION','DELIVERY'].includes(it.Vendor_Date_Type))
        bad(it.Item_ID+' 请选择供应商日期类型（生产日期或送货日期）');
      if(it.Vendor_Date){const parsed=new Date(it.Vendor_Date+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(it.Vendor_Date)||isNaN(parsed.getTime())||parsed.toISOString().slice(0,10)!==it.Vendor_Date)bad(it.Item_ID+' 供应商日期格式无效')}
      const key=s=>clean(s).normalize('NFKC').toLowerCase().replace(/\s+/g,' ');
      if((data.Lot_Master||[]).some(r=>r.Item_ID===it.Item_ID&&r.Origin==='BUY'&&(r.Source_ID||'')===effectiveSource&&key(r.Vendor_Lot)===key(it.Vendor_Lot)))
        bad(it.Item_ID+' 的该来源批号已经登记，请在批次下拉中选择');
      lot={Lot_ID:'LOT-'+Utilities.getUuid(),Item_ID:it.Item_ID,Origin:'BUY',Source_ID:effectiveSource,Vendor_Lot:it.Vendor_Lot,
        Vendor_Date:it.Vendor_Date||'',Vendor_Date_Type:it.Vendor_Date?it.Vendor_Date_Type:'',Operator_ID:ACTOR,Created_At:now,Updated_At:now,Record_Version:1};
      upsertDbRow_(db,'Lot_Master',lot,false);
      data.Lot_Master=data.Lot_Master||[];data.Lot_Master.push({...lot});
    }
    if(!variant&&!effectiveSource&&!lot&&!note)continue;
    if(it.Vendor_Date&&!it.Vendor_Lot)bad(it.Item_ID+' 供应商日期必须随新登记的供应商批次填写');
    const link={Link_ID:'LL-'+Utilities.getUuid(),Item_ID:it.Item_ID,Lot_ID:lot?.Lot_ID||'',Ledger_ID:ledger[i].Ledger_ID,
      Variant_ID:variant?.Variant_ID||'',Source_ID:effectiveSource||'',Qty:it.Qty,Quality:'',Receipt_Date:ledger[i].Txn_Date,
      Original_Tag:note,Enabled:true,Void_Reason:'',Operator_ID:ACTOR,Created_At:now,Updated_At:now,Record_Version:1};
    upsertDbRow_(db,'Lot_Ledger_Link',link,false);links.push(link);
  }
  return links;
}

// Shared with GAS. Validate the whole parcel before creating a shipment.
function checkShipment(data,p,items){
  const linked=p.Ref_Order_ID||p.Ref_Order_Line_ID||items.some(i=>i.Ref_Order_ID||i.Ref_Order_Line_ID);
  const place=String(p.Location_Holder||items[0]?.Location_Holder||'主仓库').trim();
  const personal=place==='个人借用仓';
  const person=String(p.Holder_Person||'').trim();
  if(items.some(i=>String(i.Location_Holder||place).trim()!==place))throw Error('同一包裹只能从一个仓位发货');
  if(linked&&(place!=='主仓库'||p.Auto_Zero_In))throw Error('关联订单只允许主仓库实库存发货，请先归还主仓');
  if(personal&&(!person||p.Auto_Zero_In))throw Error('个人直发必须选择保管人，不能自动补入库');
  const requested=new Map();
  let linkedPartner='';
  for(const i of items){
    if(!i.Item_ID||!Number.isFinite(Number(i.Qty))||Number(i.Qty)<=0)throw Error('请核对发货物料和数量');
    if(linked){
      const order=data.Order_Master.find(o=>o.Order_ID===i.Ref_Order_ID);
      const line=data.Order_Line.find(l=>l.Order_Line_ID===i.Ref_Order_Line_ID);
      if(!order||!['SO_FORMAL','RD_SAMPLE'].includes(order.Order_Category)||!line||
        line.Order_ID!==order.Order_ID||line.Item_ID!==i.Item_ID||
        [order.Status,line.Line_Status].some(s=>['Cancelled','Done'].includes(s)))throw Error('请核对关联订单、明细和物料');
      if(order.PO_ID){
        const po=(data.Customer_PO||[]).find(p=>p.PO_ID===order.PO_ID);
        const poLine=(data.Customer_PO_Line||[]).find(l=>l.PO_Line_ID===line.PO_Line_ID);
        if(!po||po.Status!=='Active'||String(order.Contract_Company_ID||'')!==String(po.Company_ID||'')||
          !poLine||poLine.PO_ID!==po.PO_ID||poLine.Item_ID!==line.Item_ID||String(poLine.Line_Status||'Active')!=='Active')
          throw Error('客户 PO / TMP、契约公司或白名单已变化，请刷新核对');
      }
      const linkedCompany=String(order.Partner_ID||'');
      if(linkedCompany&&linkedPartner&&linkedPartner!==linkedCompany)throw Error('同一包裹只能合并交付对象相同的出货订单');
      if(linkedCompany)linkedPartner=linkedCompany;
      if(p.Partner_ID&&order.Partner_ID&&p.Partner_ID!==order.Partner_ID)throw Error('收件单位与订单不一致');
      const n=(requested.get(line)||0)+Number(i.Qty);
      if(n>Number(line.Requested_Qty)-Number(line.Fulfilled_Qty||0))throw Error('发货超过订单待发数量');
      requested.set(line,n);
    }
    if(personal){
      const material=data.Item_Master.find(m=>m.Item_ID===i.Item_ID);
      if(!material||material.Item_Type==='KIT'||material.Status==='Deprecated')throw Error('个人直发请选择在用实物物料');
      const lot=v=>String(v||'').trim()==='标准版'?'':String(v||'').trim();
      const key=JSON.stringify([i.Item_ID,lot(i.Lot_Spec_Tag)]);
      const available=data.Inventory_Ledger.filter(r=>r.Item_ID===i.Item_ID&&r.Location_Holder===place&&
        String(r.Holder_Person||'').trim()===person&&lot(r.Lot_Spec_Tag)===lot(i.Lot_Spec_Tag)&&!r.Custodian_Partner_ID)
        .reduce((sum,r)=>sum+Number(r.Qty_Delta),0);
      const n=(requested.get(key)||0)+Number(i.Qty);
      if(n>available)throw Error(person+' 名下该物料批次库存不足，可发 '+available);
      requested.set(key,n);
    }
  }
  return personal?person:'';
}

// Ledger append order is the FIFO order. Reversals release the exact original sources.
function personalAllocations(ledger,added){
  const result=[];
  const key=r=>JSON.stringify([r.Item_ID,String(r.Holder_Person||'').trim(),
    String(r.Lot_Spec_Tag||'').trim()==='标准版'?'':String(r.Lot_Spec_Tag||'').trim()]);
  const personal=r=>r.Location_Holder==='个人借用仓'&&!r.Custodian_Partner_ID;
  const targets=new Set(added.filter(personal).map(r=>r.Ledger_ID));
  if(!targets.size)return result;
  const keys=new Set(added.filter(personal).map(key));
  const pools=new Map(),uses=new Map();
  for(const r of ledger){
    if(!personal(r)||!keys.has(key(r)))continue;
    const k=key(r),qty=Number(r.Qty_Delta);
    if(!pools.has(k))pools.set(k,new Map());
    const pool=pools.get(k);
    const record=(source,n)=>{
      if(targets.has(r.Ledger_ID))result.push({Source_Ledger_ID:source,Target_Ledger_ID:r.Ledger_ID,
        Allocated_Qty:n,Allocation_Type:r.Business_Type||'PERSONAL_RETURN'});
    };
    if(qty>0){
      if(r.Related_Ledger_ID&&uses.has(r.Related_Ledger_ID)){
        const parts=uses.get(r.Related_Ledger_ID);
        if(parts.reduce((n,a)=>n+a.qty,0)!==qty)throw Error('原核销数量异常');
        for(const a of parts){
          pool.set(a.id,pool.get(a.id)+a.qty);
          record(a.id,-a.qty);
        }
        uses.delete(r.Related_Ledger_ID);
      }else pool.set(r.Ledger_ID,qty);
      continue;
    }
    const parts=[];
    let need=-qty;
    const candidates=r.Related_Ledger_ID?[[r.Related_Ledger_ID,pool.get(r.Related_Ledger_ID)]]:pool;
    for(const [id,left] of candidates){
      if(!need)break;
      if(!left)continue;
      const n=Math.min(left,need);
      pool.set(id,left-n);
      need-=n;
      parts.push({id,qty:n});
      record(id,n);
    }
    if(need)throw Error('个人领用余额不足或已被核销，请先核对原流水');
    uses.set(r.Ledger_ID,parts);
  }
  return result;
}

function recordOutbound_(db, p) {
  if((Array.isArray(p.Items)?p.Items:[p]).some(i=>!(Number(i.Qty)>0)))fail_('INVALID_INPUT','发货数量必须大于零');
  const items = normalizeParcelItems_(p);
  if (!items.length) fail_('INVALID_INPUT', '至少需要一项有效的出库物料与数量');
  for(const item of items)item.Location_Holder=String(item.Location_Holder).trim();
  const holder=checkShipment(exportDbSnapshot_(db).data,p,items);
  const sender=senderSnapshot_(p);
  const linked=Boolean(String(p.Ref_Order_ID||'').trim())||items.some(it=>String(it.Ref_Order_ID||'').trim());
  const carrier=String(p.Carrier||'').trim()||'顺丰';
  if(linked&&(!sender.Sender_Company||!sender.Sender_Name)){
    fail_('INVALID_INPUT','关联订单发货请填写实际发货公司和实际发货人');
  }
  if(linked&&carrier!=='自提/面交'&&(!sender.Sender_Phone||!sender.Sender_Address)){
    fail_('INVALID_INPUT','寄送发货请补全实际发货电话和实际发货地址');
  }
  if(Array.isArray(p.Items)&&p.Items.length!==items.length)fail_('INVALID_INPUT','请核对全部发货行');
  const shipment = upsertDbRow_(db, 'Shipment_Header', {
    Shipment_ID: nextSeqIdDb_(db, 'Shipment_Header', 'SHP'),
    Direction: 'OUTBOUND',
    Carrier: carrier,
    Tracking_No: p.Tracking_No || '',
    Ship_Date: p.Txn_Date || todayStr_(),
    Partner_ID: p.Partner_ID || '',
    Contact_ID: p.Contact_ID || '',
    ...sender,
    Ship_To_Partner_ID: String(p.Ship_To_Partner_ID||'').trim(),
    Ship_To_Company: String(p.Ship_To_Company||'').trim(),
    Ship_To_Name: String(p.Ship_To_Name||'').trim(),
    Ship_To_Phone: String(p.Ship_To_Phone||'').trim(),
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
      Holder_Person:holder,
      Business_Type:holder?'PERSONAL_SHIPMENT':it.Ref_Order_ID?'CUSTOMER_SHIPMENT':'DIRECT_SHIPMENT',
      Source_Channel:holder?'个人直发':'发货出库',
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
  const produceQty=Number(p.Produce_Qty);
  if(String(p.Lot_Spec_Tag||'').trim())fail_('INVALID_INPUT','组装完工不再手工填写旧规格备注');
  if(!p.Parent_Item_ID||!Number.isSafeInteger(produceQty)||produceQty<=0)fail_('INVALID_INPUT','完工数量必须为正整数');
  const components=Array.isArray(p.Components)?p.Components:[];
  const valid=id=>{
    const item=db.tables.Item_Master.byId.get(id)?.data;
    return item&&item.Item_Type!=='KIT'&&String(item.Is_Archived).toLowerCase()!=='true';
  };
  if(!valid(p.Parent_Item_ID)||!components.length||components.some(c=>!valid(c.Item_ID)||
     c.Item_ID===p.Parent_Item_ID||!Number.isSafeInteger(Number(c.Qty))||Number(c.Qty)<=0))
    fail_('INVALID_INPUT','请核对组装产出、耗料及数量');
  // Reversals operate on an entire batch. Never reuse a batch identifier.
  const used=new Set(db.tables.Inventory_Ledger.rows.map(e=>e.data.Assembly_Batch_ID));
  const prefix='ASSY-'+Utilities.formatDate(new Date(),'Asia/Shanghai','yyyyMMdd-HHmmss');
  let batchId=String(p.Assembly_Batch_ID||'').trim()||prefix;
  if(used.has(batchId)&&p.Assembly_Batch_ID)fail_('INVALID_INPUT','组装批次已存在，请刷新核对');
  for(let suffix=2;used.has(batchId);suffix++)batchId=prefix+'-'+suffix;
  const txnDate = p.Txn_Date || todayStr_();
  const rows = components.map(c => ({
    Txn_Date: txnDate,
    Movement_Type: '301_ASSY_CONSUME',
    Item_ID: c.Item_ID,
    Lot_Spec_Tag: cleanLotTag_(c.Lot_Spec_Tag),
    Qty_Delta: -Math.abs(Number(c.Qty || 0)),
    Location_Holder: c.Location_Holder || p.Location_Holder || '主仓库',
    Assembly_Batch_ID: batchId,
    Notes: '组装耗料 -> ' + p.Parent_Item_ID + (p.Notes ? ' | ' + p.Notes : '')
  }));
  rows.push({
    Txn_Date: txnDate,
    Movement_Type: '302_ASSY_PRODUCE',
    Item_ID: p.Parent_Item_ID,
    Lot_Spec_Tag: cleanLotTag_(p.Lot_Spec_Tag),
    Qty_Delta: produceQty,
    Location_Holder: p.Location_Holder || '主仓库',
    Assembly_Batch_ID: batchId,
    Notes: '组装完工' + (p.Notes ? ' | ' + p.Notes : '')
  });

  const ledger = appendDbLedgerRows_(db, rows);
  return { assemblyBatchId: batchId, ledger };
}

// One request and one Sheets commit. Each pair keeps its own reversal key.
function validLoanDate(v){
  return /^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
}
function loanFields(p){
  const type=p.Loan_Type, due=p.Expected_Return_Date||'', purpose=String(p.Loan_Purpose||'').trim();
  if(!['TEMPORARY','LONG_TERM'].includes(type))throw Error('请选择临时借用或长期保管');
  if(!validLoanDate(p.Txn_Date)|| (type==='TEMPORARY'?(!validLoanDate(due)||due<p.Txn_Date):!!due))
    throw Error('请核对归还日期，不得早于借出日');
  if(purpose.length>200)throw Error('借用用途不能超过 200 字');
  return {Loan_Type:type,Expected_Return_Date:due,Loan_Purpose:purpose};
}
function loanKey(r){
  const lot=String(r.Lot_Spec_Tag||'').trim();
  return JSON.stringify([r.Item_ID,String(r.Holder_Person||'').trim(),lot==='标准版'?'':lot]);
}
function loanRows(data,today){
  const ledger=data.Inventory_Ledger||[],groups=new Map(),byId=new Map(),dest=new Map(),changes=new Map(),stored=new Map();
  for(const r of ledger){
    byId.set(r.Ledger_ID,r);
    if(r.Movement_Group_ID&&Number(r.Qty_Delta)>0)dest.set(r.Movement_Group_ID,r.Location_Holder);
    if(r.Location_Holder!=='个人借用仓'||r.Custodian_Partner_ID)continue;
    const key=loanKey(r);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(r);
  }
  for(const c of data.Loan_Change_Log||[]){
    if(!changes.has(c.Source_Ledger_ID))changes.set(c.Source_Ledger_ID,[]);
    changes.get(c.Source_Ledger_ID).push(c);
  }
  for(const a of data.Inventory_Allocation||[]){
    if(!stored.has(a.Target_Ledger_ID))stored.set(a.Target_Ledger_ID,[]);
    stored.get(a.Target_Ledger_ID).push(a);
  }
  const results=[];
  for(const group of groups.values()){
    const sources=new Map();
    for(const r of group){
      if(!(Number(r.Qty_Delta)>0)||r.Business_Type==='REVERSAL'||String(r.Source_Channel||'').includes('红字冲销'))continue;
      const history=(changes.get(r.Ledger_ID)||[]).sort((a,b)=>a.Change_Version-b.Change_Version);
      const last=history[history.length-1],type=last?last.New_Loan_Type:r.Loan_Type;
      const due=last?last.New_Return_Date:r.Expected_Return_Date;
      const row={...r,type,due,history,links:[],version:history.length,returned:0,other:0,left:Number(r.Qty_Delta),
        issue:history.some((c,i)=>Number(c.Change_Version)!==i+1)||(type==='TEMPORARY'&&!validLoanDate(due))};
      sources.set(r.Ledger_ID,row);
    }
    try{
      const links=personalAllocations(group,group);
      const expected=new Map();
      for(const a of links){
        const s=sources.get(a.Source_Ledger_ID),target=byId.get(a.Target_Ledger_ID);
        if(!s)throw Error('来源异常');
        s.links.push(a);
        const n=Number(a.Allocated_Qty);
        if(stored.has(a.Target_Ledger_ID)){
          const k=JSON.stringify([a.Target_Ledger_ID,a.Source_Ledger_ID]);
          expected.set(k,(expected.get(k)||0)+n);
        }
        if(target.Business_Type==='REVERSAL'&&n>0){s.reversed=true;s.left-=n;continue}
        const orig=n<0?byId.get(target.Related_Ledger_ID):target;
        const back=orig.Movement_Type==='202_INTERNAL_MOVE'&&
          (dest.get(orig.Movement_Group_ID)==='主仓库'||(!orig.Movement_Group_ID&&String(orig.Notes).includes('调拨转出至 主仓库')));
        s[back?'returned':'other']+=n;s.left-=n;
      }
      for(const r of group)for(const a of stored.get(r.Ledger_ID)||[]){
        const k=JSON.stringify([a.Target_Ledger_ID,a.Source_Ledger_ID]);
        expected.set(k,(expected.get(k)||0)-Number(a.Allocated_Qty));
      }
      if([...expected.values()].some(n=>n!==0))throw Error('分摊异常');
    }catch{for(const s of sources.values())s.issue=true}
    for(const s of sources.values()){
      s.days=s.due?(Date.parse(s.due)-Date.parse(today))/86400000:null;
      s.issue=s.issue||s.left<0||s.left>Number(s.Qty_Delta)||s.returned<0||s.other<0;
      s.status=s.issue?'issue':s.reversed?'reversed':!s.left?s.other?'settled':'returned':
        s.type==='LONG_TERM'?'long':s.type!=='TEMPORARY'?'legacy':
        s.days<0?'late':s.days===0?'today':s.days<=3?'soon':'open';
      results.push(s);
    }
  }
  return results.sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999')||String(a.Txn_Date).localeCompare(String(b.Txn_Date))||a.Ledger_ID.localeCompare(b.Ledger_ID));
}
function resolveLoan(rows,p){
  const matches=rows.filter(r=>loanKey(r)===loanKey(p)&&r.left>0&&!r.reversed);
  const source=p.Loan_Source_Ledger_ID?matches.find(r=>r.Ledger_ID===p.Loan_Source_Ledger_ID):matches.length===1?matches[0]:null;
  if(!source||source.issue||source.left<Number(p.Qty))throw Error('请选择原借出流水并核对该笔未还数量，余额不足或来源异常');
  if(p.To_Location!=='主仓库'&&source.type==='TEMPORARY'&&!String(p.Notes||'').trim())throw Error('临时借用转至其他仓位请填写原因');
  return source.Ledger_ID;
}
function loanChange(rows,p,today){
  const r=rows.find(x=>x.Ledger_ID===p.Source_Ledger_ID);
  if(!r||!r.left||r.issue||r.reversed||r.type!=='TEMPORARY'||p.version!==r.version)throw Error('借用状态已变化，请刷新核对');
  const extend=p.Change_Type==='EXTEND',reason=String(p.Reason||'').trim();
  if(!String(p.Operator_Person||"").trim())throw Error("请填写变更经办人");
  if(!reason||reason.length>200||(!extend&&p.Change_Type!=='TO_LONG_TERM'))throw Error('请核对操作和原因');
  if(extend&&(!validLoanDate(p.New_Return_Date)||p.New_Return_Date<=r.due||p.New_Return_Date<today))throw Error('新还期必须晚于原还期且不能早于今天');
  return {Source_Ledger_ID:r.Ledger_ID,Change_Type:p.Change_Type,Old_Loan_Type:r.type,New_Loan_Type:extend?r.type:'LONG_TERM',
    Old_Return_Date:r.due,New_Return_Date:extend?p.New_Return_Date:'',Reason:reason,Change_Version:r.version+1,
    Operator_Person:String(p.Operator_Person||'').trim()};
}

function currentLoans_(db){
  return db.loansCache||(db.loansCache=loanRows(exportDbSnapshot_(db).data,todayStr_()));
}
function changeLoanTerms_(db,p){
  const change=loanChange(currentLoans_(db),p,todayStr_());
  const record={...change,Change_ID:'LC-'+Utilities.getUuid(),Request_ID:p.requestId};
  delete db.loansCache;
  return {change:upsertDbRow_(db,'Loan_Change_Log',record,false)};
}

function recordTransferBatch_(db,p){
  if(p.Movement_Type!=='202_INTERNAL_MOVE'||!p.From_Location||!p.To_Location||!p.Txn_Date||
     !Array.isArray(p.Items)||p.Items.length<2)fail_('INVALID_INPUT','请核对调拨日期、仓位和明细');
  const rows=[],seen=new Set(),order=p.Ref_Order_ID||'';
  for(const [i,r] of p.Items.entries()){
    const item=db.tables.Item_Master.byId.get(r.Item_ID)?.data;
    if(!item||item.Item_Type==='KIT'||item.Status==='Deprecated'||item.Is_Archived===true||
       (r.Ref_Order_ID||'')!==order||!!order!==!!r.Ref_Order_Line_ID)
      fail_('INVALID_INPUT','请核对第 '+(i+1)+' 行物料和领用单');
    if(order&&seen.has(r.Ref_Order_Line_ID))fail_('INVALID_INPUT','不能重复选择同一领用明细');
    seen.add(r.Ref_Order_Line_ID);
    recordTransferOrAdjust_(db,{...p,Items:undefined,Loan_Source_Ledger_ID:r.Loan_Source_Ledger_ID,Item_ID:r.Item_ID,Qty:r.Qty,
      Lot_Spec_Tag:r.Lot_Spec_Tag,Ref_Order_Line_ID:r.Ref_Order_Line_ID||''},rows);
  }
  const ledger=appendDbLedgerRows_(db,rows,false,'move');
  if(order)for(const r of p.Items)updateOrderLineFulfilledDb_(db,r.Ref_Order_Line_ID,Number(r.Qty));
  return {ledger};
}

function recordTransferOrAdjust_(db, p, staged) {
  if(p.Items)fail_('INVALID_INPUT','多行调拨请使用批量接口');
  const qty = Number(p.Qty || 0);
  if (!p.Item_ID || !qty) fail_('INVALID_INPUT', '物料与数量不能为空');
  const txnDate = p.Txn_Date || todayStr_();
  const rows = [];
  if (p.Movement_Type === '202_INTERNAL_MOVE') {
    if(!Number.isSafeInteger(qty)||qty<=0)fail_('INVALID_INPUT','调拨数量必须为正整数');
    const absQty = qty;
    const from=String(p.From_Location||'主仓库').trim(),to=String(p.To_Location||'实验室').trim();
    if(from==='报废仓')fail_('INVALID_INPUT','禁止从报废仓调出');
    if(to==='报废仓'){
      if(!['主仓库','实验室'].includes(from)||p.Ref_Order_ID||p.Ref_Order_Line_ID||!String(p.From_Location||'').trim())
        fail_('INVALID_INPUT','报废只支持主仓库或实验室自由调拨');
      if(!String(p.Notes||'').trim())fail_('INVALID_INPUT','请填写报废原因');
    }
    const balance=db.tables.Inventory_Ledger.rows.reduce((n,{data:r})=>n+(
      r.Item_ID===p.Item_ID && (r.Location_Holder||'主仓库')===from && cleanLotTag_(r.Lot_Spec_Tag)===cleanLotTag_(p.Lot_Spec_Tag)?Number(r.Qty_Delta):0),0);
    if(!from||!to||from===to||!Number.isSafeInteger(absQty)||balance<absQty)fail_('INVALID_INPUT','请核对调拨仓位和批次可用量');
    const refOrd = p.Ref_Order_ID ? db.tables.Order_Master?.byId.get(p.Ref_Order_ID)?.data : null;
    if(p.Ref_Order_ID || p.Ref_Order_Line_ID){
      const line=db.tables.Order_Line.byId.get(p.Ref_Order_Line_ID)?.data;
      if(refOrd?.Order_Category!=='INTERNAL'||!line||line.Order_ID!==refOrd.Order_ID||line.Item_ID!==p.Item_ID||
         ['Done','Cancelled'].includes(refOrd.Status)||['Done','Cancelled'].includes(line.Line_Status)||
         absQty>Number(line.Requested_Qty)-Number(line.Fulfilled_Qty||0)||
         from!=='主仓库'||to!==internalDestination_(db,refOrd.Partner_ID))
        fail_('INVALID_INPUT','请核对内部领用单、物料和调拨方向');
    }
    const holderPerson = String(p.Holder_Person || '').trim() || (refOrd?.Order_Category === 'INTERNAL' ? String(refOrd.Our_DRI || '').trim() : '');
    if ((from === '个人借用仓' || to === '个人借用仓') && !holderPerson) {
      fail_('INVALID_INPUT', '调入或调出「个人借用仓」时请填写领用人姓名');
    }
    p.From_Location=from;p.To_Location=to;
    const source=from==='个人借用仓'?resolveLoan(currentLoans_(db),{...p,Holder_Person:holderPerson}):'';
    const terms=to==='个人借用仓'?loanFields(p):{};
    const moveId='MOVE-'+Utilities.getUuid();
    rows.push({
      Txn_Date: txnDate,
      Movement_Type: '202_INTERNAL_MOVE', Movement_Group_ID:moveId,
      Item_ID: p.Item_ID,
      Lot_Spec_Tag: cleanLotTag_(p.Lot_Spec_Tag),
      Qty_Delta: -absQty, Related_Ledger_ID:source,
      Location_Holder: p.From_Location || '主仓库',
      Holder_Person: holderPerson, Operator_Person:p.Operator_Person,
      Ref_Order_ID: p.Ref_Order_ID || '',
      Ref_Order_Line_ID: p.Ref_Order_Line_ID || '',
      Business_Type:to==='报废仓'?'SCRAP_MOVE':from==='个人借用仓'?'PERSONAL_RETURN':to==='个人借用仓'?'PERSONAL_BORROW':'INTERNAL_MOVE',
      Source_Channel: to==='报废仓'?'报废调入':'内部调拨',
      Notes: '调拨转出至 ' + (p.To_Location || '实验室') + (p.Notes ? ' | ' + p.Notes : '')
    });
    rows.push({
      Txn_Date: txnDate,
      Movement_Type: '202_INTERNAL_MOVE', Movement_Group_ID:moveId,
      Item_ID: p.Item_ID,
      Lot_Spec_Tag: cleanLotTag_(p.Lot_Spec_Tag),
      Qty_Delta: absQty, ...terms,
      Location_Holder: p.To_Location || '实验室',
      Holder_Person: holderPerson, Operator_Person:p.Operator_Person,
      Ref_Order_ID: p.Ref_Order_ID || '',
      Ref_Order_Line_ID: p.Ref_Order_Line_ID || '',
      Business_Type:to==='报废仓'?'SCRAP_MOVE':from==='个人借用仓'?'PERSONAL_RETURN':to==='个人借用仓'?'PERSONAL_BORROW':'INTERNAL_MOVE',
      Source_Channel: to==='报废仓'?'报废调入':'内部调拨',
      Notes: '调拨接收自 ' + (p.From_Location || '主仓库') + (p.Notes ? ' | ' + p.Notes : '')
    });
    if(staged){staged.push(...rows);return}
    const ledger = appendDbLedgerRows_(db, rows,false,'move');
    if (p.Ref_Order_Line_ID) updateOrderLineFulfilledDb_(db, p.Ref_Order_Line_ID, absQty);
    return { ledger };
  }
  if(p.Movement_Type!=='401_ADJUST'||!Number.isSafeInteger(qty)||!String(p.Location_Holder||'').trim()||
     String(p.Location_Holder).trim()==='个人借用仓')fail_('INVALID_INPUT','请核对盘点凭证、仓位和非零整数数量');
  rows.push({
    Txn_Date: txnDate,
    Movement_Type: '401_ADJUST',
    Item_ID: p.Item_ID,
    Lot_Spec_Tag: cleanLotTag_(p.Lot_Spec_Tag),
    Qty_Delta: qty,
    Location_Holder: p.Location_Holder || '主仓库',
    Holder_Person: String(p.Holder_Person || '').trim(),
    Source_Channel: '盘点修正',
    Notes: p.Notes || '盘点修正'
  });
  return { ledger: appendDbLedgerRows_(db, rows) };
}

function updateLedgerMeta_(db, p) {
  if (!p.Ledger_ID) fail_('INVALID_INPUT', '缺少 Ledger_ID');
  const entry = db.tables.Inventory_Ledger.byId.get(String(p.Ledger_ID));
  if (!entry) fail_('NOT_FOUND', '未找到流水凭证: ' + p.Ledger_ID);
  if(['SCRAP_MOVE','SCRAP_DISPOSAL'].includes(entry.data.Business_Type)||entry.data.Location_Holder==='报废仓'||
    entry.data.Business_Type==='REVERSAL'&&db.tables.Inventory_Ledger.byId.get(entry.data.Related_Ledger_ID)?.data.Business_Type==='SCRAP_MOVE')
    fail_('INVALID_INPUT','报废凭证不可单独修改');
  if (/^60[1-5]_/.test(entry.data.Movement_Type)) fail_('INVALID_INPUT','生产凭证不可单独修改');
  if (/^50[1-5]_/.test(entry.data.Movement_Type)) fail_('INVALID_INPUT','委外流水不可单独修改');
  if(p.Lot_Spec_Tag!==undefined&&cleanLotTag_(p.Lot_Spec_Tag)!==cleanLotTag_(entry.data.Lot_Spec_Tag))
    fail_('INVALID_INPUT','历史规格备注只在入库时写入，不能通过改备注修改');
  if(p.Holder_Person!==undefined&&String(p.Holder_Person||'').trim()!==String(entry.data.Holder_Person||'').trim())
    fail_('INVALID_INPUT','保管人或领用人不能通过改备注修改，请使用调拨或借还业务');
  const patch = {};
  if (p.Source_Channel !== undefined) patch.Source_Channel = String(p.Source_Channel || '').trim();
  if (p.Notes !== undefined) patch.Notes = String(p.Notes || '').trim();
  patchDbCells_(db, 'Inventory_Ledger', entry, patch);
  return { updated: true, Ledger_ID: p.Ledger_ID };
}

function reverseLedgerEntry_(db, p) {
  if (!p.Ledger_ID) fail_('INVALID_INPUT', '缺少待冲销的 Ledger_ID');
  if (!String(p.Reason || '').trim()) fail_('INVALID_INPUT', '请填写具体冲销原因');
  const allEntries = db.tables.Inventory_Ledger.rows;
  const tIdx = allEntries.findIndex(e => String(e.data.Ledger_ID) === String(p.Ledger_ID));
  if (tIdx < 0) fail_('NOT_FOUND', '未找到流水凭证: ' + p.Ledger_ID);
  const targetEntry = allEntries[tIdx];
  const target = targetEntry.data;
  if (/^60[1-5]_/.test(target.Movement_Type)) fail_('INVALID_INPUT','生产凭证不可单独冲销');
  if (/^50[1-5]_/.test(target.Movement_Type)) fail_('INVALID_INPUT','委外流水不可单独冲销');
  if (target.Business_Type==='REVERSAL'||allEntries.some(e=>e.data.Business_Type==='REVERSAL'&&e.data.Related_Ledger_ID===target.Ledger_ID)||String(target.Notes || '').indexOf('[已冲销]') >= 0 || String(target.Source_Channel || '').indexOf('红字冲销') >= 0) {
    fail_('ALREADY_REVERSED', '该流水已被冲销或本身即为冲销凭证，请勿重复操作');
  }

  let group = [targetEntry];
  if (target.Assembly_Batch_ID) {
    group = allEntries.filter(e => String(e.data.Assembly_Batch_ID) === String(target.Assembly_Batch_ID));
    if(group.filter(e=>e.data.Movement_Type==='302_ASSY_PRODUCE').length>1)
      fail_('INVALID_INPUT','同一组装批号包含多笔产出，已阻止整批冲销，请核对历史流水');
  } else if (target.Movement_Type === '202_INTERNAL_MOVE') {
    const candidates = target.Movement_Group_ID
      ? allEntries.filter(e=>e.data.Movement_Group_ID===target.Movement_Group_ID)
      : [allEntries[tIdx - 1], allEntries[tIdx + 1]].filter(Boolean);
    const mates = candidates.filter(c =>
      c.data.Ref_Order_Line_ID===target.Ref_Order_Line_ID && cleanLotTag_(c.data.Lot_Spec_Tag)===cleanLotTag_(target.Lot_Spec_Tag) &&
      c.data.Movement_Type === '202_INTERNAL_MOVE' &&
      String(c.data.Item_ID) === String(target.Item_ID) &&
      String(c.data.Txn_Date) === String(target.Txn_Date) &&
      Number(c.data.Qty_Delta) === -Number(target.Qty_Delta) &&
      String(c.data.Notes || '').indexOf('[已冲销]') < 0
    );
    if(mates.length!==1)fail_('INVALID_INPUT','无法唯一确定调拨配对，请核查原流水');
    group=[targetEntry,mates[0]];
  }

  const reasonText = p.Reason ? (' · 原因: ' + String(p.Reason).trim()) : '';
  const revDate = todayStr_();
  const revRows = group.map(entry => {
    const orig = entry.data;
    return {
      Txn_Date: revDate,
      Movement_Type: orig.Movement_Type,
      Item_ID: orig.Item_ID,
      Lot_Spec_Tag: cleanLotTag_(orig.Lot_Spec_Tag),
      Qty_Delta: -Number(orig.Qty_Delta || 0),
      Location_Holder: orig.Location_Holder || '主仓库',
      Holder_Person: orig.Holder_Person || '',
      Ref_Order_ID: orig.Ref_Order_ID || '',
      Ref_Order_Line_ID: orig.Ref_Order_Line_ID || '',
      Shipment_ID: orig.Shipment_ID || '',
      Assembly_Batch_ID: orig.Assembly_Batch_ID ? (orig.Assembly_Batch_ID + '-REV') : '',
      Related_Ledger_ID:orig.Ledger_ID,Business_Type:'REVERSAL',Reason_Code:'CORRECTION',
      Source_Channel: '红字冲销',
      Notes: '[冲销 ' + orig.Ledger_ID + ']' + reasonText
    };
  });

  if(target.Business_Type==='SCRAP_DISPOSAL')fail_('INVALID_INPUT','实物处置不可冲销');
  const scrapMove=target.Business_Type==='SCRAP_MOVE';
  if(scrapMove){
    const src=group.find(e=>e.data.Location_Holder==='报废仓')?.data;
    if(!src||group.length!==2||!target.Movement_Group_ID||group.some(e=>e.data.Business_Type!=='SCRAP_MOVE')||
       allEntries.some(e=>e.data.Business_Type==='SCRAP_DISPOSAL'&&e.data.Related_Ledger_ID===src.Ledger_ID))
      fail_('INVALID_INPUT','凭证不完整或已处置，不能冲销报废调拨');
  }
  const savedReversals = appendDbLedgerRows_(db, revRows,false,scrapMove?'reverse':'');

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

function updateOrderLineFulfilledDb_(db, orderLineId, deltaQty, isSub = false) {
  const lineEntry = db.tables.Order_Line.byId.get(String(orderLineId));
  if (!lineEntry) return;
  const line = lineEntry.data;
  if (!isSub && db.tables.Order_Master.byId.get(line.Order_ID)?.data.Order_Category === 'SUBCONTRACT')
    fail_('INVALID_INPUT','请从委外单操作');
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

function identifyLotActor_(props,p){
  const id=String(p.Employee_ID||'').trim(),key=p.Lot_Key;
  delete p.Lot_Key;
  // Opt-in manual-test mode only. Absent/FALSE keeps the strict staff authorization below.
  if(String(props.getProperty('LOT_TEST_OPEN')||'').trim().toUpperCase()==='TRUE'){
    if(!/^[A-Za-z0-9_-]{1,64}$/.test(id))fail_('UNAUTHORIZED','员工身份无效');
    return {id,admin:true,warehouse:true,testOpen:true};
  }
  const expected=/^[A-Za-z0-9_-]{1,64}$/.test(id)&&props.getProperty('LOT_KEY_'+id);
  if(!expected||expected.length<24||typeof key!=='string'||key.length>256||!equalDigest_(hash_(key),hash_(expected)))
    fail_('UNAUTHORIZED','员工身份或个人授权码无效，请联系管理员');
  const inList=name=>String(props.getProperty(name)||'').split(',').map(s=>s.trim()).includes(id);
  return {id,admin:inList('LOT_ADMIN_IDS'),warehouse:inList('LOT_WAREHOUSE_IDS')};
}

function saveLotCatalog_(db,p,actor){
  const data=exportDbSnapshot_(db).data;
  let plans;
  try{plans=planLotCatalog(data,p,actor,prefix=>prefix+'-'+Utilities.getUuid())}
  catch(err){fail_('INVALID_INPUT',err.message)}
  const records=plans.map(({table,row})=>upsertDbRow_(db,table,{...row,Record_Version:p.Record_Version||0},true));
  return {record:records[records.length-1]};
}

// Editor-only migration. Batch creation, headers and protection are atomic.
function migrateAllocation53(){
  const lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try{
    const id=PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
    const book=SpreadsheetApp.openById(id);
    const owner=DriveApp.getFileById(id).getOwner()?.getEmail();
    if(!owner||!book.getSheetByName('Inventory_Ledger')||!book.getSheetByName('Item_Master'))
      throw Error('请由执行部署的工作簿管理员核对目标表和身份');
    const requests=[],created=[];
    const ids=new Set(book.getSheets().map(s=>s.getSheetId()));
    for(const [name,headers] of Object.entries(LOT_TABLES)){
      const sheet=book.getSheetByName(name);
      if(sheet){
        if(sheet.getLastColumn()!==headers.length||sheet.getRange(1,1,1,headers.length).getValues()[0].join('|')!==headers.join('|'))
          throw Error(name+' 同名表结构冲突，未写入');
        if(!sheet.getProtections(SpreadsheetApp.ProtectionType.SHEET).some(p=>!p.isWarningOnly()&&p.canEdit()&&!p.getUnprotectedRanges().length))
          throw Error(name+' 请先核对整表保护权限');
        continue;
      }
      let gid=53000;
      while(ids.has(gid))gid++;
      ids.add(gid);
      created.push(name);
      requests.push({addSheet:{properties:{title:name,sheetId:gid,gridProperties:{rowCount:1000,columnCount:headers.length,frozenRowCount:1}}}},
        {updateCells:{start:{sheetId:gid,rowIndex:0,columnIndex:0},fields:'userEnteredValue',
          rows:[{values:headers.map(stringValue=>({userEnteredValue:{stringValue}}))}]}},
        {addProtectedRange:{protectedRange:{range:{sheetId:gid},description:'工作台批次管理，仅限脚本维护',warningOnly:false,
          editors:{users:[owner],domainUsersCanEdit:false}}}});
    }
    if(requests.length)Sheets.Spreadsheets.batchUpdate({requests},id);
    return {schemaVersion:'5.3',created};
  }finally{lock.releaseLock()}
}

// Editor-only additive migration from the five empty 5.3 catalog tables to the inbound-field model.
function migrateAllocation54(){
  const lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try{
    const props=PropertiesService.getScriptProperties();
    const id=props.getProperty('SPREADSHEET_ID'),book=SpreadsheetApp.openById(id);
    const owner=DriveApp.getFileById(id).getOwner()?.getEmail();
    if(!owner)throw Error('无法确认工作簿所有者，未写入');
    const requests=[],updated=[];
    for(const [name,extra] of Object.entries({Item_Lot_Policy:LOT_TABLES.Item_Lot_Policy.slice(8),Lot_Master:LOT_TABLES.Lot_Master.slice(9),Lot_Ledger_Link:LOT_TABLES.Lot_Ledger_Link.slice(15)})){
      const sheet=book.getSheetByName(name),old=LOT_HEADERS_5_3[name],headers=LOT_TABLES[name];
      if(!sheet)throw Error(name+' 尚未由 migrateAllocation53 创建，未写入');
      if(!sheet.getProtections(SpreadsheetApp.ProtectionType.SHEET).some(p=>!p.isWarningOnly()&&p.canEdit()&&!p.getUnprotectedRanges().length))
        throw Error(name+' 请先核对整表保护权限');
      const actual=sheet.getRange(1,1,1,sheet.getLastColumn()).getValues()[0].map(v=>String(v));
      if(actual.length===headers.length&&actual.join('|')===headers.join('|'))continue;
      if(actual.length!==old.length||actual.join('|')!==old.join('|'))throw Error(name+' 表头与 GAS 5.3 不一致，未写入');
      const gid=sheet.getSheetId();
      requests.push({appendDimension:{sheetId:gid,dimension:'COLUMNS',length:extra.length}},
        {updateCells:{start:{sheetId:gid,rowIndex:0,columnIndex:old.length},fields:'userEnteredValue',rows:[{values:extra.map(value=>({userEnteredValue:{stringValue:value}}))}]}});
      updated.push(name);
    }
    if(requests.length)Sheets.Spreadsheets.batchUpdate({requests},id);
    return {schemaVersion:'5.4',updated};
  }finally{lock.releaseLock()}
}

// Shared between the demo and the GAS handler. Keep the embedded copy identical.
function planLotCatalog(data,p,actor,newId){
  const requireOk=(ok,message)=>{if(!ok)throw Error(message)};
  const clean=v=>String(v??'').trim();
  const canonical=v=>clean(v).normalize('NFKC').toLowerCase().replace(/\s+/g,' ');
  function field(key,required=false){
    const v=clean(p[key]);
    requireOk(!required||v,'请填写 '+key);
    requireOk(v.length<=160,'字段过长：'+key);
    return v;
  }
  const id=field('Item_ID',true);
  const item=data.Item_Master.find(r=>r.Item_ID===id);
  requireOk(item&&item.Item_Type!=='KIT'&&item.Status!=='Deprecated'&&!item.Is_Archived,'请选择有效实物料号');
  const employee=key=>data.Employee_Master.some(r=>r.Employee_ID===key&&r.Status==='Active'&&!r.Is_Archived);
  requireOk(actor&&employee(actor.id),'需要有效员工身份');
  const own=table=>(data[table]||[]).filter(r=>r.Item_ID===id);
  const policy=own('Item_Lot_Policy')[0];
  const designer=actor?.testOpen===true||(policy&&[policy.Designer_ID,policy.Delegate_ID].includes(actor.id));
  const plans=[];
  const emit=(table,fields)=>{
    const row={...fields,Item_ID:id,Operator_ID:actor.id};
    plans.push({table,row});
    return row;
  };
  const version=row=>requireOk(Number(p.Record_Version||0)===Number(row?.Record_Version||0),'记录已变化，请刷新重试');
  const enabled=p.Enabled===undefined?true:p.Enabled;
  requireOk(typeof enabled==='boolean','Enabled 必须为布尔值');
  requireOk(p.Is_Default===undefined||typeof p.Is_Default==='boolean','Is_Default 必须为布尔值');
  if(p.op==='policy'){
    requireOk(actor.admin,'仅批次管理员可以指定设计者');
    version(policy);
    const owner=field('Designer_ID',true),delegate=field('Delegate_ID');
    requireOk(employee(owner)&&(!delegate||employee(delegate)&&delegate!==owner),'请选择有效且不同的设计者和代理');
    const flag=name=>{
      if(p[name]!==undefined&&typeof p[name]!=='boolean')requireOk(false,name+' 必须为布尔值');
      return p[name]===undefined?(policy&&policy[name]!==undefined?policy[name]!==false:true):p[name];
    };
    emit('Item_Lot_Policy',{Designer_ID:owner,Delegate_ID:delegate,Enabled:enabled,
      Variant_Enabled:flag('Variant_Enabled'),Source_Enabled:flag('Source_Enabled'),Lot_Enabled:flag('Lot_Enabled'),Note_Enabled:flag('Note_Enabled')});
    return plans;
  }
  // Revoking a mistaken registration remains available while new maintenance is paused.
  if(p.op==='voidLink'){
    requireOk(actor.warehouse,'仅仓库登记员可撤销批次关联');
    const link=own('Lot_Ledger_Link').find(r=>r.Link_ID===p.Link_ID&&r.Enabled);
    requireOk(link,'批次关联已撤销或不存在');
    version(link);
    emit('Lot_Ledger_Link',{...link,Enabled:false,Void_Reason:field('Void_Reason',true)});
    return plans;
  }
  requireOk(policy?.Enabled,'请先由管理员指定设计者并开启批次管理');
  if(p.op==='variants'){
    requireOk(designer,'仅设计者或指定代理可维护配置选项');
    const fieldName=field('Name',true);
    requireOk(Array.isArray(p.Options)&&p.Options.length>0&&p.Options.length<=50,'请至少填写一个参数值，最多 50 项');
    const existing=own('Item_Variant'),seen=new Set(),fieldKey=canonical(fieldName);
    requireOk(!existing.some(r=>r.Enabled!==false&&canonical(r.Name)!==fieldKey),'同一料号只支持一个配置字段名称；如需更换，请先停用原字段下的选项');
    for(const raw of p.Options){
      requireOk(typeof raw==='string','参数值必须是文字');
      const value=clean(raw);requireOk(value&&value.length<=160,'参数值不能为空且不能超过 160 字符');
      const key=canonical(value);requireOk(!seen.has(key)&&!existing.some(r=>canonical(r.Name)===fieldKey&&canonical(r.Parameter)===key),'配置字段「'+fieldName+'」下已有相同参数：'+value);
      seen.add(key);
      emit('Item_Variant',{Variant_ID:newId('VAR'),Name:fieldName,Parameter:value,Is_Default:false,Enabled:true});
    }
    return plans;
  }
  if(p.op==='variant'||p.op==='source'){
    const variant=p.op==='variant';
    const table=variant?'Item_Variant':'Item_Approved_Source',key=variant?'Variant_ID':'Source_ID';
    const rows=own(table),old=rows.find(r=>r[key]===p[key]);
    requireOk(!p[key]||old,'记录不属于该料号');
    requireOk(designer||(!variant&&actor.warehouse&&!old),'仅设计者或指定代理可维护规格和批准来源');
    version(old);
    const fields={[key]:old?.[key]||newId(variant?'VAR':'SRC'),Enabled:enabled};
    if(variant){
      const name=field('Name',true),parameter=field('Parameter',true);
      requireOk(!rows.some(r=>r!==old&&r.Enabled!==false&&canonical(r.Name)!==canonical(name)),'同一料号只支持一个配置字段名称；请继续使用现有字段，或先停用旧字段下的选项');
      requireOk(!rows.some(r=>r!==old&&canonical(r.Name)===canonical(name)&&canonical(r.Parameter)===canonical(parameter)),'该配置字段下已有相同参数，请检查停用记录');
      if(old&&own('Lot_Ledger_Link').some(r=>r.Variant_ID===old.Variant_ID))
        requireOk(parameter===old.Parameter&&name===old.Name,'已登记批次的配置字段和参数不可改写，请新增选项');
      emit(table,{...fields,Name:name,Parameter:parameter,Is_Default:false});
    }else{
      // Approval may omit the identity and keep it unchanged; any supplied change is rejected below.
      const partner=field('Partner_ID',!old),maker=field('Manufacturer'),part=field('Vendor_Part');
      requireOk(partner||!old||partner===old.Partner_ID,'来源身份不可改写，请新增来源');
      const identity={Partner_ID:partner||old?.Partner_ID||'',Manufacturer:maker||old?.Manufacturer||'',Vendor_Part:part||old?.Vendor_Part||''};
      requireOk(data.Partner_Master.some(r=>r.Partner_ID===identity.Partner_ID&&['Supplier','Both'].includes(r.Partner_Type)&&!r.Is_Archived),'请选择有效供应商');
      const same=r=>r.Partner_ID===identity.Partner_ID&&canonical(r.Manufacturer)===canonical(identity.Manufacturer)&&canonical(r.Vendor_Part)===canonical(identity.Vendor_Part);
      requireOk(!rows.some(r=>r!==old&&same(r)),'该来源已登记');
      requireOk(!old||same(old),'来源身份不可改写，请新增来源');
      emit(table,{...fields,Partner_ID:identity.Partner_ID,Manufacturer:identity.Manufacturer,Vendor_Part:identity.Vendor_Part,
        Approval:designer?'APPROVED':'PENDING',Enabled:!!designer&&enabled});
    }
    return plans;
  }
  requireOk(actor.warehouse,'仅仓库登记员可登记批次');
  const links=own('Lot_Ledger_Link');
  requireOk(p.op==='lot','未知批次操作');
  const variant=own('Item_Variant').find(r=>r.Variant_ID===p.Variant_ID&&r.Enabled);
  requireOk(variant,'请选择本料号启用的规格');
  const src=data.Inventory_Ledger.find(r=>r.Ledger_ID===p.Ledger_ID&&r.Item_ID===id);
  const production=['302_ASSY_PRODUCE','604_PROD_IN'].includes(src?.Movement_Type);
  requireOk(src&&src.Qty_Delta>0&&src.Location_Holder!=='报废仓'&&!src.Custodian_Partner_ID&&
    (production||['101_PO_IN','102_FREE_IN','503_SUB_RECEIVE'].includes(src.Movement_Type))&&
    src.Business_Type!=='REVERSAL'&&!String(src.Notes||'').includes('[已冲销]')&&
    !data.Inventory_Ledger.some(r=>r.Business_Type==='REVERSAL'&&r.Related_Ledger_ID===src.Ledger_ID),'只能登记本料号未冲销的实收入库凭证');
  const source=production?'':field('Source_ID',true);
  if(!production){
    const s=own('Item_Approved_Source').find(r=>r.Source_ID===source&&r.Enabled&&r.Approval==='APPROVED');
    requireOk(s,'请选择本料号已批准的来源');
    const order=data.Order_Master.find(r=>r.Order_ID===src.Ref_Order_ID);
    if(order?.Partner_ID&&['PO_SUPPLIER','PO_ADHOC','SUBCONTRACT'].includes(order.Order_Category))
      requireOk(order.Partner_ID===s.Partner_ID,'来源与采购或委外订单不符');
  }
  const qty=Number(p.Qty),batch=field('Vendor_Lot',true),quality=field('Quality',true);
  requireOk(['PENDING','PASS','HOLD'].includes(quality),'请选择初检状态');
  const used=links.filter(r=>r.Enabled&&r.Ledger_ID===src.Ledger_ID);
  requireOk(Number.isSafeInteger(qty)&&qty>0&&qty+used.reduce((n,r)=>n+Number(r.Qty),0)<=src.Qty_Delta,'数量超出原凭证未登记余额');
  const lot=own('Lot_Master').find(r=>r.Origin===(production?'MAKE':'BUY')&&r.Source_ID===source&&canonical(r.Vendor_Lot)===canonical(batch));
  const lotId=lot?.Lot_ID||newId('LOT');
  requireOk(!used.some(r=>r.Lot_ID===lotId&&r.Variant_ID===variant.Variant_ID),'同凭证、批次、配置已登记，请先撤销错误关联');
  if(!lot)emit('Lot_Master',{Lot_ID:lotId,Origin:production?'MAKE':'BUY',Source_ID:source,Vendor_Lot:batch});
  emit('Lot_Ledger_Link',{Link_ID:newId('LL'),Lot_ID:lotId,Ledger_ID:src.Ledger_ID,Variant_ID:variant.Variant_ID,Source_ID:source,
    Qty:qty,Quality:quality,Receipt_Date:src.Txn_Date||'',Original_Tag:src.Lot_Spec_Tag||'',Enabled:true,Void_Reason:''});
  return plans;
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

function recordSubcontract_(db,p) {
  if (!db.useApi) fail_('INVALID_INPUT','委外业务需要启用 Sheets API 批量写入');
  const data = exportDbSnapshot_(db).data;
  if (data.Inventory_Ledger.some(r => r.Assembly_Batch_ID === p.batch)) return {deduplicated:true};
  if (['send','receive'].includes(p.op) && !db.tables.Subcontract_BOM.byId.has(p.line))
    fail_('INVALID_INPUT','此单未冻结 BOM，请先核对配方并保存委外订单');
  const rows = planSubcontract(data,p,p.batch);
  if (p.tracking && p.op !== 'loss') {
    const shipment = saveShipment_(db, {
      Direction:p.op === 'send' ? 'OUTBOUND' : 'INBOUND', Tracking_No:p.tracking,
      Ship_Date:p.date || todayStr_(), Partner_ID:rows.find(r => r.Custodian_Partner_ID)?.Custodian_Partner_ID ||
        data.Order_Master.find(o => o.Order_ID === rows[0].Ref_Order_ID).Partner_ID,
      Notes:p.notes || ''
    }).shipment;
    rows.forEach(r => { if (!r.Custodian_Partner_ID) r.Shipment_ID = shipment.Shipment_ID; });
  }
  const ledger = appendDbLedgerRows_(db,rows);
  if (p.op === 'receive') updateOrderLineFulfilledDb_(db,p.line,Number(p.qty),true);
  return {ledger};
}

// Keep this pure planner identical to the embedded GAS copy (checked by tests).
function planSubcontract(data, p, batch) {
  const {Inventory_Ledger: ledger, Order_Master, Order_Line, BOM_Recipe} = data;
  const line = Order_Line.find(l => l.Order_Line_ID === p.line);
  const order = line && Order_Master.find(o => o.Order_ID === line.Order_ID);
  const check = (ok, msg) => { if (!ok) throw new Error(msg); };
  check(order && order.Order_Category === 'SUBCONTRACT' && order.Partner_ID, '请选择有效委外订单和加工商');
  const partner = order.Partner_ID;
  const qty = Number(p.qty);
  check(Number.isSafeInteger(qty) && qty > 0, '数量必须为正整数');
  const rows = [];
  const related = ledger.filter(r => r.Ref_Order_Line_ID === p.line && r.Custodian_Partner_ID === partner);
  const sum = list => list.reduce((n,r) => n + Number(r.Qty_Delta), 0);
  const location = p.location || '主仓库';
  const clean = v => { const s = String(v ?? '').trim(); return s === '标准版' ? '' : s; };
  check(!location.startsWith('委外仓·'), '请选择本地库位');
  function add(type, item, delta, tag, external, source = '') {
    rows.push({Movement_Type:type, Item_ID:item, Qty_Delta:delta, Lot_Spec_Tag:tag,
      Location_Holder:external ? '委外仓·' + partner : location,
      Custodian_Partner_ID:external ? partner : '', Related_Ledger_ID:source,
      Ref_Order_ID:order.Order_ID, Ref_Order_Line_ID:p.line, Assembly_Batch_ID:batch,
      Notes:p.notes || '', Txn_Date:p.date});
  }
  // Allocate actual sent lots FIFO, splitting across dispatches when necessary.
  function use(item, amount, type) {
    for (const src of related) {
      if (src.Item_ID !== item || src.Movement_Type !== '501_SUB_SEND' || !amount) continue;
      const left = Number(src.Qty_Delta) + sum(related.concat(rows).filter(r =>
        r.Custodian_Partner_ID && r.Related_Ledger_ID === src.Ledger_ID));
      const n = Math.min(amount, left);
      if (n <= 0) continue;
      add(type,item,-n,clean(src.Lot_Spec_Tag),true,src.Ledger_ID);
      if (type === '504_SUB_RETURN') add(type,item,n,clean(src.Lot_Spec_Tag),false,src.Ledger_ID);
      amount -= n;
    }
    check(!amount, item + ' 本单委外余料不足，缺少 ' + amount);
  }
  if (p.op === 'return' || p.op === 'loss') {
    check(p.op !== 'loss' || String(p.notes || '').trim(), '请填写损耗原因');
    use(p.item, qty, p.op === 'return' ? '504_SUB_RETURN' : '505_SUB_LOSS');
  } else {
    check(!['Cancelled','Done'].includes(order.Status) && !['Cancelled','Done'].includes(line.Line_Status), '单据已关闭');
    const snapshot = data.Subcontract_BOM?.find(r=>r.Order_Line_ID===p.line);
    const recipe = snapshot ? JSON.parse(snapshot.Recipe_JSON) : BOM_Recipe.filter(r => r.Parent_Item_ID === line.Item_ID);
    if (snapshot) check(snapshot.Item_ID === line.Item_ID,'委外单与冻结配方不匹配');
    check(recipe.length && recipe.every(r => ['COMPANY','SUPPLIER'].includes(r.Supply_Mode || 'COMPANY')), '请检查成品 BOM 及供料方式');
    const parts = recipe.filter(r => r.Supply_Mode !== 'SUPPLIER' && String(r.Is_Optional).toLowerCase() !== 'true');
    if (p.op === 'send') {
      check(parts.some(r => r.Child_Item_ID === p.item), '只能发出本单我司必选子件');
      const tag = clean(p.tag);
      const balance = sum(ledger.filter(r => !r.Custodian_Partner_ID && r.Item_ID === p.item &&
        (r.Location_Holder || '主仓库') === location && clean(r.Lot_Spec_Tag) === tag));
      check(balance >= qty, '本地所选规格库存不足，可用 ' + balance);
      add('501_SUB_SEND',p.item,-qty,tag,false);
      add('501_SUB_SEND',p.item,qty,tag,true);
    } else {
      check(p.op === 'receive' && qty + Number(line.Fulfilled_Qty || 0) <= Number(line.Requested_Qty), '收货超过订单余量');
      for (const r of parts) {
        const n = Number(r.Qty_Per_Unit) * qty;
        check(Number.isSafeInteger(n) && n > 0, 'BOM 用量异常');
        use(r.Child_Item_ID,n,'502_SUB_CONSUME');
      }
      add('503_SUB_RECEIVE',line.Item_ID,qty,clean(line.Spec_Variant),false);
    }
  }
  return rows;
}

// Pure validation is also embedded in Code.gs. Keep both paths covered by the parity test.
function dispatchRows(data, ids, quantities = {}) {
  const orders = new Map(data.Order_Master.map(o=>[o.Order_ID,o]));
  const lines = new Map(data.Order_Line.map(l=>[l.Order_Line_ID,l]));
  const items = new Map(data.Item_Master.map(i=>[i.Item_ID,i]));
  const contacts = new Map(data.Contact_Master.map(c=>[c.Contact_ID,c]));
  const partners = new Map(data.Partner_Master.map(p=>[p.Partner_ID,p]));
  if (!ids.length || new Set(ids).size !== ids.length) throw Error('请选择有效且不重复的出货明细');
  return ids.map(id=>{
    const l = lines.get(id);
    const o = l && orders.get(l.Order_ID);
    const item = l && items.get(l.Item_ID);
    const contact = o && contacts.get(o.Contact_ID);
    const partner = o && partners.get(o.Partner_ID);
    if (!o || !item || !partner || !['SO_FORMAL','RD_SAMPLE'].includes(o.Order_Category) ||
        [o.Status,l.Line_Status].some(s=>['Cancelled','Done'].includes(s)) ||
        (o.Contact_ID && (!contact || contact.Partner_ID !== o.Partner_ID)))
      throw Error('明细 '+id+' 已关闭、非出货类型或收货资料异常，请刷新核对');
    const remaining = Number(l.Requested_Qty)-Number(l.Fulfilled_Qty||0);
    const qty = Number(quantities[id] ?? remaining);
    if (!Number.isSafeInteger(remaining) || !Number.isSafeInteger(qty) || qty<1 || qty>remaining)
      throw Error((item.Item_Name||id)+' 本次数量应为 1 至 '+remaining+' 的整数');
    return {id,order:o.Order_ID,partner:o.Partner_ID,contact:o.Contact_ID||'',company:partner.Partner_Name,
      recipient:[contact?.Contact_Name,contact?.Phone].filter(Boolean).join(' '),address:contact?.Shipping_Address||'',
      po:o.External_Order_No||'',project:o.Project_ID||'',dri:o.Our_DRI||'',date:l.Planned_Date||'',
      item:l.Item_ID,name:item.Item_Name,part:[l.Item_ID,item.Drawing_Number].filter(Boolean).join(' · '),spec:l.Spec_Variant||'',unit:item.Unit||'pcs',remaining,qty};
  }).sort((a,b)=>String(a.date||'9999').localeCompare(String(b.date||'9999')) || a.id.localeCompare(b.id));
}

function dispatchPO(value){
  return String(value||'').trim().replace(/^(?:PO\s*[·:：]\s*)+/i,'').trim();
}

function groupDispatch(rows,byPO=false) {
  const groups=new Map();
  for(const r of rows){
    const po=dispatchPO(r.po);
    const valid=po&& !/^(?:TBD|TBA|N\/A|NA|NONE|NULL|待定|待补|暂无|无|[-—/]+)$/i.test(po);
    const key=JSON.stringify(byPO&&valid?['po',po]:[r.partner,r.contact,r.address,r.contact?'':r.order,byPO?po:'']);
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(r);
  }
  return [...groups.values()];
}

function archiveNote_(db,p) {
  if (!db.useApi || !p.requestId) fail_('INVALID_INPUT','归档需要 Sheets API 和请求编号');
  const notes=db.tables.Delivery_Note.rows.map(e=>e.data);
  const existing=notes.find(r=>r.Request_ID===p.requestId);
  if(existing) return {note:existing,deduplicated:true};
  const draft=p.doc;
  const rows=dispatchRows(exportDbSnapshot_(db).data,draft.rows.map(r=>r.id),
    Object.fromEntries(draft.rows.map(r=>[r.id,r.qty])));
  const mixed=groupDispatch(rows).length!==1;
  if((mixed&&(!draft.mergeByPO||groupDispatch(rows,true).length!==1||!rows.some(r=>r.id===draft.destinationId))) || rows.some((row,i)=>Object.keys(row).some(k=>row[k]!==draft.rows[i][k])))
    fail_('INVALID_INPUT','明细或收件信息已变更，请刷新后重新核对');
  const date=todayStr_();
  const prefix='DN-'+date.replace(/-/g,'')+'-';
  const max=notes.reduce((n,r)=>String(r.Note_ID).startsWith(prefix)?Math.max(n,Number(String(r.Note_ID).slice(prefix.length))||0):n,0);
  if(p.printOrder!=null){
    const positions=new Map(rows.map(r=>[r.id,r]));
    if(!Array.isArray(p.printOrder)||p.printOrder.length!==rows.length||
       new Set(p.printOrder).size!==rows.length||p.printOrder.some(id=>!positions.has(id)))
      fail_('INVALID_INPUT','打印顺序与已校验明细不一致');
    rows.splice(0,rows.length,...p.printOrder.map(id=>positions.get(id)));
  }
  const doc={rows,archived:true,noteNo:prefix+String(max+1).padStart(3,'0'),date};
  for(const key of ['company','recipient','address','title','dri','po','memo','project','checker','sign'])
    doc[key]=String(draft[key]||'').trim();
  if(!doc.title||!doc.company||!doc.recipient||!doc.address) fail_('INVALID_INPUT','请补全收件资料');
  const destination=rows.find(r=>r.id===draft.destinationId)||rows[0];
  if(mixed){
    doc.mergeByPO=true;
    doc.destinationId=destination.id;
    doc.po=dispatchPO(destination.po);
  }
  Object.assign(doc,senderSnapshot_(draft));
  if(draft.templateType==='formal'){
    if(draft.templateVersion!==1)fail_('INVALID_INPUT','送货单模板版本不兼容');
    doc.templateType='formal';
    doc.templateVersion=1;
    doc.title='送货单';
    doc.dri=doc.checker=doc.sign='';
    for(const key of ['deliveryDate','recipientName','recipientPhone'])doc[key]=String(draft[key]||'').trim();
    if(!doc.recipientName||!/^\d{4}-\d{2}-\d{2}$/.test(doc.deliveryDate)||
      !Number.isFinite(Date.parse(doc.deliveryDate))||new Date(doc.deliveryDate).toISOString().slice(0,10)!==doc.deliveryDate)
      fail_('INVALID_INPUT','请检查送货日期和收货联系人');
    doc.recipient=[doc.recipientName,doc.recipientPhone].filter(Boolean).join(' ');
    const inputs=new Map(draft.rows.map(r=>[r.id,r]));
    for(const row of rows){
      for(const key of ['printType','printSpec','printRemark']){
        row[key]=String(inputs.get(row.id)[key]||'').trim();
        if(row[key].length>120)fail_('INVALID_INPUT','单行打印内容超过 120 字');
      }
    }
  }
  const json=JSON.stringify(doc);
  if(json.length>48000)fail_('INVALID_INPUT','单据过长，请拆单');
  const note=upsertDbRow_(db,'Delivery_Note',{Note_ID:doc.noteNo,Request_ID:p.requestId,Print_Date:date,
    Partner_ID:destination.partner,Document_JSON:json},false);
  return {note};
}

// Pure functions mirrored in GAS for validation under the script lock.
function validateRecipe(parent, rows, all) {
  const seen = new Set();
  const parents = new Map();
  for (const r of all) {
    if (!parents.has(r.Child_Item_ID)) parents.set(r.Child_Item_ID, []);
    parents.get(r.Child_Item_ID).push(r.Parent_Item_ID);
  }
  const blocked = new Set([parent]);
  for (const id of blocked) for (const p of parents.get(id) || []) blocked.add(p);
  for (const r of rows) {
    const child = r.Child_Item_ID;
    if (!child) throw Error('请选择子料或移除空行');
    if (parent === child) throw Error('BOM 子料不能引用父项物料自身');
    if (seen.has(child)) throw Error('同一父项不能重复添加相同子料，请合并用量');
    if (blocked.has(child)) throw Error(child + ' 会形成循环引用，请更换子料');
    if (!Number.isSafeInteger(Number(r.Qty_Per_Unit)) || Number(r.Qty_Per_Unit)<1) throw Error('单套用量必须是正整数');
    if (!['COMPANY','SUPPLIER'].includes(r.Supply_Mode || 'COMPANY')) throw Error('未知供料方式');
    seen.add(child);
  }
}

function recipeLines(data,parent) {
  return data.BOM_Recipe.filter(b=>b.Parent_Item_ID===parent).map(b=>({
    Recipe_ID:b.Recipe_ID,Child_Item_ID:b.Child_Item_ID,Qty_Per_Unit:Number(b.Qty_Per_Unit),
    Is_Optional:String(b.Is_Optional).toLowerCase()==='true',Supply_Mode:b.Supply_Mode||'COMPANY',Notes:b.Notes||''
  }));
}

// Run once in the script editor, never exposed as a web action.
const PHOTO_DIRS={ITEM:'Items',ORDER:'Orders',PARTNER:'Partners',LEDGER:'Inventory',PRODUCTION:'Production',SUBCONTRACT:'Subcontract'};
function photoChild_(parent,name,create){
  const children=parent.getFoldersByName(name);
  if(!children.hasNext()){
    if(create)return parent.createFolder(name);
    fail_('CONFIGURATION','缺少图片目录 '+name);
  }
  const child=children.next();
  if(children.hasNext()||child.isTrashed())fail_('CONFIGURATION','请检查重名或已移除的目录 '+name);
  return child;
}
function photoFolder_(kind,id,create){
  const root=PropertiesService.getScriptProperties().getProperty('ALLOCATION_ATTACHMENTS_ID');
  if(!root)fail_('CONFIGURATION','请先运行 configureAllocationPhotos');
  if(!Object.prototype.hasOwnProperty.call(PHOTO_DIRS,kind)||!id||/[\\/]/.test(id))fail_('INVALID_INPUT','图片关联无效');
  const base=DriveApp.getFolderById(root);
  if(base.isTrashed())fail_('CONFIGURATION','图片根目录已移除');
  return photoChild_(photoChild_(base,PHOTO_DIRS[kind]),id,create);
}
function photoRows_(db,kind,id){
  const table={ITEM:'Item_Master',ORDER:'Order_Master',PARTNER:'Partner_Master'}[kind];
  const valid=table&&typeof table==='string'?db.tables[table].byId.get(id)?.data:
    db.tables.Inventory_Ledger.rows.map(x=>x.data).find(r=>{
      const type=/^60[1-5]_/.test(r.Movement_Type)?'PRODUCTION':/^50[1-5]_/.test(r.Movement_Type)?'SUBCONTRACT':'LEDGER';
      return kind===type&&id===(r.Movement_Group_ID||r.Assembly_Batch_ID||r.Shipment_ID||r.Ledger_ID);
    });
  if(!id||!valid||String(valid.Is_Archived).toLowerCase()==='true')fail_('NOT_FOUND','请先保存业务记录并刷新');
  return db.tables.Attachment_Master.rows.map(e=>e.data).filter(r=>r.Entity_Type===kind&&r.Entity_ID===id&&String(r.Is_Archived).toLowerCase()!=='true')
    .sort((a,b)=>a.Sort_Order-b.Sort_Order);
}
function savePhotos_(db,p){
  if(!db.useApi)fail_('CONFIGURATION','需要 Sheets API 和附件表');
  const {kind,id,photos,baseline}=p;
  const old=photoRows_(db,kind,id);
  if(!Array.isArray(photos)||photos.length>6||!Array.isArray(baseline))fail_('INVALID_INPUT','每组最多 6 张图片');
  if(JSON.stringify(old.map(r=>[r.Attachment_ID,+r.Record_Version]))!==JSON.stringify(baseline))
    fail_('VERSION_CONFLICT','图册已变化，请刷新并重新打开');
  const keep=new Map(old.map(r=>[r.Attachment_ID,r]));
  const ready=photos.map(a=>{
    const fields={Description:String(a.note||'').trim().slice(0,200),Image_Type:String(a.type||'实物').slice(0,24)};
    if(a.key){
      if(!keep.has(a.key)||a.src)fail_('INVALID_INPUT','只能保留当前图册已有图片');
      keep.delete(a.key);return {fields,key:a.key};
    }
    const match=/^data:image\/jpeg;base64,([A-Za-z0-9+/]+=*)$/.exec(a.src);
    if(!match||match[1].length>7000000)fail_('INVALID_INPUT','图片格式或大小异常');
    const bytes=Utilities.base64Decode(match[1]);
    if(bytes.length<4||(bytes[0]&255)!==255||(bytes[1]&255)!==216||(bytes[2]&255)!==255)fail_('INVALID_INPUT','图片内容无效');
    return {fields,bytes,digest:Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,bytes)).slice(0,24)};
  });
  if(ready.filter(a=>a.bytes).reduce((n,a)=>n+a.bytes.length,0)>5200000)fail_('INVALID_INPUT','新增图片过大，请分批保存');
  const folder=ready.some(a=>a.bytes)?photoFolder_(kind,id,true):null;
  const updated=ready.map((a,i)=>{
    const record={...a.fields,Sort_Order:i+1,Is_Cover:i===0};
    if(a.key)record.Attachment_ID=a.key;
    else{
      const raw=kind==='ITEM'?db.tables.Item_Master.byId.get(id).data.Item_Name:'';
      const label=Array.from(String(raw||'').replace(/[\\/:*?"<>|\x00-\x1f]+/g,'-').trim()).slice(0,80).join('');
      const suffix='_'+a.digest+'.jpg';
      let name=id+(label?'_'+label:'')+suffix;
      let files=folder.getFilesByName(name);
      if(kind==='ITEM'&&!files.hasNext()){
        const previous=new Set(db.tables.Attachment_Master.rows.map(r=>r.data)
          .filter(r=>r.Entity_Type===kind&&r.Entity_ID===id&&String(r.File_Name).endsWith(suffix))
          .map(r=>r.File_Name));
        for(const candidate of previous){
          if(candidate===name)continue;
          const found=folder.getFilesByName(candidate);
          if(found.hasNext()){files=found;name=candidate;break}
        }
      }
      const file=files.hasNext()?files.next():folder.createFile(Utilities.newBlob(a.bytes,'image/jpeg',name));
      Object.assign(record,{Attachment_ID:'ATT-'+Utilities.getUuid(),Entity_Type:kind,Entity_ID:id,
        File_ID:file.getId(),File_URL:file.getUrl(),File_Name:name});
    }
    return upsertDbRow_(db,'Attachment_Master',record,false);
  });
  for(const key of keep.keys())upsertDbRow_(db,'Attachment_Master',{Attachment_ID:key,Is_Archived:true,Is_Cover:false},false);
  return {photos:updated};
}
function photoTables_(kind){
  const table={ITEM:'Item_Master',ORDER:'Order_Master',PARTNER:'Partner_Master'}[kind];
  return ['Attachment_Master',typeof table==='string'?table:'Inventory_Ledger'];
}
function readPhoto_(sheetId,p){
  const db=openDb_(sheetId,true,photoTables_(p.kind));
  const row=photoRows_(db,p.kind,p.id).find(r=>r.Attachment_ID===p.key);
  if(!row)fail_('NOT_FOUND','图片不存在或已移除');
  const folder=photoFolder_(p.kind,p.id,false);
  const file=DriveApp.getFileById(row.File_ID);
  const parents=file.getParents();
  if(file.isTrashed()||!parents.hasNext()||parents.next().getId()!==folder.getId()||file.getMimeType()!=='image/jpeg')
    fail_('NOT_FOUND','图片位置或类型不符');
  const blob=(!p.full&&file.getThumbnail())||file.getBlob();
  return {src:'data:'+blob.getContentType()+';base64,'+Utilities.base64Encode(blob.getBytes())};
}

function validProductionLocation_(db,loc){
  return loc==='产线仓' &&
    db.tables.Location_Master.rows.some(({data:r})=>r.Location_Name===loc&&r.Location_Type==='PRODUCTION'&&String(r.Enabled).toLowerCase()==='true');
}
function recordProduction_(db,p){
  if(!db.useApi)fail_('INVALID_INPUT','生产操作需要 Sheets API');
  if(['finish','finishReturn'].includes(p.op)&&String(p.tag||'').trim())fail_('INVALID_INPUT','生产完工产出不再手工填写旧规格备注');
  const entry=db.tables.Order_Master.byId.get(p.order);
  if(!entry||!validProductionLocation_(db,entry.data.Production_Location))fail_('INVALID_INPUT','请核对生产仓位');
  if(db.tables.Inventory_Ledger.rows.some(e=>e.data.Movement_Group_ID===p.group))return {deduplicated:true};
  if(Number(p.version)!==Number(entry.data.Record_Version))fail_('INVALID_INPUT','订单已更新，请刷新后重试');
  const plan=planProduction(exportDbSnapshot_(db).data,p,p.group);
  for(const line of plan.additions||[]){
    if(db.tables.Order_Line.byId.has(line.Order_Line_ID))fail_('INVALID_INPUT','补料明细编号冲突，请刷新');
    upsertDbRow_(db,'Order_Line',line,false);
  }
  if(plan.rows.length)appendDbLedgerRows_(db,plan.rows,true);
  for(const u of plan.updates)patchDbCells_(db,'Order_Line',db.tables.Order_Line.byId.get(u.id),u.patch);
  patchDbCells_(db,'Order_Master',entry,{...plan.order,Record_Version:Number(p.version)+1,Updated_At:nowIso_(),Updated_By:ACTOR});
  return {group:p.group};
}
// A matching kit suggests consumption only. It never becomes the stocked output.
function finishRecipe(data,lines,output){
  const recipes=new Map(), ids=new Set(lines.map(x=>x.line.Item_ID));
  for(const r of data.BOM_Recipe||[]){
    if(r.Supply_Mode==='SUPPLIER'||String(r.Is_Optional).toLowerCase()==='true')continue;
    if(!recipes.has(r.Parent_Item_ID))recipes.set(r.Parent_Item_ID,new Map());
    const parts=recipes.get(r.Parent_Item_ID);
    parts.set(r.Child_Item_ID,(parts.get(r.Child_Item_ID)||0)+Number(r.Qty_Per_Unit));
  }
  const kits=data.Item_Master.filter(i=>{
    const parts=recipes.get(i.Item_ID);
    return i.Item_Type==='KIT'&&i.Status!=='Deprecated'&&parts?.size===ids.size&&[...ids].every(k=>parts.has(k));
  });
  const kit=kits.length===1?kits[0]:null;
  const own=recipes.get(output);
  const parts=own||recipes.get(kit?.Item_ID)||new Map();
  const stock=new Map();
  for(const x of lines)stock.set(x.line.Item_ID,(stock.get(x.line.Item_ID)||0)+x.left);
  let max=Infinity;
  for(const [id,n] of parts){
    if(!Number.isSafeInteger(n)||n<=0)return {parts:new Map(),max:0};
    max=Math.min(max,Math.floor((stock.get(id)||0)/n));
  }
  return {parts,max:parts.size?max:0,kit:own?null:kit};
}

// Shared with Code.gs. Production balances belong to one order line and lot.
function productionLines(data,order){
  const loc=order.Production_Location||'产线仓';
  const ledger=data.Inventory_Ledger;
  return data.Order_Line.filter(l=>l.Order_ID===order.Order_ID&&l.Line_Status!=='Cancelled').map(l=>{
    const history=ledger.filter(r=>r.Ref_Order_ID===order.Order_ID&&r.Ref_Order_Line_ID===l.Order_Line_ID&&r.Location_Holder===loc);
    const sum=code=>history.filter(r=>r.Movement_Type.startsWith(code)).reduce((n,r)=>n+Number(r.Qty_Delta),0);
    const issued=sum('601'),returned=-sum('602'),used=-sum('603'),lost=-sum('605');
    const clean=v=>{const s=String(v??'').trim();return s==='标准版'?'':s};
    const lots=new Map();
    for(const r of history){const t=clean(r.Lot_Spec_Tag);lots.set(t,(lots.get(t)||0)+Number(r.Qty_Delta));}
    const stock=new Map();
    for(const r of ledger)if(r.Item_ID===l.Item_ID&&(r.Location_Holder||'主仓库')==='主仓库'&&!r.Custodian_Partner_ID){
      const tag=clean(r.Lot_Spec_Tag);
      stock.set(tag,(stock.get(tag)||0)+Number(r.Qty_Delta));
    }
    return {line:l,stock,lots,issued,returned,used,lost,left:issued-returned-used-lost};
  });
}

function planProduction(data,p,group){
  const check=(v,msg)=>{if(!v)throw Error(msg)};
  const valid=n=>Number.isSafeInteger(n)&&n>0;
  const o=data.Order_Master.find(x=>x.Order_ID===p.order);
  check(o?.Order_Category==='PRODUCTION'&&!['Cancelled','Done'].includes(o.Status),'生产单已关闭或不存在');
  const loc=o.Production_Location||'产线仓';
  check(loc.startsWith('产线仓')&&!loc.includes('实验室'),'产线仓位异常');
  check(group&&/^\d{4}-\d\d-\d\d$/.test(p.date)&&Number.isFinite(Date.parse(p.date))&&new Date(p.date).toISOString().startsWith(p.date),'请检查业务日期');
  const lines=productionLines(data,o);
  check(lines.length&&lines.every(x=>x.issued===Number(x.line.Fulfilled_Qty||0)&&x.left>=0),'领用记录不一致，请先核对');
  if(p.op==='supplement'){
    check(lines.some(x=>x.issued),'请先登记首次领料');
    check(String(p.notes||'').trim(),'请填写补料原因');
    check(Array.isArray(p.items)&&p.items.length,'请添加补料明细');
    let next=0;
    for(const line of data.Order_Line){
      const match=/^OL-(\d+)$/.exec(line.Order_Line_ID);
      if(match) next=Math.max(next,Number(match[1]));
    }
    check(Number.isSafeInteger(next+p.items.length),'明细编号超出范围');
    const additions=[],seenItems=new Set();
    const issueItems=p.items.map(({item,qty,tag})=>{
      const material=data.Item_Master.find(i=>i.Item_ID===item);
      check(material&&material.Status!=='Deprecated'&&material.Item_Type!=='KIT','请选择有效实物物料');
      check(valid(Number(qty)),'补料数量必须为正整数');
      check(!lines.some(x=>x.line.Item_ID===item&&x.issued<Number(x.line.Requested_Qty)),item+' 尚有计划未领，请先登记领料');
      const key=JSON.stringify([item,String(tag||'').trim()]);
      check(!seenItems.has(key),'相同物料和批次请合并补料');
      seenItems.add(key);
      const line='OL-'+String(++next).padStart(3,'0');
      const originals=lines.filter(x=>x.line.Item_ID===item&&x.line.Line_Type!=='SUPPLEMENT'&&
        !String(x.line.Notes||'').startsWith('【生产补料】'));
      const parent=originals.length===1?originals[0].line.Order_Line_ID:'';
      additions.push({Line_Type:'SUPPLEMENT',Parent_Order_Line_ID:parent,Order_ID:o.Order_ID,Order_Line_ID:line,Item_ID:item,Spec_Variant:String(tag||'').trim(),Requested_Qty:Number(qty),
        Fulfilled_Qty:0,Line_Status:'Open',Planned_Date:p.date,Notes:'【生产补料】'+String(p.notes).trim()});
      return {line,qty,tag};
    });
    const staged={...data,Order_Line:data.Order_Line.concat(additions)};
    const plan=planProduction(staged,{...p,op:'issue',items:issueItems},group);
    for(const row of plan.rows){
      row.Source_Channel='生产补料';
      row.Business_Type='PRODUCTION_SUPPLEMENT';
      row.Reason_Code=lines.some(x=>x.line.Item_ID===row.Item_ID)?'EXTRA_QTY':'ADDED_ITEM';
    }
    for(const line of additions)Object.assign(line,plan.updates.find(u=>u.id===line.Order_Line_ID).patch);
    return {...plan,additions,updates:[]};
  }
  if(p.op==='undoReturn'){
    check(p.sourceGroup&&p.sourceGroup!==group&&String(p.notes||'').trim(),'请选择退料批次并填写撤销原因');
    const original=data.Inventory_Ledger.filter(r=>r.Ref_Order_ID===o.Order_ID&&
      r.Movement_Group_ID===p.sourceGroup&&r.Movement_Type==='602_PROD_RETURN');
    const debits=original.filter(r=>r.Location_Holder===loc&&Number(r.Qty_Delta)<0);
    check(debits.length&&original.length===2*debits.length,'本单退料记录不完整或不支持撤销');
    const linked=new Set(data.Inventory_Ledger.map(r=>r.Related_Ledger_ID).filter(Boolean));
    const matched=new Set(),taken=new Map();
    for(const r of original){
      check(r.Ledger_ID&&!r.Related_Ledger_ID&&!linked.has(r.Ledger_ID),'该退料已撤销或存在关联流水');
    }
    for(const r of debits){
      const qty=-Number(r.Qty_Delta),tag=String(r.Lot_Spec_Tag||'').trim();
      const x=lines.find(x=>x.line.Order_Line_ID===r.Ref_Order_Line_ID&&x.line.Item_ID===r.Item_ID);
      const pair=original.find(t=>!matched.has(t)&&t.Location_Holder==='主仓库'&&
        t.Item_ID===r.Item_ID&&t.Ref_Order_Line_ID===r.Ref_Order_Line_ID&&
        String(t.Lot_Spec_Tag||'').trim()===tag&&Number(t.Qty_Delta)===qty);
      check(pair&&x&&valid(qty),'无法匹配原退料明细');
      matched.add(pair);
      const key=JSON.stringify([r.Item_ID,tag]);
      taken.set(key,(taken.get(key)||0)+qty);
      check(taken.get(key)<=(x.stock.get(tag)||0),r.Item_ID+' 主仓原批次不足，无法撤销整批退料');
    }
    const rows=original.map(r=>({Movement_Type:r.Movement_Type,Item_ID:r.Item_ID,Lot_Spec_Tag:r.Lot_Spec_Tag,
      Qty_Delta:-Number(r.Qty_Delta),Location_Holder:r.Location_Holder,Ref_Order_ID:o.Order_ID,
      Ref_Order_Line_ID:r.Ref_Order_Line_ID,Movement_Group_ID:group,Related_Ledger_ID:r.Ledger_ID,
      Business_Type:'PRODUCTION_RETURN_REVERSAL',Reason_Code:'CORRECTION',Source_Channel:'撤销生产退料',Txn_Date:p.date,Notes:String(p.notes).trim()}));
    return {rows,updates:[],order:{Status:'Partial',Production_Status:o.Production_Status}};
  }
  if(p.op==='finishReturn'){
    check(Array.isArray(p.returns),'缺少本次退料明细');
    const plan=planProduction(data,{...p,op:'finish'},group);
    const {parts}=finishRecipe(data,lines,p.output);
    for(const [id,per] of parts){
      const used=-plan.rows.filter(r=>r.Movement_Type==='603_PROD_USE'&&r.Item_ID===id).reduce((sum,r)=>sum+r.Qty_Delta,0);
      check(used>=per*Number(p.qty),id+' 耗料不足，请按最新配方重新计算');
    }
    if(p.returns.length){
      const staged={...data,Inventory_Ledger:data.Inventory_Ledger.concat(plan.rows)};
      const back=planProduction(staged,{...p,op:'return',items:p.returns},group);
      plan.rows.push(...back.rows);
    }
    return plan;
  }
  const rows=[],updates=[],taken=new Map(),seen=new Set();
  function move(type,item,qty,place,tag,line=''){
    const business={issue:'PRODUCTION_ISSUE',return:'PRODUCTION_RETURN',loss:'PRODUCTION_LOSS'};
    rows.push({Business_Type:business[p.op]||type,Reason_Code:p.op==='loss'?'LOSS':'',Movement_Type:type,Item_ID:item,Lot_Spec_Tag:tag,Qty_Delta:qty,Location_Holder:place,
      Movement_Group_ID:group,Ref_Order_ID:o.Order_ID,Ref_Order_Line_ID:line,Txn_Date:p.date,
      Source_Channel:'生产管理',Notes:String(p.notes||'').trim()});
  }
  const items=p.items||[];
  check(['issue','return','finish','loss','close'].includes(p.op),'未知生产业务');
  if(p.op==='close'){
    check(!items.length&&lines.some(x=>x.issued)&&lines.every(x=>!x.left),'请先领料并处理全部产线余料');
    check(lines.every(x=>x.issued===Number(x.line.Requested_Qty))||String(p.notes||'').trim(),'未领齐结案请注明原因');
    return {rows,updates,order:{Status:'Done',Production_Status:'已结案',Closed_Date:p.date,
      Purpose_Background:[o.Purpose_Background,p.notes?'结案说明：'+p.notes:''].filter(Boolean).join('\n')}};
  }
  check(items.length,'请填写本次物料数量');
  if(p.op==='loss')check(String(p.notes||'').trim(),'请填写损耗原因');
  const clean=v=>{const s=String(v??'').trim();return s==='标准版'?'':s};
  for(const item of items){
    const x=lines.find(r=>r.line.Order_Line_ID===item.line);
    const qty=Number(item.qty),tag=clean(item.tag);
    check(x&&valid(qty),'明细或数量无效');
    const id=x.line.Item_ID;
    const key=JSON.stringify([item.line,tag]);
    check(!seen.has(key),'同一明细同一批次请合并数量');seen.add(key);
    const add=(type,n,place)=>move(type,id,n,place,tag,item.line);
    if(p.op==='issue'){
      const stockKey=JSON.stringify([id,tag]);
      const n=(taken.get(stockKey)||0)+qty;taken.set(stockKey,n);
      check(n<=(x.stock.get(tag)||0),id+' 主仓对应批次库存不足');
      x.issued+=qty;
      check(x.issued<=Number(x.line.Requested_Qty),id+' 超过待领数量');
      add('601_PROD_ISSUE',-qty,'主仓库');add('601_PROD_ISSUE',qty,loc);
    }else{
      check(qty<=(x.lots.get(tag)||0),id+' 超过本单本批次产线余量');
      if(p.op==='return'){add('602_PROD_RETURN',-qty,loc);add('602_PROD_RETURN',qty,'主仓库')}
      else add(p.op==='finish'?'603_PROD_USE':'605_PROD_LOSS',-qty,loc);
    }
  }
  if(p.op==='finish'){
    const output=data.Item_Master.find(i=>i.Item_ID===p.output);
    check(output&&['FG','SEMI'].includes(output.Item_Type)&&output.Status!=='Deprecated'&&valid(Number(p.qty)),'请选择有效的半成品或成品及数量');
    check(!rows.some(r=>r.Item_ID===p.output),'产出物料不能与本次耗料相同');
    move('604_PROD_IN',p.output,Number(p.qty),'主仓库',clean(p.tag));
  }
  if(p.op==='issue')for(const x of lines)if(x.issued!==Number(x.line.Fulfilled_Qty||0)){
    updates.push({id:x.line.Order_Line_ID,patch:{Fulfilled_Qty:x.issued,Line_Status:x.issued===Number(x.line.Requested_Qty)?'Done':'Partial'}});
  }
  return {rows,updates,order:{Status:'Partial',Production_Status:lines.every(x=>x.issued===Number(x.line.Requested_Qty))?'已领齐':'部分领料'}};
}
