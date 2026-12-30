// One floating surface survives tab changes without adding layout rows.
const drawer=document.getElementById('action-drawer');
const tip=document.createElement('div');
tip.className='drawer-tooltip';
tip.setAttribute('role','tooltip');
tip.setAttribute('popover','manual');
tip.hidden=true;
drawer.append(tip);
let current,timer;

function close(){
  clearTimeout(timer);
  if(!current)return;
  current.removeAttribute('aria-expanded');
  current=null;
  tip.hidePopover?.();
  tip.hidden=true;
}

function show(button){
  clearTimeout(timer);
  if(current===button)return;
  close();
  current=button;
  button.setAttribute('aria-expanded','true');
  tip.textContent=button.dataset.tip;
  tip.hidden=false;
  tip.showPopover?.();
  const r=button.getBoundingClientRect();
  const left=Math.max(10,Math.min(innerWidth-tip.offsetWidth-10,r.left+r.width/2-tip.offsetWidth/2));
  const above=r.top-tip.offsetHeight-7;
  tip.style.left=left+'px';
  tip.style.top=(above>=8?above:r.bottom+7)+'px';
}

const find=e=>e.target.closest('.help-dot[data-tip]');
drawer.addEventListener('pointerover',e=>{
  if(e.pointerType==='touch')return;
  if(find(e))show(find(e));
  if(e.target===tip)clearTimeout(timer);
});
drawer.addEventListener('pointerout',e=>{
  if(e.pointerType!=='touch'&&(find(e)||e.target===tip))timer=setTimeout(close,150);
});
drawer.addEventListener('focusin',e=>{
  const button=find(e);
  if(button?.matches(':focus-visible'))show(button);
});
drawer.addEventListener('focusout',e=>{if(find(e))close()});
drawer.addEventListener('pointerdown',e=>{if(!find(e)&&e.target!==tip)close()},true);
drawer.addEventListener('click',e=>{
  const button=find(e);
  if(!button)return;
  e.preventDefault();
  e.stopPropagation();
  if(current===button&&e.pointerType==='touch')close();
  else show(button);
},true);
drawer.addEventListener('keydown',e=>{
  if(current&&e.key==='Escape'){e.preventDefault();e.stopPropagation();close()}
},true);
drawer.addEventListener('scroll',close,true);
drawer.addEventListener('close',close);
window.addEventListener('resize',close);
