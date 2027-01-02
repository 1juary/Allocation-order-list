import {reservationPlan,checkReservations,requirementLabel} from './reservations.js?v=reserve56';
import {stockLabel,ensureStockDimensions} from './stockDimensions.js?v=reserve56';
import {buildIndex, cleanLotTag, extractProjectScopes, filterLedgerByScope, filterOrdersByScope, matchesScope, parseNum} from './model.js?v=reserve56';
import {fixedLocations} from './warehouse.js';

const norm = s => String(s ?? '').normalize('NFKC').toLowerCase().trim();
export function matches(text, query) {
  const hay = norm(text);
  return norm(query).split(/\s+/).every(word => hay.includes(word));
}
export function itemText(i) {
  return [i?.Item_ID,i?.Drawing_Number,i?.Item_Name,i?.Alias_Names,i?.Project_Code].filter(Boolean).join(' ');
}
export function orderText(o, idx) {
  if (!o) return '';
  const c=idx.contactsById[o.Contact_ID];
  return [o.Order_ID,idx.customerPOsById?.[o.PO_ID]?.PO_No,o.External_Order_No,o.Project_ID,o.Our_DRI,o.Purpose_Background,
    idx.partnersById[o.Partner_ID]?.Partner_Name,c?.Contact_Name,c?.Phone,
    ...(idx.linesByOrder[o.Order_ID]||[]).map(l=>[l.Item_ID,itemText(idx.itemsById[l.Item_ID]),requirementLabel(idx,l),l.Spec_Variant].join(' '))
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
        details=[line?.Order_ID,item?.Item_ID,item?.Drawing_Number,item?.Project_Code,item?.Alias_Names,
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

export function inStockLots(data, itemId, location = '主仓库') {
  if (!itemId) return [];
  ensureStockDimensions(data);
  const loc = String(location || '').trim() || '主仓库';
  const unit = (data?.Item_Master || []).find(i => i.Item_ID === itemId)?.Unit || 'pcs';
  const map = new Map();
  for (const r of (data?.Inventory_Ledger || [])) {
    if (r.Custodian_Partner_ID || r.Item_ID !== itemId) continue;
    const rLoc = String(r.Location_Holder || '').trim() || '主仓库';
    if (rLoc !== loc) continue;
    const tag = cleanLotTag(r.Stock_Key??r.Lot_Spec_Tag);
    map.set(tag, (map.get(tag) || 0) + parseNum(r.Qty_Delta));
  }
  return [...map.entries()]
    .filter(([, qty]) => qty > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([tag, qty]) => ({ tag, qty, unit, ...(tag.startsWith('["')?{label:stockLabel(data,tag)}:{}) }));
}

export function availableLots(data,itemId,location='主仓库',lineId=''){
  const lots=inStockLots(data,itemId,location);
  if(location!=='主仓库'||!lots.length)return lots;
  const plan=reservationPlan(data);
  if(!plan.lines.has(lineId)&&!plan.items.get(itemId)?.reserved)return lots;
  return lots.map(l=>({...l,qty:Math.min(l.qty,plan.allowance(itemId,l.tag,lineId))})).filter(l=>l.qty>0);
}

export function resolveDeductLotTag(data, itemId, location = '主仓库', preferredTag = '') {
  if (!itemId) return '';
  const pref = cleanLotTag(preferredTag);
  const lots = inStockLots(data, itemId, location);
  if (pref && lots.some(l => l.tag === pref)) return pref;
  if (pref) return pref;
  if (lots.length === 1) return lots[0].tag;
  return '';
}

export function validateBatchDeductions(data, items = [], defaultLocation = '主仓库') {
  const active = items.map((it, index) => ({ it, index })).filter(({ it }) => Boolean(it?.Item_ID));
  const totals = new Map();
  const fmtLot = l => `${l.label || l.tag || '无配置'} ×${l.qty}`;
  for (const { it, index } of active) {
    const loc = String(it.Location_Holder || defaultLocation || '').trim() || '主仓库';
    const lots = availableLots(data,it.Item_ID,loc,it.Ref_Order_Line_ID);
    if(it.Ref_Order_Line_ID&&data.Order_Line?.some(l=>l.Order_Line_ID===it.Ref_Order_Line_ID&&l.Config_Mode==='PENDING'))
      return {ok:false,index,message:'订单配置待确认，暂不能发货'};
    const itemName = (data?.Item_Master || []).find(x => x.Item_ID === it.Item_ID)?.Item_Name || it.Item_ID;
    const rawTag = String(it.Lot_Spec_Tag ?? '').trim();
    let tag = rawTag;
    if (!rawTag) {
      if (lots.some(l => l.tag === '')) {
        tag = '';
        it.Lot_Spec_Tag = '';
      } else if (lots.length === 1) {
        tag = lots[0].tag;
        it.Lot_Spec_Tag = tag;
      } else if (lots.length > 1) {
        return {
          ok: false,
          index,
          message: `「${itemName}」在 ${loc} 有多个在库批次（${lots.map(fmtLot).join('、')}），请点击批次栏选择具体扣减批次`
        };
      } else {
        return {
          ok: false,
          index,
          message: `「${itemName}」在 ${loc} 当前无可用库存`
        };
      }
    } else if (rawTag === '标准版' && lots.some(l => l.tag === '')) {
      tag = '';
      it.Lot_Spec_Tag = '';
    }
    const qty = Math.max(1, Math.abs(parseNum(it.Qty || 1)));
    const key = `${it.Item_ID}\0${loc}\0${tag}`;
    const needed = (totals.get(key) || 0) + qty;
    totals.set(key, needed);
    const avail = lots.find(l => l.tag === tag)?.qty || 0;
    if (avail < needed) {
      const hint = lots.length
        ? `（当前可用批次：${lots.map(fmtLot).join('、')}）`
        : `（${loc}当前无该料现货）`;
      return {
        ok: false,
        index,
        message: `「${itemName}」在 ${loc} 的${tag ? `批次「${stockLabel(data,tag)}」` : '常规库存'}可用为 ${avail}，不足扣减 ${needed} ${hint}`
      };
    }
  }
  try{
    checkReservations(data,active.map(({it})=>({...it,Location_Holder:it.Location_Holder||defaultLocation,
      Movement_Type:'201_DIRECT_OUT',Qty_Delta:-Math.abs(Number(it.Qty))})));
  }catch(e){return {ok:false,index:active[0]?.index||0,message:e.message}}
  return { ok: true };
}

export function suggestions(kind,data,itemId='',scope='ALL',partnerId='',opts={}){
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
      fixedLocations(data).forEach(v=>add(v));break;
    case 'dri':case 'holder': {
      const inactive=new Set();
      for(const e of data.Employee_Master||[]){
        if(e.Status==='Deprecated')inactive.add(e.Employee_Name);
        else add(e.Employee_Name,[e.Department,e.Employee_ID].filter(Boolean).join(' · '));
      }
      const active=new Set(rows.keys());
      orders.forEach(o=>add(o.Our_DRI));
      ledger.forEach(r=>add(r.Holder_Person));
      partners.filter(p=>p.Partner_Type!=='Internal_Loc').forEach(p=>add(p.Our_Account_DRI));
      for(const name of inactive)if(!active.has(name))rows.delete(name);
      break;
    }
    case 'category':partners.forEach(p=>add(p.Category));break;
    case 'role':data.Contact_Master.forEach(c=>add(c.Role_Title));break;
    case 'source':ledger.forEach(r=>add(r.Source_Channel));break;
    case 'tag':case 'spec':
      if(kind==='tag'&&opts?.deduct){
        const loc=String(opts.location||'').trim()||'主仓库';
        const lots=inStockLots(data,itemId,loc);
        if(lots.length===1&&!lots[0].tag)break;
        for(const l of lots){
          if(!l.tag)rows.set('',{value:'',label:'常规（无特殊批次）',detail:`${loc}可用 ${l.qty} ${l.unit}`,text:`常规 无特殊批次 ${loc}可用 ${l.qty} ${l.unit}`});
          else add(l.tag,`${loc}可用 ${l.qty} ${l.unit}`);
        }
        break;
      }
      if(itemId){
        const locTotals=new Map();
        for(const r of ledger){
          if(r.Item_ID!==itemId||r.Custodian_Partner_ID)continue;
          const t=cleanLotTag(r.Stock_Key??r.Lot_Spec_Tag);
          if(t)locTotals.set(t,(locTotals.get(t)||0)+parseNum(r.Qty_Delta));
        }
        ledger.filter(r=>r.Item_ID===itemId).forEach(r=>{
          const t=cleanLotTag(r.Stock_Key??r.Lot_Spec_Tag);
          if(!t)return;
          const q=locTotals.get(t)||0;
          add(stockLabel(data,t),kind==='tag'&&q>0?`当前在库 ${q}`:'');
        });
        if(kind==='spec')data.Order_Line.filter(l=>l.Item_ID===itemId).forEach(l=>add(cleanLotTag(l.Spec_Variant)));
      }
      break;
    case 'orders-q': {
      const idx=buildIndex(data);
      for(const o of filterOrdersByScope(data,scope)){
        if(opts.dimension==='ord'&&!['RD_SAMPLE','SO_FORMAL'].includes(o.Order_Category))continue;
        if(opts.dimension==='flat'&&opts.category&&opts.category!=='ALL'&&!opts.category.endsWith('_OPEN')&&o.Order_Category!==opts.category)continue;
        add(idx.customerPOsById?.[o.PO_ID]?.PO_No,'客户 PO');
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
        add(r.Stock_Label,'库存记录');add(r.Receipt_Note,'入库备注');add(r.Lot_Spec_Tag,'历史备注');add(r.Location_Holder,'库位');add(r.Holder_Person,'领用人');add(r.Ref_Order_ID,'关联单据');
        add(idx.shipmentsById[r.Shipment_ID]?.Tracking_No,'运单');add(r.Assembly_Batch_ID,'组装批次');
      }
      break;
    }
    case 'partners-q':
      partners.forEach(p=>add(p.Partner_Name,p.Category||'',p.Our_Account_DRI));
      data.Contact_Master.forEach(c=>add(c.Contact_Name,buildIndex(data).partnersById[c.Partner_ID]?.Partner_Name||'',c.Phone));break;
    case 'bom-q':case 'master-q':case 'dash-stock-q':
      for(const i of data.Item_Master) if(scope==='ALL'||matchesScope(i.Project_Code,scope))
        add(i.Item_Name,[i.Item_ID,i.Drawing_Number].filter(Boolean).join(' · '),itemText(i));
      break;
  }
  return [...rows.values()];
}
