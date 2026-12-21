import { icon } from '../icons.js';
import { escapeHtml } from '../model.js';

/**
 * 模糊匹配库内已有物料（按名称、规范料号、别名双向子串/分词打分）
 */
export function findFuzzyItems(items = [], query = '', excludeItemId = '', limit = 6) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  // 英文/数字至少 2 字符才触发，中文 1 字即可触发
  const hasCjk = /[\u4e00-\u9fa5]/.test(q);
  if (!hasCjk && q.length < 2) return [];

  const tokens = q.split(/[\s\-_\/·,，()（）]+/).filter(Boolean);
  const scored = [];

  for (const it of items) {
    if (!it || String(it.Item_ID) === String(excludeItemId)) continue;
    const name = String(it.Item_Name || '').toLowerCase();
    const pn = String(it.Part_Number || '').toLowerCase();
    const alias = String(it.Alias_Names || '').toLowerCase();
    const hay = `${name} ${pn} ${alias}`;

    let score = 0;
    if (name === q || (pn && pn === q)) score += 120;
    else if (name.includes(q)) score += 80;
    else if (pn && pn.includes(q)) score += 75;
    else if (alias && alias.includes(q)) score += 60;
    else if (tokens.length > 0) {
      let hit = 0;
      for (const t of tokens) {
        if (hay.includes(t)) hit += 1;
      }
      if (hit > 0) score += Math.round((hit / tokens.length) * 50);
    }

    if (score > 0) {
      scored.push({ item: it, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map(x => x.item);
}

/**
 * 绑定「标准物料名称 / 规范料号」实时模糊查重提示 + 一键填入参考 / 切换编辑原料号
 */
export function bindItemFuzzySuggest(root, data, opts = {}) {
  const nameInput = opts.nameInput || root.querySelector('#new-item-name');
  const pnInput = opts.pnInput || root.querySelector('input[name="Part_Number"]');
  const excludeItemId = opts.excludeItemId || '';
  if (!nameInput) return;

  const anchor = nameInput.closest('.form-grid') || nameInput.closest('.field') || nameInput.parentElement;
  if (!anchor) return;

  let box = root.querySelector('.fuzzy-suggest-box[data-for="' + (nameInput.id || 'item') + '"]');
  if (!box) {
    box = document.createElement('div');
    box.className = 'fuzzy-suggest-box';
    box.dataset.for = nameInput.id || 'item';
    box.hidden = true;
    anchor.insertAdjacentElement('afterend', box);
  }

  const renderMatches = rawQuery => {
    const matches = findFuzzyItems(data?.Item_Master || [], rawQuery, excludeItemId, 6);
    if (!matches.length) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    box.innerHTML = `
      <div class="fuzzy-suggest-head">
        <span style="display:inline-flex;align-items:center;gap:0.3rem;">${icon('search')} 库内相似物料（仅查重参考，命中 ${matches.length} 项）</span>
        <button type="button" class="ghost-btn sm" data-fuzzy-close>收起</button>
      </div>
      <div class="fuzzy-suggest-list">
        ${matches.map(it => {
          const isDep = it.Status === 'Deprecated';
          return `
            <div class="fuzzy-suggest-row">
              <div class="fuzzy-suggest-info">
                <div class="fuzzy-suggest-name">
                  <strong>${escapeHtml(it.Item_Name)}</strong>
                  ${isDep ? '<span class="muted" style="font-size:11px;">(已停用)</span>' : ''}
                </div>
                <div class="mono muted" style="font-size:11px;">
                  ${escapeHtml(it.Part_Number || it.Item_ID)} · ${escapeHtml(it.Project_Code || 'Common')} · ${escapeHtml(it.Item_Type || '')}
                </div>
              </div>
              <div class="fuzzy-suggest-acts">
                <button type="button" class="ghost-btn sm" data-fuzzy-copy="${escapeHtml(it.Item_ID)}" title="填入名称与参数，方便在此基础上迭代修改">填入参考</button>
                ${typeof opts.onEditExisting === 'function'
                  ? `<button type="button" class="sm" data-fuzzy-edit="${escapeHtml(it.Item_ID)}" title="直接打开此老料号进行编辑">改原料号</button>`
                  : ''}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  };

  const handleInput = e => renderMatches(e.target.value);
  nameInput.addEventListener('input', handleInput);
  if (pnInput) pnInput.addEventListener('input', handleInput);

  box.addEventListener('click', e => {
    if (e.target.closest('[data-fuzzy-close]')) {
      box.hidden = true;
      return;
    }
    const copyBtn = e.target.closest('[data-fuzzy-copy]');
    if (copyBtn) {
      const target = (data?.Item_Master || []).find(i => i.Item_ID === copyBtn.dataset.fuzzyCopy);
      if (!target) return;
      nameInput.value = target.Item_Name || '';
      if (pnInput) pnInput.value = target.Part_Number || '';
      const projInput = root.querySelector('input[name="Project_Code"]');
      if (projInput && target.Project_Code) {
        projInput.value = target.Project_Code;
        projInput.removeAttribute('data-auto-default');
      }
      const typeSel = root.querySelector('#item-type-select, #ii-type');
      if (typeSel && target.Item_Type) typeSel.value = target.Item_Type;
      const unitInput = root.querySelector('#item-unit-input, #ii-unit');
      if (unitInput && target.Unit) unitInput.value = target.Unit;
      nameInput.dispatchEvent(new Event('input', { bubbles: true }));
      nameInput.focus();
      return;
    }
    const editBtn = e.target.closest('[data-fuzzy-edit]');
    if (editBtn && typeof opts.onEditExisting === 'function') {
      const target = (data?.Item_Master || []).find(i => i.Item_ID === editBtn.dataset.fuzzyEdit);
      if (target) opts.onEditExisting(target);
    }
  });
}

/**
 * 将容器内所有 <input list="..."> 升级为「有内容也可随时展开全量选项 + 默认值灰态」的组合输入框
 */
export function enhanceComboInputs(root) {
  if (!root) return;
  const inputs = Array.from(root.querySelectorAll('input[list]'));
  for (const input of inputs) {
    if (input.dataset.comboEnhanced === '1') continue;
    const listId = input.getAttribute('list');
    const dl = listId ? root.querySelector(`#${CSS.escape ? CSS.escape(listId) : listId}`) : null;
    const options = dl
      ? Array.from(dl.querySelectorAll('option')).map(o => o.value).filter(Boolean)
      : [];
    if (!options.length) continue;

    input.dataset.comboEnhanced = '1';
    input.removeAttribute('list');
    input.setAttribute('autocomplete', 'off');

    const wrap = document.createElement('div');
    wrap.className = 'combo-wrap';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'combo-toggle';
    toggleBtn.tabIndex = -1;
    toggleBtn.title = '展开全部可选项';
    toggleBtn.setAttribute('aria-label', '展开全部可选项');
    toggleBtn.innerHTML = icon('chevronDown');
    wrap.appendChild(toggleBtn);

    const menu = document.createElement('div');
    menu.className = 'combo-menu';
    menu.hidden = true;
    wrap.appendChild(menu);

    const renderMenu = () => {
      const cur = String(input.value || '').trim();
      menu.innerHTML = options.map(opt => `
        <button type="button" class="combo-opt ${opt === cur ? 'is-active' : ''}" data-combo-val="${escapeHtml(opt)}">
          <span>${escapeHtml(opt)}</span>
          ${opt === cur ? `<span class="combo-check">${icon('check')}</span>` : ''}
        </button>
      `).join('');
    };

    const openMenu = () => {
      // 关闭同容器其他已展开的组合下拉
      root.querySelectorAll('.combo-menu').forEach(m => { if (m !== menu) m.hidden = true; });
      renderMenu();
      menu.hidden = false;
    };
    const closeMenu = () => { menu.hidden = true; };

    input.addEventListener('focus', () => {
      openMenu();
    });
    input.addEventListener('click', () => {
      openMenu();
    });
    input.addEventListener('input', () => {
      input.removeAttribute('data-auto-default');
      if (!menu.hidden) renderMenu();
    });
    toggleBtn.addEventListener('mousedown', e => {
      e.preventDefault();
      if (menu.hidden) {
        input.focus();
        openMenu();
      } else {
        closeMenu();
      }
    });
    menu.addEventListener('mousedown', e => {
      const btn = e.target.closest('[data-combo-val]');
      if (!btn) return;
      e.preventDefault();
      input.value = btn.dataset.comboVal;
      input.removeAttribute('data-auto-default');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      closeMenu();
    });
    input.addEventListener('blur', () => {
      setTimeout(closeMenu, 140);
    });
  }
}
