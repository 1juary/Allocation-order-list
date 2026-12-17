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
          <h2>物料目录 (${items.length})</h2>
        </div>
        <div class="panel-controls">
          <input id="master-q" type="search" placeholder="料号、名称、别名或项目" value="${escapeHtml(state.filters.masterQuery || '')}">
          <button type="button" id="btn-add-bom">配置 BOM</button>
          <button type="button" id="btn-add-item" class="primary">新建料号</button>
        </div>
      </header>
      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>编号与料号</th>
              <th>标准名称与别名映射</th>
              <th>形态 / 单位</th>
              <th>归属项目</th>
              <th>实时库存 / 安全阈值</th>
              <th>BOM 结构</th>
              <th>状态 / 备注</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            ${items.map(it => {
              const tm = ITEM_TYPE_META[it.Item_Type] || { label: it.Item_Type };
              const stock = inv.byItemMap.get(it.Item_ID);
              const bomCount = (bomByParent[it.Item_ID] || []).length;
              const isFocus = it.Is_Key_Focus === true || String(it.Is_Key_Focus).toUpperCase() === 'TRUE';
              const isDeprecated = it.Status === 'Deprecated';
              const isSelected = state.inspected?.kind === 'item' && state.inspected?.id === it.Item_ID;
              return `
                <tr class="clickable-row ${isDeprecated ? 'is-closed' : ''}"
                    data-inspect-kind="item"
                    data-inspect-id="${escapeHtml(it.Item_ID)}"
                    data-selected="${isSelected}">
                  <td class="mono muted">
                    <div style="color:var(--ink-primary)">${escapeHtml(it.Part_Number || '—')}</div>
                    <div style="font-size:11px;">${escapeHtml(it.Item_ID)}</div>
                  </td>
                  <td>
                    <button type="button" class="title-link" data-inspect-kind="item" data-inspect-id="${escapeHtml(it.Item_ID)}">${escapeHtml(it.Item_Name)}</button>
                    ${it.Alias_Names ? `<div class="muted" style="font-size:11.5px;">别名: ${escapeHtml(it.Alias_Names)}</div>` : ''}
                  </td>
                  <td class="mono muted" style="font-size:12px;">${escapeHtml(tm.label)} · ${escapeHtml(it.Unit || 'pcs')}</td>
                  <td class="mono muted">${escapeHtml(it.Project_Code || 'Common')}</td>
                  <td class="mono">
                    <strong>${stock ? stock.totalQty : 0}</strong> <span class="muted">/ 阈值 ${escapeHtml(it.Safety_Stock ?? 0)}</span>
                    ${isFocus ? ` <span class="muted" style="font-size:11px;">· 重点</span>` : ''}
                  </td>
                  <td class="mono muted">
                    <button type="button" class="title-link" data-kit="${escapeHtml(it.Item_ID)}">${bomCount ? `${bomCount} 项子件` : '＋ 配置'}</button>
                  </td>
                  <td style="max-width:14rem;">
                    <span class="status-inline" data-state="${isDeprecated ? 'deprecated' : 'active'}">
                      <span class="status-dot" aria-hidden="true"></span>
                      <span>${isDeprecated ? '已停用' : '启用'}</span>
                    </span>
                    ${it.Notes ? `<span class="muted" style="font-size:11.8px;margin-left:0.35rem;">${escapeHtml(it.Notes)}</span>` : ''}
                  </td>
                  <td>
                    <button type="button" class="row-action-btn" data-edit-item="${escapeHtml(it.Item_ID)}">编辑资料</button>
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
          <h2>BOM 配方 (${recipes.length})</h2>
        </div>
        <span class="muted" style="font-size:12px;">编辑料号可批量维护子件</span>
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
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            ${recipes.length ? recipes.map(b => {
              const parent = itemsById[b.Parent_Item_ID];
              const child = itemsById[b.Child_Item_ID];
              const opt = b.Is_Optional === true || String(b.Is_Optional).toUpperCase() === 'TRUE';
              return `
                <tr>
                  <td class="mono muted">${escapeHtml(b.Recipe_ID)}</td>
                  <td>
                    <button type="button" class="title-link" data-inspect-kind="item" data-inspect-id="${escapeHtml(b.Parent_Item_ID)}">
                      ${escapeHtml(parent?.Item_Name || b.Parent_Item_ID)}
                    </button>
                  </td>
                  <td>
                    <button type="button" class="title-link" data-inspect-kind="item" data-inspect-id="${escapeHtml(b.Child_Item_ID)}">
                      ${escapeHtml(child?.Item_Name || b.Child_Item_ID)}
                    </button>
                    <span class="mono muted" style="font-size:11px;">(${escapeHtml(child?.Part_Number || b.Child_Item_ID)})</span>
                  </td>
                  <td class="mono">${b.Supply_Mode === 'SUPPLIER' ? '供应商自备 · ' : ''}${escapeHtml(b.Qty_Per_Unit)} ${escapeHtml(child?.Unit || 'pcs')}</td>
                  <td class="muted">${opt ? '可选配' : '必选件'}</td>
                  <td class="muted">${escapeHtml(b.Notes || '—')}</td>
                  <td>
                    <div style="display:flex;gap:0.28rem;">
                      <button type="button" class="row-action-btn" data-edit-bom="${escapeHtml(b.Recipe_ID)}">编辑整套</button>
                      <button type="button" class="row-action-btn" data-del-bom="${escapeHtml(b.Recipe_ID)}">移除</button>
                    </div>
                  </td>
                </tr>
              `;
            }).join('') : `<tr><td colspan="7" class="muted">当前项目范围下暂无组装配方。</td></tr>`}
          </tbody>
        </table>
      </div>
    </section>
  `;
}
