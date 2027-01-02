import { activePoLines, poMetrics } from '../customerPO.js?v=r7cpo1';
import { escapeHtml, parseNum } from '../model.js?v=prep1';
import { lockFormOnce } from '../submitLock.js';
import { icon } from '../icons.js';
import { businessDate } from '../dispatch.js';

export function renderCustomerPOLineRow(data, line = {}) {
  const items = (data.Item_Master || []).filter(i => i.Item_Type !== 'KIT' && i.Status !== 'Deprecated' || i.Item_ID === line.Item_ID);
  const itemLabel = i => [i.Item_ID, i.Item_Name, i.Drawing_Number].filter(Boolean).join(' · ');
  const selectedItem = items.find(i => i.Item_ID === line.Item_ID);
  const selectedLabel = selectedItem ? itemLabel(selectedItem) : '';
  return `<div class="cpo-line-row" data-po-line-id="${escapeHtml(line.PO_Line_ID || '')}">
    <select data-lookup="item" class="cpo-item${selectedLabel ? '' : ' is-placeholder'}" aria-label="白名单物料" title="${escapeHtml(selectedLabel)}" required><option value="">选择允许出货的物料</option>${items.map(i => `<option value="${escapeHtml(i.Item_ID)}" ${i.Item_ID === line.Item_ID ? 'selected' : ''}>${escapeHtml(itemLabel(i))}</option>`).join('')}</select>
    <input class="cpo-qty" aria-label="授权数量" type="number" min="1" step="1" value="${escapeHtml(line.Ordered_Qty || 1)}" required>
    <input class="cpo-date" aria-label="计划交付日期" type="date" value="${escapeHtml(line.Planned_Date || '')}">
    <input class="cpo-notes" aria-label="物料备注" placeholder="备注（选填）" value="${escapeHtml(line.Notes || '')}">
    <button type="button" class="ghost-btn sm cpo-remove-line" aria-label="移除白名单行">${icon('close')}</button>
  </div>`;
}

