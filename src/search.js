import {buildIndex, extractProjectScopes, filterLedgerByScope, filterOrdersByScope, matchesScope} from './model.js';

const norm = s => String(s ?? '').normalize('NFKC').toLowerCase().trim();
export function matches(text, query) {
  const hay = norm(text);
  return norm(query).split(/\s+/).every(word => hay.includes(word));
}
export function itemText(i) {
  return [i?.Item_ID,i?.Part_Number,i?.Item_Name,i?.Alias_Names,i?.Project_Code].filter(Boolean).join(' ');
}
export function orderText(o, idx) {
  if (!o) return '';
  const c=idx.contactsById[o.Contact_ID];
  return [o.Order_ID,o.External_Order_No,o.Project_ID,o.Our_DRI,o.Purpose_Background,
    idx.partnersById[o.Partner_ID]?.Partner_Name,c?.Contact_Name,c?.Phone,
    ...(idx.linesByOrder[o.Order_ID]||[]).map(l=>[l.Item_ID,itemText(idx.itemsById[l.Item_ID]),l.Spec_Variant].join(' '))
  ].filter(Boolean).join(' ');
}

// Only enrich existing options. A filtered order/contact list remains authoritative.
export function optionRows(kind, options, data) {
  const idx=buildIndex(data);
  const lines=kind==='line'?new Map(data.Order_Line.map(l=>[l.Order_Line_ID,l])):null;
  return Array.from(options,(opt,index)=>{
    const value=opt.value, label=opt.label.trim();
    const line=lines?.get(value);
    const item=idx.itemsById[line?.Item_ID||value];
    const c=idx.contactsById[value], p=idx.partnersById[value];
    let details=[];
    if(value) switch(kind){
      case 'item': case 'line':
        details=[line?.Order_ID,item?.Item_ID,item?.Part_Number,item?.Project_Code,item?.Alias_Names,
          item?.Status==='Deprecated'?'已停用':''];break;
      case 'order': {
        const o=idx.ordersById[value];
        details=[value,o?.External_Order_No,o?.Project_ID,o?.Our_DRI];break;
      }
      case 'partner':details=[value,p?.Category,p?.Our_Account_DRI];break;
      case 'contact':details=[value,idx.partnersById[c?.Partner_ID]?.Partner_Name,c?.Phone,c?.Role_Title];break;
    }
    const group=opt.closest('optgroup')?.label;
    if(group)details.unshift(group);
    const detail=details.filter(v=>v&&!label.includes(v)).join(' · ');
    const extra=kind==='order'?orderText(idx.ordersById[value],idx):kind==='contact'?c?.Shipping_Address:'';
    return {index,value,label,detail,text:[label,detail,extra].filter(Boolean).join(' ')};
  }).filter(r=>!options[r.index].matches(':disabled,[hidden]')&&!options[r.index].closest('optgroup[hidden]'));
}

export function suggestions(kind,data,itemId='',scope='ALL',partnerId=''){
  const rows=new Map();
  function add(value,detail='',extra=''){
    const label=String(value??'').trim();
    if(label&&!rows.has(label)) rows.set(label,{value:label,label,detail,text:[label,detail,extra].join(' ')});
  }
  const ledger=data.Inventory_Ledger||[], orders=data.Order_Master||[], partners=data.Partner_Master||[];
  switch(kind){
    case 'address':
      if(partnerId)for(const c of data.Contact_Master){
        if(c.Partner_ID===partnerId)add(c.Shipping_Address,[c.Contact_Name,c.Phone].filter(Boolean).join(' · '));
      }
      break;
    case 'project':extractProjectScopes(data).forEach(v=>add(v));add('Common');break;
    case 'unit':['pcs','套','台','件',...data.Item_Master.map(i=>i.Unit)].forEach(v=>add(v));break;
    case 'location':
      add('主仓库');add('实验室');
      (data.Location_Master||[]).filter(r=>r.Location_Type!=='PRODUCTION'&&String(r.Enabled).toLowerCase()==='true').forEach(r=>add(r.Location_Name));
      ledger.filter(r=>!r.Custodian_Partner_ID&&!String(r.Location_Holder).startsWith('产线仓')).forEach(r=>add(r.Location_Holder));break;
    case 'dri':orders.forEach(o=>add(o.Our_DRI));partners.forEach(p=>add(p.Our_Account_DRI));break;
    case 'category':partners.forEach(p=>add(p.Category));break;
    case 'role':data.Contact_Master.forEach(c=>add(c.Role_Title));break;
    case 'source':ledger.forEach(r=>add(r.Source_Channel));break;
    case 'tag':case 'spec':
      if(kind==='tag')add('标准版');
      if(itemId){
        ledger.filter(r=>r.Item_ID===itemId).forEach(r=>add(r.Lot_Spec_Tag));
        if(kind==='spec')data.Order_Line.filter(l=>l.Item_ID===itemId).forEach(l=>add(l.Spec_Variant));
      }
      break;
    case 'orders-q': {
      const idx=buildIndex(data);
      for(const o of filterOrdersByScope(data,scope)){
        add(o.Order_ID,[idx.partnersById[o.Partner_ID]?.Partner_Name,o.External_Order_No].filter(Boolean).join(' · '),orderText(o,idx));
        add(o.External_Order_No,'外部单号');add(idx.partnersById[o.Partner_ID]?.Partner_Name,'往来伙伴');add(o.Our_DRI,'负责人');
        for(const l of idx.linesByOrder[o.Order_ID]||[]) add(idx.itemsById[l.Item_ID]?.Item_Name,l.Item_ID,itemText(idx.itemsById[l.Item_ID]));
      }
      break;
    }
    case 'ledger-q': {
      const idx=buildIndex(data);
      for(const r of filterLedgerByScope(data,scope)){
        add(idx.itemsById[r.Item_ID]?.Item_Name,r.Item_ID,itemText(idx.itemsById[r.Item_ID]));
        add(r.Lot_Spec_Tag,'批次');add(r.Location_Holder,'库位');add(r.Ref_Order_ID,'关联单据');
        add(idx.shipmentsById[r.Shipment_ID]?.Tracking_No,'运单');add(r.Assembly_Batch_ID,'组装批次');
      }
      break;
    }
    case 'partners-q':
      partners.forEach(p=>add(p.Partner_Name,p.Category||'',p.Our_Account_DRI));
      data.Contact_Master.forEach(c=>add(c.Contact_Name,buildIndex(data).partnersById[c.Partner_ID]?.Partner_Name||'',c.Phone));break;
    case 'master-q':case 'dash-stock-q':
      for(const i of data.Item_Master) if(scope==='ALL'||matchesScope(i.Project_Code,scope))
        add(i.Item_Name,i.Part_Number||i.Item_ID,itemText(i));
      break;
  }
  return [...rows.values()];
}
