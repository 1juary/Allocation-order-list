import { callGas } from './api.js';
import { renderActionDrawer, renderAssyComponentRow } from './components/actionDrawer.js';
import { buildCommandEntries, renderCommandResults } from './components/commandPalette.js';
import { renderInspectorContent } from './components/inspectorDrawer.js';
import {
  bindDynamicOrderModal,
  bindItemDupGuard,
  renderNewItemFormHtml,
  renderOrderModalHtml
} from './components/orderModal.js';
import {
  computeDashboardMetrics,
  escapeHtml,
  extractProjectScopes,
  parseNum
} from './model.js';
import { morphInnerHTML } from './morph.js';
import { createStore } from './store.js';
import { renderDashboardView } from './views/dashboardView.js';
import { renderLedgerView } from './views/ledgerView.js';
import { renderMasterView } from './views/masterView.js';
import { renderOrdersView } from './views/ordersView.js';
import { renderPartnersView } from './views/partnersView.js';

const ROUTES = {
  dashboard: ['EXECUTIVE & OPS', '总览驾驶舱', renderDashboardView],
  orders: ['EXECUTIVE & OPS', '需求与订单中心', renderOrdersView],
  partners: ['EXECUTIVE & OPS', '客户与伙伴 CRM', renderPartnersView],
  ledger: ['TRACE & MASTER', '全链路追溯流水', renderLedgerView],
  master: ['TRACE & MASTER', '料号与 BOM 主数据', renderMasterView]
};

const PAINT_CACHE_KEY = 'allocation_workbench_dom_paint_v2';

const store = createStore((_, meta = {}) => {
  if (meta.syncStatusOnly) {
    renderSyncStatusBar();
    return;
  }
  renderShell();
});