export function renderCustomerPOFormHtml(data, options = {}) {
  const edit = options.editPo || null;
  const type = edit?.PO_Type || options.type || 'FORMAL';
  const companyId = edit?.Company_ID || options.companyId || '';
  const companies = (data.Partner_Master || []).filter(p => ['Customer', 'Both'].includes(p.Partner_Type) && String(p.Is_Archived).toLowerCase() !== 'true');
  const lines = edit ? activePoLines(data, edit.PO_ID)
    : (options.lines?.length ? options.lines
      : (options.prefillLines?.length ? options.prefillLines : [{ Item_ID: options.prefillItemId || '', Ordered_Qty: options.prefillQty || 1, Planned_Date: options.prefillDate || '' }]));
  const formalTargets = (data.Customer_PO || []).filter(p => p.PO_Type === 'FORMAL' && p.Status === 'Active');
  const defaultRef = edit?.Reference_PO_ID || options.referencePoId || '';
  return `<form id="customer-po-form" class="form-stack cpo-form" data-edit-po-id="${escapeHtml(edit?.PO_ID || '')}" data-record-version="${escapeHtml(edit?.Record_Version || '')}" data-po-type="${escapeHtml(type)}">
    <div class="cpo-type-banner ${type === 'TEMP' ? 'temp' : ''}" role="status">
      <span class="cpo-type-mark" aria-hidden="true">${icon(type === 'FORMAL' ? 'orders' : 'plus')}</span>
      <div><strong>${type === 'FORMAL' ? '正式 PO' : '临时订单 TMP'}</strong><span>${type === 'FORMAL' ? '已签约客户承诺，授权数量为出货上限。' : '独立占用配额、不计入正式合同完成率，短号自动生成。'}</span></div>
    </div>
    <section class="cpo-card">
      <header class="cpo-card-head"><div><h3>基础信息</h3><p>确认签约公司与项目归属</p></div><span class="cpo-kind-tag ${type === 'TEMP' ? 'temp' : ''}">${type === 'FORMAL' ? '已签约' : '待补签'}</span></header>
      <div class="form-grid cpo-basic-grid">
        <label class="field"><span>归属公司 *</span><select name="Company_ID" id="cpo-company" required ${edit ? 'disabled' : ''}><option value="">选择客户公司</option>${companies.map(p => `<option value="${escapeHtml(p.Partner_ID)}" ${p.Partner_ID === companyId ? 'selected' : ''}>${escapeHtml(p.Partner_Name)}</option>`).join('')}</select></label>
        <label class="field"><span>${type === 'TEMP' ? '关联项目（选填）' : '归属项目 *'}</span><input name="Project_ID" id="cpo-project" list="cpo-project-list" value="${escapeHtml(edit?.Project_ID || options.projectId || '')}" placeholder="选择或填写项目" ${type === 'FORMAL' ? 'required' : ''}><datalist id="cpo-project-list">${[...new Set((data.Order_Master || []).map(o => o.Project_ID).filter(Boolean))].map(v => `<option value="${escapeHtml(v)}"></option>`).join('')}</datalist></label>
      </div>
      <div class="cpo-field-stack">
        ${type === 'FORMAL' ? `<label class="field"><span>正式合同号 / 客户 PO 号 *</span><input name="PO_No" id="cpo-no" value="${escapeHtml(edit?.PO_No || options.poNo || '')}" placeholder="输入客户正式 PO 或合同编号" required autocomplete="off"></label>` : `<div class="cpo-temp-note"><div><span class="micro-label">系统短号</span><strong>${escapeHtml(edit?.PO_No || options.tempNo || '保存后自动生成 TMP 短号')}</strong><p>可参考一张同公司正式 PO 作为线索；弱引用不影响归属、配额或合并。</p></div><label class="field"><span>参考正式 PO（选填弱引用）</span><select name="Reference_PO_ID" id="cpo-reference"><option value="">不参考指定 PO</option>${formalTargets.map(p => `<option value="${escapeHtml(p.PO_ID)}" data-company="${escapeHtml(p.Company_ID)}" ${p.PO_ID === defaultRef ? 'selected' : ''}>${escapeHtml(p.PO_No)} · ${escapeHtml((data.Partner_Master || []).find(c => c.Partner_ID === p.Company_ID)?.Partner_Name || p.Company_ID)}</option>`).join('')}</select></label></div>`}
        <label class="field"><span>用途 / 背景</span><textarea name="Purpose_Background" rows="2" placeholder="记录客户约定、交付背景或待补签说明">${escapeHtml(edit?.Purpose_Background || options.purpose || '')}</textarea></label>
        <label class="field"><span>合同 / 凭证链接（选填）</span><input name="Attachment_URL" type="url" value="${escapeHtml(edit?.Attachment_URL || '')}" placeholder="https://..."></label>
      </div>
    </section>
    <section class="cpo-card cpo-whitelist-card">
      <header class="cpo-card-head"><div><h3>物料白名单与授权量 *</h3><p>同一物料仅保留一行；已占用或已发数量不可降额或移除。</p></div><button type="button" class="sm cpo-add-line" id="btn-add-cpo-line">${icon('plus')} 添加物料</button></header>
      <div class="cpo-lines-head" aria-hidden="true"><span>物料</span><span>授权量</span><span>计划交期</span><span>备注</span><span></span></div>
      <div id="cpo-lines" class="cpo-lines">${lines.map(l => renderCustomerPOLineRow(data, l)).join('')}</div>
    </section>
    <div class="dialog-actions cpo-dialog-actions"><span class="cpo-action-hint">${type === 'FORMAL' ? '正式合同额度用于约束出货占用与待排余量。' : 'TMP 独立统计，补签后再转正或并入正式 PO。'}</span><div class="cpo-action-buttons"><button type="button" data-close="modal-dialog">取消</button><button type="submit" class="primary">${edit ? '保存 PO 修改' : `创建${type === 'FORMAL' ? '正式 PO' : '临时订单'}`}</button></div></div>
  </form>`;
}

