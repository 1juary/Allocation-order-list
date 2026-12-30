import {helpDot} from './helpDot.js?v=drawer61';
import {grip} from '../rowMove.js';
import { icon } from '../icons.js';
import { escapeHtml as h } from '../model.js';
import { businessDate, dispatchTotals } from '../dispatch.js';
import { printSheet } from './deliveryNoteModal.js';

export function eligibleHandoverLine(o, l) {
  const moved = Number(l.Fulfilled_Qty || 0);
  return o?.Order_Category === 'INTERNAL' &&
    ![o.Status, l.Line_Status].some(s => ['Cancelled', 'Done'].includes(s)) &&
    Number.isFinite(+l.Requested_Qty) && moved >= 0 && +l.Requested_Qty > moved;
}

export function buildHandoverGroups(data, ids, today = businessDate(), keepOrder = false) {
  const index = (rows, key) => new Map((rows || []).map(r => [r[key], r]));
  const orders = index(data.Order_Master, 'Order_ID');
  const lines = index(data.Order_Line, 'Order_Line_ID');
  const items = index(data.Item_Master, 'Item_ID');
  const partners = index(data.Partner_Master, 'Partner_ID');
  const groups = new Map();

  for (const id of new Set(ids)) {
    const l = lines.get(id);
    const o = orders.get(l?.Order_ID);
    const item = items.get(l?.Item_ID);
    if (!l || !o || !item?.Item_Name || !eligibleHandoverLine(o, l)) {
      throw Error('内部领用明细已关闭或资料不全，请核对 ' + id);
    }
    const target = partners.get(o.Partner_ID)?.Partner_Name || o.Partner_ID || '内部实验室';
    const dri = o.Our_DRI || '';
    const groupKey = `${target}::${dri}`;
    const moved = Number(l.Fulfilled_Qty || 0);
    const qty = +l.Requested_Qty - moved;
    const date = String(l.Planned_Date || '').trim() || today;
    if (!groups.has(groupKey)) groups.set(groupKey, []);
    groups.get(groupKey).push({
      target,
      dri,
      project: o.Project_ID || '',
      orderId: o.Order_ID,
      purpose: o.Purpose_Background || '',
      name: item.Item_Name,
      part: [l.Item_ID,item.Drawing_Number].filter(Boolean).join(' · '),
      spec: l.Spec_Variant || '',
      requested: +l.Requested_Qty,
      moved,
      qty,
      unit: item.Unit || 'pcs',
      date
    });
  }

  if (keepOrder) return [...groups.values()];
  return [...groups.values()].map(rows =>
    rows.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.orderId).localeCompare(String(b.orderId)))
  );
}

export function handoverMessage(rows) {
  const first = rows[0];
  const receiver = [first.target, first.dri].filter(Boolean).join(' · ');
  return [
    `【内部物料移交清单】接收方：${receiver}`,
    ...rows.map((r, i) => [
      `${i + 1}.`,
      r.orderId,
      r.name,
      r.part,
      r.spec ? `(${r.spec})` : '',
      `× ${r.qty} ${r.unit}`,
      `计划 ${r.date}`
    ].filter(Boolean).join(' ')),
    `合计 ${rows.length} 项（${dispatchTotals(rows)}），请现场核对数量并签收确认。`
  ].join('\n');
}

