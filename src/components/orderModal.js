import {
  escapeHtml,
  extractProjectScopes,
  findDuplicateActiveItemName,
  ORDER_CATEGORY_META,
  parseNum
} from '../model.js';

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

export function renderOrderModalHtml(data, initialCat = 'RD_SAMPLE') {
  const meta = ORDER_CATEGORY_META[initialCat] || ORDER_CATEGORY_META.RD_SAMPLE;
  const scopes = extractProjectScopes(data);
  const partnerOpts = (data.Partner_Master || []).map(p =>
    `<option value="${escapeHtml(p.Partner_ID)}">${escapeHtml(p.Partner_Name)} [${escapeHtml(p.Partner_Type)}]</option>`
  ).join('');
  const contactOpts = `<option value="">— 选择联系人 —</option>` + (data.Contact_Master || []).map(c =>
    `<option value="${escapeHtml(c.Contact_ID)}" data-partner="${escapeHtml(c.Partner_ID)}">${escapeHtml(c.Contact_Name)} (${escapeHtml(c.Role_Title || c.Phone || '')})</option>`
  ).join('');

  return `
    <form id="new-order-form" class="form-stack">
      <div class="form-grid">
        <label class="field">
          <span>单据类型 (Order_Category) *</span>
          <select name="Order_Category" id="ord-cat-select" required>
            ${Object.values(ORDER_CATEGORY_META).map(m =>
              `<option value="${m.code}" ${m.code === initialCat ? 'selected' : ''}>${m.label} (${m.code})</option>`
            ).join('')}
          </select>
        </label>
        <label class="field">
          <span>归属项目 (Project_ID) *</span>
          <input name="Project_ID" list="project-scope-list" value="${escapeHtml(scopes[0] || 'Project-Alpha')}" required>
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
        <label class="field" id="ord-contact-wrap" ${initialCat === 'PO_ADHOC' || initialCat === 'INTERNAL' ? 'hidden' : ''}>
          <span id="ord-contact-label">收件 / 对接联系人 ${meta.requireContact ? '*' : ''}</span>
          <select name="Contact_ID" id="ord-contact-select" ${meta.requireContact ? 'required' : ''}>${contactOpts}</select>
        </label>
      </div>

      <div class="form-grid">
        <label class="field">
          <span>我司负责人 (Our_DRI) *</span>
          <input name="Our_DRI" placeholder="填写负责人或领用人姓名" required>
        </label>
        <label class="field">
          <span>研发阶段 (Stage)</span>
          <select name="Stage">
            <option value="R&D">R&amp;D 预研</option>
            <option value="EVT" selected>EVT 工程验证</option>
            <option value="DVT">DVT 设计验证</option>
            <option value="PVT">PVT 小批试产</option>
            <option value="MP">MP 量产交付</option>
          </select>
        </label>
      </div>

      <div class="form-grid" id="ord-extno-wrap" ${!meta.requireExtNo ? 'hidden' : ''}>
        <label class="field">
          <span>外部合同号 / 正式 PO 单号 *</span>
          <input name="External_Order_No" id="ord-extno-input" placeholder="如 SO-202612-01" ${meta.requireExtNo ? 'required' : ''}>
        </label>
        <label class="field">
          <span>合同 / 附件链接（选填）</span>
          <input name="Attachment_URL" type="url" placeholder="https://...">
        </label>
      </div>

      <div id="ord-commercial-wrap" class="form-grid" ${!meta.showCommercial ? 'hidden' : ''}>
        <label class="field">
          <span>单据金额（元）</span>
          <input type="number" name="Payment_Amount" min="0" step="0.01" value="0">
        </label>
        <label class="field">
          <span>开票 / 收票状态</span>
          <select name="Invoice_Status">
            <option value="Pending">Pending 待开票/待收票</option>
            <option value="Invoiced">Invoiced 已开票</option>
            <option value="Paid">Paid 已回款/已结清</option>
            <option value="Not_Required">Not_Required 无需开票</option>
          </select>
        </label>
        <label class="field">
          <span>预计回款 / 付款日期</span>
          <input type="date" name="Expected_Payment_Date">
        </label>
        <label class="field">
          <span>发票号码（选填）</span>
          <input name="Invoice_No" placeholder="INV-...">
        </label>
      </div>

      <div class="field">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span>物料需求明细行 (支持一单多料) *</span>
          <button type="button" id="btn-add-order-line" class="sm">＋ 添加一行物料</button>
        </div>
        <small>⚠️ <strong>硬件可互换性红线</strong>：仅同一物理硬件的配置/校准状态填「规格微变体」；若 PCB 改版不兼容或采购料号不同，请先在主数据新建料号。</small>
        <div id="ord-lines-wrap" style="display:grid;gap:0.45rem;margin-top:0.35rem;">
          ${renderOrderLineInputRow(data)}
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
        <textarea name="Purpose_Background" placeholder="说明本次寄送背景、联调目标或采购用途" required></textarea>
      </label>

      <div class="dialog-actions">
        <button type="submit" class="primary">创建单据并写入台账</button>
      </div>
    </form>
  `;
}