export function bindCustomerPOForm(form, data, { onSave }) {
  if (!form) return;
  const type = form.dataset.poType;
  const company = form.querySelector('#cpo-company');
  const reference = form.querySelector('#cpo-reference');
  const lines = form.querySelector('#cpo-lines');
  const syncReference = () => {
    if (!reference) return;
    for (const opt of reference.options) if (opt.value) opt.hidden = opt.dataset.company !== company.value;
    if (reference.selectedOptions[0]?.hidden) reference.value = '';
  };
  company?.addEventListener('change', syncReference);
  syncReference();
  const used=new Map(form.dataset.editPoId ? poMetrics(data,form.dataset.editPoId).lines.map(line=>[line.PO_Line_ID,line.committed]) : []);
  const syncItemChoices = () => {
    const rows = [...lines.querySelectorAll('.cpo-line-row')];
    for (const row of rows) {
      const select = row.querySelector('.cpo-item');
      if (!select) continue;
      const committed=used.get(row.dataset.poLineId)||0;
      const qty=row.querySelector('.cpo-qty');
      qty.min=String(Math.max(1,committed));
      if(committed){
        select.disabled=true;
        row.querySelector('.cpo-remove-line').disabled=true;
        let label=row.querySelector('.cpo-committed');
        if(!label){label=document.createElement('small');label.className='cpo-committed';label.style.gridColumn='1 / -1';row.append(label);}
        label.textContent='已占用或发出 '+committed+'，授权量最低 '+committed+'，不能换料或移除';
      }
      select.dataset.lastItem=select.value;
      const usedByOthers = new Set(rows.filter(other => other !== row).map(other => other.querySelector('.cpo-item')?.value).filter(Boolean));
      for (const option of select.options) {
        if (!option.value) continue;
        const duplicate = usedByOthers.has(option.value) && option.value !== select.value;
        option.disabled = duplicate;
        option.hidden = duplicate;
      }
      select.classList.toggle('is-placeholder', !select.value);
      select.title = select.value ? (select.selectedOptions[0]?.textContent || '').trim() : '';
    }
  };
  form.querySelector('#btn-add-cpo-line')?.addEventListener('click', () => { lines.insertAdjacentHTML('beforeend', renderCustomerPOLineRow(data, {})); syncItemChoices(); });
  lines.addEventListener('change', e => {
    const sel=e.target;
    if(!sel.matches('.cpo-item'))return;
    if(sel.dataset.lastItem && sel.dataset.lastItem!==sel.value && !form.dataset.restoringDraft){
      const row=sel.closest('.cpo-line-row');
      if(!confirm('换料将重置原授权数量、交期和备注，继续吗？')){sel.value=sel.dataset.lastItem;return;}
      row.querySelector('.cpo-qty').value='1';
      row.querySelector('.cpo-date').value='';
      row.querySelector('.cpo-notes').value='';
    }
  });
  lines.addEventListener('change', e => { if (e.target.matches('.cpo-item')) syncItemChoices(); });
  lines.addEventListener('click', e => {
    const btn = e.target.closest('.cpo-remove-line');
    if (!btn) return;
    const rows = lines.querySelectorAll('.cpo-line-row');
    if (rows.length === 1) { rows[0].querySelector('.cpo-item').value = ''; rows[0].querySelector('.cpo-qty').value = '1'; rows[0].querySelector('.cpo-date').value=''; rows[0].querySelector('.cpo-notes').value=''; syncItemChoices(); return; }
    btn.closest('.cpo-line-row').remove();
    syncItemChoices();
  });
  syncItemChoices();
  lockFormOnce(form, async () => {
    if (!form.reportValidity()) return false;
    const fd = Object.fromEntries(new FormData(form).entries());
    const rows = [...lines.querySelectorAll('.cpo-line-row')].map(row => ({
      ...(row.dataset.poLineId ? { PO_Line_ID: row.dataset.poLineId } : {}),
      Item_ID: row.querySelector('.cpo-item').value,
      Ordered_Qty: row.querySelector('.cpo-qty').valueAsNumber,
      Planned_Date: row.querySelector('.cpo-date').value,
      Notes: row.querySelector('.cpo-notes').value.trim(),
      Line_Status: 'Active'
    })).filter(l => l.Item_ID);
    if (!rows.length || new Set(rows.map(l => l.Item_ID)).size !== rows.length || rows.some(l => !Number.isSafeInteger(l.Ordered_Qty) || l.Ordered_Qty <= 0)) {
      alert('请填写至少一项物料；同一物料不能重复，授权数量必须是正整数。');
      return false;
    }
    const editId = form.dataset.editPoId;
    return onSave({
      po: {
        ...(editId ? { PO_ID: editId, Record_Version: parseNum(form.dataset.recordVersion || 1) } : {}),
        PO_Type: type,
        Company_ID: editId ? (data.Customer_PO || []).find(p => p.PO_ID === editId)?.Company_ID : fd.Company_ID,
        ...(type === 'FORMAL' ? { PO_No: String(fd.PO_No || '').trim() } : { Reference_PO_ID: fd.Reference_PO_ID || '' }),
        Project_ID: String(fd.Project_ID || '').trim(), Purpose_Background: String(fd.Purpose_Background || '').trim(),
        Attachment_URL: String(fd.Attachment_URL || '').trim()
      },
      lines: rows
    });
  }, { busyText: '正在保存客户 PO...' });
}

