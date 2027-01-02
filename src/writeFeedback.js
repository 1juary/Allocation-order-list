const sources=new WeakMap();
export function rememberForm(dialog,data){sources.set(dialog,data)}
function editor(){
  return document.querySelector('dialog.photo-window[open]')||
    document.querySelector('#modal-dialog[open]')||document.querySelector('#action-drawer[open]');
}
export function writeSource(){return sources.get(editor())}
const tray=document.createElement('div');
tray.className='write-tray';
tray.setAttribute('aria-live','polite');
document.body.append(tray);
window.addEventListener('beforeunload',e=>{
  if(tray.childElementCount){e.preventDefault();e.returnValue=''}
});

// A new shell lets the user keep working. The old controls, values and handlers
// stay together until the server acknowledges the operation.
export function beginWrite(label,action){
  const dlg=editor();
  const photo=dlg?.matches('.photo-window');
  const leaveOpen=action==='archiveNote'||action==='saveLotCatalog'||label==='建单快捷新增料号';
  const detach=dlg&&!leaveOpen;
  if(detach){
    dlg.dataset.saving='1';
    dlg.close();
    if(!photo){
      const fresh=dlg.cloneNode(true);
      fresh.querySelector('#modal-body,#drawer-body').replaceChildren();
      delete fresh.dataset.saving;
      dlg.replaceWith(fresh);
    }
  }
  const row=document.createElement('div');
  row.textContent=label+' · 后台保存中';
  tray.append(row);
  return error=>{
    if(!error){row.remove();return}
    row.className='write-error';
    row.textContent=label+' · '+(error.code==='VERSION_CONFLICT'?'数据已变化，请刷新核对':error.message);
    const button=(text,fn)=>{
      const btn=document.createElement('button');
      btn.textContent=text;btn.onclick=fn;row.append(btn);
    };
    if(detach){
      delete dlg.dataset.saving;
      const restore=()=>{
        if(editor()){row.firstChild.textContent=label+' · 请先关闭当前编辑窗口';return}
        if(photo)document.body.append(dlg);
        else document.getElementById(dlg.id).replaceWith(dlg);
        dlg.showModal();row.remove();
      };
      button('恢复填写',restore);
      if(!editor()&&!document.querySelector('dialog:modal:not(#inspector-drawer)'))restore();
    }
    button('关闭',()=>{row.remove();if(detach&&!dlg.open)dlg.remove()});
  };
}
