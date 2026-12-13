import {
  computeInventoryModel,
  escapeHtml,
  extractProjectScopes,
  findDuplicateActiveItemName,
  ORDER_CATEGORY_META,
  parseNum
} from '../model.js';

function offsetDateStr(days = 0) {
  const d = new Date(Date.now() + days * 86400000);
  return d.toISOString().slice(0, 10);
}

export function defaultPlannedDateFor(cat) {
  if (cat === 'SO_FORMAL' || cat === 'PO_SUPPLIER') return offsetDateStr(7);
  return offsetDateStr(2);
}

export function buildPartnerContactOptions(contacts = [], partnerId = '', selectedContactId = '') {
  const owned = contacts.filter(c => c.Partner_ID === partnerId);
  const others = contacts.filter(c => c.Partner_ID !== partnerId);

  let autoSelected = selectedContactId;
  if (!autoSelected || !contacts.some(c => c.Contact_ID === autoSelected)) {
    const def = owned.find(c => c.Is_Default === true || String(c.Is_Default).toUpperCase() === 'TRUE') || owned[0];
    autoSelected = def ? def.Contact_ID : '';
  }

  const renderOpt = c =>
    `<option value="${escapeHtml(c.Contact_ID)}" ${c.Contact_ID === autoSelected ? 'selected' : ''}>${escapeHtml(c.Contact_Name)}${c.Role_Title ? ' · ' + escapeHtml(c.Role_Title) : ''}${c.Phone ? ' (' + escapeHtml(c.Phone) + ')' : ''}</option>`;

  let html = `<option value="">— 选择联系人 —</option>`;
  if (owned.length) {
    html += `<optgroup label="当前所选伙伴联系人 (${owned.length})">${owned.map(renderOpt).join('')}</optgroup>`;
  }
  if (others.length) {
    html += `<optgroup label="其他伙伴地址簿 (${others.length})">${others.map(renderOpt).join('')}</optgroup>`;
  }
  return html;
}

