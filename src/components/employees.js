import {helpDot} from './helpDot.js?v=drawer61';
import {escapeHtml as h} from '../model.js';

const fields={Employee_Name:'姓名',Department:'部门 / 岗位',Company:'送货单位',Phone:'联系电话',Sender_Address:'寄件地址'};
const sender={Sender_Company:'送货单位',Sender_Name:'我方联系人',Sender_Phone:'我方电话',Sender_Address:'寄件地址'};
const describe=e=>[e.Employee_Name,e.Department,e.Employee_ID].filter(Boolean).join(' · ');

export function employeeDirectory(store,open,toast,lock){
  if(store.state.mode==='live'&&!(Number(store.state.schemaVersion)>=3.5)){
    toast('请运行 migrateAllocation35 并部署 GAS 3.5 后刷新','info');return;
  }
  const list=store.state.data.Employee_Master||[];
  const active=list.filter(e=>e.Status!=='Deprecated').length;
  open('客户与伙伴','我司员工管理',`<div class="form-stack" id="staff-manager">
    <section data-directory>
      <div class="staff-tools">
        <strong>在职 ${active} / 共 ${list.length} 人</strong>
        <button type="button" data-new class="primary">＋ 新增员工</button>
        <input type="search" aria-label="搜索员工" placeholder="姓名、部门、电话或编号">
        <select aria-label="员工状态"><option value="">全部状态</option><option value="Active">在职</option><option value="Deprecated">停用</option></select>
      </div>
      <div class="staff-list"></div>
    </section>
    <form class="form-stack" hidden><strong data-heading></strong><div class="form-grid">
    ${Object.entries(fields).map(([k,l])=>`<label class="field">${l}${k==='Employee_Name'?' *':''}<input name="${k}" maxlength="180" ${k==='Employee_Name'?'required':''}></label>`).join('')}
    <label class="field"><span>状态 ${helpDot('停用后不再推荐。历史单据和个人仓余额保持不变。')}</span><select name="Status"><option value="Active">在职</option><option value="Deprecated">停用</option></select></label>
    </div>
    <div class="dialog-actions"><button type="button" data-list>返回清单</button><button type="submit" class="primary">保存员工</button></div></form></div>`,(body,dlg)=>{
    const form=body.querySelector('form'),directory=body.querySelector('[data-directory]');
    const search=directory.querySelector('input'),status=directory.querySelector('select'),box=directory.querySelector('.staff-list');
    let editing,snapshot;
    const draft=()=>JSON.stringify([...new FormData(form)]);
    function draw(){
      const term=search.value.trim().toLowerCase();
      const results=list.filter(e=>(!status.value||(e.Status||'Active')===status.value)&&
        [describe(e),e.Phone,e.Company,e.Sender_Address].join(' ').toLowerCase().includes(term));
      box.innerHTML=results.map(e=>`<button type="button" data-staff-edit="${h(e.Employee_ID)}">
        <span><strong>${h(e.Employee_Name)}</strong> · ${h(e.Department||'未填部门')}
        <small>${h([e.Employee_ID,e.Phone,e.Company].filter(Boolean).join(' · '))}</small>
        ${e.Sender_Address?`<small>${h(e.Sender_Address)}</small>`:''}</span>
        <span class="tag" data-tone="${e.Status==='Deprecated'?'carbon':'sage'}">${e.Status==='Deprecated'?'停用':'在职'}</span>
        <span>编辑</span></button>`).join('')||'<p class="ui-empty">暂无匹配的员工</p>';
    }
    function edit(employee){
      editing=employee;
      form.querySelector('[data-heading]').textContent=employee?'编辑 · '+describe(employee):'新增员工';
      for(const k of Object.keys(fields))form.elements[k].value=employee?.[k]||'';
      form.elements.Status.value=employee?.Status||'Active';
      snapshot=draft();
      directory.hidden=true;form.hidden=false;
      form.elements.Employee_Name.focus();
    }
    search.oninput=draw;
    status.onchange=draw;
    directory.querySelector('[data-new]').onclick=()=>edit();
    box.onclick=e=>{
      const btn=e.target.closest('[data-staff-edit]');
      if(btn)edit(list.find(r=>r.Employee_ID===btn.dataset.staffEdit));
    };
    form.querySelector('[data-list]').onclick=()=>{
      if(form.dataset.submitting==='true'||(draft()!==snapshot&&!confirm('放弃尚未保存的员工资料？')))return;
      form.hidden=true;directory.hidden=false;search.focus();
    };
    draw();
    if(!list.length)edit();
    else search.focus();
    lock(form,async(_,requestId)=>{
      const row=Object.fromEntries(new FormData(form));
      for(const k in row)row[k]=row[k].trim();
      if(!row.Employee_Name){toast('请填写姓名','error');return false}
      if(editing)Object.assign(row,{Employee_ID:editing.Employee_ID,Record_Version:editing.Record_Version||1});
      try{
        await store.mutate('saveEmployee',row,'保存员工',{requestId,optimistic:false});
        if(dlg.contains(form))dlg.close();
        toast('员工档案已保存','success');
      }catch(e){toast(e.message,'error');return false}
    });
  });
}

export function senderFields(data,d={},options={}){
  const staff=(data.Employee_Master||[]).filter(e=>e.Status!=='Deprecated');
  const title=options.title||'我方送货信息（选填）';
  const labels={...sender,...(options.labels||{})};
  const matched=staff.find(e=>Object.entries(sender).every(([k])=>String(d[k]||'').trim()&&String(d[k]||'').trim()===String({Sender_Name:e.Employee_Name,Sender_Company:e.Company,Sender_Phone:e.Phone,Sender_Address:e.Sender_Address}[k]||'').trim()));
  const selected=options.selectedEmployeeId||matched?.Employee_ID||'';
  return `<details class="optional-group sender-panel" data-sender ${options.open?'open':''} ${options.required?'data-required-panel':''}><summary>${h(title)}</summary>
    <div class="form-grid"><label class="field"><span>从我司员工带入 ${options.note?helpDot(options.note):''}</span><select data-lookup="employee" data-staff>
    <option value="">手动填写</option>${staff.map(e=>`<option value="${h(e.Employee_ID)}" ${e.Employee_ID===selected?'selected':''}>${h(describe(e))}</option>`).join('')}</select></label>
    ${Object.entries(sender).map(([k])=>`<label class="field"><span>${h(labels[k])}${options.required?`<span class="req-star" data-sender-req="${k}" hidden> *</span>`:''}</span><input name="${k}" data-field="${k}" maxlength="180" value="${h(d[k]||'')}" ${options.required?`aria-required="true"`:' '}></label>`).join('')}</div></details>`;
}

export function bindSender(container,data){
  const box=container.querySelector('[data-sender]');
  if(!box)return;
  const select=box.querySelector('[data-staff]');
  select.onchange=()=>{
    const e=data.Employee_Master?.find(x=>x.Employee_ID===select.value);
    if(!e)return;
    for(const [k,v] of Object.entries({Sender_Name:e.Employee_Name,Sender_Company:e.Company,Sender_Phone:e.Phone,Sender_Address:e.Sender_Address})){
      box.querySelector('[name="'+k+'"]').value=v||'';
    }
    box.dispatchEvent(new Event('input',{bubbles:true}));
  };
  box.addEventListener('input',e=>{if(e.target.matches('input'))select.value=''});
}

export function senderText(d){
  return Object.entries(sender).filter(([k])=>d[k]).map(([k,l])=>l+'：'+d[k]).join(' · ');
}
