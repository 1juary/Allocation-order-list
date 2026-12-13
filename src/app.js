import { callGas, loadConfig, saveConfig } from './api.js';
import { renderBomComponentRow, renderDrawerContent } from './drawer.js';
import { createMockData } from './mock.js';
import { computeKpis, escapeHtml } from './model.js';
import { renderDashboard, renderLedger, renderMaster, renderOrders, renderPartners } from './views.js';

const DEFAULT_SHEET_ID = '';

const state = {
  route: 'dashboard',
  mode: 'demo',
  config: loadConfig(),
  data: createMockData(),
  filters: {
    location: 'ALL',
    stockQuery: '',
    orderTab: 'ALL',
    ledgerQuery: ''
  },
  drawerTab: 'inbound'
};

const ROUTE_META = {
  dashboard: ['总览驾驶舱', '实时库存、待发需求与客户回款一览'],
  orders: ['需求与订单中心', '研发寄送需求、正式客户订单（Bolt/Cascade）与供应商采购单'],
  partners: ['客户与伙伴 CRM', '公司维度管理联系人、常用地址、历史送样与订单往来'],
  ledger: ['全链路追溯流水', '按顺丰单号、料号、微变体标签或组装批次号秒查前因后果'],
  master: ['料号与 BOM 主数据', '规范料号、别名映射、重点关注阈值与组装配方']
};

function toast(msg, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  document.getElementById('toast-container').appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function updateModePill() {
  const pill = document.getElementById('mode-pill');
  if (state.mode === 'live') {
    pill.textContent = '已连接 Google Sheets';
    pill.className = 'mode-pill live';
  } else {
    pill.textContent = '本地演示模式';
    pill.className = 'mode-pill demo';
  }
}

async function refreshData() {
  if (state.config && state.config.gasUrl && state.config.token) {
    try {
      const res = await callGas(state.config, 'getBootstrapData');
      state.data = res.data;
      state.mode = 'live';
      updateModePill();
      render();
      toast('已从 Google Sheets 同步最新数据', 'success');
      return;
    } catch (err) {
      toast('连接 GAS 失败，已回退本地演示: ' + err.message, 'error');
    }
  }
  state.mode = 'demo';
  updateModePill();
  render();
}

function render() {
  const [title, subtitle] = ROUTE_META[state.route] || ROUTE_META.dashboard;
  document.getElementById('route-title').textContent = title;
  document.getElementById('route-subtitle').textContent = subtitle;

  document.querySelectorAll('.sidebar nav a').forEach(a => {
    a.setAttribute('aria-current', a.dataset.route === state.route ? 'page' : 'false');
  });

  const { openDemandCount } = computeKpis(state.data);
  const badge = document.getElementById('nav-open-orders');
  badge.textContent = String(openDemandCount);
  badge.hidden = openDemandCount === 0;

  const main = document.getElementById('app-main');
  if (state.route === 'dashboard') main.innerHTML = renderDashboard(state.data, state.filters);
  else if (state.route === 'orders') main.innerHTML = renderOrders(state.data, state.filters);
  else if (state.route === 'partners') main.innerHTML = renderPartners(state.data);
  else if (state.route === 'ledger') main.innerHTML = renderLedger(state.data, state.filters);
  else if (state.route === 'master') main.innerHTML = renderMaster(state.data);

  bindViewEvents();
}

function bindViewEvents() {
  const stockQ = document.getElementById('dash-stock-q');
  if (stockQ) {
    stockQ.addEventListener('input', e => {
      state.filters.stockQuery = e.target.value;
      render();
      const next = document.getElementById('dash-stock-q');
      if (next) { next.focus(); next.setSelectionRange(next.value.length, next.value.length); }
    });
  }
  const locFilter = document.getElementById('dash-loc-filter');
  if (locFilter) {
    locFilter.addEventListener('change', e => {
      state.filters.location = e.target.value;
      render();
    });
  }
  const ledgerQ = document.getElementById('ledger-q');
  if (ledgerQ) {
    ledgerQ.addEventListener('input', e => {
      state.filters.ledgerQuery = e.target.value;
      render();
      const next = document.getElementById('ledger-q');
      if (next) { next.focus(); next.setSelectionRange(next.value.length, next.value.length); }
    });
  }
  document.querySelectorAll('[data-order-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.filters.orderTab = btn.dataset.orderTab;
      render();
    });
  });
  document.querySelectorAll('[data-quick-out-item]').forEach(btn => {
    btn.addEventListener('click', () => {
      openDrawer('outbound', {
        Item_ID: btn.dataset.quickOutItem,
        Lot_Spec_Tag: btn.dataset.quickOutTag
      });
    });
  });
  document.querySelectorAll('[data-exec-out]').forEach(btn => {
    btn.addEventListener('click', () => {
      const line = (state.data.Order_Line || []).find(l => l.Order_Line_ID === btn.dataset.execOut);
      const order = line ? (state.data.Order_Master || []).find(o => o.Order_ID === line.Order_ID) : null;
      const contact = order ? (state.data.Contact_Master || []).find(c => c.Contact_ID === order.Contact_ID) : null;
      openDrawer('outbound', {
        Ref_Order_Line_ID: line?.Order_Line_ID || '',
        Ref_Order_ID: line?.Order_ID || '',
        Item_ID: line?.Item_ID || '',
        Lot_Spec_Tag: line?.Spec_Variant || '',
        Qty: line ? Math.max(1, Number(line.Requested_Qty) - Number(line.Fulfilled_Qty)) : 1,
        Partner_ID: order?.Partner_ID || '',
        Shipping_Address_Snapshot: contact?.Shipping_Address || ''
      });
    });
  });
  document.querySelectorAll('[data-exec-in]').forEach(btn => {
    btn.addEventListener('click', () => {
      const line = (state.data.Order_Line || []).find(l => l.Order_Line_ID === btn.dataset.execIn);
      openDrawer('inbound', {
        Ref_Order_Line_ID: line?.Order_Line_ID || '',
        Ref_Order_ID: line?.Order_ID || '',
        Item_ID: line?.Item_ID || '',
        Lot_Spec_Tag: line?.Spec_Variant || '',
        Qty: line ? Math.max(1, Number(line.Requested_Qty) - Number(line.Fulfilled_Qty)) : 1
      });
    });
  });

  const addItemBtn = document.getElementById('btn-add-item');
  if (addItemBtn) addItemBtn.addEventListener('click', openNewItemModal);
  const addPartnerBtn = document.getElementById('btn-add-partner');
  if (addPartnerBtn) addPartnerBtn.addEventListener('click', openNewPartnerModal);
  const addContactBtn = document.getElementById('btn-add-contact');
  if (addContactBtn) addContactBtn.addEventListener('click', openNewContactModal);
}

