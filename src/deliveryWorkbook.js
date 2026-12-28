import {pack,xmlText,main,rel,relationships} from './stockWorkbook.js?v=excel34';
import {columns,cells,formalHeader} from './components/formalDelivery.js?v=excel34';
import {dispatchTotals} from './dispatch.js';

const styles=`<styleSheet xmlns="${main}">
      <fonts count="3"><font><sz val="11"/><name val="Microsoft YaHei"/></font><font><b/><sz val="14"/><color rgb="FF16325C"/></font><font><b/><sz val="11"/><color rgb="FF000000"/></font></fonts>
      <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEEEEE"/></patternFill></fill></fills>
      <borders count="2"><border/><border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/></border></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="7">${[[0,0,0,'left'],[1,0,0,'center'],[2,2,1,'center'],[0,0,1,'center'],[2,0,1,'center'],[2,0,0,'left'],[0,0,0,'right']].map(([font,fill,border,align])=>`<xf numFmtId="0" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${align}" vertical="center" wrapText="1"/></xf>`).join('')}</cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
const widths=[7,26,35,18,25,8,9,23];
const letters='ABCDEFGH';

function worksheet(d,copy){
  const rows=[],merges=[];
  // Each tuple describes a value, its column span and the cell style.
  function row(fields,minHeight=24){
    const n=rows.length+1;
    let col=0,height=minHeight;
    const body=fields.map(([value,span=1,style=0])=>{
      const ref=letters[col]+n;
      const width=widths.slice(col,col+span).reduce((a,b)=>a+b,0)-3;
      col+=span;
      if(span>1)merges.push(`<mergeCell ref="${ref}:${letters[col-1]}${n}"/>`);
      const lines=String(value??'').split('\n').reduce((sum,line)=>{
        const size=[...line].reduce((a,c)=>a+(c.charCodeAt(0)>127?2:1),0);
        return sum+Math.max(1,Math.ceil(size/width));
      },0);
      height=Math.max(height,7+18*lines);
      const tag=`<c r="${ref}" s="${style}"`;
      return Number.isFinite(value)?`${tag}><v>${value}</v></c>`:
        `${tag} t="inlineStr"><is><t xml:space="preserve">${xmlText(value)}</t></is></c>`;
    }).join('');
    rows.push(`<row r="${n}" ht="${Math.min(height,405)}" customHeight="1">${body}</row>`);
  }
  row([['',2],['送货单',3,1],[copy,3,6]],34);
  const {left,right}=formalHeader(d);
  left.forEach(([label,value],i)=>row([[label+'：'+(value??''),4],[right[i]+'：',4]]));
  row(columns.map(c=>[c,1,2]),30);
  d.rows.forEach((r,i)=>row(cells(r,i).map((v,j)=>[j===6?Number(v):v,1,j===6?4:3]),44));
  row([['合计：'+dispatchTotals(d.rows),8,5]]);
  row([['备注：'+(d.memo||''),8]]);
  row([['制单人：____________',2],['发货人：____________'],['收货人：____________',2],['签收日期：____年____月____日',3,6]],36);
  return `<worksheet xmlns="${main}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
    <sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews>
    <cols>${widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('')}</cols>
    <sheetData>${rows.join('')}</sheetData><mergeCells count="${merges.length}">${merges.join('')}</mergeCells>
    <printOptions horizontalCentered="1"/><pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>
    <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`;
}

export function deliveryWorkbook(d,names){
  const files=names.map((_,i)=>'worksheets/sheet'+(i+1));
  const types=[['workbook','sheet.main'],['styles','styles'],...files.map(f=>[f,'worksheet'])];
  return pack({
    '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types.map(([file,type])=>`<Override PartName="/xl/${file}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${type}+xml"/>`).join('')}</Types>`,
    '_rels/.rels': relationships([['officeDocument','xl/workbook.xml']]),
    'xl/_rels/workbook.xml.rels':relationships([...files.map(f=>['worksheet',f+'.xml']),['styles','styles.xml']]),
    'xl/workbook.xml':`<workbook xmlns="${main}" xmlns:r="${rel}">
      <sheets>${names.map((name,i)=>`<sheet name="${name}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets>
      <definedNames>${names.map((name,i)=>`<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${name}'!$7:$7</definedName>`).join('')}</definedNames></workbook>`,
    'xl/styles.xml':styles,
    ...Object.fromEntries(files.map((f,i)=>['xl/'+f+'.xml',worksheet(d,names[i])]))
  });
}
