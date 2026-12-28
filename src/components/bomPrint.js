import {grip} from '../rowMove.js?v=sort36';
import {renderPages,issuePdf} from './issueNote.js';
import {printSheet} from './deliveryNoteModal.js';
import {printCovers} from '../photos.js';
import {businessDate} from '../dispatch.js';
import {escapeHtml as h} from '../model.js';
import {sortBomChildren} from '../bomOrder.js?v=sort36';

export function bomDocument(data,id,count=1,deep=true){
  if(!Number.isSafeInteger(count)||count<1)throw Error('请输入正整数父件数量');
  const items=new Map(data.Item_Master.map(i=>[i.Item_ID,i])),groups=new Map(),rows=[];
  for(const edge of data.BOM_Recipe){
    const p=edge.Parent_Item_ID;
    if(!groups.has(p))groups.set(p,[]);
    groups.get(p).push(edge);
  }
  const root=items.get(id);
  if(!root||!groups.has(id))throw Error('当前父件没有可打印的配方');
  const path=new Set();
  function visit(parent,qty,prefix,optional=false){
    path.add(parent);
    for(const [index,r] of sortBomChildren(parent,groups.get(parent)||[]).entries()){
      const key=r.Child_Item_ID,item=items.get(key),level=prefix+(index+1);
      if(path.has(key))throw Error('检测到循环引用，请检查 '+key);
      if(!item)throw Error('找不到子料 '+key+'，请先核对配方');
      const n=Number((qty*Number(r.Qty_Per_Unit)).toPrecision(14));
      if(!(n>0&&Number.isFinite(n)))throw Error('请核对 '+key+' 的单耗');
      const opt=optional||String(r.Is_Optional).toUpperCase()==='TRUE';
      const supply=[r.Supply_Mode==='SUPPLIER'?'供应商自备':'我司供料',opt?'选配':'必选'].join(' · ');
      const pItem=items.get(parent);
      const parentLabel=pItem?.Item_Type==='KIT'?(pItem.Item_Name||parent):(parent+'\n'+(pItem?.Item_Name||''));
      rows.push(['',item.Item_Name||key,supply,String(n),item.Unit||'pcs',
        level+'\n× '+r.Qty_Per_Unit,key,parentLabel,String(item.Notes||r.Notes||'').trim()]);
      if(deep&&groups.has(key))visit(key,n,level+'.',opt);
    }
    path.delete(parent);
  }
  visit(id,count,'');
  const rootIsKit=root.Item_Type==='KIT';
  return {o:{Order_ID:id},note:{rows,bom:{qty:count+' '+(root.Unit||'套'),mode:deep?'全部层级':'仅直接子件',
    info:[root.Item_Name,rootIsKit?'':id,root.Drawing_Number,root.Project_Code].filter(Boolean).join('  ·  ')}}};
}

export function openBomPrint(data,id,open){
  const rootItem=data.Item_Master.find(i=>i.Item_ID===id);
  const headLabel=rootItem?.Item_Type==='KIT'?h(rootItem.Item_Name||id):(h(rootItem?.Item_Name||id)+' · '+h(id));
  open('BOM 配方','物料清单 · 打印 / PDF / Excel',
    '<div id="dispatch-editor"><strong>'+headLabel+'</strong>'+
    '<div class="dn-toolbar"><label>父件数量 <input type="number" min="1" step="1" value="1" style="width:76px"></label>'+
    '<select aria-label="展开层级"><option value="all">全部层级</option><option value="direct">仅直接子件</option></select>'+
    '<label class="photo-after"><input type="checkbox"> 包含物料图片</label><button data-print>打印</button><button class="primary" data-save-pdf>下载 PDF</button><button type="button" data-bom-excel>导出 Excel</button></div>'+
    '<details class="optional-group"><summary>调整本次打印顺序</summary><div class="paper-sort"></div></details>'+
    '<p class="muted" role="status"></p><div data-paper-preview style="display:grid;gap:14px;background:#e8edf3;padding:12px"></div></div>',body=>{
      const q=s=>body.querySelector(s),stage=q('[data-paper-preview]'),status=q('[role=status]'),sortBox=q('.paper-sort');
      const print=q('[data-print]'),save=q('[data-save-pdf]');
      const excel=q('[data-bom-excel]');
      let preview;
      let pages=[],revision=0,customRows=null,lastMode='';
      sortBox.addEventListener('rowsmoved',({detail:{from,to}})=>{
        if(!customRows)return;
        customRows.splice(to,0,customRows.splice(from,1)[0]);
        draw(true);
      });
      async function draw(keepOrder=false){
        const ticket=++revision;
        print.disabled=save.disabled=excel.disabled=true;
        stage.replaceChildren();pages=[];
        try{
          const modeKey=q('[type=number]').value+':'+q('select').value;
          const doc=bomDocument(data,id,q('[type=number]').valueAsNumber,q('select').value==='all');
          if(keepOrder && customRows && lastMode===modeKey && customRows.length===doc.note.rows.length){
            doc.note.rows=customRows.slice();
          }else{
            customRows=doc.note.rows.slice();
            lastMode=modeKey;
          }
          sortBox.innerHTML=customRows.map(r=>`<div data-movable="">${grip('移动打印明细')}${h([r[6],r[1],'×'+r[3]+' '+r[4]].filter(Boolean).join(' · '))}</div>`).join('');
          status.textContent='正在准备清单…';
          const photos=q('[type=checkbox]').checked?await printCovers(doc.note.rows.map(r=>r[6])):null;
          if(ticket!==revision||!body.contains(stage))return;
          pages=renderPages([doc],'white',['数量按父件数量逐级相乘，选配按选用时列示。本单不扣库存。'],photos?.map);
          stage.append(...pages);
          preview={note:doc.note,covers:photos?.map};
          status.textContent=doc.note.rows.length+' 行 · '+pages.length+' 页 · 打印不修改库存'+(photos?.failed?' · '+photos.failed+' 张图片未加载':'');
          print.disabled=save.disabled=excel.disabled=false;
        }catch(e){status.textContent=e.message}
      }
      q('[type=number]').oninput=()=>draw(false);
      q('select').onchange=()=>draw(false);
      q('[type=checkbox]').onchange=()=>draw(true);
      excel.onclick=async()=>{
        const {note,covers}=preview;
        try{
          const {bomWorkbook}=await import('../bomWorkbook.js?v=bomExcel1');
          const a=document.createElement('a');
          a.href=URL.createObjectURL(bomWorkbook(note,covers,businessDate()));
          a.download=`BOM_${id}_${note.mode}_${businessDate()}.xlsx`;
          a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
        }catch(e){status.textContent='Excel 导出失败：'+e.message}
      };
      save.onclick=()=>{
        const a=document.createElement('a');
        a.href=URL.createObjectURL(issuePdf(pages));a.download='BOM_'+id+'_'+businessDate()+'.pdf';
        a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
      };
      print.onclick=async()=>{
        const container=document.createElement('div');
        for(const c of pages){
          const section=document.createElement('section'),img=new Image();
          section.className='dn-sheet issue-a4';img.style.cssText='width:100%;display:block';
          img.src=c.toDataURL('image/jpeg',.96);section.append(img);container.append(section);
        }
        await Promise.all([...container.querySelectorAll('img')].map(img=>img.decode()));
        printSheet(container);
      };
      draw();
    });
}