/* ==================== Quick Action Drawer ==================== */

function openDrawer(tab = 'inbound', prefill = {}) {
  state.drawerTab = tab;
  const drawer = document.getElementById('action-drawer');
  document.querySelectorAll('#drawer-tabs button').forEach(b => {
    b.classList.toggle('active', b.dataset.actionTab === tab);
  });
  const titles = {
    inbound: ['收料入库', '采购到货、淘宝零采、免费送样或客户退回'],
    outbound: ['发货出库', '关联订单自动带出地址，支持无源直发防呆补录'],
    assembly: ['一键组装加工', '按 BOM 自动扣减散料并生成成品入库流水'],
    transfer: ['内部调拨与盘点', '记录物料转交实验室/个人或盘点盈亏修正']
  };
  document.getElementById('drawer-title').textContent = titles[tab][0];
  document.getElementById('drawer-subtitle').textContent = titles[tab][1];
  document.getElementById('drawer-body').innerHTML = renderDrawerContent(tab, state.data, prefill);
  bindDrawerFormEvents(tab);
  if (!drawer.open) drawer.showModal();
}

function bindDrawerFormEvents(tab) {
  const form = document.getElementById('drawer-form');
  if (!form) return;

  if (tab === 'inbound') {
    const sel = document.getElementById('in-order-line');
    sel?.addEventListener('change', () => {
      const opt = sel.selectedOptions[0];
      if (!opt || !opt.value) return;
      document.getElementById('in-order-id').value = opt.dataset.order || '';
      document.getElementById('in-item-id').value = opt.dataset.item || '';
      document.getElementById('in-spec-tag').value = opt.dataset.spec || '';
      document.getElementById('in-qty').value = opt.dataset.rem || 1;
    });
  }

  if (tab === 'outbound') {
    const sel = document.getElementById('out-order-line');
    sel?.addEventListener('change', () => {
      const opt = sel.selectedOptions[0];
      if (!opt || !opt.value) return;
      document.getElementById('out-order-id').value = opt.dataset.order || '';
      document.getElementById('out-item-id').value = opt.dataset.item || '';
      document.getElementById('out-spec-tag').value = opt.dataset.spec || '';
      document.getElementById('out-qty').value = opt.dataset.rem || 1;
      document.getElementById('out-partner-id').value = opt.dataset.partner || '';
      document.getElementById('out-addr').value = opt.dataset.addr || '';
    });
  }

  if (tab === 'assembly') {
    const parentSel = document.getElementById('assy-parent-id');
    const qtyInput = document.getElementById('assy-qty');
    const listEl = document.getElementById('assy-components-list');
    const populateBom = () => {
      const pid = parentSel.value;
      const mult = Math.max(1, Number(qtyInput.value || 1));
      const recipes = (state.data.BOM_Recipe || []).filter(b => b.Parent_Item_ID === pid);
      if (recipes.length) {
        listEl.innerHTML = recipes.map(r => renderBomComponentRow(state.data, {
          Item_ID: r.Child_Item_ID,
          Lot_Spec_Tag: r.Notes || '',
          Qty: Number(r.Qty_Per_Unit || 1) * mult
        })).join('');
      } else {
        listEl.innerHTML = renderBomComponentRow(state.data, { Qty: mult });
      }
    };
    populateBom();
    parentSel.addEventListener('change', populateBom);
    qtyInput.addEventListener('input', populateBom);
    document.getElementById('btn-add-bom-row').addEventListener('click', () => {
      listEl.insertAdjacentHTML('beforeend', renderBomComponentRow(state.data, { Qty: 1 }));
    });
    listEl.addEventListener('click', e => {
      if (e.target.closest('.btn-del-bom-row')) e.target.closest('.bom-item-row').remove();
    });
  }

  if (tab === 'transfer') {
    const typeSel = document.getElementById('tr-type');
    typeSel?.addEventListener('change', () => {
      const isMove = typeSel.value === '202_INTERNAL_MOVE';
      document.getElementById('tr-move-fields').hidden = !isMove;
      document.getElementById('tr-adj-field').hidden = isMove;
    });
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const action = form.dataset.action;
    const fd = new FormData(form);
    const payload = Object.fromEntries(fd.entries());
    payload.Auto_Zero_In = form.querySelector('[name="Auto_Zero_In"]')?.checked || false;

    if (action === 'recordAssembly') {
      payload.Components = Array.from(document.querySelectorAll('#assy-components-list .bom-item-row')).map(row => ({
        Item_ID: row.querySelector('.comp-item').value,
        Lot_Spec_Tag: row.querySelector('.comp-tag').value,
        Qty: Number(row.querySelector('.comp-qty').value || 1)
      }));
    }

    await executeWrite(action, payload);
    document.getElementById('action-drawer').close();
  });
}

