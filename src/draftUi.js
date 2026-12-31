import { listDrafts, saveDraft, removeDraft, newDraftId } from './formDrafts.js';

const DYNAMIC_ROW = '.parcel-item-row,.bom-edit-row,.order-line-row,.tr-extra-row';
const SKIP_TYPE = new Set(['button', 'submit', 'reset', 'file', 'password', 'image']);

function controlKey(control) {
  if (control.dataset.draftKey) return 'd:' + control.dataset.draftKey;
  if (control.matches?.('[data-contacts]')) return 'd:out-contact-id';
  if (control.id) return 'i:' + control.id;
  return '';
}

function topControls(form) {
  const list = Array.from(form.elements || []).filter(el =>
    /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) &&
    !SKIP_TYPE.has(String(el.type || '').toLowerCase()) &&
    (!el.closest(DYNAMIC_ROW) || Boolean(el.closest('.tr-primary-row'))) && !el.closest('[data-draft-ui],.draft-picker') &&
    el.name !== 'Extra_Order_ID'
  );
  const totals = new Map();
  for (const el of list) if (!controlKey(el) && el.name) totals.set(el.name, (totals.get(el.name) || 0) + 1);
  const seen = new Map();
  return list.map(el => {
    let key = controlKey(el);
    if (!key && el.name) {
      const n = (seen.get(el.name) || 0) + 1;
      seen.set(el.name, n);
      key = 'n:' + el.name + (totals.get(el.name) > 1 ? '#' + n : '');
    }
    return { el, key };
  }).filter(item => item.key);
}

function readParcelRows(form) {
  return Array.from(form.querySelectorAll('#parcel-lines-wrap .parcel-item-row')).map(row => ({
    Item_ID: row.querySelector('.pi-item')?.value || '',
    Lot_Spec_Tag: row.querySelector('.pi-tag')?.value ?? '',
    Qty: row.querySelector('.pi-qty')?.value ?? '',
    Ref_Order_ID: row.dataset.refOrder || '',
    Ref_Order_Line_ID: row.dataset.refLine || ''
  }));
}

function readTransferExtras(form) {
  return Array.from(form.querySelectorAll('.tr-extra-row:not(.tr-primary-row)')).map(row => {
    const sel = row.querySelector('.tr-item');
    const opt = sel?.selectedOptions?.[0];
    const lot = row.querySelector('.tr-lot')?.selectedOptions?.[0];
    return {
      Item_ID: opt?.dataset.itemId || (sel?.value && !opt?.dataset.itemId ? sel.value : ''),
      Ref_Order_Line_ID: opt?.dataset.itemId ? sel.value : '',
      Lot_Spec_Tag: lot?.dataset.tag || '',
      Qty: row.querySelector('input[type="number"]')?.value ?? ''
    };
  });
}

export function captureDraftSnapshot(form, kind) {
  const snapshot = {
    scalars: topControls(form).map(({ el, key }) => ({
      key, type: String(el.type || el.tagName).toLowerCase(), value: el.value ?? '', checked: Boolean(el.checked)
    }))
  };
  if (kind === 'order') {
    snapshot.orderLines = Array.from(form.querySelectorAll('#ord-lines-wrap .order-line-row')).map(row => ({
      Item_ID: row.querySelector('.ol-item')?.value || '',
      Spec_Variant: row.querySelector('.ol-spec')?.value ?? '',
      Requested_Qty: row.querySelector('.ol-qty')?.value ?? '',
      Planned_Date: row.querySelector('.ol-date')?.value || ''
    }));
    return snapshot;
  }
  const action = form.dataset.action || '';
  if (action === 'recordInbound' || action === 'recordOutbound') {
    snapshot.rows = readParcelRows(form);
    if (action === 'recordOutbound') snapshot.extraOrders = Array.from(form.querySelectorAll('[name="Extra_Order_ID"]:checked'), input => input.value);
  } else if (action === 'recordAssembly') {
    snapshot.rows = Array.from(form.querySelectorAll('#assy-rows-wrap .bom-edit-row')).map(row => ({
      Item_ID: row.querySelector('.comp-item')?.value || '',
      Lot_Spec_Tag: row.querySelector('.comp-tag')?.value ?? '',
      Qty: row.querySelector('.comp-qty')?.value ?? ''
    }));
  } else if (action === 'recordTransferOrAdjust') {
    snapshot.rows = readTransferExtras(form);
    snapshot.primaryHidden = Boolean(form.querySelector('.tr-primary-row')?.hidden);
  }
  return snapshot;
}