export function renderOrderModalHtml(data, initialCat = 'RD_SAMPLE', options = {}) {
  const editOrder = options.editOrder || null;
  const convertFrom = options.convertFrom || null;
  const srcOrd = editOrder?.order || convertFrom?.order || null;
  const srcLines = (editOrder?.lines || convertFrom?.lines || []).filter(l =>
    srcOrd?.Status === 'Cancelled' || l.Line_Status !== 'Cancelled'
  );

  const activeCat = editOrder
    ? (srcOrd.Order_Category || initialCat)
    : (convertFrom ? 'SO_FORMAL' : initialCat);
  const meta = ORDER_CATEGORY_META[activeCat] || ORDER_CATEGORY_META.RD_SAMPLE;

  const scopes = extractProjectScopes(data);
  const invMap = computeInventoryModel(data, 'ALL').byItemMap;
  const firstPartnerId = srcOrd?.Partner_ID || data.Partner_Master?.[0]?.Partner_ID || '';

  const partnerOpts = (data.Partner_Master || []).map(p =>
    `<option value="${escapeHtml(p.Partner_ID)}" ${p.Partner_ID === firstPartnerId ? 'selected' : ''}>${escapeHtml(p.Partner_Name)} [${escapeHtml(p.Partner_Type)}]</option>`
  ).join('');

  const contactOpts = buildPartnerContactOptions(
    data.Contact_Master || [],
    firstPartnerId,
    srcOrd?.Contact_ID || ''
  );

  const defaultPlanned = srcLines?.[0]?.Planned_Date || defaultPlannedDateFor(activeCat);
  const defaultPurpose = convertFrom
    ? `${srcOrd?.Purpose_Background || ''}（由研发需求 ${srcOrd?.Order_ID} 转化）`.trim()
    : (srcOrd?.Purpose_Background || '');

  const hideContact = activeCat === 'PO_ADHOC' || activeCat === 'INTERNAL';

  return `
    <form id="new-order-form" class="form-stack"
          data-edit-order-id="${escapeHtml(editOrder ? srcOrd.Order_ID : '')}"
          data-record-version="${escapeHtml(editOrder ? (srcOrd.Record_Version || 1) : '')}"
          data-convert-from="${escapeHtml(convertFrom ? srcOrd.Order_ID : '')}">
      ${convertFrom ? `<p class="callout">正在将研发寄送需求 <strong class="mono">${escapeHtml(srcOrd.Order_ID)}</strong> 转化为正式客户订单：提交后原需求将自动标记为 <code>Cancelled</code> 并建立双向关联留痕。</p>` : ''}

      <div class="form-grid">
        <label class="field">
          <span>单据类型 (Order_Category) *</span>
          <select name="Order_Category" id="ord-cat-select" required>
            ${Object.values(ORDER_CATEGORY_META).map(m =>
              `<option value="${m.code}" ${m.code === activeCat ? 'selected' : ''}>${m.label} (${m.code})</option>`
            ).join('')}
          </select>
        </label>
        <label class="field">
          <span>归属项目 (Project_ID) *</span>
          <input name="Project_ID" list="project-scope-list" value="${escapeHtml(srcOrd?.Project_ID || scopes[0] || 'Project-Alpha')}" required>
          <datalist id="project-scope-list">
            ${scopes.map(s => `<option value="${escapeHtml(s)}">`).join('')}
          </datalist>
        </label>
      </div>

      <p id="ord-cat-hint" class="callout">${escapeHtml(meta.hint)}</p>

      <div class="form-grid">
        <label class="field">
          <span id="ord-partner-label">${escapeHtml(meta.partnerLabel)} *</span>
          <select name="Partner_ID" id="ord-partner-select" required>${partnerOpts}</select>
        </label>
        <div class="field" id="ord-contact-wrap" ${hideContact ? 'hidden' : ''}>
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span id="ord-contact-label" style="font-weight:600;font-size:12.5px;">收件 / 对接联系人 ${meta.requireContact ? '*' : ''}</span>
            <button type="button" class="ghost-btn sm" id="btn-toggle-inline-contact" style="padding:0.1rem 0.4rem;">＋ 新收件人</button>
          </div>
          <select name="Contact_ID" id="ord-contact-select" ${!hideContact && meta.requireContact ? 'required' : ''}>${contactOpts}</select>
        </div>
      </div>

      <!-- O6: 弹窗内快捷新建联系人面板（无需跳去 CRM 页重填） -->
      <div id="inline-contact-box" class="contact-box" hidden>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="micro-label">NEW RECIPIENT · 自动存入当前伙伴地址簿</span>
          <button type="button" class="ghost-btn sm" id="btn-cancel-inline-contact">使用已有联系人 ✕</button>
        </div>
        <div class="form-grid">
          <label class="field"><span>新收件人姓名 *</span><input id="ic-name" placeholder="如 王工"></label>
          <label class="field"><span>岗位 / 联系电话</span><input id="ic-phone" placeholder="如 13800000000"></label>
        </div>
        <label class="field"><span>详细收件地址 *</span><input id="ic-addr" placeholder="省市区街道门牌号"></label>
      </div>

      <div class="form-grid">
        <label class="field">
          <span>我司负责人 (Our_DRI) *</span>
          <input name="Our_DRI" value="${escapeHtml(srcOrd?.Our_DRI || '')}" placeholder="填写负责人或领用人姓名" required>
        </label>
        <label class="field">
          <span>计划交付 / 期望到货日 *</span>
          <input type="date" name="Planned_Date" id="ord-planned-date" value="${escapeHtml(defaultPlanned)}" required>
        </label>
      </div>

      <div class="form-grid">
        <label class="field">
          <span>研发阶段 (Stage)</span>
          <select name="Stage">
            ${['R&D', 'EVT', 'DVT', 'PVT', 'MP'].map(st =>
              `<option value="${st}" ${(srcOrd?.Stage || 'EVT') === st ? 'selected' : ''}>${escapeHtml(st)}</option>`
            ).join('')}
          </select>
        </label>
        ${editOrder ? `
          <label class="field">
            <span>单据状态 (Status)</span>
            <select name="Status">
              ${['Open', 'Partial', 'Done', 'Cancelled'].map(st =>
                `<option value="${st}" ${(srcOrd?.Status || 'Open') === st ? 'selected' : ''}>${st}</option>`
              ).join('')}
            </select>
          </label>
        ` : '<div></div>'}
      </div>

      <div class="form-grid" id="ord-extno-wrap" ${!meta.requireExtNo && !srcOrd?.External_Order_No ? 'hidden' : ''}>
        <label class="field">
          <span>外部合同号 / 正式 PO 单号 ${meta.requireExtNo ? '*' : ''}</span>
          <input name="External_Order_No" id="ord-extno-input" value="${escapeHtml(srcOrd?.External_Order_No || '')}" placeholder="如 SO-202612-01" ${meta.requireExtNo ? 'required' : ''}>
        </label>
        <label class="field">
          <span>合同 / 附件链接（选填）</span>
          <input name="Attachment_URL" type="url" value="${escapeHtml(srcOrd?.Attachment_URL || '')}" placeholder="https://...">
        </label>
      </div>

      <div id="ord-commercial-wrap" class="form-grid" ${!meta.showCommercial ? 'hidden' : ''}>
        <label class="field">
          <span>单据金额（元）</span>
          <input type="number" name="Payment_Amount" min="0" step="0.01" value="${escapeHtml(srcOrd?.Payment_Amount ?? 0)}">
        </label>
        <label class="field">
          <span>开票 / 收票状态</span>
          <select name="Invoice_Status">
            ${['Pending', 'Invoiced', 'Paid', 'Not_Required'].map(st =>
              `<option value="${st}" ${(srcOrd?.Invoice_Status || 'Pending') === st ? 'selected' : ''}>${st}</option>`
            ).join('')}
          </select>
        </label>
        <label class="field">
          <span>预计回款 / 付款日期</span>
          <input type="date" name="Expected_Payment_Date" value="${escapeHtml(srcOrd?.Expected_Payment_Date || '')}">
        </label>
        <label class="field">
          <span>实际回款 / 结清日期</span>
          <input type="date" name="Actual_Payment_Date" value="${escapeHtml(srcOrd?.Actual_Payment_Date || '')}">
        </label>
        <label class="field" style="grid-column:1 / -1;">
          <span>发票号码（选填）</span>
          <input name="Invoice_No" value="${escapeHtml(srcOrd?.Invoice_No || '')}" placeholder="INV-...">
        </label>
      </div>

      <div class="field">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span>物料需求明细行（下拉框实时显示当前在库与可分配余量） *</span>
          <button type="button" id="btn-add-order-line" class="sm">＋ 添加一行物料</button>
        </div>
        <small>⚠️ <strong>硬件可互换性红线</strong>：仅同一物理硬件的配置/校准状态填「规格微变体」；若 PCB 改版不兼容或采购料号不同，请先在主数据新建料号。</small>
        <div id="ord-lines-wrap" style="display:grid;gap:0.45rem;margin-top:0.35rem;">
          ${(srcLines && srcLines.length ? srcLines : [{}]).map(line =>
            renderOrderLineInputRow(data, editOrder ? line : { ...line, Order_Line_ID: '', Fulfilled_Qty: 0 }, invMap)
          ).join('')}
        </div>
        <div class="quick-chips" id="spec-quick-chips">
          <span class="micro-label muted" style="align-self:center;">快捷填入微变体:</span>
          <button type="button" data-spec-chip="标准版">标准版</button>
          <button type="button" data-spec-chip="已校准">已校准</button>
          <button type="button" data-spec-chip="未校准">未校准</button>
          <button type="button" data-spec-chip="组装成品">组装成品</button>
        </div>
      </div>

      <label class="field">
        <span>研发背景 / 分配用途说明 *</span>
        <textarea name="Purpose_Background" placeholder="说明本次寄送背景、联调目标或采购用途" required>${escapeHtml(defaultPurpose)}</textarea>
      </label>

      <div class="dialog-actions">
        <button type="submit" class="primary">${editOrder ? '保存单据修改' : (convertFrom ? '确认转化为正式订单' : '创建单据并写入台账')}</button>
      </div>
    </form>
  `;
}

