export const senderKeys=['Sender_Company','Sender_Name','Sender_Phone','Sender_Address'];
export const recipientKeys=['Ship_To_Company','Ship_To_Name','Ship_To_Phone'];

export function suggestedSender(data,owners){
  const names=new Set(owners.map(n=>String(n||'').trim()));
  if(names.size!==1||names.has(''))return {};
  const matches=(data.Employee_Master||[]).filter(e=>e.Status!=='Deprecated'&&
    String(e.Is_Archived).toLowerCase()!=='true'&&names.has(String(e.Employee_Name||'').trim()));
  if(matches.length!==1)return {};
  const e=matches[0];
  return {Sender_Name:e.Employee_Name,Sender_Company:e.Company||'',Sender_Address:e.Sender_Address||'',Sender_Phone:e.Phone||''};
}

export function initOrderSender(form,data){
  const order=form.querySelector('#out-order-select'),box=form.querySelector('[data-sender]');
  function fill(){
    const o=data.Order_Master.find(x=>x.Order_ID===order.value);
    const next=suggestedSender(data,[o?.Our_DRI]);
    box.querySelector('[data-staff]').value='';
    for(const k of senderKeys)form.elements[k].value=next[k]||'';
    box.open=!!o;
    box.querySelector('summary').textContent=!o?'我方送货信息（选填）':
      next.Sender_Name?'已按订单负责人带入，请核对实际发货人和公司':
      '请选员工或手填发货人和公司（未匹配到唯一员工）';
  }
  order.addEventListener('change',fill);
  fill();
}

export function shipmentCorrections(shp,d){
  const patch={};
  for(const k of [...senderKeys,...recipientKeys]){
    if(k in d&&d[k].trim()!==String(shp[k]||'').trim())patch[k]=d[k].trim();
  }
  if('Ship_To_Company' in patch)patch.Ship_To_Partner_ID='';
  return patch;
}
