/**
 * Allocation Workbench — GAS 5.0 database operations (RUN MANUALLY, NEVER DEPLOY AS API)
 *
 * This file owns schema creation, migrations and one-time configuration. The Web App
 * runtime in gas/Code.gs does not call these entry points and doPost rejects initSchema.
 * Add this file only to a maintenance copy of the Apps Script project or keep it in
 * a separate maintenance project, then run the named function from the editor.
 */

/* ==================== 一键初始化表结构 ==================== */

// Run once on the existing workbook before publishing 3.1. Never rewrite business rows.
function migrateAllocation31(){return migrateAllocation34()}
function migrateAllocation34(){return migrateAllocation35()}
function migrateAllocation35(){return migrateAllocation36()}
function migrateAllocation36(){return migrateAllocation38()}
function migrateAllocation38(){
  const lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try{
    const book=SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID'));
    const changes=[];
    for(const name of ['Order_Line','Inventory_Ledger','Inventory_Allocation','Shipment_Header','Employee_Master','UI_Sort_Preference','Loan_Change_Log']){
      const sheet=book.getSheetByName(name);
      const headers=TABLES[name];
      const min={Order_Line:9,Inventory_Ledger:20,Inventory_Allocation:0,Shipment_Header:16,Employee_Master:0,UI_Sort_Preference:0,Loan_Change_Log:0}[name];
      if(!sheet&&min)throw Error('缺少 '+name);
      const width=sheet?sheet.getLastColumn():0;
      const actual=width?sheet.getRange(1,1,1,width).getValues()[0]:[];
      if(width<min||actual.some((value,i)=>value!==headers[i]))throw Error(name+' 表头或列顺序不符，已停止迁移');
      if(width<headers.length)changes.push({name,width,headers});
    }
    for(const {name,width,headers} of changes){
      const sheet=book.getSheetByName(name)||book.insertSheet(name);
      if(sheet.getMaxColumns()<headers.length)sheet.insertColumnsAfter(sheet.getMaxColumns(),headers.length-sheet.getMaxColumns());
      sheet.getRange(1,width+1,1,headers.length-width).setValues([headers.slice(width)]);
    }
    SpreadsheetApp.flush();
    console.log('3.8 表结构核对完成，更新表数 '+changes.length);
  }finally{lock.releaseLock()}
}

// GAS 4.2: append the order-level default sender reference without touching business rows.
function migrateAllocation42(){
  const lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try{
    const book=SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID'));
    const sheet=book.getSheetByName('Order_Master');
    if(!sheet)throw Error('缺少 Order_Master');
    const headers=TABLES.Order_Master;
    if(sheet.getMaxColumns()<headers.length)sheet.insertColumnsAfter(sheet.getMaxColumns(),headers.length-sheet.getMaxColumns());
    const width=sheet.getLastColumn();
    const actual=sheet.getRange(1,1,1,Math.max(26,width)).getValues()[0];
    if(actual.length<26||actual.slice(0,26).some((value,i)=>value!==headers[i]))throw Error('Order_Master 原 26 列表头或列顺序不符，已停止迁移');
    if(width>=27&&String(actual[26]||'').trim()&&actual[26]!==headers[26])throw Error('Order_Master 第 27 列不是 Default_Sender_Employee_ID，已停止迁移');
    if(!String(actual[26]||'').trim())sheet.getRange(1,27).setValue(headers[26]);
    SpreadsheetApp.flush();
    return {migrated:true,sheet:'Order_Master',column:27,header:headers[26]};
  }finally{lock.releaseLock()}
}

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
      if(actual.slice(idx+1).some(value=>String(value||'').trim()))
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
    return {migrated:true,schemaVersion:SCHEMA_VERSION,changes};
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
        sheet.getRange(2, 1, 4, 5).setValues([
          ['LOC-001', '主仓库', 'MAIN', true, true],
          ['LOC-002', '实验室', 'LAB', false, true],
          ['LOC-003', '产线仓', 'PRODUCTION', false, true],
          ['LOC-004', '个人借用仓', 'PERSONAL', false, true]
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
