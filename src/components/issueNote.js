import {grip} from '../rowMove.js';
import {printCovers} from '../photos.js';
import {cleanLotTag, escapeHtml as h} from '../model.js?v=reserve56';
import {businessDate,dispatchTotals} from '../dispatch.js?v=reserve56';
import {printSheet} from './deliveryNoteModal.js?v=reserve56';

export function issueNotes(data,o,selected){
  const items=new Map(data.Item_Master.map(i=>[i.Item_ID,i]));

  const notes=[],groups=new Map();
  const row=(id,tag,n,date)=>{
    const i=items.get(id);
    return [[id,i?.Drawing_Number].filter(Boolean).join(' · '),i?.Item_Name||id,cleanLotTag(tag)||'—',String(n),i?.Unit||'pcs',date||'—',id];
  };
  const actual=[];
  for(const r of data.Inventory_Ledger){
    if(!isIssue(r,o))continue;
    const key=r.Movement_Group_ID||r.Ledger_ID;
    if(!groups.has(key))groups.set(key,[]);
    if(selected&&!selected.has(r.Ref_Order_Line_ID))continue;
    const line=row(r.Item_ID,r.Stock_Label||r.Lot_Spec_Tag,r.Qty_Delta,r.Txn_Date);
    groups.get(key).push(line);actual.push(line);
  }
  if(actual.length){
    notes.push({title:'实际领料汇总',rows:actual});
    let seq=0;
    for(const [key,rows] of groups){
      seq++;
      if(rows.length)notes.push({title:'第 '+seq+' 批 · '+rows[0][5],key,rows});
    }
  }
  if(!['Done','Cancelled'].includes(o.Status)){
    const pending=data.Order_Line.filter(l=>l.Order_ID===o.Order_ID&&(!selected||selected.has(l.Order_Line_ID))&&l.Line_Status!=='Cancelled'&&+l.Requested_Qty>Number(l.Fulfilled_Qty||0));
    if(pending.length)notes.push({title:'待领计划（未出库）',planned:true,rows:pending.map(l=>row(l.Item_ID,l.Spec_Variant,+l.Requested_Qty-Number(l.Fulfilled_Qty||0),l.Planned_Date))});
  }
  return notes;
}

