import {loanFields,resolveLoan,loans} from './loans.js';
import {inStockLots,validateBatchDeductions} from './search.js';
import {holderStock} from './shipping.js';
import {renderHandoverSheet} from './components/handoverNote.js?v=batch37';
import {printSheet} from './components/deliveryNoteModal.js';

export function transferItems(form,p){
  const rows=[{Loan_Source_Ledger_ID:p.Loan_Source_Ledger_ID,Item_ID:p.Item_ID,Lot_Spec_Tag:p.Lot_Spec_Tag||'',Qty:Number(p.Qty),
    Ref_Order_ID:p.Ref_Order_ID||'',Ref_Order_Line_ID:p.Ref_Order_Line_ID||''}];
  for(const row of form.querySelectorAll('.tr-extra-row')){
    const opt=row.querySelector('select').selectedOptions[0];
    rows.push({Loan_Source_Ledger_ID:p['source_'+rows.length],Item_ID:opt?.dataset.itemId||opt?.value||'',Qty:Number(row.querySelector('input').value),
      Lot_Spec_Tag:row.querySelector('.tr-lot').selectedOptions[0]?.dataset.tag||'',
      Ref_Order_ID:opt?.dataset.orderId||'',Ref_Order_Line_ID:opt?.dataset.orderId?opt.value:''});
  }
  return rows;
}

export function checkTransfer(data,p,items){
  if(!p.From_Location||!p.To_Location||p.From_Location===p.To_Location)throw Error('请选择不同的调出和调入仓位');
  if([p.From_Location,p.To_Location].includes('个人借用仓')&&!p.Holder_Person?.trim())throw Error('请指定实际保管人');
  if(p.To_Location==='个人借用仓'&&'Loan_Type' in p)loanFields(p);
  const used=new Set(),allocated=new Map();
  const bySource=p.From_Location==='个人借用仓'?new Map(loans(data).map(r=>[r.Ledger_ID,r])):null;
  for(const [i,r] of items.entries()){
    if(!r.Item_ID||!Number.isSafeInteger(r.Qty)||r.Qty<=0)throw Error('请核对第 '+(i+1)+' 行物料及数量');
    if(p.From_Location==='个人借用仓'&&'Loan_Source_Ledger_ID' in p){
      const id=r.Loan_Source_Ledger_ID;
      if(!id)throw Error('请选择原借出流水');
      allocated.set(id,(allocated.get(id)||0)+r.Qty);
      resolveLoan([bySource.get(id)].filter(Boolean),{...p,...r,Qty:allocated.get(id)});
    }
    if(r.Ref_Order_ID!==(p.Ref_Order_ID||''))throw Error('一次只能调拨同一领用单的明细');
    if(r.Ref_Order_ID){
      const line=data.Order_Line.find(l=>l.Order_Line_ID===r.Ref_Order_Line_ID);
      if(!line||line.Order_ID!==r.Ref_Order_ID||line.Item_ID!==r.Item_ID||used.has(line.Order_Line_ID)||
         ['Done','Cancelled'].includes(line.Line_Status)||r.Qty>Number(line.Requested_Qty)-Number(line.Fulfilled_Qty||0))
        throw Error('第 '+(i+1)+' 行领用明细不符、重复或超过待领数量');
      used.add(line.Order_Line_ID);
    }
  }
  const source=p.From_Location==='个人借用仓'?holderStock(data,p.Holder_Person):data;
  const check=validateBatchDeductions(source,items,p.From_Location);
  if(!check.ok)throw Error('第 '+(check.index+1)+' 行：'+check.message);
}

