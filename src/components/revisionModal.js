import { escapeHtml } from '../model.js?v=reserve56';
import { businessDate } from '../dispatch.js?v=reserve56';
import { INTERCHANGE_LABELS, revisionImpact, latestRevisionFor } from '../itemRevision.js?v=rev57';
import { lockFormOnce } from '../submitLock.js';

export function openRevisionModal(store, itemId, toast, onDone) {
  const data = store.state.data;
  const oldItem = (data.Item_Master || []).find(i => i.Item_ID === itemId);
  if (!oldItem) { toast('未找到该物料', 'error'); return; }
  const impact = revisionImpact(data, itemId);
  const priorRev = latestRevisionFor(data, itemId);
  const dlg = document.getElementById('modal-dialog');
  if (!dlg) return;

  const parentHtml = impact.parents.length
    ? `<ul style="margin:4px 0 0 16px;padding:0;">${impact.parents.map(p =>
        `<li><code>${escapeHtml(p.Parent_Item_ID)}</code> ${escapeHtml(p.Parent_Name)}（用量 ${p.Qty_Per_Unit}）</li>`
      ).join('')}</ul>`
    : '<span class="muted">暂无上级 BOM 引用此料号</span>';

  dlg.innerHTML = `
    <div class="dialog-header">
      <h3>设计换版 / 升级料号 · ${escapeHtml(oldItem.Item_ID)}</h3>
      <button type="button" class="icon-btn" data-close-modal aria-label="关闭">✕</button>
    </div>
    <form id="revision-form" class="dialog-body" style="display:grid;gap:12px;">
      ${priorRev ? `<div class="callout warn">提示：该料号此前已换版至 <b>${escapeHtml(priorRev.New_Item_ID)}</b>（${escapeHtml(priorRev.New_Item_Name)}，生效日 ${escapeHtml(priorRev.Effective_Date)}）。</div>` : ''}
      <div class="callout info" style="font-size:12.5px;line-height:1.5;">
        <div><b>原物料</b>：<code>${escapeHtml(oldItem.Item_ID)}</code> · ${escapeHtml(oldItem.Item_Name)}（图号：${escapeHtml(oldItem.Drawing_Number || '—')}）</div>
        <div><b>当前余量与未结单</b>：全仓实物 <b>${impact.stockQty}</b> ${escapeHtml(oldItem.Unit || 'pcs')} · 未完结订单行 <b>${impact.openOrders}</b> 条 · 自身 BOM 子件 <b>${impact.ownBomCount}</b> 项</div>
        <div style="margin-top:4px;"><b>上级 BOM 影响面</b>（换版后请逐一人工复核，不自动静默替换）：${parentHtml}</div>
      </div>

      <div class="form-grid">
        <label class="field">
          <span>新版本物料名称 <span class="req-star">*</span></span>
          <input name="New_Item_Name" required value="${escapeHtml(oldItem.Item_Name)} V2" placeholder="如：原名称 V2">
        </label>
        <label class="field">
          <span>新图号 / 版本号</span>
          <input name="New_Drawing_Number" value="${escapeHtml(oldItem.Drawing_Number || '')}" placeholder="新图纸编号">
        </label>
        <label class="field">
          <span>互换结论 <span class="req-star">*</span></span>
          <select name="Interchangeability" required>
            ${Object.entries(INTERCHANGE_LABELS).map(([k, v]) => `<option value="${k}">${escapeHtml(v)}</option>`).join('')}
          </select>
        </label>
        <label class="field">
          <span>生效日期 <span class="req-star">*</span></span>
          <input type="date" name="Effective_Date" required value="${escapeHtml(businessDate())}">
        </label>
        <label class="field">
          <span>经办人 / 设计责任人 <span class="req-star">*</span></span>
          <input data-suggest="dri" name="Operator_ID" required placeholder="输入设计或经办人姓名">
        </label>
      </div>

      <label class="field wide">
        <span>图纸 / 结构 / 电气变更说明 <span class="req-star">*</span></span>
        <textarea name="Change_Summary" required rows="2" placeholder="说明本次不兼容设计变更内容、接口差异及替代限制"></textarea>
      </label>

      <div style="display:flex;flex-wrap:wrap;gap:16px;font-size:13px;">
        ${impact.ownBomCount ? `<label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" name="Copy_Bom" checked> 复制原 BOM（${impact.ownBomCount} 项子件）到新料号作为起点</label>` : ''}
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;"><input type="checkbox" name="Deprecate_Old"> 同时将原料号标记为停用（Deprecated，历史单据仍可查可退）</label>
      </div>

      <div class="dialog-actions">
        <span class="footer-hint">新旧料号独立核算，不改历史流水与旧 BOM</span>
        <button type="button" data-close-modal>取消</button>
        <button type="submit" class="primary">确认创建新版本料号</button>
      </div>
    </form>
  `;

  dlg.querySelectorAll('[data-close-modal]').forEach(btn => btn.addEventListener('click', () => dlg.close()));
  const form = dlg.querySelector('#revision-form');
  lockFormOnce(form, async () => {
    const fd = new FormData(form);
    const payload = {
      Old_Item_ID: itemId,
      New_Item_Name: String(fd.get('New_Item_Name') || '').trim(),
      New_Drawing_Number: String(fd.get('New_Drawing_Number') || '').trim(),
      Interchangeability: String(fd.get('Interchangeability') || 'NONE'),
      Effective_Date: String(fd.get('Effective_Date') || '').trim(),
      Operator_ID: String(fd.get('Operator_ID') || '').trim(),
      Change_Summary: String(fd.get('Change_Summary') || '').trim(),
      Copy_Bom: form.elements.Copy_Bom?.checked || false,
      Deprecate_Old: form.elements.Deprecate_Old?.checked || false
    };
    try {
      const res = await store.mutate('createItemRevision', payload, '设计换版 / 升级料号');
      const created = res.result || res.res || res;
      dlg.close();
      toast(`已创建新版本料号 ${created.item?.Item_ID || ''}${created.copiedBom?.length ? `（已复制 ${created.copiedBom.length} 项 BOM）` : ''}`, 'success');
      if (typeof onDone === 'function') onDone(created);
      return true;
    } catch (err) {
      toast(err.message, 'error');
      return false;
    }
  }, { busyText: '正在创建新版本料号...' });

  if (!dlg.open) dlg.showModal();
}
