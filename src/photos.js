import {helpDot} from './components/helpDot.js?v=drawer61';
import {grip} from './rowMove.js';
import {callGas} from './api.js';
import {escapeHtml as h} from './model.js?v=order32a';

let store,toast,scope;
const cache=new Map(),queue=[];
let running=0;

// Persistent browser cache (IndexedDB). Keyed by sheet + attachment + version, so edits invalidate automatically.
const DB_NAME='allocation-photo-cache',DB_STORE='img',LIMITS={thumb:400,full:80};
let dbPromise=null;
function openDb(){
  if(dbPromise)return dbPromise;
  dbPromise=new Promise(resolve=>{
    try{
      if(typeof indexedDB==='undefined')return resolve(null);
      const req=indexedDB.open(DB_NAME,1);
      req.onupgradeneeded=()=>{const s=req.result.createObjectStore(DB_STORE);s.createIndex('kind_t',['kind','t'])};
      req.onsuccess=()=>resolve(req.result);
      req.onerror=req.onblocked=()=>resolve(null);
    }catch{resolve(null)}
  });
  return dbPromise;
}
async function idbGet(key){
  const db=await openDb();if(!db)return null;
  return new Promise(resolve=>{
    try{
      const tx=db.transaction(DB_STORE,'readonly'),s=tx.objectStore(DB_STORE),req=s.get(key);
      req.onsuccess=()=>resolve(req.result?.src||null);
      req.onerror=()=>resolve(null);
    }catch{resolve(null)}
  });
}
async function idbPut(key,src,kind){
  const db=await openDb();if(!db)return;
  try{
    const tx=db.transaction(DB_STORE,'readwrite'),s=tx.objectStore(DB_STORE);
    s.put({src,kind,t:Date.now()},key);
    const idx=s.index('kind_t'),range=IDBKeyRange.bound([kind,0],[kind,Infinity]),count=idx.count(range);
    count.onsuccess=()=>{
      let extra=count.result-LIMITS[kind];if(extra<=0)return;
      idx.openCursor(range).onsuccess=e=>{const c=e.target.result;if(c&&extra-->0){c.delete();c.continue()}};
    };
  }catch{}
}
export async function clearPhotoCache(){
  cache.clear();
  const db=await openDb();if(!db)return;
  try{db.transaction(DB_STORE,'readwrite').objectStore(DB_STORE).clear()}catch{}
}
function pump(){
  while(queue.length&&running<3){
    const task=queue.shift();
    running++;
    task().finally(()=>{running--;pump()});
  }
}
export function album(data,kind,id){
  return (data?.Attachment_Master||[]).filter(r=>r.Entity_Type===kind&&r.Entity_ID===id&&String(r.Is_Archived).toLowerCase()!=='true')
    .sort((a,b)=>Number(a.Sort_Order)-Number(b.Sort_Order));
}
export function ledgerAlbum(r){
  const type=/^60[1-5]_/.test(r.Movement_Type)?'PRODUCTION':/^50[1-5]_/.test(r.Movement_Type)?'SUBCONTRACT':'LEDGER';
  return [type,r.Movement_Group_ID||r.Assembly_Batch_ID||r.Shipment_ID||r.Ledger_ID];
}
export function photoButton(kind,id,title='图片'){
  if(!id)return '';
  const n=album(store?.state.data,kind,id).length;
  return `<button type="button" class="sm album-trigger" data-album="${h(kind)}" data-record="${h(id)}">${title}${n?' · '+n:' ＋'}</button>`;
}
export function thumb(id,size='',kind='ITEM'){
  const first=album(store?.state.data,kind,id)[0];
  return first?imageHTML(first,size):size==='tile'?'<span class="photo-empty">暂无图片</span>':'';
}
function imageHTML(row,size){
  return `<img class="photo-thumb ${size}" data-photo="${h(row.Attachment_ID)}" alt="${h(row.Description||'实物图')}" title="${h(row.Description||'查看图片')}">`;
}
export function source(row,full=false){
  if(row.src)return Promise.resolve(row.src);
  const config=store.state.config;
  if(scope!==config){cache.clear();scope=config}
  const key=row.Attachment_ID+':'+row.Record_Version+':'+full;
  const diskKey=(config?.spreadsheetId||'demo')+'|'+key,kind=full?'full':'thumb';
  if(!cache.has(key)){
    const req=idbGet(diskKey).then(hit=>hit||new Promise((resolve,reject)=>{
      queue.push(async()=>{
        try{
          if(config!==store.state.config)throw Error('连接已切换');
          const r=await callGas(config,'readPhoto',{kind:row.Entity_Type,id:row.Entity_ID,key:row.Attachment_ID,full});
          if(config!==store.state.config||!/^data:image\/(jpeg|png|webp);base64,/.test(r.src))throw Error('图片不可用');
          idbPut(diskKey,r.src,kind);
          resolve(r.src);
        }catch(e){reject(e)}
      });
      pump();
    }));
    req.catch(()=>cache.delete(key));
    // Keep many thumbnails but only a few full-size images in memory; the rest stay on disk.
    const same=[...cache.keys()].filter(k=>k.endsWith(':'+full));
    for(const k of same.slice(0,Math.max(0,same.length-(full?6:120)+1)))cache.delete(k);
    cache.set(key,req);
  }
  return cache.get(key);
}
export async function printCovers(ids){
  const map=new Map();
  let failed=0;
  await Promise.all([...new Set(ids)].map(async id=>{
    const r=album(store?.state.data,'ITEM',id)[0];
    if(!r)return;
    try{
      const img=new Image();img.src=await source(r);await img.decode();map.set(id,img);
    }catch{failed++}
  }));
  return {map,failed};
}
async function compress(file){
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>20*1024*1024)
    throw Error('请选择 20 MB 以内的 JPG、PNG 或 WebP');
  const bitmap=await createImageBitmap(file);
  try{
    const c=document.createElement('canvas'),scale=Math.min(1,1800/Math.max(bitmap.width,bitmap.height));
    c.width=Math.max(1,Math.round(bitmap.width*scale));c.height=Math.max(1,Math.round(bitmap.height*scale));
    const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(bitmap,0,0,c.width,c.height);
    return c.toDataURL('image/jpeg',.84);
  }finally{bitmap.close()}
}
function popup(html,label){
  const dialog=document.createElement('dialog');
  dialog.className='photo-window';dialog.setAttribute('aria-label',label);
  dialog.innerHTML=html;document.body.append(dialog);
  dialog.onclose=()=>{if(!dialog.dataset.saving&& !dialog.open)dialog.remove()};
  dialog.showModal();
  return dialog;
}
function show(rows,index){
  const dlg=popup(`<header><b></b><button>关闭</button></header>
    <img class="photo-full" alt="大图"><p></p><footer><button>上一张</button><a download>下载大图</a><button>下一张</button></footer>`,'查看图片');
  const [exit,prev,next]=dlg.querySelectorAll('button'),img=dlg.querySelector('img'),a=dlg.querySelector('a');
  let serial=0;
  async function draw(){
    const n=++serial,r=rows[index];
    dlg.querySelector('b').textContent='图片 '+(index+1)+' / '+rows.length;
    dlg.querySelector('p').textContent=r.note||r.Description||'';
    a.hidden=true;img.removeAttribute('src');img.alt='加载中…';
    // Show the cached thumbnail at once while the full-size image loads.
    if(!r.src)source(r).then(t=>{if(serial===n&&!img.dataset.full)img.src=t},()=>{});
    delete img.dataset.full;
    try{
      const url=await source(r,true);
      if(serial!==n)return;
      img.dataset.full='1';img.src=url;a.href=url;a.download=r.File_Name||'物料照片.jpg';a.hidden=false;
      // Prefetch neighbours so 上一张/下一张 feel instant.
      for(const d of [1,-1]){const x=rows[(index+d+rows.length)%rows.length];if(x&&x!==r&&!x.src)source(x,true).catch(()=>{})}
    }catch{if(!img.getAttribute('src'))img.alt='图片读取失败，请刷新后重试'}
  }
  exit.onclick=()=>dlg.close();
  prev.onclick=()=>{index=(index+rows.length-1)%rows.length;draw()};
  next.onclick=()=>{index=(index+1)%rows.length;draw()};
  dlg.onkeydown=e=>{if(e.key==='ArrowLeft')prev.click();if(e.key==='ArrowRight')next.click()};
  draw();
}
export function managePhotos(kind,id){
  const {data,config,mode,schemaVersion}=store.state;
  const demo=mode==='demo';
  if(!demo&&!(Number(schemaVersion)>=2.6))return toast('图片功能需要 GAS 2.6，请完成部署后刷新','info');
  const old=album(data,kind,id);
  let list=old.map(r=>({...r,key:r.Attachment_ID,note:r.Description,type:r.Image_Type}));
  const baseline=old.map(r=>[r.Attachment_ID,Number(r.Record_Version)]);
  const types=['实物','标签','装配','凭证','异常','其他'];
  const item=data.Item_Master.find(i=>i.Item_ID===id);
  const dlg=popup(`<header><b>${h(item?.Item_Name||'辅助图片')} · ${h(id)}</b><button data-exit>关闭</button></header>
    <button class="photo-drop">＋ 选择图片，拖入或按 Ctrl + V 粘贴<br><small>JPG / PNG / WebP · 最多 6 张 · 首张为封面</small></button>
    <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden>
    <div class="photo-list"></div>
    <p role="status"></p><footer><small>${demo?'演示模式 · 仅本页有效':helpDot('图片独立保存，不改变库存。移除仅归档关联。')}</small><button class="primary" data-save>保存图片</button></footer>`,'管理图片');
  const q=s=>dlg.querySelector(s),box=q('.photo-list'),file=q('[type=file]'),status=q('[role=status]'),save=q('[data-save]');
  let busy=false,dirty=false;
  function lock(value){
    busy=value;
    for(const el of dlg.querySelectorAll('input,button,select'))el.disabled=value;
    save.disabled=value||!dirty;
  }
  function draw(){
    box.innerHTML=list.map((r,i)=>`<div class="photo-entry" data-movable="" data-index="${i}">${grip("移动图片")}
      <button data-act="view" title="查看大图">${r.src?`<img class="photo-thumb large" alt="${h(r.fileName||'本地图片')}" src="${r.src}">`:imageHTML(r,'large')}</button>
      <div><div class="photo-actions"><select aria-label="图片用途">${types.map(t=>`<option ${t===r.type?'selected':''}>${t}</option>`).join('')}</select>
      ${i?'<button data-act="cover">设为封面</button><button data-act="up" title="前移">↑</button>':'<b>封面</b>'}
      ${i<list.length-1?'<button data-act="down" title="后移">↓</button>':''}
      <button data-act="replace">替换</button><button data-act="remove">移除</button></div>
      ${r.fileName?`<small style="overflow-wrap:anywhere">${h(r.fileName)}</small>`:''}
      <input aria-label="图片备注" maxlength="200" placeholder="例如 正面、V2 接口位置" value="${h(r.note||'')}"></div></div>`).join('');
    status.textContent=list.length+' / 6 张'+(dirty?' · 修改尚未保存':'');
    save.disabled=!dirty;
  }
  async function accept(files,index=-1){
    if(busy||!files.length)return;
    const count=()=>list.length+' / 6 张'+(dirty?' · 修改尚未保存':'');
    if(files.length+list.length-(index>=0?1:0)>6){status.textContent=count()+' · 本批 '+files.length+' 张均未加入，还可添加 '+(6-list.length)+' 张';return}
    lock(true);status.textContent='正在处理图片…';
    try{
      const next=list.slice();
      for(const f of files){
        const src=await compress(f);
        if(next.some((r,i)=>i!==index&&r.src===src))throw Error('图片已在列表，本批未加入：'+f.name);
        const fresh={src,fileName:f.name,type:kind==='ITEM'?'实物':'凭证',note:''};
        if(index>=0){
          if(!confirm('替换图片并重置原用途与备注？')){status.textContent=count();return;}
          next[index]=fresh;
        }else next.push(fresh);
      }
      if(next.reduce((n,r)=>n+(r.src?.length||0),0)>6800000)throw Error('新增图片过大，请分批保存');
      list=next;dirty=true;draw();
    }catch(e){status.textContent=count()+' · '+e.message}finally{lock(false)}
  }
  let replace=-1;
  const choose=i=>{replace=i;file.multiple=i<0;file.value='';file.click()};
  q('.photo-drop').onclick=()=>choose(-1);
  file.onchange=()=>accept([...file.files],replace);
  dlg.ondragover=e=>e.preventDefault();
  dlg.ondrop=e=>{e.preventDefault();accept([...e.dataTransfer.files])};
  dlg.onpaste=e=>{if(e.clipboardData.files.length){e.preventDefault();accept([...e.clipboardData.files])}};
  box.oninput=e=>{
    const i=e.target.closest('[data-index]').dataset.index;
    list[i][e.target.tagName==='SELECT'?'type':'note']=e.target.value;dirty=true;save.disabled=false;
  };
  box.addEventListener('rowsmoved',({detail:{from,to}})=>{
    if(!busy){list.splice(to,0,list.splice(from,1)[0]);dirty=true}
    draw();
  });
  box.onclick=e=>{
    const btn=e.target.closest('[data-act]');if(!btn||busy)return;
    const i=+btn.closest('[data-index]').dataset.index,action=btn.dataset.act;
    if(action==='view')return show(list,i);
    if(action==='replace')return choose(i);
    const [r]=list.splice(i,1);
    if(action!=='remove')list.splice(action==='cover'?0:i+(action==='up'?-1:1),0,r);
    dirty=true;draw();
  };
  dlg.oncancel=e=>{if(busy||(dirty&&!confirm('放弃本次图片修改？')))e.preventDefault()};
  q('[data-exit]').onclick=()=>{if(!busy&&(!dirty||confirm('放弃本次图片修改？')))dlg.close()};
  save.onclick=async()=>{
    if(busy||!dirty)return;
    if(config!==store.state.config)return toast('连接已切换，请重新打开','error');
    lock(true);status.textContent='正在保存图册，请勿重复提交…';
    const photos=list.map(({key,note,type,src})=>({key,note,type,src:key?undefined:src}));
    try{
      if(demo){
        const current=store.state.data;
        current.Attachment_Master=[...(current.Attachment_Master||[]).filter(r=>r.Entity_Type!==kind||r.Entity_ID!==id),
          ...list.map((r,i)=>({Attachment_ID:r.key||crypto.randomUUID(),Entity_Type:kind,Entity_ID:id,Description:r.note,Image_Type:r.type,Sort_Order:i+1,Record_Version:1,src:r.src}))];
        store.notify();
      }else{
        const body={kind,id,photos,baseline};
        if(Number(schemaVersion)>=2.7){
          await store.mutate('savePhotos',body,'图册 · '+id);
          dlg.remove();toast('图册已保存','success');return;
        }
        const result=await callGas(config,'savePhotos',body,crypto.randomUUID());
        if(store.state.config!==config){dlg.close();return}
        store.state.data.Attachment_Master=result.data?.Attachment_Master||[
          ...(store.state.data.Attachment_Master||[]).filter(r=>r.Entity_Type!==kind||r.Entity_ID!==id),...result.photos];
        store.notify();
      }
      dlg.close();toast('图册已保存','success');
    }catch(e){status.textContent=e.message+' · 请先核对网络或刷新检查图册，勿重做业务单据';lock(false)}
  };
  draw();
}

