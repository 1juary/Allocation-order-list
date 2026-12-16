import { buildIndex, escapeHtml, parseNum } from '../model.js';

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function makeNoteNo() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `DN-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

/**
 * 收集选中的 Order_Line 明细行，生成结构化出货单数据
 */
export function buildDeliveryNotePayload(data, selectedLineIds = []) {
  const idSet = new Set(selectedLineIds);
  const { itemsById, partnersById, contactsById, ordersById } = buildIndex(data);
  const rows = [];

  for (const line of (data?.Order_Line || [])) {
    if (!idSet.has(line.Order_Line_ID)) continue;
    const ord = ordersById[line.Order_ID] || {};
    const it = itemsById[line.Item_ID] || {};
    const ptn = partnersById[ord.Partner_ID] || {};
    const cnt = contactsById[ord.Contact_ID] || {};
    const req = parseNum(line.Requested_Qty);
    const ful = parseNum(line.Fulfilled_Qty);
    const rem = Math.max(0, req - ful);
    rows.push({
      Order_Line_ID: line.Order_Line_ID,
      Order_ID: ord.Order_ID || line.Order_ID || '',
      External_Order_No: ord.External_Order_No || '',
      Project_ID: ord.Project_ID || '',
      Partner_Name: ptn.Partner_Name || ord.Partner_ID || '—',
      Contact_Name: cnt.Contact_Name || '',
      Contact_Phone: cnt.Phone || '',
      Shipping_Address: cnt.Shipping_Address || '',
      Our_DRI: ord.Our_DRI || '',
      Item_ID: line.Item_ID,
      Part_Number: it.Part_Number || '',
      Item_Name: it.Item_Name || line.Item_ID,
      Unit: it.Unit || 'pcs',
      Spec_Variant: line.Spec_Variant || '',
      Planned_Date: line.Planned_Date || '',
      Requested_Qty: req,
      Fulfilled_Qty: ful,
      Plan_Ship_Qty: rem > 0 ? rem : req,
      Notes: line.Notes || ord.Purpose_Background || ''
    });
  }

  // 按计划交期升序，其次按单号排序
  rows.sort((a, b) => {
    const da = a.Planned_Date || '9999-99-99';
    const db = b.Planned_Date || '9999-99-99';
    if (da !== db) return da.localeCompare(db);
    return String(a.Order_ID).localeCompare(String(b.Order_ID));
  });

  const uniq = arr => Array.from(new Set(arr.filter(Boolean)));
  return {
    noteNo: makeNoteNo(),
    printDate: todayIso(),
    rows,
    partners: uniq(rows.map(r => r.Partner_Name)),
    contacts: uniq(rows.map(r => r.Contact_Name ? `${r.Contact_Name}${r.Contact_Phone ? ' ' + r.Contact_Phone : ''}` : '')),
    projects: uniq(rows.map(r => r.Project_ID)),
    extNos: uniq(rows.map(r => r.External_Order_No)),
    orderIds: uniq(rows.map(r => r.Order_ID)),
    dris: uniq(rows.map(r => r.Our_DRI)),
    totalQty: rows.reduce((s, r) => s + r.Plan_Ship_Qty, 0)
  };
}

function renderSprocketHoles() {
  return Array.from({ length: 14 }, () => '<span class="dn-hole"></span>').join('');
}

export function renderDeliveryNoteHtml(data, selectedLineIds = []) {
  const doc = buildDeliveryNotePayload(data, selectedLineIds);
  const minRows = Math.max(doc.rows.length, 6);
  const blankCount = Math.max(0, minRows - doc.rows.length);

  return `
    <div class="dn-toolbar no-print">
      <div class="dn-copy-switch" role="group" aria-label="切换三联纸色">
        <span class="micro-label muted">联次纸色</span>
        <button type="button" class="dn-paper-btn" data-dn-paper="white" aria-pressed="true">第一联 · 存根(白)</button>
        <button type="button" class="dn-paper-btn" data-dn-paper="pink" aria-pressed="false">第二联 · 客户(粉)</button>
        <button type="button" class="dn-paper-btn" data-dn-paper="yellow" aria-pressed="false">第三联 · 回单(黄)</button>
      </div>
      <div class="dn-toolbar-actions">
        <button type="button" class="sm" id="btn-dn-copy-text">📋 复制文本清单</button>
        <button type="button" class="primary sm" id="btn-dn-print">🖨 打印 / 另存 PDF</button>
      </div>
    </div>

    <div class="dn-stage">
      <div class="dn-sheet" id="dn-sheet" data-paper="white">
        <div class="dn-sprocket left" aria-hidden="true">${renderSprocketHoles()}</div>
        <div class="dn-sprocket right" aria-hidden="true">${renderSprocketHoles()}</div>

        <div class="dn-body">
          <!-- 左上角红色仿真印章：仅供内部参考 -->
          <div class="dn-stamp" aria-label="仅供内部参考印章">
            <svg viewBox="0 0 180 76" width="168" height="71" aria-hidden="true">
              <defs>
                <filter id="dn-ink-rough" x="-5%" y="-5%" width="110%" height="110%">
                  <feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves="2" result="noise"/>
                  <feDisplacementMap in="SourceGraphic" in2="noise" scale="1.2" xChannelSelector="R" yChannelSelector="G"/>
                </filter>
              </defs>
              <g filter="url(#dn-ink-rough)">
                <rect x="4" y="4" width="172" height="68" rx="6" fill="none" stroke="#c81e1e" stroke-width="3.2"/>
                <rect x="9" y="9" width="162" height="58" rx="3" fill="none" stroke="#c81e1e" stroke-width="1.2"/>
                <text x="90" y="40" text-anchor="middle" fill="#c81e1e" font-size="22" font-weight="800" letter-spacing="3" font-family="'STKaiti','KaiTi','SimSun','Noto Serif SC',serif">仅供内部参考</text>
                <text x="90" y="58" text-anchor="middle" fill="#c81e1e" font-size="9.5" font-weight="700" letter-spacing="1.6" font-family="monospace">INTERNAL REFERENCE ONLY</text>
              </g>
            </svg>
          </div>

          <header class="dn-header">
            <div class="dn-title-wrap">
              <h2 class="dn-title" contenteditable="true" spellcheck="false" title="点击可临时修改标题">发 货 通 知 单 / 出 货 清 单</h2>
              <div class="dn-subtitle mono">DELIVERY &amp; DISPATCH SCHEDULE · 三联针式预览</div>
            </div>
            <div class="dn-no-box mono">
              <div><strong>单号：</strong>${escapeHtml(doc.noteNo)}</div>
              <div><strong>制单：</strong>${escapeHtml(doc.printDate)}</div>
            </div>
          </header>

          <section class="dn-meta-grid">
            <div><span class="dn-k">收货单位：</span><span class="dn-v" contenteditable="true">${escapeHtml(doc.partners.join(' / ') || '—')}</span></div>
            <div><span class="dn-k">项目归属：</span><span class="dn-v mono" contenteditable="true">${escapeHtml(doc.projects.join(' / ') || '—')}</span></div>
            <div><span class="dn-k">对接/收件：</span><span class="dn-v" contenteditable="true">${escapeHtml(doc.contacts.join('；') || '—')}</span></div>
            <div><span class="dn-k">合同/PO号：</span><span class="dn-v mono" contenteditable="true">${escapeHtml(doc.extNos.join(' / ') || '—')}</span></div>
          </section>

          <table class="dn-table">
            <thead>
              <tr>
                <th style="width:40px;text-align:center;">序号</th>
                <th style="width:120px;">来源单号</th>
                <th>物料名称 / 料号</th>
                <th style="width:150px;">规格 / 备注</th>
                <th style="width:94px;text-align:center;">计划交期</th>
                <th style="width:68px;text-align:right;">发运数</th>
                <th style="width:46px;text-align:center;">单位</th>
              </tr>
            </thead>
            <tbody>
              ${doc.rows.map((r, i) => `
                <tr>
                  <td class="mono" style="text-align:center;">${i + 1}</td>
                  <td class="mono">${escapeHtml(r.Order_ID)}</td>
                  <td>
                    <div class="dn-item-name">${escapeHtml(r.Item_Name)}</div>
                    ${r.Part_Number ? `<div class="dn-item-pn mono">${escapeHtml(r.Part_Number)}</div>` : ''}
                  </td>
                  <td class="mono">${escapeHtml(r.Spec_Variant || '—')}</td>
                  <td class="mono" style="text-align:center;font-weight:600;">${escapeHtml(r.Planned_Date || '待定')}</td>
                  <td class="mono" style="text-align:right;font-weight:700;font-size:13.5px;">${r.Plan_Ship_Qty}</td>
                  <td style="text-align:center;">${escapeHtml(r.Unit)}</td>
                </tr>
              `).join('')}
              ${Array.from({ length: blankCount }, () => `
                <tr class="dn-blank-row">
                  <td>&nbsp;</td><td></td><td></td><td></td><td></td><td></td><td></td>
                </tr>
              `).join('')}
            </tbody>
            <tfoot>
              <tr>
                <td colspan="5" style="text-align:right;font-weight:700;">合计（共 ${doc.rows.length} 项明细，涉及 ${doc.orderIds.length} 笔订单）：</td>
                <td class="mono" style="text-align:right;font-weight:800;font-size:14px;">${doc.totalQty}</td>
                <td style="text-align:center;">件/套</td>
              </tr>
            </tfoot>
          </table>

          <footer class="dn-footer">
            <div class="dn-remark-line">
              <span class="dn-k">发货说明：</span>
              <span class="dn-v" contenteditable="true">请按上述计划交期与数量备货核对，实际发出以最终物流运单为准。</span>
            </div>
            <div class="dn-sign-row">
              <span>制单人：<u contenteditable="true">${escapeHtml(doc.dris.join('/') || '　　　　')}</u></span>
              <span>仓管核对：<u contenteditable="true">　　　　</u></span>
              <span>跟进/签收：<u contenteditable="true">　　　　</u></span>
            </div>
          </footer>
        </div>

        <aside class="dn-side-copy" aria-hidden="true">
          第一联：存根（白）　第二联：客户（粉）　第三联：回单（黄）
        </aside>
      </div>
    </div>
  `;
}

export function bindDeliveryNoteModal(body, data, selectedLineIds = [], onToast) {
  const sheet = body.querySelector('#dn-sheet');
  const doc = buildDeliveryNotePayload(data, selectedLineIds);

  body.querySelectorAll('[data-dn-paper]').forEach(btn => {
    btn.addEventListener('click', () => {
      const paper = btn.dataset.dnPaper || 'white';
      if (sheet) sheet.dataset.paper = paper;
      body.querySelectorAll('[data-dn-paper]').forEach(b =>
        b.setAttribute('aria-pressed', String(b === btn))
      );
    });
  });

  body.querySelector('#btn-dn-print')?.addEventListener('click', () => {
    document.body.classList.add('printing-delivery-note');
    window.print();
    setTimeout(() => document.body.classList.remove('printing-delivery-note'), 300);
  });

  body.querySelector('#btn-dn-copy-text')?.addEventListener('click', async () => {
    const lines = [
      `【发货通知单 · 仅供内部参考】${doc.noteNo} (${doc.printDate})`,
      `收货单位：${doc.partners.join(' / ') || '—'}`,
      doc.extNos.length ? `合同/PO：${doc.extNos.join(' / ')}` : '',
      '--------------------------------',
      ...doc.rows.map((r, i) =>
        `${i + 1}. [${r.Planned_Date || '待定'}] ${r.Item_Name}${r.Spec_Variant ? ` (${r.Spec_Variant})` : ''} × ${r.Plan_Ship_Qty} ${r.Unit}（${r.Order_ID}）`
      ),
      '--------------------------------',
      `合计：${doc.rows.length} 项，共 ${doc.totalQty} 件/套`
    ].filter(Boolean).join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      onToast?.('已复制出货清单文本，可直接粘贴到飞书/微信', 'success');
    } catch (_) {
      onToast?.('当前浏览器限制剪贴板写入，请手动选中复制', 'info');
    }
  });
}
