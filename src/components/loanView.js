import {loans,loanToday} from '../loans.js?v=reserve56';
import {escapeHtml as h} from '../model.js?v=reserve56';

const labels={late:'已逾期',today:'今日到期',soon:'即将到期',open:'借用中',long:'长期保管',legacy:'历史未设置',returned:'已归还',settled:'其他出库结清',reversed:'已冲销',issue:'待核对'};
const active=r=>['late','today','soon','open'].includes(r.status);
const status=r=>r.status==='late'?'逾期 '+(-r.days)+' 天':r.status==='soon'?'剩余 '+r.days+' 天':labels[r.status];
const badge=r=>`<b class="loan-pill" data-level="${r.status}">${status(r)}</b>`;
const items=data=>new Map(data.Item_Master.map(i=>[i.Item_ID,i]));
const ready=state=>state.mode!=='live'||Number(state.schemaVersion)>=3.8;
const freshness=state=>state.mode==='live'?(!ready(state)?'等待 GAS 3.8':(state.lastError?'离线缓存 · ':'')+'上次同步 '+(state.lastSyncAt||'待刷新')):'演示数据';

function slideHtml(r,idx){
      const it=idx.get(r.Item_ID);
      return `<button class="loan-slide" data-detail-loan="${h(r.Ledger_ID)}">${badge(r)}
        <strong>${h(r.Holder_Person)}</strong><span>${h(it?.Item_Name||r.Item_ID)} · ${h(r.Item_ID)} ${h(r.Stock_Label||r.Lot_Spec_Tag||'')}</span>
        <b>未还 ${r.left} ${h(it?.Unit||'')}</b><span>应还 ${h(r.due)}</span></button>`;
}
export function loanBanner(data,state){
  const all=loans(data),due=all.filter(r=>active(r)&&r.days<=3),idx=items(data);
  return `<section class="loan-banner" aria-label="借用归还提醒">
    <div class="loan-head"><strong>借用归还提醒</strong><span class="muted">全仓 · ${h(freshness(state))}</span>
    ${['late','today','soon','issue'].map(k=>`<button class="loan-pill" data-level="${k}" data-loans="${k}">${labels[k]} ${all.filter(r=>r.status===k).length}</button>`).join('')}
    <button class="sm" data-loans="active">借用管理 →</button></div>
    <div class="loan-cycle">
    <div class="loan-window">${due.length?slideHtml(due[0],idx):`<span class="muted">${ready(state)?'暂无逾期或未来 3 天内到期的借用':'升级后可登记临时借用并查看提醒'} · <button class="title-link" data-loans="legacy">历史未设置 ${all.filter(r=>r.status==='legacy').length} 笔</button></span>`}</div>
    ${due.length>1?`<div class="loan-controls"><button data-slide="-1" aria-label="上一笔">‹</button><span data-counter>1 / ${due.length}</span><button data-slide="1" aria-label="下一笔">›</button><button data-pause>暂停</button></div>`:''}
    </div></section>`;
}

