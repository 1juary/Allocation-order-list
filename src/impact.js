import {inStockLots,availableLots} from './search.js?v=reserve56';
import {cleanLotTag, escapeHtml as h} from './model.js';
import {icon} from './icons.js?v=drawer56';

// One accumulator per refresh and source warehouse, matching batch validation.
export function deductionPreview(){
  const used=new Map();
  return (id,lots,tag,qty)=>{
    const standard=lots.find(l=>!l.tag);
    const lot=(tag==='标准版' && standard) || lots.find(l=>l.tag===tag) || (!tag && lots.length===1 && lots[0]);
    if(!tag && !lot && lots.length>1)return null;
    const key=JSON.stringify([id,lot?.tag??tag]);
    const current=(lot?.qty||0)-(used.get(key)||0);
    used.set(key,(used.get(key)||0)+qty);
    return {current,after:current-qty};
  };
}

export function impact(data,rows,options={}){
  const balances=new Map(),items=new Map(data.Item_Master.map(i=>[i.Item_ID,i]));
  const loc=r=>r.Location_Holder==='个人借用仓'&&r.Holder_Person
    ? '个人借用仓 · '+String(r.Holder_Person).trim()
    : String(r.Location_Holder||'主仓库').trim()||'主仓库';
  const key=r=>JSON.stringify([r.Item_ID,loc(r)]);
  for(const r of data.Inventory_Ledger)balances.set(key(r),(balances.get(key(r))||0)+Number(r.Qty_Delta));
  const changes=new Map(),totals=new Map();
  for(const r of rows){
    const k=key(r), item=items.get(r.Item_ID);
    if(!item || !Number.isFinite(+r.Qty_Delta)) throw Error('请补全物料和数量');
    const a=changes.get(k)||{name:item.Item_Name,place:loc(r),before:balances.get(k)||0,delta:0};
    a.delta+=Number(r.Qty_Delta);
    changes.set(k,a);
    totals.set(r.Item_ID,(totals.get(r.Item_ID)||0)+Number(r.Qty_Delta));
  }
  if(!rows.length)return '';
  const list=[...changes.values()],negative=list.filter(a=>a.before+a.delta<0),first=negative[0]||list[0];
  const verb=({recordInbound:'入库',recordAssembly:'组装',recordOutbound:'出库'})[options.action]||'库存变动';
  const output=options.action==='recordAssembly'&&rows.find(r=>Number(r.Qty_Delta)>0);
  const warning=negative.length>0||options.batchWarning;
  let title=`预计本次${verb} ${totals.size} 项`;
  if(output)title=`产出 ${output.Qty_Delta} ${items.get(output.Item_ID)?.Unit||'件'} · 扣减 ${rows.filter(r=>r.Qty_Delta<0).length} 项耗料`;
  if(options.batchWarning)title='批次库存不足，请核对物料行';
  if(negative.length)title=`库存预警：${negative.length} 项将产生负库存`;
  const summary=negative.length
    ?`${first.name}（${first.place}）${first.before} → ${first.before+first.delta}`
    :`${first.name} · ${first.place} ${first.before} → ${first.before+first.delta}${list.length>1?' 等':''}`;
  return `<section class="impact ${warning?'has-warning':'is-ok'}" data-impact-compact>
    <div class="impact-summary"><span class="impact-symbol" aria-hidden="true">${warning?'!':'✓'}</span><span class="impact-copy"><strong>${h(title)}</strong><small>仓位合计 · ${h(summary)}</small></span></div>
    <details class="impact-details"><summary>查看明细</summary><table><thead><tr><th>物料 / 仓位</th><th>当前</th><th>变动</th><th>操作后</th></tr></thead><tbody>
    ${list.map(a=>`<tr><td>${h(a.name)}<br><small>${h(a.place)}</small></td><td>${a.before}</td><td>${a.delta>0?'+':''}${a.delta}</td><td><b style="color:${a.before+a.delta<0?'#b42318':'inherit'}">${a.before+a.delta}</b></td></tr>`).join('')}
    </tbody></table><p class="impact-foot">预计库存变化 · 各仓全部批次。${[...totals.values()].every(n=>n===0)?'各物料全仓总量不变。':''} 提交前请核对仓位与批次。</p></details></section>`;
}

export function watchImpact(form,data,plan){
  const box=document.createElement('div');
  box.setAttribute('aria-live','polite');
  const submit=form.querySelector('[type=submit]');
  const footer=submit.closest('.dialog-actions')||submit.parentElement;
  box.className='impact-slot';
  if(footer!==form){footer.classList.add('has-impact');footer.prepend(box)}
  else submit.before(box);
  let lastImpact;
  function draw(){
    const batchWarning=Boolean(form.querySelector('[data-material-line].has-risk:not([hidden])'));
    box.classList.toggle('has-line-warning',batchWarning);
    try{
      const expanded=box.querySelector('.impact-details[open]');
      const html=impact(data,plan(),{action:form.dataset.action,batchWarning});
      if(html===lastImpact && box.firstElementChild)return;
      box.innerHTML=html;
      lastImpact=html;
      const details=box.querySelector('.impact-details');
      if(expanded && details)details.open=true;
    }
    catch(err){box.textContent='待核对 · '+err.message}
  }
  let timer;
  const refresh=event=>{
    if(box.contains(event.target))return;
    clearTimeout(timer);
    timer=setTimeout(draw,60);
  };
  for(const event of ['input','click','change'])form.addEventListener(event,refresh);
  draw();
}