/* ==================== Modals (Order / Item / Partner / Contact) ==================== */

function openModal(title, html, onSubmit) {
  document.getElementById('modal-title').textContent = title;
  const body = document.getElementById('modal-body');
  body.innerHTML = html;
  const modal = document.getElementById('modal-dialog');
  body.querySelector('form')?.addEventListener('submit', async e => {
    e.preventDefault();
    await onSubmit(new FormData(e.target));
    modal.close();
  });
  modal.showModal();
}

function openNewOrderModal() {
  const itemOpts = (state.data.Item_Master || []).map(i => `<option value="${escapeHtml(i.Item_ID)}">${escapeHtml(i.Item_Name)} (${escapeHtml(i.Part_Number || '')})</option>`).join('');
  const partnerOpts = (state.data.Partner_Master || []).map(p => `<option value="${escapeHtml(p.Partner_ID)}">${escapeHtml(p.Partner_Name)}</option>`).join('');
  const contactOpts = `<option value="">-- 不指定 --</option>` + (state.data.Contact_Master || []).map(c => `<option value="${escapeHtml(c.Contact_ID)}">${escapeHtml(c.Contact_Name)} (${escapeHtml(c.Role_Title || '')})</option>`).join('');

  openModal('新建需求 / 订单', `
    <form class="form-stack">
      <div class="form-row">
        <label><span>单据类型</span>
          <select name="Order_Category" required>
            <option value="RD_SAMPLE">研发寄送需求 (RD_SAMPLE)</option>
            <option value="SO_FORMAL">正式客户订单 (SO_FORMAL)</option>
            <option value="PO_SUPPLIER">供应商采购单 (PO_SUPPLIER)</option>
            <option value="INTERNAL">内部领用 (INTERNAL)</option>
          </select>
        </label>
        <label><span>关联项目</span><input name="Project_ID" placeholder="如 P002 (Bolt) / P001 (Cascade)" value="P002 (Bolt)"></label>
      </div>
      <div class="form-row">
        <label><span>客户 / 供应商</span><select name="Partner_ID">${partnerOpts}</select></label>
        <label><span>收件联系人</span><select name="Contact_ID">${contactOpts}</select></label>
      </div>
      <div class="form-row">
        <label><span>物料</span><select name="Item_ID" required>${itemOpts}</select></label>
        <label><span>需求数量</span><input type="number" name="Requested_Qty" min="1" value="1" required></label>
      </div>
      <div class="form-row">
        <label><span>规格 / 微变体要求</span><input name="Spec_Variant" placeholder="如 182°鱼眼 / 0x6c"></label>
        <label><span>外部订单号 / 合同号</span><input name="External_Order_No" placeholder="正式订单选填"></label>
      </div>
      <div class="form-row">
        <label><span>我司负责人 (DRI)</span><input name="Our_DRI" value="胡舟文"></label>
        <label><span>订单金额（元，选填）</span><input type="number" name="Payment_Amount" min="0" value="0"></label>
      </div>
      <label><span>研发背景 / 分配用途</span><textarea name="Purpose_Background" placeholder="交代客户背景、紧急程度或测试目的"></textarea></label>
      <div class="form-actions"><button type="submit" class="btn primary">保存单据</button></div>
    </form>
  `, async fd => {
    const d = Object.fromEntries(fd.entries());
    await executeWrite('saveOrder', {
      order: {
        Order_Category: d.Order_Category,
        Project_ID: d.Project_ID,
        Partner_ID: d.Partner_ID,
        Contact_ID: d.Contact_ID,
        Our_DRI: d.Our_DRI,
        External_Order_No: d.External_Order_No,
        Purpose_Background: d.Purpose_Background,
        Payment_Amount: Number(d.Payment_Amount || 0),
        Status: 'Open',
        Invoice_Status: d.Order_Category === 'SO_FORMAL' ? '待开票' : '无需开票'
      },
      lines: [{
        Item_ID: d.Item_ID,
        Spec_Variant: d.Spec_Variant,
        Requested_Qty: Number(d.Requested_Qty || 1),
        Fulfilled_Qty: 0,
        Line_Status: 'Open'
      }]
    });
  });
}