export function issueEligibility(data){
  const orders=new Map(data.Order_Master.map(o=>[o.Order_ID,o]));
  const actual=new Set(data.Inventory_Ledger.filter(r=>isIssue(r,orders.get(r.Ref_Order_ID))).map(r=>r.Ref_Order_Line_ID));
  return (o,l)=>o?.Order_Category==='PRODUCTION'&&l.Line_Status!=='Cancelled'&&
    (actual.has(l.Order_Line_ID)||(!['Done','Cancelled'].includes(o.Status)&&Number(l.Requested_Qty)>Number(l.Fulfilled_Qty||0)));
}
function isIssue(r,o){
  return o&&r.Ref_Order_ID===o.Order_ID&&r.Movement_Type==='601_PROD_ISSUE'&&r.Location_Holder===(o.Production_Location||'产线仓')&&Number(r.Qty_Delta)>0;
}
const copies={white:'存根联',pink:'仓库联',yellow:'产线联'};
export function openIssueNote(data,open,ids,selected){
  const docs=[];
  for(const id of ids){
    const o=data.Order_Master.find(x=>x.Order_ID===id&&x.Order_Category==='PRODUCTION');
    if(!o)continue;
    for(const note of issueNotes(data,o,selected)){
      docs.push({o,note,checked:!note.key,limits:note.rows.map(r=>Number(r[3]))});
    }
  }
  open('产线领料','核对领料单 · 打印 / PDF',`<div id="dispatch-editor">
    <div class="dn-toolbar" style="position:static"><button data-set="all">全部计划及汇总</button><button data-set="plan">仅待领计划</button><button data-set="actual">仅实领汇总</button><button data-set="none">清空</button></div>
    <div style="max-height:28vh;overflow:auto;padding:0 8px" data-issue-list>${docs.map(({o,note,limits},i)=>`
      <div data-movable="" data-doc-slot="${i}">${grip('移动领料单')}
      ${docs[i-1]?.o!==o?`<div style="padding:6px 0;border-top:1px solid var(--border-hairline)"><strong>${h(o.Order_ID)}</strong>　${h(o.Project_ID)} · ${h(o.Our_DRI)}　${h(o.Purpose_Background||'')}</div>`:''}
      <label style="display:flex;align-items:center;gap:8px;padding:5px 0"><input type="checkbox" class="dn-check" data-paper-index="${i}">${h(note.title)} · ${note.rows.length} 行</label>
      ${note.planned?`<details class="optional-group"><summary>调整本次待领数量</summary><div class="dn-qty">${note.rows.map((r,j)=>`<label data-movable="">${grip("移动待领物料")}<span>${h(r[1])} · ${h(r[2])} · 待领 ${limits[j]}</span><input data-plan-index="${i}" data-row="${j}" min="1" max="${limits[j]}" type="number" step="1" required value="${limits[j]}">${h(r[4])}</label>`).join('')}</div></details>`:''}</div>`).join('')||'当前单据没有可打印的领料记录。'}</div>
    <details class="optional-group"><summary>备注与签字（应用于本次所选单据）</summary><div class="form-grid">
      ${['备注','仓库发料','仓管核对','产线签收'].map((label,i)=>`<label class="field">${label}<input data-paper-field="${i}" maxlength="${i?10:44}" placeholder="留空可手写" ${i?'data-suggest="dri"':''}></label>`).join('')}
    </div></details>
    <div class="dn-toolbar"><select aria-label="打印联次"  id="issue-paper">${Object.entries({...copies,all:'打印全部三联'}).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select>
    <label class="photo-after"><input type="checkbox" data-print-images> 包含物料图片</label>
    <button data-copy-issue>复制已选</button><button data-paper-print>打印</button><button class="primary" data-pdf-save>下载 PDF</button></div>
    <div class="muted" data-issue-summary aria-live="polite"></div>
    <div data-paper-preview style="background:#e8edf3;padding:12px;display:grid;gap:14px"></div></div>`,body=>{
    const q=s=>body.querySelector(s),stage=q('[data-paper-preview]'),paper=q('#issue-paper');
    const download=q('[data-pdf-save]'),print=q('[data-paper-print]'),copy=q('[data-copy-issue]'),summary=q('[data-issue-summary]');
    let pages=[],filename;
    const issueListEl=q('[data-issue-list]');
    issueListEl?.addEventListener('rowsmoved',e=>{
      if(e.target!==issueListEl)return;
      const {from,to,rows}=e.detail;
      docs.splice(to,0,docs.splice(from,1)[0]);
      rows.forEach((slot,idx)=>{
        slot.dataset.docSlot=idx;
        const cb=slot.querySelector('[data-paper-index]');
        if(cb)cb.dataset.paperIndex=idx;
        slot.querySelectorAll('[data-plan-index]').forEach(inp=>{inp.dataset.planIndex=idx});
      });
      draw();
    });
    for(const list of body.querySelectorAll('.dn-qty'))list.addEventListener('rowsmoved',({detail:{from,to,rows}})=>{
      const d=docs[list.querySelector('[data-plan-index]').dataset.planIndex];
      for(const items of [d.note.rows,d.limits])items.splice(to,0,items.splice(from,1)[0]);
      rows.forEach((row,i)=>row.querySelector('input').dataset.row=i);
      draw();
    });
    const chosen=()=>docs.filter(d=>d.checked);
    const fields=Array.from(body.querySelectorAll('[data-paper-field]'));
    let revision=0;
    const illustrated=q('[data-print-images]');
    illustrated.onchange=draw;
    async function draw(){
      const ticket=++revision;
      const list=chosen();
      const invalid=Array.from(body.querySelectorAll('[data-plan-index]')).some(el=>docs[el.dataset.planIndex].checked&&!el.validity.valid);
      download.disabled=print.disabled=copy.disabled=!list.length||invalid;
      for(const el of body.querySelectorAll('[data-paper-index]'))el.checked=docs[el.dataset.paperIndex].checked;
      stage.replaceChildren();pages=[];
      if(invalid||!list.length){
        summary.textContent=invalid?'待领数量需为正整数且不超过待领余量。':'请勾选需要打印的单据。';return;
      }
      let covers=null,failed=0;
      if(illustrated.checked){
        download.disabled=print.disabled=true;
        summary.textContent='正在读取所选物料封面…';
        const result=await printCovers(list.flatMap(d=>d.note.rows.map(r=>r[6])));
        if(ticket!==revision||!stage.isConnected)return;
        covers=result.map;failed=result.failed;
        download.disabled=print.disabled=false;
      }
      const colors=paper.value==='all'?Object.keys(copies):[paper.value];
      const values=fields.map(el=>el.value);
      for(const color of colors)for(const group of issueGroups(list)){
        for(const c of renderPages(group,color,values,covers)){
          const img=document.createElement('img');
          img.alt='生产领料单 · '+copies[color]+' · '+(pages.length+1);
          img.loading='lazy';img.width=c.width;img.height=c.height;
          img.style.cssText=c.style.cssText+';height:auto';
          img.src=c.toDataURL('image/jpeg',.96);
          pages.push(img);
          c.width=c.height=0;
        }
      }
      const count=new Set(list.map(d=>d.o.Order_ID)).size;
      filename='领料单_'+(list.length>1?count+'单_'+businessDate():list[0].o.Order_ID+'_'+list[0].note.title.replace(/[\\/:*?"<>|]/g,'-'));
      summary.textContent=`已选 ${count} 笔订单 · ${list.length} 项清单 · 合排为 ${pages.length} 页。同类明细连续排版，待领与实领分开打印，不修改库存。`;
      if(covers)summary.textContent+=' 已加载 '+covers.size+' 种物料封面。未配图显示横线。'+(failed?' 有 '+failed+' 种封面读取失败，请核对后打印。':'');
      stage.append(...pages);
    }
    for(const btn of body.querySelectorAll('[data-set]'))btn.onclick=()=>{
      const mode=btn.dataset.set;
      for(const d of docs)d.checked=!d.note.key&&(mode==='all'||mode===(d.note.planned?'plan':'actual'));
      draw();
    };
    for(const el of body.querySelectorAll('[data-paper-index]'))el.onchange=()=>{
      const d=docs[el.dataset.paperIndex];d.checked=el.checked;
      if(d.checked&&!d.note.planned)for(const other of docs){
        if(other.o===d.o&&!other.note.planned&&Boolean(other.note.key)!==Boolean(d.note.key))other.checked=false;
      }
      draw();
    };
    for(const el of body.querySelectorAll('[data-plan-index]'))el.oninput=()=>{
      const d=docs[el.dataset.planIndex];d.checked=true;d.note.rows[el.dataset.row][3]=el.value;draw();
    };
    copy.onclick=async()=>{
      const text=chosen().map(({o,note})=>['生产领料单 · '+o.Order_ID+' · '+note.title,
        [o.Project_ID,o.Our_DRI,'主仓库 → '+(o.Production_Location||'产线仓')].join(' · '),o.Purpose_Background,
        ...note.rows.map(([part,name,tag,n,unit,date])=>[part,name,tag,n+' '+unit,date].join('\t'))].join('\n')).join('\n\n');
      try{await navigator.clipboard.writeText(text);summary.textContent='已复制所选单据'}catch{summary.textContent='复制失败，请检查浏览器剪贴板权限'}
    };
    for(const el of fields)el.onchange=draw;
    paper.onchange=draw;
    draw();
    download.onclick=()=>{
      const url=URL.createObjectURL(issuePdf(pages));
      const a=document.createElement('a');a.href=url;a.download=filename+'.pdf';a.click();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    };
    print.onclick=async()=>{
      const container=document.createElement('div');
      container.innerHTML=pages.map(c=>`<section class="dn-sheet issue-a4"><img style="width:100%;display:block" src="${c.src}"></section>`).join('');
      await Promise.all([...container.querySelectorAll('img')].map(img=>img.decode()));
      printSheet(container);
    };
  });
}

// Lay out once so the preview, download and printed sheets use identical Chinese glyphs.
export function issueGroups(list){
  return [false,true].map(planned=>list.filter(d=>!!d.note.planned===planned)).filter(g=>g.length);
}

export function renderPages(docs,color='white',fields=[],covers=null){
  // A4 at 100 layout units per inch. Keep 12 mm margins inside the image.
  const bom=docs[0].note.bom;
  const pages=[],widths=bom?(covers?[42,136,172,98,114,88,80]:[46,154,196,108,134,92]):(covers?[43,94,136,160,125,92,80]:[51,116,146,183,139,95]),x=48,w=730;
  const qtyCol=5;
  const canvas=()=>{const c=document.createElement('canvas');c.width=1652;c.height=2336;c.style.cssText='width:100%;box-shadow:0 2px 8px #1523321a';return c};
  let ctx=canvas().getContext('2d'),y;
  const font=(size,bold)=>{ctx.font=(bold?'600 ':'')+size+'px "Microsoft YaHei UI","Microsoft YaHei","PingFang SC",sans-serif'};
  function text(str,left,top,size=15,bold=false,align='left',limit=w,color='#222'){
    font(size,bold);ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='middle';
    ctx.fillText(String(str||'—'),left,top,limit);
  }
  function rule(top,left=x,right=x+w,weight=1,color='#555'){
    ctx.fillStyle=color;ctx.fillRect(left,top,right-left,weight);
  }
  function wrap(value,width,size){
    font(size,false);
    const result=[];let part='';
    for(const ch of String(value||'—').replaceAll('\r','')){
      if(ch==='\n'||ctx.measureText(part+ch).width>width){result.push(part);part=''}
      if(ch!=='\n')part+=ch;
    }
    return [...result,part];
  }
  function cell(left,width,height,shade){
    if(shade){ctx.fillStyle='#eee';ctx.fillRect(left,y,width,height)}
    ctx.strokeStyle='#575757';ctx.lineWidth=1;ctx.strokeRect(left,y,width,height);
  }
  const planned=!!docs[0].note.planned;
  const title=bom?bom.mode:planned?'待领计划（未出库）':'实际领料';
  const date=businessDate();
  const footerText=fields[0]||(planned?'按待领数量备料，本单尚未登记出库。':'按实际领料数量列示，后续退料另计。');
  const remarks=wrap(footerText,w,13);
  const bottom=1168-48-96-remarks.length*20;
  const headers=bom?['序号','直接父件','物料名称','供料方式','备注','所需数量']:['序号',planned?'计划日期':'领料日期','来源单号','物料 / 料号·图号',planned?'规格':'批次',planned?'待领数量':'实领数量'];
  if(covers)headers.push('实物图');
  const sum=rows=>dispatchTotals(rows.map(r=>({qty:Number(r[3]),unit:r[4]})));
  const allRows=docs.flatMap(d=>d.note.rows);
  const pageList=[];
  let current;
  function start(){
    current={rows:[],info:new Map(),height:212};
    pageList.push(current);
  }
  start();
  let index=0;
  for(const {o,note} of docs){
    const info=bom?bom.info:[o.Order_ID,o.Project_ID,o.Stage,o.Our_DRI,o.Production_Location||'产线仓',o.Purpose_Background].filter(Boolean).join('  ·  ');
    const details=wrap(info,w,13);
    const source=wrap(o.Order_ID,widths[2]-12,12);
    if(note.key)source.push(...wrap(note.title,widths[2]-12,12),...wrap(note.key,widths[2]-12,12));
    for(const row of note.rows){
      const [part,name,spec,n,unit,day]=row;
      const cols=bom
        ? [[String(++index)],wrap(row[7],widths[1]-12,12),
            wrap(name,widths[2]-12,12),
            wrap(spec,widths[3]-12,12),
            wrap(row[8]||'—',widths[4]-12,12),
            wrap(n+' '+unit,widths[5]-12,12)]
        : [[String(++index)],wrap(day,widths[1]-12,12),[...source],
            [...wrap(name,widths[3]-12,12),...wrap(part,widths[3]-12,12)],
            wrap(spec,widths[4]-12,12),wrap(n+' '+unit,widths[5]-12,12)];
      // Reserve the footer and the current order's metadata before placing a row.
      while(cols.some(c=>c.length)){
        const infoHeight=()=>current.info.has(o.Order_ID)?0:details.length*20+4;
        const height=Math.max(covers?3:0,...cols.map(c=>c.length))*19+12;
        if(current.rows.length&&current.height+infoHeight()+height>bottom)start();
        if(!current.info.has(o.Order_ID)){
          const maxLines=Math.floor((bottom-current.height-65)/20);
          const lines=details.length<=maxLines?details:[...details.slice(0,maxLines-1),'…（用途过长，请查看原单）'];
          current.info.set(o.Order_ID,lines);current.height+=lines.length*20+4;
        }
        const count=Math.max(1,Math.floor((bottom-current.height-12)/19));
        const cells=cols.map(c=>c.splice(0,count));
        const rowHeight=Math.max(covers?3:0,...cells.map(c=>c.length))*19+12;
        current.rows.push({cells,row:cells[0].length?row:null,height:rowHeight});
        current.height+=rowHeight;
      }
    }
  }
  for(const [i,page] of pageList.entries()){
    const c=i?canvas():ctx.canvas;
    pages.push(c);ctx=c.getContext('2d');ctx.scale(2,2);
    ctx.fillStyle=({white:'#fff',pink:'#fff0f2',yellow:'#fff9de'})[color];ctx.fillRect(0,0,826,1168);
    ctx.save();ctx.translate(x+61,77);ctx.rotate(-Math.PI/30);
    ctx.strokeStyle='#b52c28';ctx.lineWidth=1.5;ctx.strokeRect(-59,-18,118,36);
    ctx.lineWidth=1;ctx.strokeRect(-56,-15,112,30);
    text('仅供内部参考',0,0,14,true,'center',105,'#b52c28');ctx.restore();
    text(bom?'BOM 物 料 清 单':'生 产 领 料 单',413,76,22,true,'center');
    text(copies[color],778,65,13,false,'right');text(date,778,86,13,false,'right');
    rule(108,x,x+w,2,'#222');
    text(bom?'父件数量　'+bom.qty:'发料仓位　主仓库',x,129,13);
    text('单据内容　'+title,413,129,13);
    text('第 '+(i+1)+' / '+pageList.length+' 页',778,129,12,false,'right');
    y=148;
    for(const lines of page.info.values()){
      for(const line of lines){text(line,x,y+9,13);y+=20}
      y+=4;
    }
    cell(x,w,32,true);
    text((bom?'BOM 物料清单':'生产领料单')+'   ·   '+title+'   ·   '+copies[color],413,y+16,12,true,'center');y+=32;
    function drawRow(cells,height,head=false,row=null){
      let left=x;
      cells.forEach((lines,k)=>{
        cell(left,widths[k],height,head);
        lines.forEach((line,j)=>text(line,left+6,y+15.5+j*19,12,head||k===qtyCol,'left',widths[k]-12));
        left+=widths[k];
      });
      if(covers&&!head){
        cell(left,80,height,false);
        const img=row&&covers.get(row[6]);
        if(img){
          const scale=Math.min(72/img.naturalWidth,60/img.naturalHeight);
          const iw=img.naturalWidth*scale,ih=img.naturalHeight*scale;
          ctx.drawImage(img,left+(80-iw)/2,y+(height-ih)/2,iw,ih);
        }else text('—',left+40,y+height/2,12,false,'center');
      }
      y+=height;
    }
    drawRow(headers.map(t=>[t]),32,true);
    for(const r of page.rows)drawRow(r.cells,r.height,false,r.row);
    const local=page.rows.map(r=>r.row).filter(Boolean);
    const last=i===pageList.length-1;
    if(pageList.length>1)text(bom?'本页 '+local.length+' 行':'本页小计  ·  '+(sum(local)||'—'),x,y+24,13,true,'left',pageList.length>1?350:w);
    if(last)text(bom?'共 '+allRows.length+' 行 · '+new Set(allRows.map(r=>r[6])).size+' 种物料':'合计  ·  '+sum(allRows),pageList.length>1?413:x,y+24,13,true,'left',350);
    y+=54;
    for(const line of remarks){text(line,x,y,13);y+=20}
    (bom?['编制','核对','审核']:['仓库发料','仓管核对','产线签收']).forEach((label,j)=>{
      const left=x+273*j;
      text(label+'：',left,y+23,13);
      if(fields[j+1])text(fields[j+1],left+68,y+23,13,false,'left',110);
      rule(y+34,left+66,left+181);
    });
  }
  return pages;
}
// A4 PDF with one JPEG image per page. Offsets are byte counts, including binary streams.
export function issuePdf(pages){
  const chunks=[],offsets=[0],enc=new TextEncoder();
  let size=0;
  function add(s){const b=typeof s==='string'?enc.encode(s):s;chunks.push(b);size+=b.length}
  function obj(n,s){offsets[n]=size;add(n+' 0 obj\n'+s+'\nendobj\n')}
  add('%PDF-1.4\n');
  obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
  obj(2,'<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>');
  pages.forEach((c,i)=>{
    const n=i*3+3,cmd='q 595 0 0 842 0 0 cm /Img Do Q';
    obj(n,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Img ${n+2} 0 R >> >> /Contents ${n+1} 0 R >>`);
    obj(n+1,`<< /Length ${cmd.length} >>\nstream\n${cmd}\nendstream`);
    const bytes=Uint8Array.from(atob((c.src||c.toDataURL('image/jpeg',.96)).split(',')[1]),ch=>ch.charCodeAt(0));
    offsets[n+2]=size;
    add(`${n+2} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${c.getAttribute?.('width')||c.width} /Height ${c.getAttribute?.('height')||c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`);
    add(bytes);add('\nendstream\nendobj\n');
  });
  const start=size;
  add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
  for(const off of offsets.slice(1))add(String(off).padStart(10,'0')+' 00000 n \n');
  add(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(chunks,{type:'application/pdf'});
}
