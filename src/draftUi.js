import { listDrafts, saveDraft, removeDraft, clearAllDrafts, newDraftId, isSensitiveField, sanitizeSnapshot, containsLikelySensitiveText } from './formDrafts.js?v=r3fix1';
import { validateOutboundDraft } from './draftRevalidation.js?v=r3fix1';

const DYNAMIC_ROW = '.parcel-item-row,.bom-edit-row,.order-line-row,.tr-extra-row,.cpo-line-row,.item-bom-row';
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
  return Array.from(form.querySelectorAll('#parcel-lines-wrap .parcel-item-row')).map(row => {
    const b=row.querySelector('.inbound-attrs'),lot=b?.querySelector('.ia-lot')?.value||'';
    return {Item_ID:row.querySelector('.pi-item')?.value||'',Lot_Spec_Tag:row.querySelector('.pi-tag')?.value??'',Qty:row.querySelector('.pi-qty')?.value??'',Ref_Order_ID:row.dataset.refOrder||'',Ref_Order_Line_ID:row.dataset.refLine||'',
      ...(b?{Structured_Receipt:true,Variant_ID:b.querySelector('.ia-variant')?.value||'',Source_ID:b.querySelector('.ia-source')?.value||'',Lot_ID:lot==='__new'?'':lot,Vendor_Lot:lot==='__new'?b.querySelector('.ia-vendor-lot')?.value||'':'',Vendor_Date_Type:lot==='__new'?b.querySelector('.ia-date-type')?.value||'':'',Vendor_Date:lot==='__new'?b.querySelector('.ia-vendor-date')?.value||'':''}:{})};
  });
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
  const scalars = topControls(form).map(({ el, key }) => ({
    key, type: String(el.type || el.tagName).toLowerCase(), value: el.value ?? '', checked: Boolean(el.checked)
  }));
  const snapshot = {
    scalars,
    omittedSensitive: scalars.some(record => isSensitiveField(record.key.split(':').pop().replace(/^.*#/, '')))
  };
  if (kind === 'order') {
    snapshot.orderLines = Array.from(form.querySelectorAll('#ord-lines-wrap .order-line-row')).map(row => ({
      Item_ID: row.querySelector('.ol-item')?.value || '',
      generated: Boolean(row.dataset.planSignature),
      manualQty: row.dataset.planEdited==='1',
      configuration: row.querySelector('.ol-config')?.value||'',
      Requested_Qty: row.querySelector('.ol-qty')?.value ?? '',
      Planned_Date: row.querySelector('.ol-date')?.value || ''
    }));
    snapshot.ui = {
      inlineItemOpen: !form.querySelector('#inline-item-box')?.hidden,
      inlinePartnerOpen: !form.querySelector('#inline-partner-box')?.hidden,
      inlineContactOpen: !form.querySelector('#inline-contact-box')?.hidden
    };
    return snapshot;
  }
  if (kind === 'cpo') {
    snapshot.rows = Array.from(form.querySelectorAll('#cpo-lines .cpo-line-row')).map(row => ({
      Item_ID: row.querySelector('.cpo-item')?.value || '',
      Ordered_Qty: row.querySelector('.cpo-qty')?.value ?? '',
      Planned_Date: row.querySelector('.cpo-date')?.value || '',
      Notes: row.querySelector('.cpo-notes')?.value ?? ''
    }));
    return snapshot;
  }
  if (kind === 'item') {
    snapshot.rows = Array.from(form.querySelectorAll('#item-bom-rows-wrap .item-bom-row')).map(row => ({
      Child_Item_ID: row.querySelector('.ib-child')?.value || '',
      Qty_Per_Unit: row.querySelector('.ib-qty')?.value ?? '',
      Is_Optional: row.querySelector('.ib-opt')?.value || 'false',
      Supply_Mode: row.querySelector('.ib-supply')?.value || 'COMPANY',
      Notes: row.querySelector('.ib-notes')?.value ?? ''
    }));
    return snapshot;
  }
  if (kind !== 'action') return snapshot;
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
    row.dataset.refOrder = rec.Ref_Order_ID || '';
    row.dataset.refLine = rec.Ref_Order_Line_ID || '';
    const item = row.querySelector('.pi-item'), tag = row.querySelector('.pi-tag'), qty = row.querySelector('.pi-qty');
    if (item) { item.value = rec.Item_ID || ''; item.classList.toggle('is-placeholder', !item.value); fire(item); }
    if (tag) tag.value = rec.Lot_Spec_Tag ?? '';
    if (qty) qty.value = rec.Qty ?? '';
    const box=row.querySelector('.inbound-attrs');
    if(box&&rec.Structured_Receipt){
      const set=(sel,val)=>{const el=box.querySelector(sel);if(el)el.value=val||''};
      set('.ia-variant',rec.Variant_ID);set('.ia-source',rec.Source_ID);set('.ia-lot',rec.Vendor_Lot?'__new':rec.Lot_ID);
      if(rec.Vendor_Lot){set('.ia-vendor-lot',rec.Vendor_Lot);set('.ia-date-type',rec.Vendor_Date_Type);set('.ia-vendor-date',rec.Vendor_Date);const wrap=box.querySelector('.ia-new-lot');if(wrap)wrap.hidden=false}
    }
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
    const rec = records[i] || { Item_ID: '', Requested_Qty: '', Planned_Date: form.querySelector('#ord-planned-date')?.value || '' };
    const item = row.querySelector('.ol-item');
    if (item) { item.value = rec.Item_ID || ''; item.classList.toggle('is-placeholder', !item.value); fire(item); }
    const config=row.querySelector('.ol-config');
    if(config&&rec.configuration&&!config.disabled){
      config.value=rec.configuration;
      if(!config.value)config.value='PENDING';
      fire(config);
    }
    const qty = row.querySelector('.ol-qty'); if (qty) qty.value = rec.Requested_Qty ?? '';
    const date = row.querySelector('.ol-date'); if (date) { date.value = rec.Planned_Date || ''; if (date.value !== (form.querySelector('#ord-planned-date')?.value || '')) date.dataset.individual = '1'; }
  });
}

