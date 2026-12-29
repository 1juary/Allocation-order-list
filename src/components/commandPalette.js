import {thumb} from '../photos.js';
import { icon } from '../icons.js';
import {matches,orderText} from '../search.js';
import { escapeHtml, buildIndex } from '../model.js';

export function buildCommandEntries(data) {
  const idx=buildIndex(data);
  const entries = [
    { kind: 'cmd', id: 'new-order', icon: 'plus', title: '新建需求 / 正式订单 / 采购单', sub: 'ACTION · 打开 7 类动态防呆建单弹窗' },
    { kind: 'cmd', id: 'new-item', icon: 'plus', title: '新建物料主数据 / 组装成品 (含多行 BOM)', sub: 'ACTION · 一站式创建散料、模组及多子料组装配方' },
    { kind: 'cmd', id: 'act-inbound', icon: 'inbound', title: '快捷收料入库 (101/102/103)', sub: 'ACTION · 采购到货、自由零采或客户退回' },
    { kind: 'cmd', id: 'act-outbound', icon: 'outbound', title: '快捷发货出库 (201)', sub: 'ACTION · 订单发货与无源直发防呆补录' },
    { kind: 'cmd', id: 'act-assembly', icon: 'assy', title: '一键组装加工 (301+302)', sub: 'ACTION · 按 BOM 成对扣减子料并产出成品' },
    { kind:'cmd',id:'act-transfer',icon:'ledger',title:'调拨 / 盘点',sub:'内部领用、库存调整' },
    { kind:'cmd',id:'new-kit',icon:'kit',title:'新建材料包 KIT',sub:'复用物料组合' },
    { kind:'cmd',id:'new-bom',icon:'master',title:'配置 BOM',sub:'多选子料、复制配方' },
    { kind:'cmd',id:'new-partner',icon:'partners',title:'新建伙伴',sub:'客户、供应商' },
    { kind:'cmd',id:'new-contact',icon:'partners',title:'新建联系人',sub:'伙伴地址簿' },
    { kind: 'route', id: 'dashboard', icon: 'dashboard', title: '跳转：总览驾驶舱 & 脉搏图', sub: 'NAVIGATION · #dashboard' },
    { kind: 'route', id: 'orders', icon: 'orders', title: '跳转：需求与订单中心', sub: 'NAVIGATION · #orders' },
    { kind: 'route', id: 'partners', icon: 'partners', title: '跳转：客户与伙伴 CRM', sub: 'NAVIGATION · #partners' },
    { kind: 'route', id: 'ledger', icon: 'ledger', title: '跳转：全链路追溯流水', sub: 'NAVIGATION · #ledger' },
    { kind: 'route', id: 'master', icon: 'master', title: '跳转：料号管理', sub: 'NAVIGATION · #master' },
    {kind:'route',id:'bom',icon:'master',title:'跳转：BOM 配方',sub:'树状结构 · 明细表 · 打印 / PDF'}
  ];

  for (const it of (data.Item_Master || [])) {
    entries.push({
      kind: 'inspect',
      inspectKind: 'item',
      icon: it.Item_Type === 'KIT' ? 'kit' : 'master',
      id: it.Item_ID,
      material: [it.Item_ID,it.Drawing_Number,it.Project_Code,it.Alias_Names],
      title: `物料：${it.Item_Name}`,
      sub: `${[it.Item_ID,it.Drawing_Number].filter(Boolean).join(' · ')} · ${it.Project_Code || ''} ${it.Alias_Names ? '· ' + it.Alias_Names : ''}`
    });
  }

  for (const shp of (data.Shipment_Header || [])) {
    entries.push({
      kind: 'inspect',
      inspectKind: 'shipment',
      icon: 'outbound',
      id: shp.Shipment_ID,
      title: `包裹：${shp.Tracking_No || shp.Shipment_ID} (${shp.Carrier || '物流'})`,
      sub: `${shp.Ship_Date} · ${shp.Direction} · ${shp.Notes || ''}`
    });
  }

  const seenBatches = new Set();
  for (const r of (data.Inventory_Ledger || [])) {
    if (r.Assembly_Batch_ID && !seenBatches.has(r.Assembly_Batch_ID)) {
      seenBatches.add(r.Assembly_Batch_ID);
      entries.push({
        kind: 'inspect',
        inspectKind: 'assembly',
        icon: 'assy',
        id: r.Assembly_Batch_ID,
        title: `组装批次：${r.Assembly_Batch_ID}`,
        sub: `${r.Txn_Date} · ${r.Notes || '组装耗料与成品树'}`
      });
    }
  }

  for (const ord of (data.Order_Master || [])) {
    entries.push({
      kind: 'inspect',
      inspectKind: 'order',
      icon: 'orders',
      id: ord.Order_ID,
      keywords:orderText(ord,idx),
      title: `单据：${ord.Order_ID} [${ord.Order_Category}]`,
      sub: `${ord.External_Order_No || ''} · ${ord.Purpose_Background || ''}`
    });
  }

  for (const p of (data.Partner_Master || [])) {
    entries.push({
      kind: 'inspect',
      inspectKind: 'partner',
      icon: 'partners',
      id: p.Partner_ID,
      title: `伙伴：${p.Partner_Name}`,
      sub: `${p.Partner_Type} · ${p.Category || ''} · DRI: ${p.Our_Account_DRI || ''}`
    });
  }

  for(const c of data.Contact_Master||[]){
    const p=idx.partnersById[c.Partner_ID];
    if(p)entries.push({kind:'inspect',inspectKind:'partner',icon:'partners',id:p.Partner_ID,
      title:'联系人：'+c.Contact_Name+' · '+p.Partner_Name,
      sub:[c.Role_Title,c.Phone].filter(Boolean).join(' · '),keywords:c.Shipping_Address});
  }
  return entries;
}