function toast(msg, kind = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  document.getElementById('toast-container')?.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

/* ==================== Shell & View Rendering ==================== */

function renderSyncStatusBar() {
  const { state } = store;
  const modeBtn = document.getElementById('mode-btn');
  const modeLabel = document.getElementById('mode-label');
  const qBadge = document.getElementById('queue-badge');
  modeBtn.dataset.kind = state.mode === 'live' && !state.lastError ? 'live' : 'mock';
  modeLabel.textContent = state.syncing
    ? '正在同步...'
    : (state.mode === 'live'
        ? (state.lastError ? '同步异常 (显示缓存)' : '已连接 GAS')
        : '本地演示模式');
  qBadge.textContent = String(state.queue.length);
  qBadge.hidden = state.queue.length === 0;
  renderSyncPopover();
  savePaintSnapshot();
}

function savePaintSnapshot() {
  const { state } = store;
  if (state.initialLoading) return;
  try {
    sessionStorage.setItem(PAINT_CACHE_KEY, JSON.stringify({
      route: state.route,
      kicker: document.getElementById('route-kicker')?.textContent || '',
      title: document.getElementById('route-title')?.textContent || '',
      modeKind: state.mode === 'live' && !state.lastError ? 'live' : 'mock',
      modeLabel: state.mode === 'live' ? (state.lastError ? '同步异常 (显示缓存)' : '已连接 GAS') : '本地演示模式',
      openCount: Number(document.getElementById('nav-open-orders')?.textContent || 0),
      scopeHtml: document.getElementById('scope-pills')?.innerHTML || '',
      mainHtml: document.getElementById('app-main')?.innerHTML || '',
      scrollY: window.scrollY
    }));
  } catch (_) {}
}

function renderShell() {
  const { state } = store;
  const [kicker, title, renderFn] = ROUTES[state.route] || ROUTES.dashboard;

  document.getElementById('route-kicker').textContent = kicker;
  document.getElementById('route-title').textContent = title;

  document.querySelectorAll('.sidebar nav a').forEach(a => {
    if (a.dataset.route === state.route) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  const scopes = extractProjectScopes(state.data);
  if (!state.initialLoading && state.scope !== 'ALL' && !scopes.some(s => s.toLowerCase() === state.scope.toLowerCase())) {
    state.scope = 'ALL';
  }
  const pillsEl = document.getElementById('scope-pills');
  const nextScopeHtml = [
    `<button type="button" data-scope="ALL" aria-pressed="${state.scope === 'ALL'}">全部项目</button>`,
    ...scopes.map(s =>
      `<button type="button" data-scope="${escapeHtml(s)}" aria-pressed="${state.scope === s}">${escapeHtml(s)}</button>`
    )
  ].join('');
  morphInnerHTML(pillsEl, nextScopeHtml);

  const metrics = computeDashboardMetrics(state.data, state.scope);
  const openTotal = metrics.openOutboundCount + metrics.openInboundCount;
  const navCount = document.getElementById('nav-open-orders');
  navCount.textContent = String(openTotal);
  navCount.hidden = openTotal === 0;

  renderSyncStatusBar();
  store.persistUiState();

  const prevWinY = window.scrollY;
  const prevTableScrolls = Array.from(document.querySelectorAll('.table-scroll')).map(el => el.scrollLeft);
  const activeId = document.activeElement?.id;
  const selStart = document.activeElement?.selectionStart;
  const selEnd = document.activeElement?.selectionEnd;

  const appMain = document.getElementById('app-main');
  const nextMainHtml = state.initialLoading
    ? appMain.innerHTML
    : renderFn(state.data, state);

  // S0: 使用原地 DOM 比对（morphInnerHTML）替代整页 innerHTML 重置，更新数字不销毁节点与布局
  if (!state.initialLoading) {
    morphInnerHTML(appMain, nextMainHtml);
  }

  document.querySelectorAll('.table-scroll').forEach((el, idx) => {
    if (prevTableScrolls[idx]) el.scrollLeft = prevTableScrolls[idx];
  });
  if (window.scrollY !== prevWinY) window.scrollTo(0, prevWinY);

  if (activeId) {
    const nextEl = document.getElementById(activeId);
    if (nextEl && typeof nextEl.focus === 'function' && document.activeElement !== nextEl) {
      nextEl.focus({ preventScroll: true });
      if (typeof selStart === 'number' && nextEl.setSelectionRange) {
        nextEl.setSelectionRange(selStart, typeof selEnd === 'number' ? selEnd : selStart);
      }
    }
  }

  // 若右侧检视抽屉处于打开状态，同步原地更新抽屉数据
  const inspDlg = document.getElementById('inspector-drawer');
  if (inspDlg?.open && state.inspected && !state.initialLoading) {
    const res = renderInspectorContent(state.data, state.inspected.kind, state.inspected.id);
    document.getElementById('inspector-kicker').textContent = res.kicker;
    document.getElementById('inspector-title').textContent = res.title;
    morphInnerHTML(document.getElementById('inspector-body'), res.html);
  }

  savePaintSnapshot();
}

function renderSyncPopover() {
  const { state } = store;
  const pop = document.getElementById('sync-popover');
  if (!pop) return;
  pop.innerHTML = `
    <div style="display:grid;gap:0.55rem;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span class="micro-label muted">CONNECTION STATUS</span>
        <span class="tag" data-tone="${state.mode === 'live' ? 'sage' : 'amber'}">${state.mode === 'live' ? 'Google Sheets 实时模式' : '本地抽象演示模式'}</span>
      </div>
      <div class="muted" style="font-size:12px;">
        ${state.mode === 'live'
          ? `最近同步时间: <strong class="mono">${escapeHtml(state.lastSyncAt || '刚刚')}</strong>`
          : '当前数据仅保存在内存演示沙箱中，点击「连接配置」可绑定你的 Google Sheets。'}
      </div>
      ${state.lastError ? `<p class="callout warn">上次连接提示: ${escapeHtml(state.lastError)}</p>` : ''}
      ${state.queue.length ? `
        <div style="border-top:1px solid var(--border-hairline);padding-top:0.5rem;display:grid;gap:0.4rem;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-size:12px;">待同步写入队列 (${state.queue.length})</strong>
            <button type="button" class="primary sm" id="btn-flush-queue">立即重试同步</button>
          </div>
          ${state.queue.map(q => `
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;background:var(--bg-elevated);padding:0.35rem 0.5rem;border-radius:3px;">
              <span><strong>${escapeHtml(q.label)}</strong> <span class="muted">(${escapeHtml(q.createdAt)})</span></span>
              <button type="button" class="ghost-btn sm" data-drop-queue="${escapeHtml(q.id)}">移除</button>
            </div>
          `).join('')}
        </div>
      ` : ''}
    </div>
  `;
}

/* ==================== Inspector Drawer (Read / Provenance) ==================== */

function syncSelectedRowHighlight() {
  const cur = store.state.inspected;
  document.querySelectorAll('#app-main [data-selected]').forEach(el => {
    const k = el.dataset.inspectKind;
    const id = el.dataset.inspectId;
    const match = Boolean(cur && k && id && cur.kind === k && cur.id === id);
    el.dataset.selected = String(match);
  });
}

function openDrawerWithSingleSlide(dlg, skipSlide = false) {
  if (dlg.open) {
    dlg.dataset.animateIn = 'false';
    return;
  }
  dlg.dataset.animateIn = skipSlide ? 'false' : 'true';
  dlg.showModal();
  dlg.addEventListener('animationend', () => {
    dlg.dataset.animateIn = 'false';
  }, { once: true });
}

function openInspector(kind, id) {
  store.state.inspected = { kind, id };
  syncSelectedRowHighlight();

  const res = renderInspectorContent(store.state.data, kind, id);
  document.getElementById('inspector-kicker').textContent = res.kicker;
  document.getElementById('inspector-title').textContent = res.title;
  const body = document.getElementById('inspector-body');
  body.innerHTML = res.html;
  body.scrollTop = 0;

  const actionDlg = document.getElementById('action-drawer');
  const hadActionOpen = Boolean(actionDlg?.open);
  if (hadActionOpen) actionDlg.close();

  const dlg = document.getElementById('inspector-drawer');
  openDrawerWithSingleSlide(dlg, hadActionOpen);
}

/* ==================== Action Drawer (Write) ==================== */

function openActionDrawer(tab = 'inbound', prefill = {}) {
  const inspDlg = document.getElementById('inspector-drawer');
  const hadInspOpen = Boolean(inspDlg?.open);
  if (hadInspOpen) inspDlg.close();

  const dlg = document.getElementById('action-drawer');
  document.querySelectorAll('#drawer-tabs button').forEach(btn => {
    btn.setAttribute('aria-selected', String(btn.dataset.actionTab === tab));
  });
  const body = document.getElementById('drawer-body');
  body.innerHTML = renderActionDrawer(tab, store.state.data, prefill);
  body.scrollTop = 0;
  bindActionDrawerForm(tab, body, dlg);
  openDrawerWithSingleSlide(dlg, hadInspOpen);
}

function bindActionDrawerForm(tab, container, dlg) {
  const form = container.querySelector('#action-drawer-form');
  if (!form) return;

  if (tab === 'inbound') {
    const sel = form.querySelector('#in-order-line');
    sel?.addEventListener('change', () => {
      const opt = sel.selectedOptions[0];
      if (!opt || !opt.value) return;
      form.querySelector('#in-order-id').value = opt.dataset.order || '';
      form.querySelector('#in-item-id').value = opt.dataset.item || '';
      form.querySelector('#in-spec-tag').value = opt.dataset.spec || '';
      form.querySelector('#in-qty').value = opt.dataset.rem || 1;
      if (opt.dataset.partner) form.querySelector('#in-partner-id').value = opt.dataset.partner;
    });
  }

  if (tab === 'outbound') {
    const sel = form.querySelector('#out-order-line');
    sel?.addEventListener('change', () => {
      const opt = sel.selectedOptions[0];
      if (!opt || !opt.value) return;
      form.querySelector('#out-order-id').value = opt.dataset.order || '';
      form.querySelector('#out-item-id').value = opt.dataset.item || '';
      form.querySelector('#out-spec-tag').value = opt.dataset.spec || '';
      form.querySelector('#out-qty').value = opt.dataset.rem || 1;
      if (opt.dataset.partner) form.querySelector('#out-partner-id').value = opt.dataset.partner;
      form.querySelector('#out-addr').value = opt.dataset.addr || '';
    });
  }

  if (tab === 'assembly') {
    const parentSel = form.querySelector('#assy-parent-id');
    const qtyInput = form.querySelector('#assy-qty');
    const wrap = form.querySelector('#assy-rows-wrap');
    const syncBomRows = () => {
      const pid = parentSel.value;
      const mult = Math.max(1, parseNum(qtyInput.value || 1));
      const recipes = (store.state.data.BOM_Recipe || []).filter(b => b.Parent_Item_ID === pid);
      if (recipes.length) {
        wrap.innerHTML = recipes.map(r => renderAssyComponentRow(store.state.data, {
          Item_ID: r.Child_Item_ID,
          Lot_Spec_Tag: '',
          Qty: parseNum(r.Qty_Per_Unit || 1) * mult
        })).join('');
      } else {
        wrap.innerHTML = renderAssyComponentRow(store.state.data, { Qty: mult });
      }
    };
    syncBomRows();
    parentSel.addEventListener('change', syncBomRows);
    qtyInput.addEventListener('input', syncBomRows);
    form.querySelector('#btn-add-assy-row').addEventListener('click', () => {
      wrap.insertAdjacentHTML('beforeend', renderAssyComponentRow(store.state.data, { Qty: 1 }));
    });
    wrap.addEventListener('click', e => {
      if (e.target.closest('.btn-del-assy-row') && wrap.querySelectorAll('.bom-edit-row').length > 1) {
        e.target.closest('.bom-edit-row').remove();
      }
    });
  }

  if (tab === 'transfer') {
    const typeSel = form.querySelector('#tr-type');
    typeSel?.addEventListener('change', () => {
      const isMove = typeSel.value === '202_INTERNAL_MOVE';
      form.querySelector('#tr-move-fields').hidden = !isMove;
      form.querySelector('#tr-adj-field').hidden = isMove;
    });
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const action = form.dataset.action;
    const payload = Object.fromEntries(new FormData(form).entries());
    payload.Auto_Zero_In = Boolean(form.querySelector('[name="Auto_Zero_In"]')?.checked);

    if (action === 'recordAssembly') {
      payload.Components = Array.from(form.querySelectorAll('#assy-rows-wrap .bom-edit-row')).map(row => ({
        Item_ID: row.querySelector('.comp-item').value,
        Lot_Spec_Tag: row.querySelector('.comp-tag').value.trim() || '标准版',
        Qty: Math.max(1, parseNum(row.querySelector('.comp-qty').value))
      }));
    }

    try {
      const res = await store.mutate(action, payload, dlgTitleFor(action));
      dlg.close();
      if (res.queued) toast('网络异常，已加入待同步队列并在本地生效', 'error');
      else toast(res.live ? '已写入 Google Sheets 并刷新' : '演示模式：台账流水已更新', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

function dlgTitleFor(action) {
  return {
    recordInbound: '收料入库',
    recordOutbound: '发货出库',
    recordAssembly: '组装完工',
    recordTransferOrAdjust: '调拨/盘点'
  }[action] || action;
}

/* ==================== Center Modals ==================== */

function openCenterModal(kicker, title, html, setupFn) {
  document.getElementById('modal-kicker').textContent = kicker;
  document.getElementById('modal-title').textContent = title;
  const body = document.getElementById('modal-body');
  body.innerHTML = html;
  const dlg = document.getElementById('modal-dialog');
  if (typeof setupFn === 'function') setupFn(body, dlg);
  if (!dlg.open) dlg.showModal();
}

function openNewOrderModal(initialCat = 'RD_SAMPLE') {
  openCenterModal(
    'ORDER & DEMAND DISPATCH',
    '新建需求 / 订单（按类型动态防呆）',
    renderOrderModalHtml(store.state.data, initialCat),
    (body, dlg) => {
      bindDynamicOrderModal(body, store.state.data, async ({ order, lines, label }) => {
        try {
          const res = await store.mutate('saveOrder', { order, lines }, label);
          dlg.close();
          toast(res.live ? '单据已同步至 Google Sheets' : `已创建单据（${order.Order_Category}）`, 'success');
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    }
  );
}

function openNewItemModal() {
  openCenterModal(
    'MASTER DATA · ITEM',
    '新增物料主数据（含启用态重名校验）',
    renderNewItemFormHtml(store.state.data),
    (body, dlg) => {
      bindItemDupGuard(body, store.state.data);
      body.querySelector('form').addEventListener('submit', async e => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.target).entries());
        try {
          await store.mutate('saveItem', {
            ...d,
            Is_Key_Focus: Boolean(d.Is_Key_Focus),
            Safety_Stock: parseNum(d.Safety_Stock),
            Status: 'Active'
          }, '新增料号');
          dlg.close();
          toast('物料主数据已保存', 'success');
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    }
  );
}

function openNewBomModal() {
  const opts = (store.state.data.Item_Master || []).map(i =>
    `<option value="${escapeHtml(i.Item_ID)}">${escapeHtml(i.Item_Name)} (${escapeHtml(i.Part_Number || i.Item_ID)})</option>`
  ).join('');
  openCenterModal('MASTER DATA · BOM', '新增 BOM 组装配方行', `
    <form class="form-stack">
      <label class="field"><span>父项成品 / 模组 *</span><select name="Parent_Item_ID" required>${opts}</select></label>
      <label class="field"><span>消耗子料 *</span><select name="Child_Item_ID" required>${opts}</select></label>
      <div class="form-grid">
        <label class="field"><span>单套定额数量 *</span><input type="number" name="Qty_Per_Unit" min="1" value="1" required></label>
        <label class="field"><span>是否可选配</span><select name="Is_Optional"><option value="false">FALSE 必选件</option><option value="true">TRUE 可选配</option></select></label>
      </div>
      <label class="field"><span>推荐配置 / 备注</span><input name="Notes" placeholder="如 默认选用标准批次"></label>
      <div class="dialog-actions"><button type="submit" class="primary">保存 BOM 关系</button></div>
    </form>
  `, (body, dlg) => {
    body.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target).entries());
      await store.mutate('saveBomRecipe', {
        Parent_Item_ID: d.Parent_Item_ID,
        Child_Item_ID: d.Child_Item_ID,
        Qty_Per_Unit: Math.max(1, parseNum(d.Qty_Per_Unit)),
        Is_Optional: d.Is_Optional === 'true',
        Notes: d.Notes
      }, '新增BOM配方');
      dlg.close();
      toast('BOM 配方已更新', 'success');
    });
  });
}

function openNewPartnerModal() {
  openCenterModal('CRM · PARTNER', '新建客户 / 供应商档案', `
    <form class="form-stack">
      <label class="field"><span>公司 / 机构名称 *</span><input name="Partner_Name" required></label>
      <div class="form-grid">
        <label class="field"><span>商业角色定位 *</span>
          <select name="Partner_Type">
            <option value="Customer">Customer 客户</option>
            <option value="Supplier">Supplier 供应商（仍可双向寄送研发料）</option>
            <option value="Both">Both 双向商业伙伴</option>
            <option value="Internal_Loc">Internal_Loc 内部库位</option>
          </select>
        </label>
        <label class="field"><span>业务分类</span><input name="Category" placeholder="如 整机客户 / 模组代工厂 / 研发方案商"></label>
      </div>
      <label class="field"><span>我司对接负责人 (DRI)</span><input name="Our_Account_DRI" placeholder="姓名"></label>
      <label class="field"><span>合作背景与往来备注</span><textarea name="Notes"></textarea></label>
      <div class="dialog-actions"><button type="submit" class="primary">保存伙伴档案</button></div>
    </form>
  `, (body, dlg) => {
    body.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault();
      await store.mutate('savePartner', Object.fromEntries(new FormData(e.target).entries()), '新建伙伴');
      dlg.close();
      toast('伙伴档案已保存', 'success');
    });
  });
}

function openNewContactModal(defaultPartnerId = '') {
  const partnerOpts = (store.state.data.Partner_Master || []).map(p =>
    `<option value="${escapeHtml(p.Partner_ID)}" ${p.Partner_ID === defaultPartnerId ? 'selected' : ''}>${escapeHtml(p.Partner_Name)}</option>`
  ).join('');
  openCenterModal('CRM · CONTACT', '添加联系人与常用收件地址', `
    <form class="form-stack">
      <label class="field"><span>所属伙伴公司 *</span><select name="Partner_ID" required>${partnerOpts}</select></label>
      <div class="form-grid">
        <label class="field"><span>联系人姓名 *</span><input name="Contact_Name" required></label>
        <label class="field"><span>部门与岗位</span><input name="Role_Title" placeholder="如 硬件研发组"></label>
      </div>
      <label class="field"><span>联系电话</span><input name="Phone" placeholder="手机或座机"></label>
      <label class="field"><span>详细收件地址 *</span><textarea name="Shipping_Address" required></textarea></label>
      <div class="dialog-actions"><button type="submit" class="primary">保存地址簿</button></div>
    </form>
  `, (body, dlg) => {
    body.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault();
      await store.mutate('saveContact', Object.fromEntries(new FormData(e.target).entries()), '新增联系人');
      dlg.close();
      toast('联系人地址已保存', 'success');
    });
  });
}

/* ==================== Ctrl+K Command Palette ==================== */

function openCommandPalette() {
  const dlg = document.getElementById('command-dialog');
  const input = document.getElementById('cmd-input');
  const results = document.getElementById('cmd-results');
  const entries = buildCommandEntries(store.state.data);
  input.value = '';
  results.innerHTML = renderCommandResults(entries, '');
  input.oninput = () => {
    results.innerHTML = renderCommandResults(entries, input.value);
  };
  if (!dlg.open) dlg.showModal();
  input.focus();
}

/* ==================== Global Event Delegation & Init ==================== */

function init() {
  // Hash routing
  const syncRoute = () => {
    const h = location.hash.replace('#', '') || 'dashboard';
    if (ROUTES[h]) {
      store.state.route = h;
      document.getElementById('sidebar').dataset.open = 'false';
      renderShell();
    }
  };
  window.addEventListener('hashchange', syncRoute);

  // Mobile nav
  document.getElementById('toggle-nav').addEventListener('click', () => {
    const sb = document.getElementById('sidebar');
    sb.dataset.open = sb.dataset.open === 'true' ? 'false' : 'true';
  });

  // Static buttons
  document.getElementById('btn-quick-in').addEventListener('click', () => openActionDrawer('inbound'));
  document.getElementById('btn-quick-out').addEventListener('click', () => openActionDrawer('outbound'));
  document.getElementById('btn-quick-assy').addEventListener('click', () => openActionDrawer('assembly'));
  document.getElementById('btn-command').addEventListener('click', openCommandPalette);
  document.getElementById('btn-new-order').addEventListener('click', () => openNewOrderModal('RD_SAMPLE'));
  document.getElementById('btn-refresh').addEventListener('click', async () => {
    const r = await store.refresh();
    if (r.mode === 'live') {
      toast(r.unchanged ? '数据已是最新（无变动）' : '已从 Google Sheets 同步最新变动', r.ok ? 'success' : 'error');
    } else {
      toast(r.error ? '连接失败: ' + r.error : '已刷新本地演示视图', r.ok ? 'success' : 'error');
    }
  });

  // Action drawer tabs
  document.getElementById('drawer-tabs').addEventListener('click', e => {
    const btn = e.target.closest('[data-action-tab]');
    if (btn) openActionDrawer(btn.dataset.actionTab);
  });

  // 关闭检视抽屉时原地清除选中高亮，不触发整表重建跳动
  document.getElementById('inspector-drawer').addEventListener('close', () => {
    store.state.inspected = null;
    syncSelectedRowHighlight();
  });

  // Ctrl+K / Meta+K shortcut
  window.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openCommandPalette();
    }
  });

  // Settings dialog
  const settingsDlg = document.getElementById('settings-dialog');
  document.getElementById('btn-settings').addEventListener('click', () => {
    document.getElementById('cfg-sheet-id').value = store.state.config?.spreadsheetId || '';
    document.getElementById('cfg-gas-url').value = store.state.config?.gasUrl || '';
    document.getElementById('cfg-token').value = store.state.config?.token || '';
    settingsDlg.showModal();
  });

  document.getElementById('settings-form').addEventListener('submit', async e => {
    e.preventDefault();
    const cfg = Object.fromEntries(new FormData(e.target).entries());
    if (!cfg.gasUrl || !cfg.token) {
      toast('请填写 GAS Web App 地址与 API Token', 'error');
      return;
    }
    store.updateConfig(cfg);
    settingsDlg.close();
    const r = await store.refresh();
    toast(r.ok && r.mode === 'live' ? '已成功连接 Google Sheets' : ('连接失败: ' + (r.error || '')), r.ok ? 'success' : 'error');
  });

  document.getElementById('btn-use-demo').addEventListener('click', () => {
    store.updateConfig(null);
    settingsDlg.close();
    toast('已切换至本地抽象演示模式', 'info');
  });

  document.getElementById('btn-init-schema').addEventListener('click', async () => {
    const cfg = {
      spreadsheetId: document.getElementById('cfg-sheet-id').value.trim(),
      gasUrl: document.getElementById('cfg-gas-url').value.trim(),
      token: document.getElementById('cfg-token').value.trim()
    };
    if (!cfg.gasUrl || !cfg.token) {
      toast('请先填写 GAS 地址与 Token', 'error');
      return;
    }
    try {
      const res = await callGas(cfg, 'initSchema');
      toast('建表完成: ' + (res.createdSheets?.join(', ') || '全部表已就绪'), 'success');
    } catch (err) {
      toast('初始化失败: ' + err.message, 'error');
    }
  });

  // Delegated click handling across main canvas, drawers, popovers, command palette
  document.addEventListener('click', async e => {
    const closeBtn = e.target.closest('[data-close]');
    if (closeBtn) {
      document.getElementById(closeBtn.dataset.close)?.close();
      return;
    }

    const scopeBtn = e.target.closest('[data-scope]');
    if (scopeBtn) {
      store.state.scope = scopeBtn.dataset.scope;
      renderShell();
      return;
    }

    // D1: 顶部 5 张 KPI 指标卡点击下钻与联动过滤
    const kpiBtn = e.target.closest('[data-kpi-action]');
    if (kpiBtn) {
      const act = kpiBtn.dataset.kpiAction;
      if (act === 'focus') {
        store.state.filters.stockScope = 'focus';
        store.state.filters.location = 'ALL';
        store.state.filters.stockQuery = '';
        renderShell();
      } else if (act === 'alert') {
        store.state.filters.stockScope = store.state.filters.stockScope === 'alert' ? 'focus' : 'alert';
        renderShell();
      } else if (act === 'outbound') {
        store.state.filters.orderCategory = 'OUTBOUND_OPEN';
        store.state.route = 'orders';
        location.hash = '#orders';
        renderShell();
      } else if (act === 'inbound') {
        store.state.filters.orderCategory = 'INBOUND_OPEN';
        store.state.route = 'orders';
        location.hash = '#orders';
        renderShell();
      } else if (act === 'receivable') {
        store.state.filters.orderCategory = 'RECEIVABLE_OPEN';
        store.state.route = 'orders';
        location.hash = '#orders';
        renderShell();
      }
      return;
    }

    // D3: 库存矩阵范围胶囊（重点关注 / 仅看预警 / 全部有货 / 全量目录）
    const stockScopeBtn = e.target.closest('[data-stock-scope]');
    if (stockScopeBtn) {
      store.state.filters.stockScope = stockScopeBtn.dataset.stockScope;
      renderShell();
      return;
    }

    // D4: 脉搏图时间窗切换与一键折叠
    const pulseWinBtn = e.target.closest('[data-pulse-win]');
    if (pulseWinBtn) {
      store.state.filters.pulseWindow = pulseWinBtn.dataset.pulseWin;
      renderShell();
      return;
    }
    if (e.target.closest('#btn-toggle-pulse')) {
      store.state.filters.pulseCollapsed = !store.state.filters.pulseCollapsed;
      renderShell();
      return;
    }

    const pulseBtn = e.target.closest('[data-pulse-group]');
    if (pulseBtn) {
      store.state.filters.pulseGroup = pulseBtn.dataset.pulseGroup;
      renderShell();
      return;
    }

    const locPill = e.target.closest('[data-loc-pill]');
    if (locPill) {
      store.state.filters.location = locPill.dataset.locPill;
      renderShell();
      return;
    }

    const stockViewBtn = e.target.closest('[data-stock-view]');
    if (stockViewBtn) {
      store.state.filters.stockView = stockViewBtn.dataset.stockView;
      renderShell();
      return;
    }

    const orderCatBtn = e.target.closest('[data-order-cat]');
    if (orderCatBtn) {
      store.state.filters.orderCategory = orderCatBtn.dataset.orderCat;
      renderShell();
      return;
    }

    const ptnTypeBtn = e.target.closest('[data-partner-type]');
    if (ptnTypeBtn) {
      store.state.filters.partnerType = ptnTypeBtn.dataset.partnerType;
      renderShell();
      return;
    }

    const ldgGrpBtn = e.target.closest('[data-ledger-group]');
    if (ldgGrpBtn) {
      store.state.filters.ledgerGroup = ldgGrpBtn.dataset.ledgerGroup;
      renderShell();
      return;
    }

    // Quick row / card operational buttons (stop bubbling into inspector)
    const quickIn = e.target.closest('[data-quick-in-item]');
    if (quickIn) {
      e.stopPropagation();
      openActionDrawer('inbound', { Item_ID: quickIn.dataset.quickInItem });
      return;
    }

    const quickOut = e.target.closest('[data-quick-out-item]');
    if (quickOut) {
      e.stopPropagation();
      openActionDrawer('outbound', {
        Item_ID: quickOut.dataset.quickOutItem,
        Lot_Spec_Tag: quickOut.dataset.quickOutTag || ''
      });
      return;
    }

    const quickAssy = e.target.closest('[data-quick-assy-item]');
    if (quickAssy) {
      e.stopPropagation();
      openActionDrawer('assembly', { Parent_Item_ID: quickAssy.dataset.quickAssyItem });
      return;
    }

    const execOut = e.target.closest('[data-exec-out]');
    if (execOut) {
      e.stopPropagation();
      const line = (store.state.data.Order_Line || []).find(l => l.Order_Line_ID === execOut.dataset.execOut);
      const ord = line ? (store.state.data.Order_Master || []).find(o => o.Order_ID === line.Order_ID) : null;
      const cnt = ord ? (store.state.data.Contact_Master || []).find(c => c.Contact_ID === ord.Contact_ID) : null;
      openActionDrawer('outbound', {
        Ref_Order_Line_ID: line?.Order_Line_ID || '',
        Ref_Order_ID: line?.Order_ID || '',
        Item_ID: line?.Item_ID || '',
        Lot_Spec_Tag: line?.Spec_Variant || '',
        Qty: line ? Math.max(1, parseNum(line.Requested_Qty) - parseNum(line.Fulfilled_Qty)) : 1,
        Partner_ID: ord?.Partner_ID || '',
        Shipping_Address_Snapshot: cnt?.Shipping_Address || ''
      });
      return;
    }

    const execIn = e.target.closest('[data-exec-in]');
    if (execIn) {
      e.stopPropagation();
      const line = (store.state.data.Order_Line || []).find(l => l.Order_Line_ID === execIn.dataset.execIn);
      const ord = line ? (store.state.data.Order_Master || []).find(o => o.Order_ID === line.Order_ID) : null;
      openActionDrawer('inbound', {
        Ref_Order_Line_ID: line?.Order_Line_ID || '',
        Ref_Order_ID: line?.Order_ID || '',
        Item_ID: line?.Item_ID || '',
        Lot_Spec_Tag: line?.Spec_Variant || '',
        Qty: line ? Math.max(1, parseNum(line.Requested_Qty) - parseNum(line.Fulfilled_Qty)) : 1,
        Partner_ID: ord?.Partner_ID || ''
      });
      return;
    }

    const execMove = e.target.closest('[data-exec-move]');
    if (execMove) {
      e.stopPropagation();
      const line = (store.state.data.Order_Line || []).find(l => l.Order_Line_ID === execMove.dataset.execMove);
      openActionDrawer('transfer', {
        Item_ID: line?.Item_ID || '',
        Lot_Spec_Tag: line?.Spec_Variant || '',
        Qty: line ? Math.max(1, parseNum(line.Requested_Qty) - parseNum(line.Fulfilled_Qty)) : 1
      });
      return;
    }

    // Copy address
    const copyBtn = e.target.closest('[data-copy-text]');
    if (copyBtn) {
      e.stopPropagation();
      try {
        await navigator.clipboard.writeText(copyBtn.dataset.copyText);
        toast('已复制收件人信息到剪贴板', 'success');
      } catch (_) {
        toast(copyBtn.dataset.copyText, 'info');
      }
      return;
    }

    // Master / Partner modals
    if (e.target.closest('#btn-add-item')) { openNewItemModal(); return; }
    if (e.target.closest('#btn-add-bom')) { openNewBomModal(); return; }
    if (e.target.closest('#btn-add-partner')) { openNewPartnerModal(); return; }
    if (e.target.closest('#btn-add-contact')) { openNewContactModal(); return; }
    const addCntFor = e.target.closest('[data-add-contact-for]');
    if (addCntFor) { openNewContactModal(addCntFor.dataset.addContactFor); return; }

    // Offline queue controls
    if (e.target.closest('#btn-flush-queue')) {
      const res = await store.flushQueue();
      toast(`已同步 ${res.flushed} 条，剩余 ${res.remaining} 条`, res.remaining ? 'error' : 'success');
      return;
    }
    const dropQ = e.target.closest('[data-drop-queue]');
    if (dropQ) {
      store.clearQueueItem(dropQ.dataset.dropQueue);
      return;
    }

    // Command palette selection
    const cmdBtn = e.target.closest('[data-cmd-kind]');
    if (cmdBtn) {
      document.getElementById('command-dialog')?.close();
      const k = cmdBtn.dataset.cmdKind;
      const id = cmdBtn.dataset.cmdId;
      if (k === 'route') {
        location.hash = '#' + id;
      } else if (k === 'inspect') {
        openInspector(cmdBtn.dataset.cmdInspect, id);
      } else if (id === 'new-order') {
        openNewOrderModal('RD_SAMPLE');
      } else if (id === 'act-inbound') {
        openActionDrawer('inbound');
      } else if (id === 'act-outbound') {
        openActionDrawer('outbound');
      } else if (id === 'act-assembly') {
        openActionDrawer('assembly');
      }
      return;
    }

    // Inspector trigger (cards, rows, SVG pulse nodes, trace buttons)
    const insp = e.target.closest('[data-inspect-kind]');
    if (insp) {
      openInspector(insp.dataset.inspectKind, insp.dataset.inspectId);
    }
  });

  // Delegated search input handling
  document.addEventListener('input', e => {
    const id = e.target.id;
    if (id === 'dash-stock-q') { store.state.filters.stockQuery = e.target.value; renderShell(); }
    else if (id === 'orders-q') { store.state.filters.orderQuery = e.target.value; renderShell(); }
    else if (id === 'partners-q') { store.state.filters.partnerQuery = e.target.value; renderShell(); }
    else if (id === 'ledger-q') { store.state.filters.ledgerQuery = e.target.value; renderShell(); }
    else if (id === 'master-q') { store.state.filters.masterQuery = e.target.value; renderShell(); }
  });

  // Keyboard support on SVG pulse nodes
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      const insp = e.target.closest('.pulse-node[data-inspect-kind]');
      if (insp) {
        e.preventDefault();
        openInspector(insp.dataset.inspectKind, insp.dataset.inspectId);
      }
    }
  });

  window.addEventListener('beforeunload', savePaintSnapshot);

  const initHash = location.hash.replace('#', '');
  if (ROUTES[initHash]) {
    store.state.route = initHash;
  } else if (ROUTES[store.state.route] && store.state.route !== 'dashboard') {
    location.hash = '#' + store.state.route;
  }
  renderShell();
  store.refresh();
}

init();