function previewHtml(data, sourceIds, targetId) {
  const itemsById = new Map((data.Item_Master || []).map(i => [i.Item_ID, i]));
  const map = new Map();
  if (targetId) for (const l of activePoLines(data, targetId)) map.set(l.Item_ID, { item: l.Item_ID, before: parseNum(l.Ordered_Qty), add: 0 });
  for (const id of sourceIds) for (const l of activePoLines(data, id)) {
    const row = map.get(l.Item_ID) || { item: l.Item_ID, before: 0, add: 0 };
    row.add += parseNum(l.Ordered_Qty); map.set(l.Item_ID, row);
  }
  if (!map.size) return '<div class="po-empty-line">请选择至少一张临时订单预览差异</div>';
  return `<table class="cpo-preview"><thead><tr><th>物料</th><th>目标原授权</th><th>转入</th><th>合并后</th></tr></thead><tbody>${[...map.values()].map(r => {
    const it = itemsById.get(r.item);
    const label = it?.Item_Name ? `<strong>${escapeHtml(it.Item_Name)}</strong> <small class="mono muted">${escapeHtml(r.item)}</small>` : `<span class="mono">${escapeHtml(r.item)}</span>`;
    return `<tr><td>${label}</td><td>${r.before}</td><td>+${r.add}</td><td><strong>${r.before + r.add}</strong></td></tr>`;
  }).join('')}</tbody></table>`;
}

export function renderConversionFormHtml(data, sourcePoId) {
  const source = (data.Customer_PO || []).find(p => p.PO_ID === sourcePoId);
  const peers = (data.Customer_PO || []).filter(p => p.Company_ID === source.Company_ID && p.PO_Type === 'TEMP' && p.Status === 'Active');
  const targets = (data.Customer_PO || []).filter(p => p.Company_ID === source.Company_ID && p.PO_Type === 'FORMAL' && p.Status === 'Active');
  const company = (data.Partner_Master || []).find(p => p.Partner_ID === source.Company_ID);
  return `<form id="customer-po-convert-form" class="form-stack cpo-convert-form" data-source="${escapeHtml(sourcePoId)}" data-company="${escapeHtml(source.Company_ID)}">
    <div class="cpo-type-banner temp" role="status"><span class="cpo-type-mark" aria-hidden="true">${icon('refresh')}</span><div><strong>${escapeHtml(company?.Partner_Name || source.Company_ID)} · 临时单转正</strong><span>只处理同一家公司下的有效 TMP。原单、ORD 与正式账之间的迁移会留下变更记录。</span></div></div>
    <section class="cpo-card"><header class="cpo-card-head"><div><h3>来源与去向</h3><p>先选择要处理的 TMP，再决定保留为独立正式单或合并。</p></div><span class="cpo-kind-tag temp">待补签</span></header>
      <fieldset class="cpo-choice-group"><legend>来源临时订单</legend><div class="cpo-choice-list">${peers.map(p => `<label class="cpo-choice"><input type="checkbox" name="cpoSource" value="${escapeHtml(p.PO_ID)}" ${p.PO_ID === sourcePoId ? 'checked' : ''}><span><b class="mono">${escapeHtml(p.PO_No)}</b><small>${escapeHtml(p.Project_ID || '项目待定')} · ${poMetrics(data, p.PO_ID).ordered} 件授权</small></span></label>`).join('')}</div></fieldset>
      <fieldset class="cpo-choice-group"><legend>处理方式</legend><div class="cpo-choice-list">
        <label class="cpo-choice"><input type="radio" name="cpoMode" value="promote" checked><span><b>独立转正为一张正式 PO</b><small>仅选一张 TMP；内部编号、ORD 和历史不断开。</small></span></label>
        <label class="cpo-choice"><input type="radio" name="cpoMode" value="combine-new"><span><b>多张合并，补签成一张新正式 PO</b><small>所选 TMP 的数量汇总到新正式单。</small></span></label>
        <label class="cpo-choice"><input type="radio" name="cpoMode" value="combine-existing"><span><b>并入已有正式 PO</b><small>增加目标白名单授权量，并转入对应 ORD。</small></span></label>
      </div></fieldset>
    </section>
    <section class="cpo-card"><header class="cpo-card-head"><div><h3>正式合同信息</h3><p>独立转正或新建正式单时填写客户给出的正式编号。</p></div></header>
      <div id="cpo-target-existing" hidden><label class="field"><span>目标正式 PO *</span><select name="Target_PO_ID"><option value="">选择同公司正式 PO</option>${targets.map(p => `<option value="${escapeHtml(p.PO_ID)}">${escapeHtml(p.PO_No)} · ${escapeHtml(p.Project_ID || '')}</option>`).join('')}</select></label></div>
      <div class="form-grid cpo-basic-grid"><label class="field" id="cpo-official-wrap"><span>正式合同号 / 客户 PO 号 *</span><input name="Official_PO_No" placeholder="客户给出的正式编号"></label><label class="field" id="cpo-convert-project-wrap"><span>归属项目 *</span><input name="Project_ID" list="cpo-convert-projects" value="${escapeHtml(source.Project_ID || '')}" placeholder="选择或填写项目"><datalist id="cpo-convert-projects">${[...new Set([...(peers.map(p => p.Project_ID)), ...(data.Order_Master || []).map(o => o.Project_ID)].filter(Boolean))].map(v => `<option value="${escapeHtml(v)}"></option>`).join('')}</datalist></label></div>
    </section>
    <section class="cpo-card cpo-preview-box"><header class="cpo-card-head"><div><h3>合并差异预览</h3><p>确认转入后各物料的授权上限，再提交事务。</p></div></header><div id="cpo-convert-preview" class="cpo-preview-scroll">${previewHtml(data, [sourcePoId], '')}</div></section>
    <div class="dialog-actions cpo-dialog-actions"><span class="cpo-action-hint">确认后会同步处理来源 TMP、相关 ORD 和履约归属。</span><div class="cpo-action-buttons"><button type="button" data-close="modal-dialog">取消</button><button type="submit" class="primary">确认转正 / 合并</button></div></div>
  </form>`;
}

