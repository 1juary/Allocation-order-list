import {escapeHtml as h} from '../model.js';

const fields={Employee_Name:'姓名',Department:'部门 / 岗位',Company:'送货单位',Phone:'联系电话',Sender_Address:'寄件地址'};
const sender={Sender_Company:'送货单位',Sender_Name:'我方联系人',Sender_Phone:'我方电话',Sender_Address:'寄件地址'};
const describe=e=>[e.Employee_Name,e.Department,e.Employee_ID].filter(Boolean).join(' · ');

export function employeeDirectory(store,open,toast,lock){
  if(store.state.mode==='live'&&!(Number(store.state.schemaVersion)>=3.5)){
    toast('请运行 migrateAllocation35 并部署 GAS 3.5 后刷新','info');return;
  }
  const list=store.state.data.Employee_Master||[];
  open('客户与伙伴','我司员工',`<div class="form-stack">
    <label class="field">员工档案（${list.length}）<select data-lookup="employee" data-employee>
    <option value="">新增员工</option>${list.map(e=>`<option value="${h(e.Employee_ID)}">${h(describe(e))}${e.Status==='Deprecated'?'（停用）':''}</option>`).join('')}</select></label>
    <form class="form-stack"><div class="form-grid">
    ${Object.entries(fields).map(([k,l])=>`<label class="field">${l}${k==='Employee_Name'?' *':''}<input name="${k}" maxlength="180" ${k==='Employee_Name'?'required':''}></label>`).join('')}
    <label class="field">状态<select name="Status"><option value="Active">在职</option><option value="Deprecated">停用</option></select></label>
    </div><small class="muted">停用后不再推荐。历史单据和个人仓余额保持不变。</small>
    <div class="dialog-actions"><button type="button" data-new>新增员工</button><button type="submit" class="primary">保存员工</button></div></form></div>`,(body,dlg)=>{
    const form=body.querySelector('form'),sel=body.querySelector('[data-employee]');
    let editing;
    sel.onchange=()=>{
      editing=list.find(e=>e.Employee_ID===sel.value);
      for(const k of Object.keys(fields))form.elements[k].value=editing?.[k]||'';
      form.elements.Status.value=editing?.Status||'Active';
    };
    form.querySelector('[data-new]').onclick=()=>{sel.value='';sel.onchange();form.elements.Employee_Name.focus()};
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

export function senderFields(data,d={}){
  const staff=(data.Employee_Master||[]).filter(e=>e.Status!=='Deprecated');
  return `<details class="optional-group" data-sender><summary>我方送货信息（选填）</summary>
    <div class="form-grid"><label class="field">从我司员工带入<select data-lookup="employee" data-staff>
    <option value="">手动填写</option>${staff.map(e=>`<option value="${h(e.Employee_ID)}">${h(describe(e))}</option>`).join('')}</select></label>
    ${Object.entries(sender).map(([k,l])=>`<label class="field">${l}<input name="${k}" data-field="${k}" maxlength="180" value="${h(d[k]||'')}"></label>`).join('')}</div></details>`;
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
