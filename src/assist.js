import {escapeHtml as h} from './model.js?v=reserve56';
import {productionLines} from './production.js?v=reserve56';

export const topics=[
 ['物料图册 · 上传图片和设置封面','master','打开物料详情，进入物料图册|选择或粘贴图片，首张默认作为封面|保存图片，打印领料单时可勾选「包含物料图片」'],
 ['查主仓还有多少货','dashboard','搜索名称、料号、图号或别名|选择主仓库，看账面余额和可自由分配量|要看其他仓，切换仓位或打开分仓库存'],
 ['向供应商下采购单','PO_SUPPLIER','选供应商和联系人，填写采购单号|按物料填写订购数量与交期|保存后等实际收货，再从原单登记到货'],
 ['收到供应商的物料 · 采购入库','orders','搜索采购单号|在对应明细点登记到货，核对实收量、批次和仓位|只登记一次，余量留待下批到货。无订单时可用收料入库'],
 ['临时购买零件 · 已到货直接收料102','inbound','打开收料入库，移动类型选102|填写物料、数量、批次与来源后确认|还没到货才点「先预登记待到货」，到货后再从原单登记102'],
 ['寄测试样品 · 研发寄送','RD_SAMPLE','选择客户、联系人和项目|添加物料并保存需求|实际寄出时从原单发货，核对批次与运单号'],
 ['正式订单与发货','SO_FORMAL','核对客户、合同号和交期|保存后在订单列表勾选明细生成出货准备单|准备单可复制、打印或导出 PDF。正式送货单可归档，实际发货需登记出库'],
 ['给产线发零件 · 生产领料','PRODUCTION','核对目标产线，填写需要领出的零件|从生产管理选择登记领料，核对可领数量|主仓减少、产线增加。打印领料单不改变库存'],
 ['生产完工入库','orders','打开产线领料单的生产管理|选择完工，指定产出物料、批次和实际数量|核对耗料和可退量，再确认完工。不要再做一键组装'],
 ['产线剩余物料退仓或损耗','orders','进入生产管理，查看产线剩余|选择退料，逐行填写完好的数量，无需整套|损坏件另选损耗并填写原因，余料处理完再结案'],
 ['拿到实验室 · 内部调拨','INTERNAL','建内部领用单，填写用途和物料|从明细点登记调拨，核对调出和目标仓|检查两边数量，总库存不变。生产用途请选产线领料'],
 ['委外加工与收货','SUBCONTRACT','在 BOM 中区分我司供料与供应商自备|创建委外单，打开委外管理登记发料|收回加工件时登记合格收货并核销原料，余料单独退回'],
 ['供应商催交 · 物料交期确认单','orders','打开供应商采购、自由零采或委外订单|点生成催交单，可勾选含已完成、已取消在内的全部明细|复制消息只列待交物料；打印保留已收，交了一部分后取消剩余时原需求不划线，待收取消量划线并在下一行标取消；全取消无收货则需求原量划线并标取消、已收0、待收写取消'],
 ['取消未交物料 · 保留交付历史','orders','打开原单详情，点对应明细的取消未交数量，填写原因|只对未交数量生效，已收数量、库存流水和历史记录保留；取消日志自动写入|取消整单剩余需求点取消剩余明细；编辑单据时已保存行不可直接删除，也不要直接在表格改 Cancelled'],
 ['打印库存 Excel 与盘点','master','选项目和仓位，清除无关搜索条件|点导出库存 Excel，选库存范围及排序|盘点建议包含零库存，打开文件核对打印预览'],
 ['库存操作错了 · 冲销与纠错','ledger','按单号或批次找到原凭证|备注错误用改备注，数量错误先检查后续耗用和冲销范围|生产和委外须从原单处理，无法纠正时联系维护人，勿直接删行'],
 ['盘点盈亏 · 调整差额','transfer','选择盘点调整，核实物料、仓位与批次|填写实盘减账面，例如账面 10 实盘 8 填 -2|核对预计余额为 8，写明原因后提交'],
 ['一键组装 · BOM','assembly','选择父件与产量|核对子件耗用、实际批次及仓位|确认后扣子件、增加父件。已发到产线的物料走生产完工'],
 ['登记回款和付款','orders','打开正式订单或供应商采购单|核对开票状态、发票号和金额|实际结算后填日期并保存商务信息'],
 ['打印 BOM 配方','bom','搜索父件或子料|点击父件卡片上的打印 / PDF|核对套数与层级，可勾选物料图片。打印不扣库存'],
 ['新增料号、图号、别名和配方','master','先搜索已有物料，避免重建|料号自动生成，图号选填，每行一个。填写名称、类型、单位和别名|配置 BOM，按每套用量添加子料并核对供料方式'],
 ['维护客户、供应商及联系人','partners','先搜索公司或联系人|在已有单位下新增或编辑联系人|核对电话和地址，再建单'],
 ['提交后没有更新 · 同步异常','ledger','先检查连接状态和待同步提示|保留原浏览器数据，不要重复提交或清缓存|网络恢复后刷新，按原单和流水核实。仍有异常请记录单号联系维护人']
];
export const glossary=[
 ['当前库存','选中仓位的账面数量，包含各批次。'],
 ['可自由分配','主仓余额扣除待发正式订单和研发寄送需求。'],
 ['安全库存','重点物料主仓余额小于或等于此值时预警。'],
 ['批次','同一物料的规格或批号，扣库需匹配来源仓的实际批次。'],
 ['BOM','生产一套父件所需的子件、数量和供料方式。'],
 ['材料包','可快速展开的一组物料，包本身不计库存。'],
 ['冲销','保留原凭证，另记相反数量。组装会整批冲销。'],
 ['盘点','调整量填实盘减账面的差额，盘亏填负数。']
];
export function copyDraft(o,lines){
  const keys=['Project_ID','Partner_ID','Contact_ID','Our_DRI','Default_Sender_Employee_ID','Stage','Purpose_Background','Production_Location','Output_Item_ID'];
  return {order:Object.fromEntries(keys.map(k=>[k,o[k]])),
    lines:lines.filter(l=>l.Order_ID===o.Order_ID&&l.Line_Status!=='Cancelled')
      .map(({Item_ID,Requested_Qty,Config_Mode,Required_Variant_ID})=>({Item_ID,Requested_Qty,...(Config_Mode?{Config_Mode,Required_Variant_ID}:{})}))};
}
export function nextStep(data,o,open){
  const id=h(o.Order_ID),cat=o.Order_Category;
  if(o.Status==='Cancelled')return '已取消，无需继续执行。';
  if(cat==='PRODUCTION'&&o.Status!=='Done'){
    const left=productionLines(data,o).some(x=>x.left>0);
    return (open.length?'尚有待领物料。':'')+(left?'产线有余料，请核对完工、退料或损耗。':open.length?'请登记领料。':'请检查是否可结案。');
  }
  if(!open.length||o.Status==='Done')return ['SO_FORMAL','PO_SUPPLIER'].includes(cat)&&!o.Actual_Payment_Date?
    '请核对发票与结算。<button type="button" data-pay-jump>登记结算</button>':'已完成，查看下方记录。';
  if(cat==='INTERNAL')return '请核对目标仓位，再从明细登记调拨。';
  if(cat==='SUBCONTRACT')return '请到委外管理核对原料余额、发料和收货。';
  if(cat.startsWith('PO_'))return '还有 '+open.length+' 项待到货，请按实收数量登记。'+(o.Partner_ID?`<button type="button" data-chase="${id}">生成催交单</button>`:'');
  return '还有 '+open.length+' 项待发，请核对可用批次。打印出货单后仍需登记发货。';
}