function restoreCustomerPOLines(form, records) {
  const rows = ensureRows(form, '#cpo-lines', '.cpo-line-row', '#btn-add-cpo-line', Math.max(1, records.length));
  rows.forEach((row, i) => {
    const rec = records[i] || { Item_ID: '', Ordered_Qty: 1, Planned_Date: '', Notes: '' };
    const item = row.querySelector('.cpo-item'); if (item) { item.value = rec.Item_ID || ''; item.classList.toggle('is-placeholder', !item.value); fire(item); }
    const qty = row.querySelector('.cpo-qty'); if (qty) qty.value = rec.Ordered_Qty ?? 1;
    const date = row.querySelector('.cpo-date'); if (date) date.value = rec.Planned_Date || '';
    const notes = row.querySelector('.cpo-notes'); if (notes) notes.value = rec.Notes ?? '';
  });
}

function restoreItemBomRows(form, records) {
  const rows = ensureRows(form, '#item-bom-rows-wrap', '.item-bom-row', '#btn-add-item-bom-row', records.length);
  let missing = 0;
  rows.forEach((row, i) => {
    const rec = records[i]; if (!rec) return;
    const child = row.querySelector('.ib-child');
    if (child) { child.value = rec.Child_Item_ID || ''; if (rec.Child_Item_ID && !child.value) missing += 1; }
    const qty = row.querySelector('.ib-qty'); if (qty) qty.value = rec.Qty_Per_Unit ?? 1;
    const opt = row.querySelector('.ib-opt'); if (opt) opt.value = rec.Is_Optional === true || String(rec.Is_Optional).toLowerCase() === 'true' ? 'true' : 'false';
    const supply = row.querySelector('.ib-supply'); if (supply) supply.value = rec.Supply_Mode === 'SUPPLIER' ? 'SUPPLIER' : 'COMPANY';
    const notes = row.querySelector('.ib-notes'); if (notes) notes.value = rec.Notes ?? '';
  });
  return missing ? `有 ${missing} 个子料已不在可选范围，请重新选择` : '';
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
    const ui=snapshot.ui||{};
    const savedValue=key=>snapshot.scalars?.find(record=>record.key===key)?.value||'';
    if(ui.inlineItemOpen && form.querySelector('#inline-item-box')?.hidden) form.querySelector('#btn-toggle-inline-item')?.click();
    const inlinePartnerOpen=ui.inlinePartnerOpen??Boolean(savedValue('i:ip-name')||savedValue('i:ic-name'));
    const inlineContactOpen=ui.inlineContactOpen??Boolean(savedValue('i:ic-name'));
    const partnerBox=form.querySelector('#inline-partner-box'), contactBox=form.querySelector('#inline-contact-box');
    if(inlinePartnerOpen&&partnerBox?.hidden)form.querySelector('#btn-toggle-inline-partner')?.click();
    if(inlineContactOpen&&contactBox?.hidden)form.querySelector('#btn-toggle-inline-contact')?.click();
    if(!inlineContactOpen&&contactBox&&!contactBox.hidden)form.querySelector('#btn-cancel-inline-contact')?.click();
    s.apply();
    if(!inlinePartnerOpen){const partner = s.set('i:ord-partner-select'); if (partner) fire(partner);}
    s.set('i:ord-contact-select');
    const po = s.set('i:ord-po-select'); if (po && po.value) fire(po);
    if(!inlinePartnerOpen){s.set('i:ord-partner-select');s.set('i:ord-contact-select');}
    s.set('i:ip-name'); s.set('i:ic-name');
    const sender = s.set('i:ord-default-sender-select'); if (sender) fire(sender);
    restoreOrderLines(form, snapshot.orderLines || []);
    form._restoreProductionPlan?.(snapshot.orderLines || []);
    if(inlineContactOpen)warning='新收件人的电话、地址不会写入草稿，请补录后再提交';
  } else if (kind === 'cpo') {
    s.apply(); const company=s.get('i:cpo-company'); if(company)fire(company);
    restoreCustomerPOLines(form, snapshot.rows || []);
  } else if (kind === 'item') {
    s.apply(); warning=restoreItemBomRows(form, snapshot.rows || []);
  } else if (kind === 'partner' || kind === 'contact' || kind === 'inspector-comm') {
    s.apply();
    if(kind==='contact'&&snapshot.omittedSensitive)warning='电话、地址等敏感字段未保存，请按当前工作补录';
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
  form._syncTracking?.();
  form._refreshReceiptLinks?.();
  form._refreshOrderHints?.();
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
      <p>可保存到当前浏览器的工作簿草稿，24 小时后自动清除。专用电话、地址输入框不会保存；备注会按填写内容保存，请勿在备注中写敏感电话或地址。</p>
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
  let boundContext='';
  let committed = false;
  let muted = false;
  let uiMutation = false;
  let timer = 0;
  let savedAt = '';
  let picker = null;
  const status = document.createElement('span');
  status.className = 'draft-state';
  status.dataset.draftUi = '';
  status.dataset.state = 'idle';
  status.setAttribute('aria-live', 'polite');
  const saveButton = document.createElement('button');
  saveButton.type = 'button'; saveButton.dataset.saveDraft = ''; saveButton.dataset.draftUi = ''; saveButton.textContent = '保存草稿';
  const clearAllButton = document.createElement('button');
  clearAllButton.type = 'button'; clearAllButton.dataset.clearDrafts = ''; clearAllButton.dataset.draftUi = ''; clearAllButton.className = 'ghost-btn sm'; clearAllButton.textContent = '清空全部草稿';
  const footer = form.querySelector('.dialog-actions');
  if (footer) {
    const anchor = Array.from(footer.children).find(el => el.tagName === 'BUTTON') || Array.from(footer.children).find(el => el.matches('.cpo-action-buttons')) || footer.firstElementChild;
    footer.insertBefore(status, anchor); footer.insertBefore(saveButton, anchor); footer.insertBefore(clearAllButton, anchor);
  }
  if (!footer && kind==='inspector-comm') form.before(status);
  const dirty = () => forceDirty || JSON.stringify(captureDraftSnapshot(form, kind)) !== JSON.stringify(baseline);
  const draftTitle = () => {
    if (kind === 'order') {
      const category = form.querySelector('#ord-cat-select')?.selectedOptions?.[0]?.textContent?.trim() || '单据';
      const line = form.querySelector('#ord-lines-wrap .order-line-row');
      const item = line?.querySelector('.ol-item')?.value || '';
      const qty = line?.querySelector('.ol-qty')?.value || '';
      return category + (item ? ` · ${item}${qty ? ' ×' + qty : ''}` : '') + (form.querySelectorAll('#ord-lines-wrap .order-line-row').length > 1 ? ' 等' : '');
    }
    if (kind==='action' && form.querySelector('.pi-item')) {
      const items=[...form.querySelectorAll('.parcel-item-row')].map(row=>[row.querySelector('.pi-item')?.value,row.querySelector('.pi-qty')?.value].join(' × '));
      return title+' · '+items.join('、');
    }
    if (kind === 'cpo') {
      const contractNo = form.querySelector('#cpo-no')?.value.trim() || '';
      return form.dataset.poType === 'TEMP' ? '客户 PO · 临时订单' : '客户 PO · ' + (contractNo || '正式承诺');
    }
    if (kind === 'item') return '新增物料 · ' + (form.querySelector('#new-item-name')?.value.trim() || '未命名');
    if (kind === 'partner') return '新建伙伴 · ' + (form.querySelector('[name="Partner_Name"]')?.value.trim() || '未命名');
    if (kind === 'contact') return '新增联系人 · ' + (form.querySelector('[name="Contact_Name"]')?.value.trim() || '未命名');
    if (kind === 'inspector-comm') return '商务开票与结算 · ' + sourceKey;
    return title;
  };
  const setStatus = (text, tone = 'ok') => { uiMutation = true; status.textContent = kind==='inspector-comm' && text ? text + ' · 尚未保存到订单' : text; status.dataset.state = tone; setTimeout(() => { uiMutation = false; }, 0); };
  const currentSource = () => {
    if (kind === 'order') return form.querySelector('#ord-cat-select')?.value==='SO_FORMAL' ? form.querySelector('#ord-po-select')?.value || '' : '';
    if (action === 'recordInbound') return form.querySelector('#in-order-select')?.value || '';
    if (action === 'recordOutbound') return form.querySelector('#out-order-select')?.value || '';
    if (action === 'recordTransferOrAdjust') return form.querySelector('#tr-order-select')?.value || form.querySelector('#tr-ref-order')?.value || '';
    return sourceKey || '';
  };
  const context = () => JSON.stringify([currentSource(), form.querySelector('#ord-cat-select')?.value, form.querySelector('#cpo-company')?.value]);
  const syncManageButtons = () => {
    const count = listDrafts(storage, state, '', '').length;
    clearAllButton.hidden = count === 0;
    clearAllButton.textContent = count ? `清空全部草稿 (${count})` : '清空全部草稿';
  };
  const save = (explicit = false) => {
    clearTimeout(timer);
    if (committed) return null;
    if (!dirty()) { if (explicit) toast('当前还没有需要保存的填写', 'info'); return null; }
    if(picker)return null;
    if(id && boundContext!==context())id='';
    boundContext=context();
    id ||= newDraftId();
    const snapshot = captureDraftSnapshot(form, kind);
    const record = saveDraft(storage, state, { id, action, sourceKey: currentSource(), title: draftTitle(), snapshot });
    if (!record.persisted) {
      savedAt = '';
      setStatus('草稿未保存 · 当前浏览器无法写入', 'error');
      if (explicit) toast('草稿未能保存到浏览器，请不要关闭页面；可先重试或释放浏览器存储空间', 'error');
      return record;
    }
    savedAt = record.updatedAt;
    if (containsLikelySensitiveText(sanitizeSnapshot(snapshot))) {
      setStatus('草稿已保存 ' + clock(savedAt) + ' · 备注含疑似电话或地址，请离岗前清空', 'warn');
      if (explicit) toast('草稿已保存；备注含疑似电话或地址，请勿在共享设备保留', 'info');
    } else {
      setStatus('草稿已保存 ' + clock(savedAt));
      if (explicit) toast('草稿已保存，可从对应入口继续', 'success');
    }
    syncManageButtons();
    return record;
  };
  const schedule = () => {
    if (muted || committed) return;
    clearTimeout(timer);
    timer = setTimeout(() => save(false), 280);
  };
  const removePicker = () => { if (!picker) return;
    for(const child of form.querySelectorAll('[data-wait-for-draft]')){child.inert=false;delete child.dataset.waitForDraft;}
    setStatus(''); uiMutation = true; picker.remove(); picker = null; setTimeout(() => { uiMutation = false; }, 0); };
  const clearConflictUi = () => {
    form.querySelector('.draft-conflict-banner')?.remove();
    form.removeAttribute('data-draft-conflicts');
    for (const row of form.querySelectorAll('.parcel-item-row')) { row.classList.remove('has-draft-conflict'); delete row.dataset.draftConflict; }
    const submit = form.querySelector('button[type="submit"]');
    if (submit?.dataset.draftBlocked === 'true') { submit.disabled = false; delete submit.dataset.draftBlocked; }
  };
  const revalidateOutbound = () => {
    if (kind !== 'action' || form.dataset.action !== 'recordOutbound') return null;
    clearConflictUi();
    const conflicts = validateOutboundDraft(state.data, captureDraftSnapshot(form, kind));
    if (!conflicts.length) return null;
    form.dataset.draftConflicts = '1';
    const rows = Array.from(form.querySelectorAll('#parcel-lines-wrap .parcel-item-row'));
    for (const conflict of conflicts) {
      const row = rows[conflict.rowIndex];
      if (row) { row.dataset.draftConflict = conflict.code; row.classList.add('has-draft-conflict'); }
    }
    const banner = document.createElement('section'); banner.className = 'draft-conflict-banner'; banner.setAttribute('role', 'alert');
    const heading = document.createElement('strong'); heading.textContent = `草稿与当前台账有 ${conflicts.length} 项冲突，提交已暂停`; banner.append(heading);
    for (const conflict of conflicts) { const line = document.createElement('p'); line.textContent = conflict.message; banner.append(line); }
    const actions = document.createElement('div'); actions.className = 'draft-conflict-actions';
    if (conflicts.some(conflict => conflict.currentRemaining > 0)) {
      const fit = document.createElement('button'); fit.type = 'button'; fit.className = 'sm'; fit.textContent = '按当前余量填写';
      fit.onclick = () => {
        for (const conflict of conflicts.filter(item => item.currentRemaining > 0)) {
          const qty = rows[conflict.rowIndex]?.querySelector('.pi-qty');
          if (qty) { qty.value = String(conflict.currentRemaining); qty.dispatchEvent(new Event('input', { bubbles: true })); }
        }
      };
      actions.append(fit);
    }
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'sm'; remove.textContent = '移除冲突明细';
    remove.onclick = () => {
      for (const row of rows.filter(row => row.dataset.draftConflict)) row.remove();
      if (!form.querySelector('#parcel-lines-wrap .parcel-item-row')) form.querySelector('#btn-add-parcel-row')?.click();
      form.dispatchEvent(new Event('input', { bubbles: true }));
      form.dispatchEvent(new Event('change', { bubbles: true }));
    };
    actions.append(remove); banner.append(actions);
    form.querySelector('.field.order-link-field')?.after(banner);
    const submit = form.querySelector('button[type="submit"]');
    if (submit) { submit.disabled = true; submit.dataset.draftBlocked = 'true'; }
    return conflicts;
  };
  const apply = (record, announce = true) => {
    removePicker(); id = record.id; muted = true;
    form.dataset.restoringDraft = '1';
    let warning;
    try { warning = restoreDraftSnapshot(form, kind, record.snapshot); }
    finally { delete form.dataset.restoringDraft; }
    const conflicts = revalidateOutbound();
    boundContext=context();
    muted = false; savedAt = record.updatedAt;
    if (conflicts?.length) {
      const summary = `${conflicts.length} 项冲突，提交已暂停`;
      setStatus('已恢复 ' + clock(savedAt) + ' 的草稿 · ' + summary, 'error');
      if (announce) toast('已恢复草稿，但当前订单状态或余量已变化；请先处理冲突', 'info');
    } else {
      setStatus('已恢复 ' + clock(savedAt) + ' 的草稿' + (warning ? ' · ' + warning : ''), warning ? 'warn' : 'ok');
      if (announce) toast('已恢复上次未提交的草稿' + (warning ? '；' + warning : ''), warning ? 'info' : 'success');
    }
  };
  const showPicker = drafts => {
    picker = document.createElement('div'); picker.className = 'draft-picker'; picker.setAttribute('role', 'status');
    const head = document.createElement('strong'); head.textContent = `发现 ${drafts.length} 份未提交草稿，请选择要继续的一份`; picker.append(head);
    drafts.forEach(record => {
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'draft-pick-item';
      const rows=record.title?.includes('×')?[]:record.snapshot.rows||record.snapshot.orderLines||[];
      const summary=rows.map(row=>row.Item_ID && row.Item_ID+' × '+(row.Qty??row.Requested_Qty??row.Ordered_Qty??'')).filter(Boolean).join('、');
      btn.textContent = [record.title||'草稿',clock(record.updatedAt),record.sourceKey||'未关联单据',summary].filter(Boolean).join(' · ');
      btn.onclick = () => apply(record); picker.append(btn);
    });
    const blank = document.createElement('button'); blank.type = 'button'; blank.className = 'ghost-btn sm'; blank.textContent = '从空白开始';
    blank.onclick = removePicker; picker.append(blank); form.prepend(picker);
    setStatus('有多份草稿，请先选择或从空白开始','warn');
    for(const child of form.children)if(child!==picker&&!child.inert){child.inert=true;child.dataset.waitForDraft='';}
    requestAnimationFrame(()=>picker?.scrollIntoView({block:'nearest'}));
  };
  const requestedCategory = form.querySelector('#ord-cat-select')?.value;
  const requestedCompany = form.querySelector('#cpo-company')?.value;
  const requestedPO = currentSource();
  const drafts = listDrafts(storage, state, action, requestedPO).filter(record => {
    const field = key => record.snapshot.scalars?.find(x => x.key === 'i:' + key)?.value;
    if (kind === 'order') return !forceDirty && field('ord-cat-select') === requestedCategory && (!requestedPO || record.sourceKey === requestedPO);
    if (kind === 'cpo' && !sourceKey) return !forceDirty && (!requestedCompany || requestedCompany === field('cpo-company')) &&
      Boolean(form.querySelector('#cpo-reference')) === Boolean(record.snapshot.scalars?.some(x => x.key === 'i:cpo-reference'));
    return true;
  });
  if (drafts.length === 1 && !(kind==='order' && !requestedPO && drafts[0].sourceKey)) apply(drafts[0], false);
  else if (drafts.length) showPicker(drafts);
  syncManageButtons();

  const mark = () => {
    if (!muted && !uiMutation) {
      if (kind==='inspector-comm' && dirty() && !status.textContent) setStatus('本地填写','warn');
      schedule();
    }
  };
  const liveRevalidate = () => {
    if (muted || kind !== 'action' || form.dataset.action !== 'recordOutbound') return;
    const had = Boolean(form.querySelector('.draft-conflict-banner'));
    const conflicts = revalidateOutbound();
    if (conflicts?.length) setStatus(`当前草稿有 ${conflicts.length} 项冲突，提交已暂停`, 'error');
    else if (had) setStatus('冲突已处理，请核对后提交', 'warn');
  };
  form.addEventListener('input', mark); form.addEventListener('change', mark); form.addEventListener('click', mark);
  form.addEventListener('input', liveRevalidate); form.addEventListener('change', liveRevalidate);
  const observer = typeof MutationObserver === 'function' ? new MutationObserver(() => mark()) : null;
  observer?.observe(form, { childList: true, subtree: true });
  const saveButtonHandler = () => save(true);
  saveButton.addEventListener('click', saveButtonHandler);
  const clearAllHandler = () => {
    const drafts = listDrafts(storage, state, '', '');
    if (!drafts.length || !window.confirm(`清空当前工作簿在此浏览器的全部 ${drafts.length} 份草稿？当前页面尚未提交的填写仍保留。`)) return;
    if (!clearAllDrafts(storage, state)) { setStatus('未能清空草稿 · 请检查浏览器存储权限', 'error'); toast('未能清空草稿，请检查浏览器存储权限', 'error'); return; }
    id = ''; savedAt = ''; syncManageButtons(); setStatus('已清空全部已保存草稿；当前页面填写仍在', 'info'); toast('已清空全部已保存草稿', 'info');
  };
  clearAllButton.addEventListener('click', clearAllHandler);
  const beforeLeave = () => { if (!muted && !committed && dirty()) save(false); };
  globalThis.addEventListener?.('pagehide', beforeLeave); globalThis.addEventListener?.('beforeunload', beforeLeave);
  const controller = {
    get id() { return id; },
    dirty,
    saveSilently: () => save(false),
    dispose() {
      clearTimeout(timer); form.removeEventListener('input', mark); form.removeEventListener('change', mark); form.removeEventListener('click', mark);
      form.removeEventListener('input', liveRevalidate); form.removeEventListener('change', liveRevalidate); clearConflictUi();
      observer?.disconnect(); saveButton.removeEventListener('click', saveButtonHandler); clearAllButton.removeEventListener('click', clearAllHandler);
      globalThis.removeEventListener?.('pagehide', beforeLeave); globalThis.removeEventListener?.('beforeunload', beforeLeave);
      uiMutation = true; removePicker(); status.remove(); saveButton.remove(); clearAllButton.remove(); if (dialog._draft === controller) delete dialog._draft;
    },
    commit() { committed = true; removeDraft(storage, state, id); controller.dispose(); },
    discard() { removeDraft(storage, state, id); committed = true; controller.dispose(); },
    async requestClose() {
      if (committed) { dialog.close(); return; }
      if (!dirty()) { controller.discard(); dialog.close(); return; }
      const choice = await leavePrompt(dialog);
      if (choice === 'save') {
        const record = save(false);
        if (!record?.persisted) { toast('草稿未能保存，已留在当前页面。请重试或不要关闭页面', 'error'); return; }
        committed = true; controller.dispose(); dialog.close();
      }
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