function setControl(control, record) {
  if (!control) return;
  if (record.type === 'checkbox' || record.type === 'radio') control.checked = Boolean(record.checked);
  else control.value = record.value ?? '';
  if (control.matches?.('select,input')) control.classList?.toggle('is-placeholder', control.matches('select') && !control.value);
}

function fire(control, type = 'change') {
  control?.dispatchEvent(new Event(type, { bubbles: true }));
}

function ensureRows(form, containerSelector, rowSelector, addSelector, count) {
  const box = form.querySelector(containerSelector);
  if (!box) return [];
  const add = form.querySelector(addSelector);
  let guard = 80;
  while (box.querySelectorAll(rowSelector).length > count && guard-- > 0) box.querySelector(rowSelector + ':last-of-type')?.remove();
  guard = 80;
  while (box.querySelectorAll(rowSelector).length < count && guard-- > 0) {
    if (!add || add.disabled) break;
    add.click();
  }
  return Array.from(box.querySelectorAll(rowSelector));
}

function restoreParcel(form, records) {
  const rows = ensureRows(form, '#parcel-lines-wrap', '.parcel-item-row', '#btn-add-parcel-row', Math.max(1, records.length));
  rows.forEach((row, i) => {
    const rec = records[i] || { Item_ID: '', Lot_Spec_Tag: '', Qty: '', Ref_Order_ID: '', Ref_Order_Line_ID: '' };
    const item = row.querySelector('.pi-item'), tag = row.querySelector('.pi-tag'), qty = row.querySelector('.pi-qty');
    if (item) { item.value = rec.Item_ID || ''; item.classList.toggle('is-placeholder', !item.value); fire(item); }
    if (tag) tag.value = rec.Lot_Spec_Tag ?? '';
    if (qty) qty.value = rec.Qty ?? '';
    row.dataset.refOrder = rec.Ref_Order_ID || '';
    row.dataset.refLine = rec.Ref_Order_Line_ID || '';
  });
}

function restoreAssembly(form, records) {
  const rows = ensureRows(form, '#assy-rows-wrap', '.bom-edit-row', '#btn-add-assy-row', records.length);
  rows.forEach((row, i) => {
    const rec = records[i]; if (!rec) return;
    const item = row.querySelector('.comp-item'), tag = row.querySelector('.comp-tag'), qty = row.querySelector('.comp-qty');
    if (item) { item.value = rec.Item_ID || ''; item.classList.toggle('is-placeholder', !item.value); fire(item); }
    if (tag) tag.value = rec.Lot_Spec_Tag ?? '';
    if (qty) qty.value = rec.Qty ?? '';
  });
}

function restoreOrderLines(form, records) {
  const rows = ensureRows(form, '#ord-lines-wrap', '.order-line-row', '#btn-add-order-line', Math.max(1, records.length));
  rows.forEach((row, i) => {
    const rec = records[i] || { Item_ID: '', Spec_Variant: '', Requested_Qty: '', Planned_Date: form.querySelector('#ord-planned-date')?.value || '' };
    const item = row.querySelector('.ol-item');
    if (item) { item.value = rec.Item_ID || ''; item.classList.toggle('is-placeholder', !item.value); fire(item); }
    const spec = row.querySelector('.ol-spec'); if (spec) spec.value = rec.Spec_Variant ?? '';
    const qty = row.querySelector('.ol-qty'); if (qty) qty.value = rec.Requested_Qty ?? '';
    const date = row.querySelector('.ol-date'); if (date) { date.value = rec.Planned_Date || ''; if (date.value !== (form.querySelector('#ord-planned-date')?.value || '')) date.dataset.individual = '1'; }
  });
}