function openNewItemModal() {
  openModal('新增料号 (Item_Master)', `
    <form class="form-stack">
      <div class="form-row">
        <label><span>规范料号</span><input name="Part_Number" placeholder="如 FL-CF005R001" required></label>
        <label><span>物料名称</span><input name="Item_Name" placeholder="如 Comet MIPI 模组" required></label>
      </div>
      <label><span>别名搜索词（逗号分隔）</span><input name="Alias_Names" placeholder="如 sensor板, OG05B20"></label>
      <div class="form-row">
        <label><span>物料类型</span>
          <select name="Item_Type"><option value="FG">成品 (FG)</option><option value="SEMI">半成品/模组 (SEMI)</option><option value="RAW">原材料/散料 (RAW)</option><option value="DEV_KIT">开发板/治具 (DEV_KIT)</option></select>
        </label>
        <label><span>计量单位</span><input name="Unit" value="pcs"></label>
      </div>
      <div class="form-row">
        <label><span>所属项目代号</span><input name="Project_Code" placeholder="如 P001 / P002"></label>
        <label><span>安全库存阈值</span><input type="number" name="Safety_Stock" min="0" value="5"></label>
      </div>
      <label class="checkbox-row"><input type="checkbox" name="Is_Key_Focus" value="1" checked><span>在「重点物料实时库存看板」中重点展示</span></label>
      <label><span>备注</span><textarea name="Notes"></textarea></label>
      <div class="form-actions"><button type="submit" class="btn primary">保存料号</button></div>
    </form>
  `, async fd => {
    const d = Object.fromEntries(fd.entries());
    await executeWrite('saveItem', {
      ...d,
      Is_Key_Focus: Boolean(d.Is_Key_Focus),
      Safety_Stock: Number(d.Safety_Stock || 0),
      Status: 'Active'
    });
  });
}