export function renderOrderLineInputRow(data) {
  const itemOpts = (data.Item_Master || []).map(i =>
    `<option value="${escapeHtml(i.Item_ID)}">${escapeHtml(i.Item_Name)} (${escapeHtml(i.Part_Number || i.Item_ID)})</option>`
  ).join('');
  return `
    <div class="bom-edit-row order-line-row">
      <select class="ol-item" required>${itemOpts}</select>
      <input class="ol-spec" placeholder="规格微变体 (选填)">
      <input class="ol-qty" type="number" min="1" step="1" value="1" required title="需求数量">
      <button type="button" class="ghost-btn sm btn-del-ol-row" title="移除">✕</button>
    </div>
  `;
}

export function bindDynamicOrderModal(modalBody, data, onSave) {
  const form = modalBody.querySelector('#new-order-form');
  if (!form) return;

  const catSel = form.querySelector('#ord-cat-select');
  const hintEl = form.querySelector('#ord-cat-hint');
  const ptnLabel = form.querySelector('#ord-partner-label');
  const cntWrap = form.querySelector('#ord-contact-wrap');
  const cntLabel = form.querySelector('#ord-contact-label');
  const cntSel = form.querySelector('#ord-contact-select');
  const extWrap = form.querySelector('#ord-extno-wrap');
  const extInput = form.querySelector('#ord-extno-input');
  const commWrap = form.querySelector('#ord-commercial-wrap');
  const linesWrap = form.querySelector('#ord-lines-wrap');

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

  catSel.addEventListener('change', () => {
    const m = ORDER_CATEGORY_META[catSel.value] || ORDER_CATEGORY_META.RD_SAMPLE;
    hintEl.textContent = m.hint;
    ptnLabel.textContent = m.partnerLabel + ' *';

    const hideContact = catSel.value === 'PO_ADHOC' || catSel.value === 'INTERNAL';
    cntWrap.hidden = hideContact;
    cntSel.required = !hideContact && m.requireContact;
    cntLabel.textContent = '收件 / 对接联系人' + (m.requireContact ? ' *' : '');

    extWrap.hidden = !m.requireExtNo;
    extInput.required = m.requireExtNo;
    commWrap.hidden = !m.showCommercial;
  });

  form.querySelector('#btn-add-order-line').addEventListener('click', () => {
    linesWrap.insertAdjacentHTML('beforeend', renderOrderLineInputRow(data));
    lastFocusedSpec = linesWrap.lastElementChild?.querySelector('.ol-spec') || lastFocusedSpec;
  });

  linesWrap.addEventListener('click', e => {
    if (e.target.closest('.btn-del-ol-row')) {
      if (linesWrap.querySelectorAll('.order-line-row').length > 1) {
        e.target.closest('.order-line-row').remove();
      }
    }
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(form);
    const d = Object.fromEntries(fd.entries());
    const catMeta = ORDER_CATEGORY_META[d.Order_Category] || ORDER_CATEGORY_META.RD_SAMPLE;
    const lines = Array.from(linesWrap.querySelectorAll('.order-line-row')).map(row => ({
      Item_ID: row.querySelector('.ol-item').value,
      Spec_Variant: row.querySelector('.ol-spec').value.trim(),
      Requested_Qty: Math.max(1, parseNum(row.querySelector('.ol-qty').value)),
      Fulfilled_Qty: 0,
      Planned_Date: todayStr(),
      Line_Status: 'Open'
    }));

    await onSave({
      order: {
        Order_Category: d.Order_Category,
        Project_ID: d.Project_ID.trim(),
        Partner_ID: d.Partner_ID,
        Contact_ID: cntWrap.hidden ? '' : (d.Contact_ID || ''),
        Our_DRI: d.Our_DRI.trim(),
        Stage: d.Stage,
        External_Order_No: extWrap.hidden ? '' : (d.External_Order_No || '').trim(),
        Attachment_URL: extWrap.hidden ? '' : (d.Attachment_URL || '').trim(),
        Purpose_Background: d.Purpose_Background.trim(),
        Status: 'Open',
        Invoice_Status: commWrap.hidden ? 'Not_Required' : (d.Invoice_Status || 'Pending'),
        Invoice_No: commWrap.hidden ? '' : (d.Invoice_No || '').trim(),
        Expected_Payment_Date: commWrap.hidden ? '' : (d.Expected_Payment_Date || ''),
        Actual_Payment_Date: '',
        Payment_Amount: commWrap.hidden ? 0 : parseNum(d.Payment_Amount)
      },
      lines,
      label: `创建${catMeta.label}`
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