export function installPhotos(s,notify){
  store=s;toast=notify;
  const find=key=>store.state.data.Attachment_Master?.find(r=>r.Attachment_ID===key);
  const observer=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries)if(isIntersecting){
      observer.unobserve(target);
      const r=find(target.dataset.photo);
      if(r)source(r).then(src=>{
        if(target.dataset.photo===r.Attachment_ID&&target.isConnected)target.src=src;
      },()=>target.alt='加载失败');
    }
  });
  const watch=(node,add)=>{
    if(node.nodeType!==1)return;
    const images=node.matches('img[data-photo]')?[node]:node.querySelectorAll('img[data-photo]');
    for(const img of images)if(add&&!img.getAttribute('src'))observer.observe(img);else if(!add)observer.unobserve(img);
  };
  new MutationObserver(records=>{
    for(const r of records){
      if(r.type==='attributes'&&r.target.matches('img[data-photo]')&&!r.target.hasAttribute('src'))observer.observe(r.target);
      r.removedNodes.forEach(el=>watch(el,false));r.addedNodes.forEach(el=>watch(el,true));
    }
  }).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['src','data-photo']});
  // Observe thumbnails already in DOM (e.g. restored from DOM paint cache before installPhotos ran)
  watch(document.body,true);
  if(typeof s?.subscribe==='function')s.subscribe(()=>watch(document.body,true));
  document.addEventListener('click',e=>{
    const btn=e.target.closest('[data-album]');
    if(btn){e.preventDefault();e.stopPropagation();managePhotos(btn.dataset.album,btn.dataset.record);return}
    const img=e.target.closest('img[data-photo]');
    if(!img||img.closest('.photo-window,.lookup-popup,.cmd-item,[data-choice],label'))return;
    const r=find(img.dataset.photo);if(!r)return;
    e.preventDefault();e.stopPropagation();
    const rows=album(store.state.data,r.Entity_Type,r.Entity_ID);
    show(rows,rows.indexOf(r));
  },true);
}