export function bindTransfer(form,store,toast,open){
  const q=s=>form.querySelector(s),type=q('#tr-type'),link=q('#tr-order-line-select'),list=q('.tr-extra');
  const add=q('#tr-add'),from=form.elements.From_Location,holder=form.elements.Holder_Person;
  const material=q('#tr-item-id'),print=q('#tr-print'),data=store.state.data;
  function tools(){
    q('#tr-more').hidden=print.hidden=type.value!=='202_INTERNAL_MOVE';
    link.disabled=!!list.children.length;
    q('#tr-more [data-pick-many]').hidden=!!link.value;
    add.textContent=link.value?'＋ 添加同单明细':'＋ 添加物料';
    const fill=q('[data-fill-remaining]');
    if(fill)fill.disabled=!!list.children.length;
  }
  function lots(row,keep=false){
    const choice=row.querySelector('select').selectedOptions[0],lot=row.querySelector('.tr-lot');
    const src=from.value==='个人借用仓'?holderStock(data,holder.value):data;
    const stock=from.value?inStockLots(src,choice?.dataset.itemId||choice?.value,from.value):[];
    const pref=(keep?lot.selectedOptions[0]?.dataset.tag:undefined)??choice?.dataset.tag;
    lot.replaceChildren(new Option(!from.value?'请先选调出仓':stock.length?'请选择批次':'暂无可用库存',''));
    for(const [i,l] of stock.entries()){
      const opt=new Option((l.tag||'常规无批次')+' · 可用 '+l.qty+' '+l.unit,String(i+1));
      opt.dataset.tag=l.tag;lot.add(opt);
      if(l.tag===pref||stock.length===1)lot.selectedIndex=i+1;
    }
  }
  add.onclick=()=>{
    const row=document.createElement('div');row.className='tr-extra-row';
    const sel=(link.value?link:material).cloneNode(true);
    sel.removeAttribute('id');sel.removeAttribute('name');sel.disabled=false;sel.required=true;sel.value='';
    if(link.value){
      const taken=new Set([link.value,...Array.from(list.querySelectorAll('[data-lookup=line]'),el=>el.value)]);
      for(const opt of [...sel.options])if(opt.value&&(opt.dataset.orderId!==q('#tr-ref-order').value||taken.has(opt.value)))opt.remove();
      if(sel.options.length<2)return toast('该领用单没有其他待领明细','info');
      sel.options[0].textContent='请选择同单明细';
    }
    row.innerHTML=`<label class="field">批次 *<select class="tr-lot" required></select></label>
      <label class="field">数量 *<input type="number" min="1" step="1" required placeholder="请填写数量"></label>
      <button type="button" class="sm">移除</button>`;
    const label=document.createElement('label');label.className='field';label.textContent=link.value?'领用明细 *':'目标物料 *';label.append(sel);row.prepend(label);
    sel.onchange=()=>{sel.classList.toggle('is-placeholder',!sel.value);lots(row)};
    row.querySelector('button').onclick=()=>{row.remove();tools()};
    for(const field of row.querySelectorAll('label')){
      field.firstChild.textContent=field.firstChild.textContent.replace('*','');
      const star=document.createElement('span');
      star.className='req-star';star.textContent='*';
      const heading=document.createElement('span');
      field.prepend(heading);heading.append(heading.nextSibling,star);
    }
    list.append(row);lots(row);tools();
  };
  type.addEventListener('change',e=>{
    if(list.children.length){
      type.value='202_INTERNAL_MOVE';e.stopImmediatePropagation();toast('切换盘点前请先移除追加明细','info');
    }
  },true);
  form.addEventListener('change',e=>{
    if([link,type].includes(e.target))tools();
    if([from,material,q('[data-return-holder] select')].includes(e.target))
      for(const row of list.children)lots(row,true);
  });
  tools();
  print.onclick=()=>{
    if(!form.reportValidity())return;
    const p=Object.fromEntries(new FormData(form)),items=transferItems(form,p);
    try{checkTransfer(store.state.data,p,items)}catch(e){return toast(e.message,'error')}
    const rows=items.map(r=>{
      const it=data.Item_Master.find(i=>i.Item_ID===r.Item_ID);
      return {target:p.To_Location,from:p.From_Location,dri:p.Holder_Person,operator:p.Operator_Person,
        project:it?.Project_Code,purpose:[p.Notes||'内部调拨',p.Loan_Purpose,p.Expected_Return_Date?'预计归还 '+p.Expected_Return_Date:p.Loan_Type==='LONG_TERM'?'长期保管':''].filter(Boolean).join(' · '),date:p.Txn_Date,orderId:r.Ref_Order_ID||'—',
        name:it?.Item_Name,part:[r.Item_ID,it?.Drawing_Number].filter(Boolean).join(' · '),spec:r.Lot_Spec_Tag,
        qty:r.Qty,unit:it?.Unit||'pcs'};
    });
    open('调拨','调拨单预览 · 打印不扣库存',`<div id="dispatch-editor"><div class="dn-toolbar">
      <button type="button" class="primary" data-print>打印 / PDF</button></div>
      <div class="dn-stage">${renderHandoverSheet(rows,p.Txn_Date)}</div></div>`,body=>{
        body.querySelector('[data-print]').onclick=()=>printSheet(body.querySelector('.dn-stage'));
      });
  };
}