function openNewPartnerModal() {
  openModal('新建客户 / 供应商', `
    <form class="form-stack">
      <label><span>公司 / 机构名称</span><input name="Partner_Name" required></label>
      <div class="form-row">
        <label><span>角色类型</span>
          <select name="Partner_Type"><option value="Customer">客户 (Customer)</option><option value="Supplier">供应商 (Supplier)</option><option value="Both">双向（既买又卖）</option><option value="Internal_Loc">内部库位</option></select>
        </label>
        <label><span>分类</span><input name="Category" placeholder="整机客户/模组厂/电商"></label>
      </div>
      <label><span>我司对接人</span><input name="Our_Account_DRI" value="胡舟文"></label>
      <label><span>备注</span><textarea name="Notes"></textarea></label>
      <div class="form-actions"><button type="submit" class="btn primary">保存伙伴</button></div>
    </form>
  `, async fd => {
    await executeWrite('savePartner', Object.fromEntries(fd.entries()));
  });
}

function openNewContactModal() {
  const partnerOpts = (state.data.Partner_Master || []).map(p => `<option value="${escapeHtml(p.Partner_ID)}">${escapeHtml(p.Partner_Name)}</option>`).join('');
  openModal('添加联系人与常用地址', `
    <form class="form-stack">
      <label><span>所属公司</span><select name="Partner_ID" required>${partnerOpts}</select></label>
      <div class="form-row">
        <label><span>联系人姓名</span><input name="Contact_Name" required></label>
        <label><span>岗位 / 部门</span><input name="Role_Title" placeholder="如 仙工-研发"></label>
      </div>
      <label><span>联系电话</span><input name="Phone"></label>
      <label><span>常用收件地址</span><textarea name="Shipping_Address" required></textarea></label>
      <div class="form-actions"><button type="submit" class="btn primary">保存联系人</button></div>
    </form>
  `, async fd => {
    await executeWrite('saveContact', Object.fromEntries(fd.entries()));
  });
}

/* ==================== 统一写入（支持 Live GAS + Demo 本地模拟） ==================== */