function restoreScalars(form, records) {
  const saved = new Map(records.map(record => [record.key, record]));
  const controls = new Map(topControls(form).map(({ el, key }) => [key, el]));
  return {
    saved, controls,
    get(key) { return controls.get(key); },
    set(key) { setControl(controls.get(key), saved.get(key)); return controls.get(key); },
    apply() { for (const [key, control] of controls) if (saved.has(key)) setControl(control, saved.get(key)); }
  };
}

export function restoreDraftSnapshot(form, kind, snapshot) {
  const s = restoreScalars(form, snapshot.scalars || []);
  let warning = '';
  if (kind === 'order') {
    const cat = s.set('i:ord-cat-select'); if (cat) fire(cat);
    s.apply();
    const partner = s.set('i:ord-partner-select'); if (partner) fire(partner);
    s.set('i:ord-contact-select');
    const po = s.set('i:ord-po-select'); if (po && po.value) fire(po);
    s.set('i:ord-partner-select'); s.set('i:ord-contact-select');
    const sender = s.set('i:ord-default-sender-select'); if (sender) fire(sender);
    restoreOrderLines(form, snapshot.orderLines || []);
  } else {
    const action = form.dataset.action || '';
    if (action === 'recordInbound' || action === 'recordOutbound') {
      const orderKey = action === 'recordInbound' ? 'i:in-order-select' : 'i:out-order-select';
      const order = s.set(orderKey); if (order && order.value) fire(order);
      s.apply();
      if (action === 'recordOutbound') {
        const chosen = new Set(snapshot.extraOrders || []);
        for (const box of form.querySelectorAll('[name="Extra_Order_ID"]')) box.checked = chosen.has(box.value);
        const partner = s.set('i:out-partner-id'); if (partner) fire(partner);
        const contact = s.set('d:out-contact-id'); if (contact) fire(contact);
      }
      const location = s.set('n:Location_Holder'); if (location) fire(location);
      restoreParcel(form, snapshot.rows || []);
    } else if (action === 'recordAssembly') {
      const parent = s.set('i:assy-parent-id'); if (parent) fire(parent);
      s.apply();
      const location = s.set('n:Location_Holder'); if (location) fire(location);
      restoreAssembly(form, snapshot.rows || []);
    } else if (action === 'recordTransferOrAdjust') {
      const type = s.set('i:tr-type'); if (type) fire(type);
      const order = s.get('i:tr-order-select'); if (order) { setControl(order, { value: order.value }); fire(order); }
      s.apply();
      if (snapshot.primaryHidden) form.querySelector('#tr-remove-primary')?.click();
      s.apply();
      const restored = form._restoreTransferExtras?.(snapshot.rows || []) ?? 0;
      if (restored !== (snapshot.rows || []).length) warning = '部分调拨明细因订单或物料状态变化未能恢复，请核对';
      const from = s.set('n:From_Location'); if (from) fire(from);
      s.apply();
      const primary = form.querySelector('.tr-primary-row'); if (primary && snapshot.primaryHidden) {
        primary.hidden = true; for (const el of primary.querySelectorAll('select,input')) el.disabled = true;
      }
    }
  }
  form.dispatchEvent(new Event('input', { bubbles: true }));
  form._syncStockPills?.();
  return warning;
}

