import {escapeHtml as h} from './model.js';
import {thumb} from './photos.js';

export const DEFAULT_FIXED_LOCATIONS=['主仓库','实验室','个人借用仓'];
export const places=[['主仓库','主仓库'],['实验室','实验室'],['PROD','产线仓'],['SUB','委外仓'],['PERSONAL','个人借用仓'],['报废仓','报废仓'],['ALL','全部仓位']];

export function scrapEnabled(data){
  return data?.Location_Master?.some(r=>r.Location_Name==='报废仓'&&r.Location_Type==='SCRAP'&&
    String(r.Enabled).toLowerCase()==='true'&&String(r.Is_Available).toLowerCase()==='false');
}
export function checkScrapRoute(data,p,items=[]){
  if(p.From_Location==='报废仓'||p.Location_Holder==='报废仓')throw Error('报废仓禁止普通调出和盘点');
  if(p.To_Location!=='报废仓')return;
  if(!scrapEnabled(data)||!['主仓库','实验室'].includes(p.From_Location)||p.Ref_Order_ID||p.Ref_Order_Line_ID||
    items.some(r=>r.Ref_Order_ID||r.Ref_Order_Line_ID))throw Error('报废仅支持主仓库或实验室自由调拨');
  if(!String(p.Notes||'').trim())throw Error('请填写报废原因');
}
export function scrapRemaining(ledger,src){
  return ledger.reduce((n,r)=>r.Related_Ledger_ID===src.Ledger_ID&&['SCRAP_DISPOSAL','REVERSAL'].includes(r.Business_Type)
    ?n+Number(r.Qty_Delta):n,Number(src.Qty_Delta));
}
export function fixedLocations(data,{includeProduction=false}={}){
  const rows=(data?.Location_Master||[])
    .filter(r=>r.Location_Name&&String(r.Enabled).toLowerCase()==='true'&&(includeProduction||r.Location_Type!=='PRODUCTION'))
    .map(r=>String(r.Location_Name).trim())
    .filter(Boolean);
  const allowed=includeProduction?['主仓库','实验室','产线仓','个人借用仓']:[...DEFAULT_FIXED_LOCATIONS];
  return data?.Location_Master?.length ? allowed.filter(loc=>rows.includes(loc)) : allowed;
}

export function internalTargetLocations(data){
  const all=fixedLocations(data);
  const nonMain=all.filter(l=>l!=='主仓库');
  return nonMain;
}

export function resolveFixedLocation(data,raw,fallback='主仓库'){
  const allowed=fixedLocations(data);
  const s=String(raw||'').trim();
  if(s&&allowed.includes(s))return s;
  if(s&&s.includes('实验室')&&allowed.includes('实验室'))return '实验室';
  return allowed.includes(fallback)?fallback:(allowed[0]||'主仓库');
}

export function matchesPlace(value,place='主仓库'){
  const loc=String(value||'').trim()||'主仓库';
  if(place==='ALL')return true;
  if(place.startsWith('exact:'))return loc===place.slice(6);
  if(loc==='报废仓')return place==='报废仓';
  const group=loc==='主仓库'?loc:loc.startsWith('委外仓·')?'SUB':loc.startsWith('产线仓')?'PROD':loc.includes('实验室')?'实验室':'PERSONAL';
  return group===place||(!places.some(([k])=>k===place)&&loc===place);
}
export function placeQty(entry,place){
  return (entry?.lots||[]).reduce((n,l)=>n+(matchesPlace(l.loc,place)?l.qty:0),0);
}
export const placeName=p=>places.find(([k])=>k===p)?.[1]||p.replace(/^exact:/,'');
export function placePicker(data,key,place){
  const options=places;
  return `<label style="display:inline-flex;align-items:center;gap:.45rem;white-space:nowrap;font-size:13px">仓位<select style="width:auto;max-width:12rem;height:2.1rem;padding:0 1.5rem 0 .6rem" aria-label="查看仓位" data-warehouse="${key}">${options.map(([k,v])=>`<option value="${h(k)}" ${k===place?'selected':''}>${h(v)}</option>`).join('')}</select></label>`;
}
export function stockMatrix(items,map){
  return `<div class="table-scroll"><table><thead><tr><th>物料 / 料号·图号</th><th>单位</th>${places.map(([k,n])=>`<th class="num-col">${k==='ALL'?'合计':n}</th>`).join('')}</tr></thead>
  <tbody>${items.filter(i=>i.Item_Type!=='KIT').map(i=>`<tr><td><div class="item-cell"><span class="item-thumb-slot" aria-hidden="true">${thumb(i.Item_ID)}</span><div class="item-cell-text"><button type="button" class="title-link" data-inspect-kind="item" data-inspect-id="${h(i.Item_ID)}">${h(i.Item_Name)}</button><div class="item-meta-codes mono muted"><span class="item-code-slot">料号：${h(i.Item_ID)}</span><span class="item-draw-slot">图号：${h(i.Drawing_Number||'—')}</span></div>${i.Alias_Names?`<div class="item-meta-alias muted">别名：${h(i.Alias_Names)}</div>`:''}</div></div></td><td class="mono muted">${h(i.Unit||'')}</td>
  ${places.map(([k,n])=>{
    const qty=placeQty(map.get(i.Item_ID),k);
    return `<td class="num-col"><button type="button" class="title-link mono" style="padding:.35rem .45rem;color:${qty<0?'var(--terracotta)':qty?'var(--cobalt)':'var(--ink-muted)'}" title="${h(i.Item_Name)} · 查看${n}流水" data-inspect-kind="item" data-inspect-id="${h(i.Item_ID)}" data-stock-place="${k}">${qty}</button></td>`;
  }).join('')}</tr>`).join('')||'<tr><td colspan="9">没有匹配的实物物料</td></tr>'}</tbody></table></div>`;
}