export function loanList(data,state){
  const idx=items(data),f=state.filters,key=f.loanStatus||'active',term=(f.loanQuery||'').toLowerCase().trim();
  const list=loans(data).filter(r=>{
    const it=idx.get(r.Item_ID);
    return (key==='all'||(key==='active'?active(r):key===r.status))&&
      [r.Ledger_ID,r.Ref_Order_ID,r.Item_ID,it?.Item_Name,it?.Project_Code,r.Holder_Person,r.Operator_Person,r.Stock_Label,r.Lot_Spec_Tag,r.Loan_Purpose].join(' ').toLowerCase().includes(term);
  });
  return `<section class="panel"><header class="panel-head"><div class="panel-title-wrap"><button data-loans="ledger">← 库存流水</button>
    <h2>借用管理（${list.length}）</h2><small>全仓 · ${h(freshness(state))}</small></div>
    <div class="panel-controls"><select id="loan-filter" aria-label="借用状态">${Object.entries({active:'临时未结清',all:'全部记录',...labels}).map(([k,v])=>`<option value="${k}" ${key===k?'selected':''}>${v}</option>`).join('')}</select>
    <input type="search" id="loan-q" placeholder="物料、项目、人员、批次或单号" value="${h(f.loanQuery||'')}"></div></header>
    <div class="table-scroll"><table class="loan-table"><thead><tr><th>物料 / 批次</th><th>保管人 / 经办人</th><th>借出 / 应还</th><th>借出</th><th>已还</th><th>其他出库</th><th>未还</th><th>状态</th><th>操作</th></tr></thead>
    <tbody>${list.map(r=>{
      const it=idx.get(r.Item_ID),id=h(r.Ledger_ID);
      return `<tr><td>${h(it?.Item_Name||r.Item_ID)}<br><small>${h(r.Item_ID)} · ${h(r.Stock_Label||r.Lot_Spec_Tag||'无批次')} · ${id}</small></td>
        <td>${h(r.Holder_Person)}<br>${h(r.Operator_Person||'—')}</td><td data-label="借出 / 还期">${h(r.Txn_Date)}<br>${h(r.due||'—')}</td>
        <td data-label="借出">${h(r.Qty_Delta)}</td><td data-label="已还">${r.returned}</td><td data-label="其他出库">${r.other}</td><td data-label="未还"><b>${r.issue?'待核对':r.left} ${h(it?.Unit||'')}</b></td><td>${badge(r)}</td>
        <td><button class="sm" data-detail-loan="${id}">详情</button> ${actions(r,state)}</td></tr>`;
    }).join('')||'<tr><td colspan="9">没有符合条件的借用记录</td></tr>'}</tbody></table></div></section>`;
}

function actions(r,state){
  if(!ready(state)||r.issue||r.reversed||r.left<=0)return '';
  const id=h(r.Ledger_ID);
  return `<button class="sm" data-return-loan="${id}">快捷归还</button> ${active(r)?`<button class="sm" data-terms="${id}">延期 / 转长期</button>`:''}`;
}

