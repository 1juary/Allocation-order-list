import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

function setup(){
  let n=0;
  const files=new Map(),folder={getId:()=>1,isTrashed:()=>false,
    getFoldersByName:()=>one(folder),getFilesByName:k=>one(files.get(k)),
    createFile:k=>{const f={getId:()=>k,getUrl:()=>k,getParents:()=>one(folder),isTrashed:()=>false,getMimeType:()=>'image/jpeg',
      getThumbnail:()=>({getContentType:()=>'image/jpeg',getBytes:()=>[1]})};files.set(k,f);return f}};
  function one(v){return {hasNext:()=>!!v,next:()=>{const t=v;v=null;return t}}}
  const ctx={DriveApp:{getFolderById:()=>folder,getFileById:id=>files.get(id)},
    PropertiesService:{getScriptProperties:()=>({getProperty:()=>1})},
    Utilities:{getUuid:()=>String(++n),base64Decode:s=>Array.from(Buffer.from(s,'base64')),
      newBlob:(a,b,c)=>c,computeDigest:(a,b)=>b,DigestAlgorithm:{SHA_256:1},
      base64Encode:()=> 'AQ==',base64EncodeWebSafe:b=>Buffer.from(b).toString('base64url')}};
  vm.runInNewContext(readFileSync('gas/Code.gs','utf8')+'\n'+readFileSync('gas/ops/DatabaseOps.gs','utf8')+';this.tables=TABLES;',ctx);
  const db={tables:{},requests:[],useApi:true};
  for(const [k,h] of Object.entries(ctx.tables))db.tables[k]=ctx.buildMemoryTable_(k,1,h,[h,...(k==='Item_Master'?[['A'],['B']]:[])]);
  ctx.openDb_=()=>db;
  return {ctx,db,files};
}
test('item photo uses master name and reuses stored files after renames',()=>{
  const {ctx,db,files}=setup(),item=db.tables.Item_Master.byId.get('A').data;
  const insert=()=>ctx.savePhotos_(db,{kind:'ITEM',id:'A',photos:[{src:'data:image/jpeg;base64,/9j/AA=='}],baseline:[]}).photos[0];
  item.Item_Name='头部主板/V2';
  const first=insert();
  assert.match(first.File_Name,/^A_头部主板-V2_.+\.jpg$/);
  item.Item_Name='头部主板';
  ctx.savePhotos_(db,{kind:'ITEM',id:'A',photos:[],baseline:[[first.Attachment_ID,1]]});
  assert.equal(insert().File_Name,first.File_Name);
  assert.equal(files.size,1);
});
test('Drive setup requires write permission and cleans its probe before saving configuration',()=>{
  const {ctx}=setup();
  const manifest=JSON.parse(readFileSync('gas/appsscript.json','utf8'));
  assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/drive'));
  const folder=ctx.DriveApp.getFolderById();
  let saved=false, cleaned=false, deny=true;
  ctx.ScriptApp={AuthMode:{FULL:1},requireScopes:(_,s)=>assert.deepEqual([...s],manifest.oauthScopes)};
  ctx.PropertiesService.getScriptProperties=()=>({getProperty:()=>1,setProperty:()=>{assert.ok(cleaned);saved=true}});
  const parent=(name,p)=>({...folder,getName:()=>name,getParents:()=>({next:()=>p})});
  const book=parent('',parent('01. Database',parent('Allocation-Workbench')));
  ctx.DriveApp.getFileById=id=>id===1?book:{getBlob:()=>({getDataAsString:()=>'ok'})};
  ctx.SpreadsheetApp={openById:()=>({getSheetByName:()=>({getRange:()=>({getValues:()=>[ctx.tables.Attachment_Master]})})})};
  folder.createFolder=()=>({createFile:()=>{if(deny)throw Error('denied');return {getId:()=>2}},setTrashed:v=>{cleaned=v}});
  assert.throws(()=>ctx.configureAllocationPhotos(),/denied/);
  assert.ok(cleaned&&!saved);
  deny=cleaned=false;
  ctx.configureAllocationPhotos();
  assert.ok(saved);
});
test('album creation, ownership, optimistic version, retry, ordering and archive',()=>{
  const {ctx,db,files}=setup();
  const p={kind:'ITEM',id:'A'};
  const save=(photos,baseline=[])=>ctx.savePhotos_(db,{...p,baseline,photos}).photos;
  const a={src:'data:image/jpeg;base64,/9j/AA=='},b={src:'data:image/jpeg;base64,/9j/AQ=='};
  assert.throws(()=>save([a,{src:'data:image/jpeg;base64,AAAA'}]));
  assert.throws(()=>save(Array(7).fill(a)));
  assert.equal(files.size,0);
  const rows=save([a,b]);
  assert.equal(files.size,2);
  assert.throws(()=>save([a,b]));
  assert.equal(files.size,2);
  const key=rows[0].Attachment_ID,other=rows[1].Attachment_ID;
  assert.throws(()=>ctx.savePhotos_(db,{...p,id:'B',baseline:[],photos:[{key}]}));
  assert.throws(()=>ctx.readPhoto_('',{...p,id:'B',key}));
  assert.ok(ctx.readPhoto_('',{...p,key}).src.startsWith('data:image/'));
  const next=save([{key:other,note:'背面'},{key}],[[key,1],[other,1]]);
  assert.equal(next[0].Is_Cover,true);
  assert.equal(next[1].Is_Cover,false);
  save([] ,[[other,2],[key,2]]);
  assert.equal(ctx.exportDbSnapshot_(db).data.Attachment_Master.length,0);
  assert.equal(files.size,2);
  assert.throws(()=>ctx.readPhoto_('',{...p,key}));
});

