import {helpDot} from './components/helpDot.js?v=drawer61';
import { masterSelection } from './views/masterView.js';
import { placeName, placePicker, placeQty, places } from './warehouse.js?v=scrap52';
import { escapeHtml as h, ITEM_TYPE_META } from './model.js';
import { stockWorkbook } from './stockWorkbook.js';

const base = [['料号',15],['图号',28],['物料名称',36],['项目',14],['类型',17],['单位',10]];
const filters = {
  '全部库存':()=>true, '有库存 (> 0)':q=>q>0, '零库存':q=>q===0,
  '负库存':q=>q<0, '非零库存':q=>q!==0
};
export function stockReport(selection, place, filter, sort=6, direction=1) {
  const split = place==='matrix';
  const fields = split ? [['合计',11],...places.slice(0,-1).map(([,name])=>[name,12])] :
    [['当前库存',15],...(place==='主仓库'?[['安全库存',15]]:[])];
  const columns = [...base,...fields].map(([label,width])=>({label,width}));
  const rows = [];
  for(const item of selection.items) {
    if(item.Item_Type==='KIT') continue;
    const entry = selection.inv.byItemMap.get(item.Item_ID);
    const qty = placeQty(entry,split?'ALL':place);
    if(!filters[filter](qty)) continue;
    const row = [item.Item_ID,item.Drawing_Number,item.Item_Name,item.Project_Code||'Common',
      ITEM_TYPE_META[item.Item_Type]?.label||item.Item_Type,item.Unit||'pcs'].map(v=>String(v??''));
    row.push(qty);
    if(split) for(const [key] of places.slice(0,-1)) row.push(placeQty(entry,key));
    if(place==='主仓库') row.push(Number(item.Safety_Stock||0));
    rows.push(row);
  }
  const collator = new Intl.Collator('zh-CN',{numeric:true});
  rows.sort((a,b)=>direction*(sort>=6?a[sort]-b[sort]:collator.compare(a[sort],b[sort])));
  return {columns,rows};
}

export function openStockExport(state) {
  const selection = masterSelection(state.data,state);
  const dialog = document.createElement('dialog');
  dialog.style.cssText='width:min(32rem,94vw);padding:22px;border-radius:16px;border:1px solid #ccd6e2';
  dialog.setAttribute('aria-label','导出库存 Excel');
  dialog.innerHTML = `<form style="display:grid;gap:16px">
    <h2>导出库存 Excel ${helpDot('按当前仓位账面余额统计，分仓明细按合计筛选。A4 横向打印，每页重复表头。')}</h2>
    <div class="muted">${h(selection.scope==='ALL'?'全部项目':selection.scope)} · ${h(selection.q||'全部关键词')} · 仅实物物料</div>
    ${placePicker(state.data,'exportPlace',selection.place)}
    <label>库存筛选<select name="filter">${Object.keys(filters).map(k=>`<option>${h(k)}</option>`).join('')}</select></label>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
      <label>排序字段<select name="sort"></select></label>
      <label>顺序<select name="direction"><option value="1">升序</option><option value="-1">降序</option></select></label>
    </div>
    <div style="display:flex;align-items:center;gap:10px"><strong style="margin-right:auto" aria-live="polite"></strong>
      <button type="button" data-cancel>取消</button><button class="primary" type="submit">下载 Excel</button>
    </div></form>`;
  const form=dialog.querySelector('form'), place=form.querySelector('[data-warehouse]');
  place.add(new Option('分仓明细（含合计）','matrix'));
  if(selection.matrix) place.value='matrix';
  const {filter,sort,direction}=form.elements;
  const report=()=>stockReport(selection,place.value,filter.value,Number(sort.value||6),Number(direction.value));
  function update() {
    const {columns,rows}=report();
    const index=Number(sort.value||6);
    sort.replaceChildren(...columns.map((c,i)=>new Option(c.label,String(i))));
    sort.value=String(index<columns.length?index:6);
    form.querySelector('strong').textContent='共 '+rows.length+' 项';
    form.querySelector('[type=submit]').disabled=!rows.length;
  }
  form.onchange=update;
  form.querySelector('[data-cancel]').onclick=()=>dialog.close();
  form.onsubmit=e=>{
    e.preventDefault();
    const {columns,rows}=report();
    if(!rows.length) return;
    const name=place.selectedOptions[0].text;
    const now=new Date().toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'});
    const title=['物料库存清单',name,selection.scope==='ALL'?'全部项目':selection.scope,filter.value,now].join('  ·  ');
    const link=document.createElement('a');
    link.href=URL.createObjectURL(stockWorkbook(columns,rows,title));
    link.download='库存清单_'+name.replace(/[\\/:*?"<>|]/g,'_')+'_'+now.slice(0,10)+'.xlsx';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),60000);
    dialog.close();
  };
  dialog.onclose=()=>dialog.remove();
  document.body.append(dialog);
  update();
  dialog.showModal();
}