const commandBadges = {
  'new-order':['order','建单'], 'new-item':['item','物料'],
  'act-inbound':['inbound','入库'], 'act-outbound':['outbound','出库'],
  'act-assembly':['assembly','组装'], 'act-transfer':['transfer','调拨'],
  'new-kit':['kit','材料包'], 'new-bom':['kit','配方'],
  'new-partner':['partner','伙伴'], 'new-contact':['contact','联系人']
};

function commandBadge(e) {
  if(e.kind==='cmd')return commandBadges[e.id]||['cmd','操作'];
  if(e.kind==='route')return ['route','跳转'];
  if(e.title.startsWith('联系人：'))return ['contact','联系人'];
  if(e.inspectKind==='item'&&e.icon==='kit')return ['kit','材料包'];
  return [e.inspectKind,e.title.split('：')[0]];
}

function materialDetails([id,drawing,project,alias]) {
  const field=(label,value)=>`<span title="${label}：${escapeHtml(value||'—')}">${escapeHtml(value||'—')}</span>`;
  return `<span class="cmd-material">
    ${field('料号',id)}${field('图号',drawing)}${field('项目',project)}
    ${alias?`<span class="cmd-alias" title="${escapeHtml(alias)}">别名　${escapeHtml(alias)}</span>`:''}
  </span>`;
}

export function renderCommandResults(entries, query = '') {
  const q = query.trim().toLowerCase();
  const matched = entries.filter(e => !q || matches([e.id,e.title,e.sub,e.keywords].join(' '),q)).slice(0, q ? 80 : 18);
  if (!matched.length) {
    return `<p class="ui-empty">未找到与「${escapeHtml(query)}」匹配的物料、单号或命令。</p>`;
  }
  return matched.map(e => {
    const [type,label]=commandBadge(e);
    const title=e.kind==='cmd'?e.title:e.title.replace(/^[^：]+：/,'');
    const detail=e.sub.replace(/^(ACTION|NAVIGATION) · /,'');
    return `
    <button type="button" class="cmd-item"
      data-cmd-kind="${escapeHtml(e.kind)}"
      data-cmd-id="${escapeHtml(e.id)}"
      data-cmd-inspect="${escapeHtml(e.inspectKind || '')}">
      <span class="cmd-badge" data-type="${escapeHtml(type)}">${icon(type==='shipment'?'kit':e.icon||'doc')}${escapeHtml(label)}</span>
      <span class="choice-name">${e.inspectKind==='item'?thumb(e.id):''}<strong>${escapeHtml(title)}</strong></span>
      ${e.material?materialDetails(e.material):`<span class="muted cmd-detail">${escapeHtml(detail)}</span>`}
    </button>
  `}).join('');
}
