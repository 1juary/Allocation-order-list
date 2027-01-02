import {stockLabel} from '../stockDimensions.js?v=reserve56';
import {helpDot} from './helpDot.js?v=drawer61';
import {loans,loanKey,loanToday} from '../loans.js?v=reserve56';

export function bindLoanForm(form,data,prefill,readItems){
  const q=s=>form.querySelector(s),f=form.elements,from=f.From_Location,to=f.To_Location;
  const box=document.createElement('div');
  box.className='loan-sections';
  box.innerHTML=`<section class="drawer-group" hidden data-loan-terms>
    <h3>借用管理</h3><div class="form-grid">
    <label class="field"><span>领用性质 *</span><select name="Loan_Type" required><option value="">请选择领用性质</option>
      <option value="TEMPORARY">临时借用</option><option value="LONG_TERM">长期保管</option></select></label>
    <label class="field"><span>预计归还日期 *</span><input type="date" name="Expected_Return_Date" required></label>
    <label class="field"><span>借用用途（选填）</span><input name="Loan_Purpose" maxlength="200" placeholder="如客户现场测试"></label>
    </div><p class="muted" data-loan-preview></p></section>
    <section class="drawer-group" hidden data-sources><h3>核对原借出流水 ${helpDot('同一行只核销一笔借出。跨笔归还请分行办理。')}</h3><div data-source-list></div>
    </section>`;
  q('#tr-move-fields').after(box);
  const terms=q('[data-loan-terms]'),sources=q('[data-sources]'),list=q('[data-source-list]');
  const type=f.Loan_Type,due=f.Expected_Return_Date,purpose=f.Loan_Purpose;
  const items=new Map(data.Item_Master.map(i=>[i.Item_ID,i.Item_Name]));
  let last='',initial=prefill.Loan_Source_Ledger_ID;
  // A source follows its physical row, even when preceding identical lots are removed.
  const selections=new WeakMap();
  let lastInputs=[];
  function sync(){
    const move=f.Movement_Type.value==='202_INTERNAL_MOVE';
    const borrowing=move&&to.value==='个人借用仓', returning=move&&from.value==='个人借用仓';
    terms.hidden=!borrowing;sources.hidden=!returning;
    type.disabled=purpose.disabled=!borrowing;
    if(!borrowing){type.value='';purpose.value=''}
    due.disabled=due.parentElement.hidden=!borrowing||type.value!=='TEMPORARY';
    if(due.disabled)due.value='';
    due.min=f.Txn_Date.value;
    if(!returning){list.replaceChildren();last=''}
    if(!borrowing&&!returning)return
    const p=Object.fromEntries(new FormData(form)),rows=readItems(form,p);
    if(borrowing){
      const overdue=due.value&&due.value<loanToday();
      q('[data-loan-preview]').textContent=[p.Holder_Person,to.value,type.selectedOptions[0]?.textContent,due.value,
        overdue?'已过还期，提交后将立即提醒':'',...rows.map(r=>[items.get(r.Item_ID),stockLabel(data,r.Lot_Spec_Tag),'× '+(r.Qty||'待填')].filter(Boolean).join(' '))].filter(Boolean).join(' · ');
    }
    if(!returning)return;
    const keys=rows.map(r=>loanKey({...r,Holder_Person:p.Holder_Person}));
    const signature=JSON.stringify([keys,to.value]);
    const inputs=rows.map(r=>r._isPrimary?f.Qty:r._rowEl.querySelector('input[type=number]'));
    if(last===signature&&inputs.every((el,i)=>el===lastInputs[i]))return;
    last=signature;
    lastInputs=inputs;
    list.replaceChildren();
    const records=new Map();
    for(const r of loans(data)){
      if(r.issue||r.reversed||r.left<=0)continue;
      const k=loanKey(r);
      if(!records.has(k))records.set(k,[]);
      records.get(k).push(r);
    }
    keys.forEach((key,i)=>{
      const options=records.get(key)||[];
      const label=document.createElement('label'),sel=document.createElement('select'),all=document.createElement('button');
      label.className='field';label.textContent=(i+1)+' · '+(items.get(rows[i].Item_ID)||'请先选物料及保管人');
      sel.required=true;sel.name=i?'source_'+i:'Loan_Source_Ledger_ID';
      sel.add(new Option(options.length?'请选择要核销的借出记录':'暂无匹配的可还记录',''));
      for(const r of options)sel.add(new Option([r.Txn_Date+' 借出',r.due?'应还 '+r.due:r.type==='LONG_TERM'?'长期保管':'历史未设置','可还 '+r.left,r.Ledger_ID].join(' · '),r.Ledger_ID));
      const input=inputs[i];
      const preferred=i===0&&initial?initial:selections.get(input);
      if(options.some(r=>r.Ledger_ID===preferred))sel.value=preferred;
      else if(options.length===1)sel.selectedIndex=1;
      all.type='button';all.className='sm';all.textContent=to.value==='主仓库'?'全部归还':'填入余量';
      sel.onchange=()=>{
        selections.set(input,sel.value);
        const r=options.find(r=>r.Ledger_ID===sel.value);
        input.max=r?String(r.left):'';all.disabled=!r;
      };
      all.onclick=()=>{
        const used=inputs.reduce((sum,el)=>sum+(el!==input&&selections.get(el)===sel.value?Math.max(0,Number(el.value)||0):0),0);
        const left=Number(input.max)-used;
        input.value=left>0?String(left):'';
        input.dispatchEvent(new Event('input',{bubbles:true}));
        if(left<=0){
          input.setCustomValidity('该笔余额已被其他行占用，请检查重复归还');
          input.reportValidity();
          input.setCustomValidity('');
        }
      };
      sel.onchange();label.append(sel);list.append(label,all);
    });
    initial=null;
  }
  function update(){
    if(from.value!=='个人借用仓'){
      for(const el of form.querySelectorAll('#tr-qty,.tr-extra .tr-extra-row input[type="number"]')){
        if(el.dataset.orderMax)el.max=el.dataset.orderMax;
        else el.removeAttribute('max');
      }
    }
    sync();
  }
  form.addEventListener('change',e=>{
    if(e.target.id==='tr-order-select'){
      type.value='';due.value='';purpose.value='';
    }
    update();
  });
  form.addEventListener('input',e=>{if(e.target.tagName!=='SELECT'&&to.value==='个人借用仓')sync()});
  form.addEventListener('click',e=>{if(e.target.closest('#tr-add,.tr-extra-row button,#tr-today,[data-fill-remaining]'))update()});
  new MutationObserver(update).observe(q('.tr-extra'),{childList:true});
  const change=(el,value)=>{el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}))};
  if(initial){
    change(from,'个人借用仓');change(to,'主仓库');
    change(q('[data-return-holder] select'),prefill.Holder_Person);
    const batch=q('[data-return-lot] select');
    const opt=[...batch.options].find(o=>o.textContent.startsWith(stockLabel(data,prefill.Lot_Spec_Tag)+' · '));
    if(opt)change(batch,opt.value);
    const source=f.Loan_Source_Ledger_ID;
    if(source)change(source,prefill.Loan_Source_Ledger_ID);
    if(source?.value!==prefill.Loan_Source_Ledger_ID)throw Error('借用记录已变化，请刷新核对');
  }
  update();
}