export function installLoans(store,render,open,drawer,toast,lock){
  const q=s=>document.querySelector(s);
  let paused=matchMedia('(prefers-reduced-motion: reduce)').matches,day=loanToday();
  function slide(step){
    const current=q('.loan-slide');
    if(!current||!q('[data-counter]'))return;
    const rows=loans(store.state.data).filter(r=>active(r)&&r.days<=3);
    if(rows.length<2)return;
    const n=(rows.findIndex(r=>r.Ledger_ID===current.dataset.detailLoan)+step+rows.length)%rows.length;
    current.outerHTML=slideHtml(rows[n],items(store.state.data));
    q('[data-counter]').textContent=(n+1)+' / '+rows.length;
  }
  function checkDay(){
    if(document.hidden)return;
    if(day!==loanToday()){day=loanToday();render()}
  }
  document.addEventListener('visibilitychange',checkDay);
  setInterval(()=>{
    if(document.hidden)return;
    checkDay();
    if(store.state.route==='dashboard'&&!paused&&!q('dialog[open],.loan-banner:hover,.loan-banner:focus-within'))slide(1);
  },6000);
  document.addEventListener('change',e=>{
    if(e.target.id==='loan-filter'){store.state.filters.loanStatus=e.target.value;render()}
  });
  document.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    const ds=b.dataset,s=store.state,f=s.filters;
    if(ds.slide){slide(Number(ds.slide));return}
    if(ds.pause!==undefined){paused=!paused;b.textContent=paused?'继续':'暂停';b.blur();return}
    if(ds.loans){
      f.loanView=ds.loans!=='ledger';f.loanStatus=ds.loans;f.loanQuery='';
      if(s.route!=='ledger')location.hash='ledger';else render();
      return;
    }
    const id=ds.detailLoan||ds.returnLoan||ds.terms;
    if(!id)return;
    const r=loans(s.data).find(x=>x.Ledger_ID===id);
    if(!r)return toast('请刷新后核对借用记录','error');
    const title=h(items(s.data).get(r.Item_ID)?.Item_Name||r.Item_ID);
    if(ds.returnLoan){
      q('#modal-dialog[open]')?.close();
      try{drawer('transfer',{Item_ID:r.Item_ID,Loan_Source_Ledger_ID:id,Holder_Person:r.Holder_Person,Lot_Spec_Tag:r.Stock_Key??r.Lot_Spec_Tag})}
      catch(err){toast(err.message,'error')}
      return;
    }
    if(ds.detailLoan){
      const ledger=new Map(s.data.Inventory_Ledger.map(x=>[x.Ledger_ID,x]));
      open('借用管理','借用详情 · '+id,`<div class="form-stack"><strong>${title} · ${h(r.Stock_Label||r.Lot_Spec_Tag||'无批次')}</strong>
      <div>${badge(r)}　保管人 ${h(r.Holder_Person)} · 经办人 ${h(r.Operator_Person||'—')}</div>
      <div>借出 ${h(r.Txn_Date)} · 原还期 ${h(r.Expected_Return_Date||'—')} · 当前还期 ${h(r.due||'—')}</div>
      <div>借出 ${h(r.Qty_Delta)} · 已还 ${r.returned} · 其他出库 ${r.other} · 未还 ${r.issue?'待核对':r.left}</div>
      <div>${h(r.Ref_Order_ID||'自由调拨')} · ${h(r.Loan_Purpose||r.Notes||'—')}</div>
      <strong>核销与变更记录</strong>
      ${r.links.map(a=>{const t=ledger.get(a.Target_Ledger_ID);return `<div>${h(t?.Txn_Date)} · ${h(a.Target_Ledger_ID)} · ${h(t?.Source_Channel)} · ${h(t?.Operator_Person||'—')} · ${Number(a.Allocated_Qty)} · ${h(t?.Notes||'')}</div>`}).join('')}
      ${r.history.map(c=>`<div>${h(c.Created_At)} · ${h(c.Old_Return_Date)} → ${h(c.New_Return_Date||'长期保管')} · ${h(c.Reason)} · ${h(c.Operator_Person)}</div>`).join('')}
      <div>${actions(r,s)}</div></div>`);return;
    }
    open('借用管理','调整还期 · '+id,`<form class="form-stack"><strong>${title} · ${h(r.Holder_Person)} · 未还 ${r.left} · 原还期 ${h(r.due)}</strong>
      <label class="field">操作<select name="Change_Type"><option value="EXTEND">延期</option><option value="TO_LONG_TERM">转长期保管</option></select></label>
      <label class="field">新还期 *<input type="date" name="New_Return_Date" min="${loanToday()}" required></label>
      <label class="field">原因 *<input name="Reason" required maxlength="200"></label>
      <label class="field">经办人 *<input name="Operator_Person" data-suggest="dri" required></label>
      <div class="dialog-actions"><button class="primary" type="submit">确认变更</button></div></form>`,(body,dlg)=>{
        const form=body.querySelector('form'),date=form.elements.New_Return_Date;
        form.elements.Change_Type.onchange=()=>{date.disabled=date.parentElement.hidden=form.elements.Change_Type.value!=='EXTEND'};
        lock(form,async(_,requestId)=>{
          if(date.disabled&&!confirm('剩余 '+r.left+' 将继续留在个人仓，并停止到期提醒。确认转长期保管？'))return false;
          try{
            await store.mutate('changeLoanTerms',{...Object.fromEntries(new FormData(form)),Source_Ledger_ID:id,version:r.version},'变更还期',{requestId,optimistic:false});
            dlg.close();toast('借用记录已更新','success');
          }catch(err){toast(err.message,'error');return false}
        });
      });
  });
  return ()=>{
    const count=loans(store.state.data).filter(r=>['today','late'].includes(r.status)).length;
    const el=q('#loan-count');el.hidden=!count;el.textContent=String(count);
    if(q('[data-pause]'))q('[data-pause]').textContent=paused?'继续':'暂停';
  };
}