async function executeWrite(action, payload) {
  if (state.mode === 'live' && state.config) {
    try {
      await callGas(state.config, action, payload);
      await refreshData();
      toast('已同步写入 Google Sheets', 'success');
      return;
    } catch (err) {
      toast('写入失败: ' + err.message, 'error');
      return;
    }
  }

  // Demo 模式本地状态更新
  const id = (p) => `${p}-${Date.now().toString().slice(-6)}`;
  const today = new Date().toISOString().slice(0, 10);

  if (action === 'saveItem') {
    state.data.Item_Master.push({ ...payload, Item_ID: id('ITM'), Record_Version: 1 });
  } else if (action === 'savePartner') {
    state.data.Partner_Master.push({ ...payload, Partner_ID: id('PTN'), Record_Version: 1 });
  } else if (action === 'saveContact') {
    state.data.Contact_Master.push({ ...payload, Contact_ID: id('CNT'), Record_Version: 1 });
  } else if (action === 'saveOrder') {
    const oid = id('ORD');
    state.data.Order_Master.unshift({ ...payload.order, Order_ID: oid, Record_Version: 1 });
    (payload.lines || []).forEach(l => state.data.Order_Line.push({ ...l, Order_Line_ID: id('ORL'), Order_ID: oid }));
  } else if (action === 'recordInbound') {
    const qty = Math.abs(Number(payload.Qty || 1));
    let shpId = '';
    if (payload.Tracking_No) {
      shpId = id('SHP');
      state.data.Shipment_Header.push({ Shipment_ID: shpId, Direction: 'INBOUND', Carrier: '顺丰', Tracking_No: payload.Tracking_No, Ship_Date: payload.Txn_Date || today, Partner_ID: payload.Partner_ID || '', Logistics_Status: 'Delivered' });
    }
    state.data.Inventory_Ledger.push({
      Ledger_ID: id('LDG'), Txn_Date: payload.Txn_Date || today, Movement_Type: payload.Movement_Type || '101_PO_IN',
      Item_ID: payload.Item_ID, Lot_Spec_Tag: payload.Lot_Spec_Tag || '标准版', Qty_Delta: qty,
      Location_Holder: payload.Location_Holder || '主仓库', Ref_Order_ID: payload.Ref_Order_ID || '',
      Ref_Order_Line_ID: payload.Ref_Order_Line_ID || '', Shipment_ID: shpId,
      Source_Channel: payload.Source_Channel || '', Notes: payload.Notes || ''
    });
    updateDemoOrderLine(payload.Ref_Order_Line_ID, qty);
  } else if (action === 'recordOutbound') {
    const qty = Math.abs(Number(payload.Qty || 1));
    const shpId = id('SHP');
    state.data.Shipment_Header.push({
      Shipment_ID: shpId, Direction: 'OUTBOUND', Carrier: payload.Carrier || '顺丰',
      Tracking_No: payload.Tracking_No || '', Ship_Date: payload.Txn_Date || today,
      Partner_ID: payload.Partner_ID || '', Shipping_Address_Snapshot: payload.Shipping_Address_Snapshot || '',
      Logistics_Status: payload.Tracking_No ? 'In_Transit' : 'Pending'
    });
    if (payload.Auto_Zero_In) {
      state.data.Inventory_Ledger.push({
        Ledger_ID: id('LDG'), Txn_Date: payload.Txn_Date || today, Movement_Type: '102_FREE_IN',
        Item_ID: payload.Item_ID, Lot_Spec_Tag: payload.Lot_Spec_Tag || '标准版', Qty_Delta: qty,
        Location_Holder: payload.Location_Holder || '主仓库', Shipment_ID: shpId,
        Source_Channel: '无源直发自动补录', Notes: '[系统自动补录] ' + (payload.Notes || '')
      });
    }
    state.data.Inventory_Ledger.push({
      Ledger_ID: id('LDG'), Txn_Date: payload.Txn_Date || today, Movement_Type: '201_DIRECT_OUT',
      Item_ID: payload.Item_ID, Lot_Spec_Tag: payload.Lot_Spec_Tag || '标准版', Qty_Delta: -qty,
      Location_Holder: payload.Location_Holder || '主仓库', Ref_Order_ID: payload.Ref_Order_ID || '',
      Ref_Order_Line_ID: payload.Ref_Order_Line_ID || '', Shipment_ID: shpId, Notes: payload.Notes || ''
    });
    updateDemoOrderLine(payload.Ref_Order_Line_ID, qty);
  } else if (action === 'recordAssembly') {
    const batchId = 'ASSY-' + today.replace(/-/g, '') + '-' + Math.floor(Math.random() * 90 + 10);
    (payload.Components || []).forEach(c => {
      state.data.Inventory_Ledger.push({
        Ledger_ID: id('LDG'), Txn_Date: payload.Txn_Date || today, Movement_Type: '301_ASSY_CONSUME',
        Item_ID: c.Item_ID, Lot_Spec_Tag: c.Lot_Spec_Tag || '标准版', Qty_Delta: -Math.abs(Number(c.Qty || 1)),
        Location_Holder: '主仓库', Assembly_Batch_ID: batchId, Notes: '组装耗料'
      });
    });
    state.data.Inventory_Ledger.push({
      Ledger_ID: id('LDG'), Txn_Date: payload.Txn_Date || today, Movement_Type: '302_ASSY_PRODUCE',
      Item_ID: payload.Parent_Item_ID, Lot_Spec_Tag: payload.Lot_Spec_Tag || '标准版', Qty_Delta: Math.abs(Number(payload.Produce_Qty || 1)),
      Location_Holder: '主仓库', Assembly_Batch_ID: batchId, Notes: payload.Notes || '组装完工'
    });
  } else if (action === 'recordTransferOrAdjust') {
    const qty = Number(payload.Qty || 0);
    if (payload.Movement_Type === '202_INTERNAL_MOVE') {
      state.data.Inventory_Ledger.push({
        Ledger_ID: id('LDG'), Txn_Date: payload.Txn_Date || today, Movement_Type: '202_INTERNAL_MOVE',
        Item_ID: payload.Item_ID, Lot_Spec_Tag: payload.Lot_Spec_Tag || '标准版', Qty_Delta: -Math.abs(qty),
        Location_Holder: payload.From_Location || '主仓库', Notes: '调拨转出至 ' + (payload.To_Location || '实验室')
      });
      state.data.Inventory_Ledger.push({
        Ledger_ID: id('LDG'), Txn_Date: payload.Txn_Date || today, Movement_Type: '202_INTERNAL_MOVE',
        Item_ID: payload.Item_ID, Lot_Spec_Tag: payload.Lot_Spec_Tag || '标准版', Qty_Delta: Math.abs(qty),
        Location_Holder: payload.To_Location || '实验室', Notes: payload.Notes || '调拨接收'
      });
    } else {
      state.data.Inventory_Ledger.push({
        Ledger_ID: id('LDG'), Txn_Date: payload.Txn_Date || today, Movement_Type: '401_ADJUST',
        Item_ID: payload.Item_ID, Lot_Spec_Tag: payload.Lot_Spec_Tag || '标准版', Qty_Delta: qty,
        Location_Holder: payload.Location_Holder || '主仓库', Notes: payload.Notes || '盘点修正'
      });
    }
  }

  render();
  toast('演示模式：操作已实时生效', 'success');
}

