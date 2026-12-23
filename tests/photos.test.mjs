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
  vm.runInNewContext(readFileSync('gas/Code.gs','utf8')+';this.tables=TABLES;',ctx);
  const db={tables:{},requests:[],useApi:true};
  for(const [k,h] of Object.entries(ctx.tables))db.tables[k]=ctx.buildMemoryTable_(k,1,h,[h,...(k==='Item_Master'?[['A'],['B']]:[])]);
  ctx.openDb_=()=>db;
  return {ctx,db,files};
}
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