export function bindConversionForm(form, data, { onSave }) {
  if (!form) return;
  const mode = () => form.querySelector('[name="cpoMode"]:checked')?.value || 'promote';
  const selected = () => [...form.querySelectorAll('[name="cpoSource"]:checked')].map(i => i.value);
  const targetSel = form.querySelector('[name="Target_PO_ID"]');
  const sync = () => {
    const m = mode();
    form.querySelector('#cpo-target-existing').hidden = m !== 'combine-existing';
    targetSel.required = m === 'combine-existing';
    const official = form.querySelector('#cpo-official-wrap'); official.hidden = m === 'combine-existing';
    official.querySelector('input').required = m !== 'combine-existing';
    const projectWrap = form.querySelector('#cpo-convert-project-wrap'); projectWrap.hidden = m === 'combine-existing';
    projectWrap.querySelector('input').required = m !== 'combine-existing';
    if (m === 'promote') {
      const boxes = [...form.querySelectorAll('[name="cpoSource"]')]; const first = boxes.find(i => i.checked);
      boxes.forEach(i => { i.disabled = i !== first; });
    } else form.querySelectorAll('[name="cpoSource"]').forEach(i => { i.disabled = false; });
    form.querySelector('#cpo-convert-preview').innerHTML = previewHtml(data, selected(), m === 'combine-existing' ? targetSel.value : '');
  };
  form.addEventListener('change', sync); sync();
  lockFormOnce(form, async () => {
    if (!form.reportValidity()) return false;
    const m = mode(), ids = selected();
    if (!ids.length || (m === 'promote' && ids.length !== 1)) { alert('独立转正只能选择一张 TMP；合并至少选择一张。'); return false; }
    const fd = Object.fromEntries(new FormData(form).entries());
    return onSave({
      mode: m === 'promote' ? 'promote' : 'combine', sourcePoIds: ids,
      ...(m === 'combine-existing' ? { targetPoId: fd.Target_PO_ID } : { officialPoNo: String(fd.Official_PO_No || '').trim(), projectId: String(fd.Project_ID || '').trim() })
    });
  }, { busyText: '正在迁移临时订单...' });
}