function clock(iso) {
  try { return new Date(iso).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' }); } catch (_) { return ''; }
}

function leavePrompt(dialog) {
  return new Promise(resolve => {
    const box = document.createElement('dialog');
    box.className = 'draft-leave-dialog';
    box.setAttribute('aria-labelledby', 'draft-leave-title');
    box.innerHTML = `<form method="dialog"><h3 id="draft-leave-title">这份填写尚未提交</h3>
      <p>可保存到这台设备的当前工作簿草稿，稍后继续。电话、地址等敏感字段不会写入草稿，恢复后会从最新主档重新带入。</p>
      <div class="draft-leave-actions"><button type="button" value="continue" data-draft-choice="continue">继续编辑</button>
      <button type="button" value="discard" data-draft-choice="discard">放弃草稿</button>
      <button type="button" value="save" data-draft-choice="save" class="primary">保存草稿并离开</button></div></form>`;
    document.body.append(box);
    let settled = false;
    const finish = value => { if (settled) return; settled = true; box.close(); box.remove(); resolve(value); };
    box.addEventListener('click', e => { const btn = e.target.closest('[data-draft-choice]'); if (btn && e.target.closest('form')) finish(btn.dataset.draftChoice); });
    box.addEventListener('cancel', e => { e.preventDefault(); finish('continue'); });
    box.showModal();
  });
}

export function bindFormDraft({ dialog, form, state, kind, action, title, sourceKey = '', storage = globalThis.localStorage, toast = () => {}, forceDirty = false }) {
  dialog._draft?.dispose?.();
  const baseline = captureDraftSnapshot(form, kind);
  let id = '';
  let committed = false;
  let muted = false;
  let uiMutation = false;
  let timer = 0;
  let savedAt = '';
  let picker = null;
  const status = document.createElement('span');
  status.className = 'draft-state';
  status.dataset.draftUi = '';
  status.setAttribute('aria-live', 'polite');
  const saveButton = document.createElement('button');
  saveButton.type = 'button'; saveButton.dataset.saveDraft = ''; saveButton.dataset.draftUi = ''; saveButton.textContent = '保存草稿';
  const footer = form.querySelector('.dialog-actions');
  if (footer) { footer.insertBefore(status, footer.querySelector('button')); footer.insertBefore(saveButton, footer.querySelector('button')); }
  const dirty = () => forceDirty || JSON.stringify(captureDraftSnapshot(form, kind)) !== JSON.stringify(baseline);
  const draftTitle = () => {
    if (kind !== 'order') return title;
    const category = form.querySelector('#ord-cat-select')?.selectedOptions?.[0]?.textContent?.trim() || '单据';
    const line = form.querySelector('#ord-lines-wrap .order-line-row');
    const item = line?.querySelector('.ol-item')?.selectedOptions?.[0]?.dataset?.itemId || line?.querySelector('.ol-item')?.value || '';
    const qty = line?.querySelector('.ol-qty')?.value || '';
    return category + (item ? ` · ${item}${qty ? ' ×' + qty : ''}` : '') + (form.querySelectorAll('#ord-lines-wrap .order-line-row').length > 1 ? ' 等' : '');
  };
  const setStatus = text => { uiMutation = true; status.textContent = text; setTimeout(() => { uiMutation = false; }, 0); };
  const currentSource = () => {
    if (kind === 'order') return form.querySelector('#ord-po-select')?.value || '';
    if (action === 'recordInbound') return form.querySelector('#in-order-select')?.value || '';
    if (action === 'recordOutbound') return form.querySelector('#out-order-select')?.value || '';
    if (action === 'recordTransferOrAdjust') return form.querySelector('#tr-order-select')?.value || form.querySelector('#tr-ref-order')?.value || '';
    return sourceKey || '';
  };
  const save = (explicit = false) => {
    clearTimeout(timer);
    if (committed || !dirty()) return null;
    id ||= newDraftId();
    const record = saveDraft(storage, state, { id, action, sourceKey: currentSource(), title: draftTitle(), snapshot: captureDraftSnapshot(form, kind) });
    savedAt = record.updatedAt;
    setStatus('草稿已保存 ' + clock(savedAt));
    if (explicit) toast('草稿已保存，可从本动作入口继续', 'success');
    return record;
  };
  const schedule = () => {
    if (muted || committed) return;
    clearTimeout(timer);
    timer = setTimeout(() => save(false), 280);
  };
  const removePicker = () => { if (!picker) return; uiMutation = true; picker.remove(); picker = null; setTimeout(() => { uiMutation = false; }, 0); };
  const apply = (record, announce = true) => {
    removePicker(); id = record.id; muted = true;
    const warning = restoreDraftSnapshot(form, kind, record.snapshot);
    muted = false; savedAt = record.updatedAt;
    setStatus('已恢复 ' + clock(savedAt) + ' 的草稿' + (warning ? ' · ' + warning : ''));
    if (announce) toast('已恢复上次未提交的草稿' + (warning ? '；' + warning : ''), warning ? 'info' : 'success');
  };
  const showPicker = drafts => {
    picker = document.createElement('div'); picker.className = 'draft-picker'; picker.setAttribute('role', 'status');
    const head = document.createElement('strong'); head.textContent = `发现 ${drafts.length} 份未提交草稿，请选择要继续的一份`; picker.append(head);
    drafts.forEach(record => {
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'draft-pick-item';
      btn.textContent = `${record.title || '草稿'} · ${clock(record.updatedAt)} · ${record.sourceKey || '未关联单据'}`;
      btn.onclick = () => apply(record); picker.append(btn);
    });
    const blank = document.createElement('button'); blank.type = 'button'; blank.className = 'ghost-btn sm'; blank.textContent = '从空白开始';
    blank.onclick = removePicker; picker.append(blank); form.prepend(picker);
  };
  const drafts = listDrafts(storage, state, action, currentSource());
  if (drafts.length === 1) apply(drafts[0], false);
  else if (drafts.length > 1) showPicker(drafts);

  const mark = () => { if (!muted && !uiMutation) schedule(); };
  form.addEventListener('input', mark); form.addEventListener('change', mark); form.addEventListener('click', mark);
  const observer = typeof MutationObserver === 'function' ? new MutationObserver(() => mark()) : null;
  observer?.observe(form, { childList: true, subtree: true });
  const saveButtonHandler = () => { const rec = save(true); if (!rec) toast('当前还没有需要保存的填写','info'); };
  saveButton.addEventListener('click', saveButtonHandler);
  const beforeLeave = () => { if (!muted && !committed && dirty()) save(false); };
  globalThis.addEventListener?.('pagehide', beforeLeave); globalThis.addEventListener?.('beforeunload', beforeLeave);
  const controller = {
    get id() { return id; },
    saveSilently: () => save(false),
    dispose() {
      clearTimeout(timer); form.removeEventListener('input', mark); form.removeEventListener('change', mark); form.removeEventListener('click', mark);
      observer?.disconnect(); saveButton.removeEventListener('click', saveButtonHandler);
      globalThis.removeEventListener?.('pagehide', beforeLeave); globalThis.removeEventListener?.('beforeunload', beforeLeave);
      uiMutation = true; picker?.remove(); picker = null; status.remove(); saveButton.remove(); if (dialog._draft === controller) delete dialog._draft;
    },
    commit() { committed = true; removeDraft(storage, state, id); controller.dispose(); },
    discard() { removeDraft(storage, state, id); committed = true; controller.dispose(); },
    async requestClose() {
      if (committed) { dialog.close(); return; }
      if (!dirty()) { controller.discard(); dialog.close(); return; }
      const choice = await leavePrompt(dialog);
      if (choice === 'save') { id ||= newDraftId(); committed = true; saveDraft(storage, state, { id, action, sourceKey: currentSource(), title: draftTitle(), snapshot: captureDraftSnapshot(form, kind) }); controller.dispose(); dialog.close(); }
      else if (choice === 'discard') { controller.discard(); dialog.close(); }
    }
  };
  const onCancel = e => { if (!committed) { e.preventDefault(); controller.requestClose(); } };
  dialog.addEventListener('cancel', onCancel);
  const originalDispose = controller.dispose;
  controller.dispose = () => { dialog.removeEventListener('cancel', onCancel); originalDispose(); };
  dialog._draft = controller;
  return controller;
}

export function suspendFormDraft(dialog, { save = false } = {}) {
  if (save) dialog?._draft?.saveSilently?.();
  dialog?._draft?.dispose?.();
}