test('all modules import the exact same singleton photos.js specifier so ledger, orders and dashboard render thumbnails',async()=>{
  const { readdirSync } = await import('node:fs');
  const { join } = await import('node:path');
  const jsFiles = [];
  const walk = dir => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.name.endsWith('.js')) jsFiles.push(full);
    }
  };
  walk('src');
  for (const f of jsFiles) {
    const content = readFileSync(f, 'utf8');
    assert.doesNotMatch(
      content,
      /from\s+['"][^'"]*photos\.js\?[^'"]*['"]/,
      `${f} must import photos.js without mismatched query string so store state is shared across all views`
    );
  }

  const { installPhotos, thumb } = await import('../src/photos.js');
  const { renderLedgerView } = await import('../src/views/ledgerView.js');
  const { createMockData } = await import('../src/mock.js');
  const data = createMockData();
  const targetItem = data.Inventory_Ledger[0].Item_ID;
  data.Attachment_Master = [{
    Attachment_ID: 'ATT-COVER-1',
    Entity_Type: 'ITEM',
    Entity_ID: targetItem,
    Description: '封面实物图',
    Image_Type: '实物',
    Sort_Order: 1,
    Record_Version: 1,
    Is_Cover: true
  }];
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} };
  globalThis.MutationObserver ??= class { observe() {} disconnect() {} };
  if (globalThis.document?.body) {
    installPhotos({ state: { data, config: {} } }, () => {});
  } else {
    // Minimal shim to allow installPhotos to initialize module-level store
    const prevDoc = globalThis.document;
    globalThis.document = {
      body: { nodeType: 1, matches: () => false, querySelectorAll: () => [] },
      addEventListener() {}
    };
    try {
      installPhotos({ state: { data, config: {} } }, () => {});
    } finally {
      globalThis.document = prevDoc;
    }
  }
  assert.match(thumb(targetItem), /data-photo="ATT-COVER-1"/);
  const ledgerHtml = renderLedgerView(data, { scope: 'ALL', filters: { ledgerPlace: 'ALL', ledgerGroup: 'all' } });
  assert.match(ledgerHtml, /data-photo="ATT-COVER-1"/);
});