export function renderOrderLineInputRow(data, line = {}, invMap = null) {
  const map = invMap || computeInventoryModel(data, 'ALL').byItemMap;
  const itemOpts = (data.Item_Master || []).map(i => {
    const entry = map.get(i.Item_ID);
    const onHand = entry ? entry.totalQty : 0;
    const atp = entry ? entry.atpQty : 0;
    const stockTag = entry && entry.reservedQty > 0
      ? `在库 ${onHand} / 可分 ${atp} ${i.Unit || 'pcs'}`
      : `在库 ${onHand} ${i.Unit || 'pcs'}`;
    return `<option value="${escapeHtml(i.Item_ID)}" ${line.Item_ID === i.Item_ID ? 'selected' : ''}>${escapeHtml(i.Item_Name)} (${escapeHtml(i.Part_Number || i.Item_ID)}) · ${escapeHtml(stockTag)}</option>`;
  }).join('');

  const hasFulfilled = parseNum(line.Fulfilled_Qty) > 0;
  return `
    <div class="bom-edit-row order-line-row"
         data-line-id="${escapeHtml(line.Order_Line_ID || '')}"
         data-fulfilled="${escapeHtml(line.Fulfilled_Qty ?? 0)}">
      <select class="ol-item" required>${itemOpts}</select>
      <input class="ol-spec" placeholder="规格微变体 (选填)" value="${escapeHtml(line.Spec_Variant || '')}">
      <input class="ol-qty" type="number" min="1" step="1" value="${escapeHtml(line.Requested_Qty || 1)}" required title="需求数量">
      <button type="button" class="ghost-btn sm btn-del-ol-row" ${hasFulfilled ? 'disabled title="已有收发流水，不可移除"' : 'title="移除"'}>✕</button>
    </div>
  `;
}

