import {stockWorkbook} from './stockWorkbook.js?v=bomExcel1';

function thumbnail(img){
  if(!img)return null;
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=160;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,160,160);
  const scale=160/Math.max(img.naturalWidth,img.naturalHeight);
  const w=img.naturalWidth*scale,h=img.naturalHeight*scale;
  ctx.drawImage(img,(160-w)/2,(160-h)/2,w,h);
  return Uint8Array.from(atob(canvas.toDataURL('image/jpeg',.85).split(',')[1]),c=>c.charCodeAt(0));
}

export function bomWorkbook({bom,rows},covers,date){
  const labels=['序号','直接父件','物料名称','供料方式','备注','所需数量','单位'];
  if(covers)labels.push('物料图片');
  const columns=labels.map((label,i)=>({label,width:[8,30,36,22,34,14,9,15][i]}));
  const values=rows.map((r,i)=>[i+1,r[7],r[1],r[2],r[8],Number(r[3]),r[4],...(covers?['']:[])]);
  const title=`BOM 物料清单 · 仅供内部参考 · ${date}\n${bom.info}\n父件数量 ${bom.qty} · ${bom.mode} · 共 ${rows.length} 行 · ${new Set(rows.map(r=>r[6])).size} 种物料`;
  const pictures=covers?rows.map(r=>thumbnail(covers.get(r[6]))):[];
  return stockWorkbook(columns,values,title,{sheetName:'BOM 物料清单',pictures});
}
