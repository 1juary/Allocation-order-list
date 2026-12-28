// Minimal OOXML package. Store entries uncompressed to keep export offline.
function pack(files) {
  const encoder = new TextEncoder(), parts = [], directory = [];
  let offset = 0, size = 0;
  function header(length, fields) {
    const view = new DataView(new ArrayBuffer(length));
    for (const [at, value, wide] of fields)
      view[wide ? 'setUint32' : 'setUint16'](at, value, true);
    return new Uint8Array(view.buffer);
  }
  for (const [path, xml] of Object.entries(files)) {
    const name = encoder.encode(path), bytes = encoder.encode(xml);
    let crc = -1;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit=0; bit<8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    const local = header(30, [[0,0x04034b50,true],[4,20],[12,33],[14,~crc,true],
      [18,bytes.length,true],[22,bytes.length,true],[26,name.length]]);
    const central = header(46, [[0,0x02014b50,true],[4,20],[42,offset,true]]);
    central.set(local.subarray(4),6);
    parts.push(local,name,bytes);
    directory.push(central,name);
    offset += local.length + name.length + bytes.length;
    size += central.length + name.length;
  }
  const count = directory.length/2;
  return new Blob([...parts,...directory,header(22,[[0,0x06054b50,true],[8,count],[10,count],[12,size,true],[16,offset,true]])],
    {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}

const escape = value => String(value ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'')
  .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const relationships = entries => '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
  entries.map(([type,target],i)=>`<Relationship Id="rId${i+1}" Type="${rel}/${type}" Target="${target}"/>`).join('')+'</Relationships>';

export function stockWorkbook(columns, rows, title) {
  const letter = i=>String.fromCharCode(65+i);
  const end = letter(columns.length-1);
  const range = 'A2:'+end+(rows.length+2);
  const content = [[title],columns.map(c=>c.label),...rows].map((values,i)=>{
    const lines = Math.max(1,...values.map((v,j)=>String(v??'').split('\n').reduce((n,s)=>
      n+Math.max(1,Math.ceil([...s].reduce((a,c)=>a+(c.charCodeAt(0)>127?2:1),0)/(columns[j].width-3))),0)));
    const height = i===0?32:Math.min(405,8+17*lines);
    const cells = values.map((v,j)=>{
      const address = letter(j)+(i+1);
      return typeof v==='number' && Number.isFinite(v)
        ? `<c r="${address}" s="3"><v>${v}</v></c>`
        : `<c r="${address}" s="${i<2?i+1:3}" t="inlineStr"><is><t xml:space="preserve">${escape(v)}</t></is></c>`;
    }).join('');
    return `<row r="${i+1}" ht="${height}" customHeight="1">${cells}</row>`;
  }).join('');
  const types = [['workbook','sheet.main'],['worksheets/sheet1','worksheet'],['styles','styles']];
  return pack({
    '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types.map(([file,type])=>`<Override PartName="/xl/${file}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${type}+xml"/>`).join('')}</Types>`,
    '_rels/.rels': relationships([['officeDocument','xl/workbook.xml']]),
    'xl/_rels/workbook.xml.rels': relationships([['worksheet','worksheets/sheet1.xml'],['styles','styles.xml']]),
    'xl/workbook.xml': `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="库存清单" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'库存清单'!$1:$2</definedName></definedNames></workbook>`,
    'xl/styles.xml': `<styleSheet xmlns="${main}">
      <fonts count="3"><font><sz val="11"/><name val="Microsoft YaHei"/></font><font><b/><sz val="14"/><color rgb="FF16325C"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/></font></fonts>
      <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF244A78"/></patternFill></fill></fills>
      <borders count="2"><border/><border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/></border></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="4">${[0,1,2,0].map((font,i)=>`<xf numFmtId="0" fontId="${font}" fillId="${i===2?2:0}" borderId="${i>=2?1:0}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>`).join('')}</cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${main}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
      <sheetViews><sheetView workbookViewId="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
      <cols>${columns.map((c,i)=>`<col min="${i+1}" max="${i+1}" width="${c.width}" customWidth="1"/>`).join('')}</cols>
      <sheetData>${content}</sheetData><autoFilter ref="${range}"/><mergeCells count="1"><mergeCell ref="A1:${end}1"/></mergeCells>
      <pageMargins left="0.35" right="0.35" top="0.45" bottom="0.55" header="0.2" footer="0.25"/>
      <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
      <headerFooter><oddFooter>&amp;C第 &amp;P 页 / 共 &amp;N 页</oddFooter></headerFooter></worksheet>`
  });
}

export {pack, escape as xmlText, main, rel, relationships};