export function bindDynamicOrderModal(modalBody, data, onSave) {
  const form = modalBody.querySelector('#new-order-form');
  if (!form) return;

  const isEdit = Boolean(form.dataset.editOrderId);
  const catSel = form.querySelector('#ord-cat-select');
  const ptnSel = form.querySelector('#ord-partner-select');
  const hintEl = form.querySelector('#ord-cat-hint');
  const ptnLabel = form.querySelector('#ord-partner-label');
  const cntWrap = form.querySelector('#ord-contact-wrap');
  const cntLabel = form.querySelector('#ord-contact-label');
  const cntSel = form.querySelector('#ord-contact-select');
  const plannedInput = form.querySelector('#ord-planned-date');
  const extWrap = form.querySelector('#ord-extno-wrap');
  const extInput = form.querySelector('#ord-extno-input');
  const commWrap = form.querySelector('#ord-commercial-wrap');
  const linesWrap = form.querySelector('#ord-lines-wrap');

  const inlineBox = form.querySelector('#inline-contact-box');
  const icName = form.querySelector('#ic-name');
  const icPhone = form.querySelector('#ic-phone');
  const icAddr = form.querySelector('#ic-addr');

  let lastFocusedSpec = linesWrap.querySelector('.ol-spec');

  linesWrap.addEventListener('focusin', e => {
    if (e.target.classList.contains('ol-spec')) lastFocusedSpec = e.target;
  });

  form.querySelector('#spec-quick-chips')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-spec-chip]');
    if (!btn) return;
    const target = lastFocusedSpec || linesWrap.querySelector('.ol-spec');
    if (target) {
      target.value = btn.dataset.specChip;
      target.focus();
    }
  });

  // O2: 切换客户/供应商自动联动过滤联系人并选中该公司默认收件人
  ptnSel.addEventListener('change', () => {
    cntSel.innerHTML = buildPartnerContactOptions(data.Contact_Master || [], ptnSel.value, '');
  });

  // O6: 弹窗内展开/收起「＋新收件人」
  const syncContactRequired = () => {
    const m = ORDER_CATEGORY_META[catSel.value] || ORDER_CATEGORY_META.RD_SAMPLE;
    const hideContact = catSel.value === 'PO_ADHOC' || catSel.value === 'INTERNAL';
    const usingInline = !hideContact && !inlineBox.hidden;
    cntSel.disabled = usingInline;
    cntSel.required = !hideContact && !usingInline && m.requireContact;
    icName.required = usingInline;
    icAddr.required = usingInline;
  };

  form.querySelector('#btn-toggle-inline-contact')?.addEventListener('click', () => {
    inlineBox.hidden = false;
    syncContactRequired();
    icName.focus();
  });

  form.querySelector('#btn-cancel-inline-contact')?.addEventListener('click', () => {
    inlineBox.hidden = true;
    syncContactRequired();
  });

  catSel.addEventListener('change', () => {
    const m = ORDER_CATEGORY_META[catSel.value] || ORDER_CATEGORY_META.RD_SAMPLE;
    hintEl.textContent = m.hint;
    ptnLabel.textContent = m.partnerLabel + ' *';

    const hideContact = catSel.value === 'PO_ADHOC' || catSel.value === 'INTERNAL';
    cntWrap.hidden = hideContact;
    if (hideContact) inlineBox.hidden = true;
    cntLabel.textContent = '收件 / 对接联系人' + (m.requireContact ? ' *' : '');

    if (!isEdit && plannedInput) {
      plannedInput.value = defaultPlannedDateFor(catSel.value);
    }

    extWrap.hidden = !m.requireExtNo;
    extInput.required = m.requireExtNo;
    commWrap.hidden = !m.showCommercial;
    syncContactRequired();
  });

  form.querySelector('#btn-add-order-line').addEventListener('click', () => {
    linesWrap.insertAdjacentHTML('beforeend', renderOrderLineInputRow(data));
    lastFocusedSpec = linesWrap.lastElementChild?.querySelector('.ol-spec') || lastFocusedSpec;
  });

  const removedPersistedLines = [];

  linesWrap.addEventListener('click', e => {
    const delBtn = e.target.closest('.btn-del-ol-row');
    if (delBtn && !delBtn.disabled) {
      if (linesWrap.querySelectorAll('.order-line-row').length > 1) {
        const row = delBtn.closest('.order-line-row');
        if (row.dataset.lineId && parseNum(row.dataset.fulfilled || 0) === 0) {
          removedPersistedLines.push({
            Order_Line_ID: row.dataset.lineId,
            Item_ID: row.querySelector('.ol-item').value,
            Spec_Variant: row.querySelector('.ol-spec').value.trim(),
            Requested_Qty: Math.max(1, parseNum(row.querySelector('.ol-qty').value)),
            Fulfilled_Qty: 0,
            Planned_Date: plannedInput?.value || '',
            Line_Status: 'Cancelled'
          });
        }
        row.remove();
      }
    }
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(form);
    const d = Object.fromEntries(fd.entries());
    const catMeta = ORDER_CATEGORY_META[d.Order_Category] || ORDER_CATEGORY_META.RD_SAMPLE;
    const plannedDate = d.Planned_Date || defaultPlannedDateFor(d.Order_Category);

    const activeLines = Array.from(linesWrap.querySelectorAll('.order-line-row')).map(row => {
      const req = Math.max(1, parseNum(row.querySelector('.ol-qty').value));
      const ful = parseNum(row.dataset.fulfilled || 0);
      return {
        ...(row.dataset.lineId ? { Order_Line_ID: row.dataset.lineId } : {}),
        Item_ID: row.querySelector('.ol-item').value,
        Spec_Variant: row.querySelector('.ol-spec').value.trim(),
        Requested_Qty: req,
        Fulfilled_Qty: ful,
        Planned_Date: plannedDate,
        Line_Status: d.Status === 'Cancelled' ? 'Cancelled' : (ful >= req ? 'Done' : (ful > 0 ? 'Partial' : 'Open'))
      };
    });
    const lines = [...activeLines, ...removedPersistedLines];

    const inlineContact = (!cntWrap.hidden && !inlineBox.hidden && icName.value.trim()) ? {
      Partner_ID: d.Partner_ID,
      Contact_Name: icName.value.trim(),
      Phone: icPhone.value.trim(),
      Shipping_Address: icAddr.value.trim(),
      Is_Default: !(data.Contact_Master || []).some(c => c.Partner_ID === d.Partner_ID)
    } : null;

    const orderPayload = {
      ...(form.dataset.editOrderId ? {
        Order_ID: form.dataset.editOrderId,
        Record_Version: parseNum(form.dataset.recordVersion || 1)
      } : {}),
      Order_Category: d.Order_Category,
      Project_ID: d.Project_ID.trim(),
      Partner_ID: d.Partner_ID,
      Contact_ID: cntWrap.hidden ? '' : (d.Contact_ID || ''),
      Our_DRI: d.Our_DRI.trim(),
      Stage: d.Stage,
      External_Order_No: extWrap.hidden ? '' : (d.External_Order_No || '').trim(),
      Attachment_URL: extWrap.hidden ? '' : (d.Attachment_URL || '').trim(),
      Purpose_Background: d.Purpose_Background.trim(),
      Status: d.Status || 'Open',
      Invoice_Status: commWrap.hidden ? 'Not_Required' : (d.Invoice_Status || 'Pending'),
      Invoice_No: commWrap.hidden ? '' : (d.Invoice_No || '').trim(),
      Expected_Payment_Date: commWrap.hidden ? '' : (d.Expected_Payment_Date || ''),
      Actual_Payment_Date: commWrap.hidden ? '' : (d.Actual_Payment_Date || ''),
      Payment_Amount: commWrap.hidden ? 0 : parseNum(d.Payment_Amount)
    };

    await onSave({
      order: orderPayload,
      lines,
      inlineContact,
      convertFromOrderId: form.dataset.convertFrom || '',
      label: isEdit ? `更新${catMeta.label}` : `创建${catMeta.label}`
    });
  });
}