export function drawerPayload(form){
  const p=Object.fromEntries(new FormData(form));
  p.Auto_Zero_In=!!form.querySelector('[name=Auto_Zero_In]:checked');
  const lines=(selector,prefix)=>Array.from(form.querySelectorAll(selector),row=>{
    const Qty=Number(row.querySelector(prefix+'-qty').value);
    if(!(Qty>=1))throw Error('请填写正数数量');
    return {Item_ID:row.querySelector(prefix+'-item').value,Qty,
      Lot_Spec_Tag:cleanLotTag(row.querySelector(prefix+'-tag').value),
      Location_Holder:p.Location_Holder||'主仓库'};
  });
  if(form.dataset.action==='recordAssembly'){
    p.Components=lines('#assy-rows-wrap .bom-edit-row','.comp');
    if(!p.Components.length||!(+p.Produce_Qty>0))throw Error('请补全产出和耗料');
  }else if(form.dataset.action==='recordTransferOrAdjust'){
    const primaryHidden=Boolean(form.querySelector('.tr-primary-row')?.hidden);
    if(!primaryHidden&&!Number(p.Qty))throw Error('请填写变动数量');
    if(primaryHidden&&!form.querySelector('.tr-extra-row:not([hidden])'))throw Error('请添加调拨物料');
  }else{
    p.Items=lines('#parcel-lines-wrap .parcel-item-row','.pi');
    if(!p.Items.length)throw Error('请添加物料');
  }
  return p;
}

export function fillRemaining(form,data,toast){
  const move=form.dataset.action==='recordTransferOrAdjust';
  if(form.dataset.action==='recordAssembly')return;
  const button=document.createElement('button');
  button.type='button';
  button.dataset.fillRemaining='';
  button.innerHTML=icon('zap')+'<span>按订单填入可执行量</span>';
  const rows=()=>move
    ? Array.from(form.querySelectorAll('.tr-extra-row:not([hidden])'),row=>row.classList.contains('tr-primary-row')?form:row)
    : [...form.querySelectorAll('.parcel-item-row')];
  const ref=r=>move
    ? (r===form?form.elements.Ref_Order_Line_ID.value:(r.dataset.refLine||r.querySelector('select[data-lookup="line"]')?.value||''))
    : r.dataset.refLine;
  const sync=()=>button.hidden=!rows().some(ref);
  const slot=form.querySelector('[data-fill-slot]');
  if(slot)slot.appendChild(button);
  else form.querySelector('.field-tips').after(button);
  form.addEventListener('change',sync);form.addEventListener('click',sync);sync();
  button.onclick=()=>{
    const remaining=new Map(), available=new Map(), changes=[];
    const p=Object.fromEntries(new FormData(form));
    for(const row of rows()){
      const line=ref(row)&&data.Order_Line.find(l=>l.Order_Line_ID===ref(row));
      if(!line||['Done','Cancelled'].includes(line.Line_Status))return toast('请检查每行是否关联待执行订单');
      const item=move
        ? (row===form?p.Item_ID:(row.querySelector('select[data-lookup]')?.selectedOptions?.[0]?.dataset.itemId||row.querySelector('select[data-lookup]')?.value||''))
        : row.querySelector('.pi-item').value;
      if(line.Item_ID!==item)return toast('物料与订单不一致');
      let n=remaining.get(line)??(line.Requested_Qty-Number(line.Fulfilled_Qty||0));
      if(move||form.dataset.action==='recordOutbound'&&!p.Auto_Zero_In){
        const tag=cleanLotTag(move
          ? (row===form?p.Lot_Spec_Tag:(row.querySelector('.tr-lot')?.selectedOptions?.[0]?.dataset.tag||''))
          : row.querySelector('.pi-tag').value);
        const key=JSON.stringify([item,tag]);
        const qty=available.get(key)??(inStockLots(data,item,move?(p.From_Location||'主仓库'):p.Location_Holder).find(l=>l.tag===tag)?.qty||0);
        const limit=availableLots(data,item,move?(p.From_Location||'主仓库'):p.Location_Holder,line.Order_Line_ID).find(l=>l.tag===tag)?.qty||0;
        n=Math.min(n,qty,limit);
        available.set(key,qty-n);
      }
      if(!(n>0))return toast('存在无可执行数量的行，请核对批次和余量。未修改数量');
      remaining.set(line,(remaining.get(line)??(line.Requested_Qty-Number(line.Fulfilled_Qty||0)))-n);
      changes.push([move?(row===form?form.elements.Qty:row.querySelector('input[type="number"]')):row.querySelector('.pi-qty'),n]);
    }
    for(const [el,n] of changes){
      el.value=n;
      el.dispatchEvent(new Event('input',{bubbles:true}));
    }
    form.dispatchEvent(new Event('change',{bubbles:true}));
  };
}
