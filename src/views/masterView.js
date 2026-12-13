import {
  buildIndex,
  computeInventoryModel,
  escapeHtml,
  ITEM_TYPE_META,
  matchesScope
} from '../model.js';

export function renderMasterView(data, state) {
  const scope = state.scope || 'ALL';
  const q = (state.filters.masterQuery || '').trim().toLowerCase();
  const { itemsById, bomByParent } = buildIndex(data);
  const inv = computeInventoryModel(data, 'ALL');

  const items = (data.Item_Master || []).filter(it => {
    if (scope !== 'ALL' && !matchesScope(it.Project_Code, scope)) return false;
    if (q) {
      const hay = `${it.Item_ID} ${it.Part_Number || ''} ${it.Item_Name} ${it.Alias_Names || ''} ${it.Project_Code || ''} ${it.Notes || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const recipes = (data.BOM_Recipe || []).filter(b => {
    if (scope === 'ALL') return true;
    const parent = itemsById[b.Parent_Item_ID];
    return parent && matchesScope(parent.Project_Code, scope);
  });

  return `
    <section class="panel">
      <header class="panel-head">
        <div class="panel-title-wrap">
          <span class="section-chip">ITEM-MASTER</span>
          <h2>物料主数据字典 (${items.length})</h2>
        </div>
        <div class="panel-controls">
          <input id="master-q" type="search" placeholder="检索料号 / 标准名 / 别名 / 项目..." value="${escapeHtml(state.filters.masterQuery || '')}">
          <button type="button" id="btn-add-bom">＋ 新增 BOM 关系</button>
          <button type="button" id="btn-add-item" class="primary">＋ 新增料号</button>
        </div>
      </header>
      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>主键 / 规范料号</th>
              <th>标准名称与别名映射</th>
              <th>形态分类</th>
              <th>归属项目</th>
              <th>实时库存 / 安全阈值</th>
              <th>BOM 结构</th>
              <th>状态 / 备注</th>
            </tr>
          </thead>
          <tbody>
            ${items.map(it => {
              const tm = ITEM_TYPE_META[it.Item_Type] || { label: it.Item_Type, tone: 'carbon' };
              const stock = inv.byItemMap.get(it.Item_ID);
              const bomCount = (bomByParent[it.Item_ID] || []).length;
              const isFocus = it.Is_Key_Focus === true || String(it.Is_Key_Focus).toUpperCase() === 'TRUE';
              return `
                <tr class="clickable-row" data-inspect-kind="item" data-inspect-id="${escapeHtml(it.Item_ID)}">
                  <td class="mono">
                    <strong>${escapeHtml(it.Part_Number || '— (无正式号)')}</strong>
                    <div class="muted" style="font-size:11px;">${escapeHtml(it.Item_ID)}</div>
                  </td>
                  <td>
                    <div><strong>${escapeHtml(it.Item_Name)}</strong></div>
                    ${it.Alias_Names ? `<div class="muted" style="font-size:11.5px;">别名: ${escapeHtml(it.Alias_Names)}</div>` : ''}
                  </td>
                  <td><span class="tag" data-tone="${tm.tone}">${escapeHtml(tm.label)}</span> <span class="mono muted">${escapeHtml(it.Unit || 'pcs')}</span></td>
                  <td class="mono">${escapeHtml(it.Project_Code || 'Common')}</td>
                  <td class="mono">
                    <strong>${stock ? stock.totalQty : 0}</strong> / 阈值 ${escapeHtml(it.Safety_Stock ?? 0)}
                    ${isFocus ? ` <span class="tag" data-tone="signal">重点</span>` : ''}
                  </td>
                  <td>
                    ${bomCount ? `<span class="tag" data-tone="cobalt">${bomCount} 项子件</span>` : '<span class="muted">—</span>'}
                  </td>
                  <td style="max-width:15rem;">
                    <span class="tag" data-tone="${it.Status === 'Deprecated' ? 'terracotta' : 'sage'}">${escapeHtml(it.Status || 'Active')}</span>
                    <span class="muted" style="font-size:11.8px;margin-left:0.3rem;">${escapeHtml(it.Notes || '')}</span>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </section>

    <section class="panel">
      <header class="panel-head">
        <div class="panel-title-wrap">
          <span class="section-chip">BOM-RECIPE</span>
          <h2>轻量组装配方表 (${recipes.length})</h2>
        </div>
        <span class="muted" style="font-size:12px;">一键组装时自动拉出子件清单，研发试产阶段可在操作抽屉中现场微调数量或批次</span>
      </header>
      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>配方 ID</th>
              <th>父项成品 / 模组 (Parent)</th>
              <th>消耗子料 (Child)</th>
              <th>单套定额</th>
              <th>选配属性</th>
              <th>推荐配置 / 备注</th>
            </tr>
          </thead>
          <tbody>
            ${recipes.length ? recipes.map(b => {
              const parent = itemsById[b.Parent_Item_ID];
              const child = itemsById[b.Child_Item_ID];
              const opt = b.Is_Optional === true || String(b.Is_Optional).toUpperCase() === 'TRUE';
              return `
                <tr>
                  <td class="mono">${escapeHtml(b.Recipe_ID)}</td>
                  <td>
                    <button type="button" class="ghost-btn sm" style="padding:0;font-weight:700;color:var(--ink-primary);" data-inspect-kind="item" data-inspect-id="${escapeHtml(b.Parent_Item_ID)}">
                      ${escapeHtml(parent?.Item_Name || b.Parent_Item_ID)}
                    </button>
                  </td>
                  <td>
                    <button type="button" class="ghost-btn sm" style="padding:0;color:var(--cobalt);" data-inspect-kind="item" data-inspect-id="${escapeHtml(b.Child_Item_ID)}">
                      ${escapeHtml(child?.Item_Name || b.Child_Item_ID)}
                    </button>
                    <span class="mono muted" style="font-size:11px;">(${escapeHtml(child?.Part_Number || b.Child_Item_ID)})</span>
                  </td>
                  <td class="mono"><strong>${escapeHtml(b.Qty_Per_Unit)}</strong> ${escapeHtml(child?.Unit || 'pcs')}</td>
                  <td>${opt ? '<span class="tag" data-tone="amber">可选配</span>' : '<span class="tag" data-tone="sage">必选件</span>'}</td>
                  <td class="muted">${escapeHtml(b.Notes || '—')}</td>
                </tr>
              `;
            }).join('') : `<tr><td colspan="6" class="muted">当前项目范围下暂无组装配方。</td></tr>`}
          </tbody>
        </table>
      </div>
    </section>
  `;
}