export function renderNewItemFormHtml(data) {
  const scopes = extractProjectScopes(data);
  return `
    <form id="master-item-form" class="form-stack">
      <div class="form-grid">
        <label class="field">
          <span>标准物料名称 (启用态唯一) *</span>
          <input name="Item_Name" id="new-item-name" placeholder="建议：系列 + 形态 + 世代" required>
          <small id="dup-name-warn" style="color:var(--terracotta)" hidden></small>
        </label>
        <label class="field">
          <span>规范料号 (临时物料可留空)</span>
          <input name="Part_Number" placeholder="共用采购主号可填同一料号">
        </label>
      </div>
      <label class="field">
        <span>别名搜索词 / 跨项目共用料号（斜杠分隔）</span>
        <input name="Alias_Names" placeholder="用于支持多名称与跨项目旧料号秒搜">
      </label>
      <div class="form-grid">
        <label class="field">
          <span>形态分类 *</span>
          <select name="Item_Type">
            <option value="FG">成品 (FG)</option>
            <option value="SEMI" selected>半成品 / 核心模组 (SEMI)</option>
            <option value="RAW">原材料 / 散料辅料 (RAW)</option>
            <option value="DEV_KIT">开发板 / 测试套件 (DEV_KIT)</option>
          </select>
        </label>
        <label class="field">
          <span>计量单位 *</span>
          <input name="Unit" value="pcs" required>
        </label>
      </div>
      <div class="form-grid">
        <label class="field">
          <span>归属项目代号</span>
          <input name="Project_Code" list="item-proj-list" value="${escapeHtml(scopes[0] || 'Common')}">
          <datalist id="item-proj-list">${scopes.map(s => `<option value="${escapeHtml(s)}">`).join('')}</datalist>
        </label>
        <label class="field">
          <span>安全库存预警阈值</span>
          <input type="number" name="Safety_Stock" min="0" step="1" value="5">
        </label>
      </div>
      <label class="check-banner">
        <input type="checkbox" name="Is_Key_Focus" value="1" checked>
        <span><strong>纳入重点物料实时看板</strong>：在首页驾驶舱高亮监控库存水位与缺料预警。</span>
      </label>
      <label class="field">
        <span>备注说明</span>
        <textarea name="Notes" placeholder="记录适用项目、推荐配置批次等"></textarea>
      </label>
      <div class="dialog-actions">
        <button type="submit" class="primary" id="btn-submit-item">保存料号主数据</button>
      </div>
    </form>
  `;
}

export function bindItemDupGuard(modalBody, data) {
  const input = modalBody.querySelector('#new-item-name');
  const warn = modalBody.querySelector('#dup-name-warn');
  const btn = modalBody.querySelector('#btn-submit-item');
  if (!input || !warn) return;
  input.addEventListener('input', () => {
    const dup = findDuplicateActiveItemName(data.Item_Master, input.value);
    if (dup) {
      warn.textContent = `⚠️ 已存在同名启用物料：${dup.Item_Name} (${dup.Item_ID})，请区分世代或直接用批次标签`;
      warn.hidden = false;
      if (btn) btn.disabled = true;
    } else {
      warn.hidden = true;
      if (btn) btn.disabled = false;
    }
  });
}