let historyKey='allocation.recent';
export function recent(kind){
  try{return JSON.parse(localStorage.getItem(historyKey+kind)||'[]')}catch{return []}
}
export function remember(kind,id){
  if(!id||!['item','order','partner','contact'].includes(kind))return;
  try{localStorage.setItem(historyKey+kind,JSON.stringify([id,...recent(kind).filter(x=>x!==id)].slice(0,6)))}catch{}
}

export function installAssist(store,go){
  const dlg=document.createElement('dialog');
  dlg.className='assist';
  dlg.setAttribute('aria-label','使用帮助');
  document.body.append(dlg);
  function show(){
    if(document.querySelector('dialog:modal'))return;
    historyKey='allocation.recent.'+(store.state.config?.spreadsheetId||store.state.mode)+'.';
    const data=store.state.data;
    const links=['item','order'].flatMap(kind=>recent(kind).slice(0,3).map(id=>{
      const name=kind==='item'?data.Item_Master.find(x=>x.Item_ID===id)?.Item_Name:data.Order_Master.find(x=>x.Order_ID===id)?.Order_ID;
      return name?`<button data-kind="${kind}" data-id="${h(id)}">${h(name)}</button>`:'';
    })).join('');
    dlg.innerHTML=`<header><h2>使用帮助</h2><button data-exit>关闭</button></header>
      <input type="search" aria-label="搜索帮助" placeholder="例如 退料、库存、批次" autofocus>
      <p class="muted">Ctrl + K 全局搜索 · / 页面搜索 · Esc 关闭</p>
      ${links?'<section>最近访问 <button data-clear>清空</button><div>'+links+'</div></section>':''}
      <p hidden>未找到对应说明，请换个关键词。</p>
      ${topics.map(([title,key,steps])=>`<details><summary>${title}</summary><ol>${steps.split('|').map(t=>'<li>'+t+'</li>').join('')}</ol><button data-go="${key}">前往操作 →</button></details>`).join('')}
      ${glossary.map(([k,v])=>`<details><summary>字段 · ${k}</summary><p>${v}</p></details>`).join('')}`;
    dlg.querySelector('input').oninput=e=>{
      const query=e.target.value.trim().toLowerCase();
      for(const row of dlg.querySelectorAll('details'))row.hidden=!row.textContent.toLowerCase().includes(query);
      dlg.querySelector('p:not(.muted)')?.toggleAttribute('hidden',!!dlg.querySelector('details:not([hidden])'));
    };
    dlg.showModal();
  }
  historyKey='allocation.recent.'+(store.state.config?.spreadsheetId||store.state.mode)+'.';
  dlg.onclick=e=>{
    const b=e.target.closest('button');
    if(!b)return;
    dlg.close();
    if(b.hasAttribute('data-clear')){
      try{for(const k of ['item','order','contact','partner'])localStorage.removeItem(historyKey+k)}catch{}
      show();
    }else if(b.dataset.kind||b.dataset.go)go(b.dataset.go,b.dataset.kind,b.dataset.id);
  };
  document.querySelector('#btn-help').onclick=show;
  const tips=[
    ['[data-suggest="tag"],.pi-tag,.comp-tag',3],['[name="Safety_Stock"]',2],
    ['[data-kit],#btn-toggle-ord-kit',5],['#btn-add-bom',4],['[data-reverse-ledger]',6],
    ['#tr-type',7],['[data-stock-place]',0]
  ];
  document.addEventListener('mouseover',e=>{
    for(const [selector,index] of tips){
      const field=e.target.closest(selector);
      if(field&&!field.title)field.title=glossary[index][1];
    }
  });
  document.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||document.querySelector('dialog:modal'))return;
    if(e.key==='F1'){e.preventDefault();show()}
    if(e.key==='/'&&!e.target.closest('input,textarea,select,[contenteditable]')){
      const input=document.querySelector('main input[type=search]');
      if(input){e.preventDefault();input.focus();input.select()}
    }
  });
  for(const [id,title] of Object.entries({'btn-command':'全局搜索 Ctrl + K','btn-quick-in':'收到物料后增加库存','btn-quick-out':'实际寄出后扣减库存','btn-quick-assy':'按配方扣子件并增加父件'}))
    document.getElementById(id).title=title;
}
