// Share a single tooltip across static and dynamically created dialogs.
const tip=document.createElement('div');
tip.className='drawer-tooltip';
tip.setAttribute('role','tooltip');
tip.setAttribute('popover','manual');
tip.hidden=true;

let current,timer;

function close(){
  clearTimeout(timer);
  if(!current)return;
  current.removeAttribute('aria-expanded');
  current=null;
  tip.hidePopover?.();
  tip.hidden=true;
  tip.remove();
}

function show(button){
  clearTimeout(timer);
  if(current===button)return;
  close();
  current=button;
  (button.closest('dialog,.filter-popover')||document.body).append(tip);
  button.setAttribute('aria-expanded','true');
  tip.textContent=button.dataset.tip;
  tip.hidden=false;
  tip.showPopover?.();
  const r=button.getBoundingClientRect();
  const left=Math.max(10,Math.min(innerWidth-tip.offsetWidth-10,r.left+r.width/2-tip.offsetWidth/2));
  const above=r.top-tip.offsetHeight-7;
  const below=Math.min(r.bottom+7,innerHeight-tip.offsetHeight-8);
  tip.style.left=left+'px';
  tip.style.top=(above>=8?above:Math.max(8,below))+'px';
}

const find=e=>e.target.closest('.help-dot[data-tip]');
document.addEventListener('pointerover',e=>{
  if(e.pointerType==='touch')return;
  if(find(e))show(find(e));
  if(e.target===tip)clearTimeout(timer);
});
document.addEventListener('pointerout',e=>{
  if(e.pointerType!=='touch'&&(find(e)||e.target===tip)){clearTimeout(timer);timer=setTimeout(close,150)}
});
document.addEventListener('focusin',e=>{
  const button=find(e);
  if(button?.matches(':focus-visible'))show(button);
});
document.addEventListener('focusout',e=>{if(find(e))close()});
document.addEventListener('pointerdown',e=>{if(!find(e)&&e.target!==tip)close()},true);
document.addEventListener('click',e=>{
  const button=find(e);
  if(!button)return;
  e.preventDefault();
  e.stopPropagation();
  if(current===button&&e.pointerType==='touch')close();
  else show(button);
},true);
document.addEventListener('keydown',e=>{
  if(find(e)&&['Enter',' '].includes(e.key)){
    e.preventDefault();e.stopPropagation();show(find(e));return;
  }
  if(current&&e.key==='Escape'){e.preventDefault();e.stopPropagation();close()}
},true);
document.addEventListener('scroll',e=>{if(e.target!==tip)close()},true);
document.addEventListener('close',close,true);
document.addEventListener('beforetoggle',e=>{
  if(e.newState==='closed'&&current&&e.target.contains(current))close();
},true);
window.addEventListener('resize',close);