function updateDemoOrderLine(lineId, delta) {
  if (!lineId) return;
  const line = (state.data.Order_Line || []).find(l => l.Order_Line_ID === lineId);
  if (!line) return;
  line.Fulfilled_Qty = Number(line.Fulfilled_Qty || 0) + Number(delta || 0);
  line.Line_Status = line.Fulfilled_Qty >= Number(line.Requested_Qty || 0) ? 'Done' : 'Partial';
  const order = (state.data.Order_Master || []).find(o => o.Order_ID === line.Order_ID);
  if (order) {
    const allLines = (state.data.Order_Line || []).filter(l => l.Order_ID === order.Order_ID);
    order.Status = allLines.every(l => l.Line_Status === 'Done') ? 'Done' : 'Partial';
  }
}

/* ==================== 初始化绑定 ==================== */

function init() {
  window.addEventListener('hashchange', () => {
    const h = location.hash.replace('#', '') || 'dashboard';
    if (ROUTE_META[h]) {
      state.route = h;
      document.getElementById('sidebar').classList.remove('open');
      render();
    }
  });

  document.getElementById('toggle-nav').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('open');
  });

  document.getElementById('btn-quick-in').addEventListener('click', () => openDrawer('inbound'));
  document.getElementById('btn-quick-out').addEventListener('click', () => openDrawer('outbound'));
  document.getElementById('btn-quick-assy').addEventListener('click', () => openDrawer('assembly'));
  document.getElementById('btn-new-order').addEventListener('click', openNewOrderModal);
  document.getElementById('btn-refresh').addEventListener('click', refreshData);

  document.querySelectorAll('#drawer-tabs button').forEach(btn => {
    btn.addEventListener('click', () => openDrawer(btn.dataset.actionTab));
  });

  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => document.getElementById(btn.dataset.close)?.close());
  });

  // 连接配置
  const settingsDialog = document.getElementById('settings-dialog');
  document.getElementById('btn-settings').addEventListener('click', () => {
    document.getElementById('cfg-sheet-id').value = state.config?.spreadsheetId || DEFAULT_SHEET_ID;
    document.getElementById('cfg-gas-url').value = state.config?.gasUrl || '';
    document.getElementById('cfg-token').value = state.config?.token || '';
    settingsDialog.showModal();
  });

  document.getElementById('settings-form').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const cfg = Object.fromEntries(fd.entries());
    if (!cfg.gasUrl || !cfg.token) {
      toast('请填写 GAS 部署地址与 API Token', 'error');
      return;
    }
    saveConfig(cfg);
    state.config = loadConfig();
    settingsDialog.close();
    await refreshData();
  });

  document.getElementById('btn-use-demo').addEventListener('click', () => {
    saveConfig(null);
    state.config = null;
    state.mode = 'demo';
    state.data = createMockData();
    settingsDialog.close();
    updateModePill();
    render();
    toast('已切换回本地演示模式', 'info');
  });

  document.getElementById('btn-init-schema').addEventListener('click', async () => {
    const cfg = {
      spreadsheetId: document.getElementById('cfg-sheet-id').value,
      gasUrl: document.getElementById('cfg-gas-url').value,
      token: document.getElementById('cfg-token').value
    };
    if (!cfg.gasUrl || !cfg.token) {
      toast('请先填写 GAS 部署地址与 API Token', 'error');
      return;
    }
    try {
      const res = await callGas(cfg, 'initSchema');
      toast('初始化成功！新建工作表: ' + (res.createdSheets?.join(', ') || '全部已存在'), 'success');
    } catch (err) {
      toast('初始化失败: ' + err.message, 'error');
    }
  });

  const initialHash = location.hash.replace('#', '');
  if (ROUTE_META[initialHash]) state.route = initialHash;
  refreshData();
}

init();