export function renderHandoverSheet(rows, today) {
  const first = rows[0];
  const projects = [...new Set(rows.map(r => r.project).filter(Boolean))].join(' / ') || '—';
  const purposes = [...new Set(rows.map(r => r.purpose).filter(Boolean))].join('；') || '内部研发/测试领用移交';
  return `<section class="dn-sheet">
    <div class="dispatch-head">
      <strong>${first.from?'未过账':'内部移交'}</strong>
      <div><h2>${first.from?'内部物料调拨单':'内部物料移交单'}</h2>Internal Material Handover Note</div>
      <span>${h(today)}</span>
    </div>
    <div class="dispatch-meta">
      <div>接收部门 / 库位　<strong contenteditable="true">${h(first.target)}</strong>${first.dri ? `（领用人：${h(first.dri)}）` : ''}</div>
      <div>移出库位　<strong contenteditable="true">${h(first.from||'主仓库')}</strong>${first.operator?'　经办人：'+h(first.operator):''}　｜　项目　${h(projects)}　｜　${rows.length} 项 · 合计 ${h(dispatchTotals(rows))}</div>
    </div>
    <table class="dn-table" style="width:100%">
      <thead>
        <tr>
          <th style="width:6%;text-align:center;">序号</th>
          <th style="width:15%">来源领用单</th>
          <th style="width:31%">物料名称 / 料号·图号 / 规格</th>
          <th style="width:13%;text-align:center;">计划移交日</th>
          <th style="width:10%;text-align:right;">本次移交</th>
          <th style="width:8%;text-align:center;">单位</th>
          <th style="width:17%;text-align:center;">现场清点核对</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map((r, idx) => `<tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td>${h(r.orderId)}</td>
          <td>${[r.name, r.part, r.spec].filter(Boolean).map(x => h(x)).join('<br>')}</td>
          <td style="text-align:center;">${h(r.date)}</td>
          <td style="text-align:right;"><strong>${r.qty}</strong></td>
          <td style="text-align:center;">${h(r.unit)}</td>
          <td style="text-align:center;color:#888;">□ 数量无误</td>
        </tr>`).join('')}
      </tbody>
    </table>
    <footer>
      <div>移交用途说明：<span contenteditable="true">${h(purposes)}</span></div>
      <p style="margin-top:14px;">移出方（仓库/经手人）__________________　　接收方（领用人）__________________　　日期 ______________</p>
    </footer>
  </section>`;
}

export function openHandoverNote(store, open, toast, ids, keepOrder = false) {
  const today = businessDate();
  const groups = buildHandoverGroups(store.state.data, ids, today, keepOrder);
  const drafts = new Map();

  open('INTERNAL HANDOVER', '内部物料移交单 · 可打印 PDF', `<div id="dispatch-editor">
    <div class="dn-toolbar">
      <select data-lookup="group" aria-label="接收方分组" data-group>
        ${groups.map((rows, i) => `<option value="${i}">${i + 1}/${groups.length}　${h(rows[0].target)}${rows[0].dri ? ' · ' + h(rows[0].dri) : ''} · ${rows.length} 项</option>`).join('')}
      </select>
      <button type="button" data-copy>${icon('copy')} 复制交接清单</button>
      <button type="button" class="primary" data-print>${icon('print')} 打印移交单 / PDF</button>
    </div>
    <label class="field"><span>内部交接通知文本 ${helpDot('微信 / 飞书可直接粘贴，支持临时编辑')}</span><textarea rows="5"></textarea></label>
    <details class="optional-group"><summary>调整打印顺序</summary><div class="paper-sort"></div></details><div class="dn-stage"></div>
  </div>`, body => {
    const q = s => body.querySelector(s);
    const grpSel = q('[data-group]');
    const box = q('textarea');

    function show() {
      const idx = Number(grpSel.value || 0);
      const rows = groups[idx];
      const sort=q('.paper-sort');
      sort.innerHTML=rows.map(r=>`<div data-movable="">${grip("移动打印明细")}${h([r.name,r.spec,r.po||r.orderId].filter(Boolean).join(' · '))}</div>`).join('');
      sort.onmoveRows=({detail:{from,to}})=>{
        rows.splice(to,0,rows.splice(from,1)[0]);
        show();
      };
      box.value = drafts.get(idx) ?? handoverMessage(rows);
      q('.dn-stage').innerHTML = renderHandoverSheet(rows, today);
    }

    q('.paper-sort').addEventListener('rowsmoved',e=>e.currentTarget.onmoveRows(e));
    box.oninput = () => drafts.set(Number(grpSel.value || 0), box.value);
    grpSel.onchange = show;
    q('[data-copy]').onclick = async () => {
      try {
        await navigator.clipboard.writeText(box.value);
        toast('已复制内部交接清单文本', 'success');
      } catch {
        box.select();
        toast('请按 Ctrl+C 复制选中内容', 'info');
      }
    };
    q('[data-print]').onclick = () => printSheet(q('.dn-stage'));
    show();
  });
}
