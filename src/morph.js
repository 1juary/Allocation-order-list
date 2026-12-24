/**
 * S0: 轻量原地 DOM 比对更新（SVG-safe DOM Morpher）
 * - 仅原地更新真正发生变化的文本节点、属性或增删的子节点；
 * - 支持按 key（id / data-inspect-id / data-kpi-action / data-loc-pill / data-stock-scope）复用已有卡片与表格行；
 * - 完整兼容内嵌 <svg> 命名空间节点，保护输入框焦点、滚动条与布局几何不跳变。
 */
export function morphInnerHTML(target, nextHtml) {
  if (!target) return;
  const tpl = document.createElement('template');
  tpl.innerHTML = nextHtml;
  morphChildren(target, tpl.content);
}

function getNodeKey(node) {
  if (!node || node.nodeType !== 1) return '';
  if (node.id) return 'id:' + node.id;
  for (const attr of ['data-kpi-action', 'data-stock-scope', 'data-loc-pill', 'data-pulse-group', 'data-pulse-win', 'data-order-cat']) {
    const v = node.getAttribute(attr);
    if (v) return attr + ':' + v;
  }
  const kind = node.getAttribute('data-inspect-kind');
  const iid = node.getAttribute('data-inspect-id');
  if (kind && iid && (node.tagName === 'ARTICLE' || node.tagName === 'TR')) {
    return `${node.tagName}:${kind}:${iid}`;
  }
  return '';
}

function compatibleNodes(a, b) {
  if (a.nodeType !== b.nodeType) return false;
  if (a.nodeType !== 1) return true;
  if (a.tagName !== b.tagName || a.namespaceURI !== b.namespaceURI) return false;
  const ka = getNodeKey(a);
  const kb = getNodeKey(b);
  if (ka || kb) return ka === kb;
  return true;
}

function morphChildren(parent, nextFragmentOrEl) {
  const nextChildren = Array.from(nextFragmentOrEl.childNodes);

  // 建立已有带 key 元素的索引，支持筛选/排序时原地移动复用卡片与行
  const keyedExisting = new Map();
  for (let c = parent.firstChild; c; c = c.nextSibling) {
    const k = getNodeKey(c);
    if (k) keyedExisting.set(k, c);
  }

  let cursor = parent.firstChild;

  for (const nextChild of nextChildren) {
    const nextKey = getNodeKey(nextChild);

    if (nextKey && keyedExisting.has(nextKey)) {
      const matched = keyedExisting.get(nextKey);
      keyedExisting.delete(nextKey);
      if (matched !== cursor) {
        parent.insertBefore(matched, cursor);
      } else {
        cursor = cursor.nextSibling;
      }
      morphNode(matched, nextChild);
      continue;
    }

    // 若当前 cursor 带 key 且即将被后面复用，跳过而非覆盖它
    while (cursor && getNodeKey(cursor) && keyedExisting.has(getNodeKey(cursor))) {
      const stale = cursor;
      cursor = cursor.nextSibling;
      keyedExisting.delete(getNodeKey(stale));
      parent.removeChild(stale);
    }

    if (cursor && compatibleNodes(cursor, nextChild)) {
      const target = cursor;
      cursor = cursor.nextSibling;
      morphNode(target, nextChild);
    } else {
      parent.insertBefore(nextChild.cloneNode(true), cursor);
    }
  }

  while (cursor) {
    const toRemove = cursor;
    cursor = cursor.nextSibling;
    parent.removeChild(toRemove);
  }
}

function morphNode(fromNode, toNode) {
  if (fromNode.nodeType === 3 || fromNode.nodeType === 8) {
    if (fromNode.nodeValue !== toNode.nodeValue) {
      fromNode.nodeValue = toNode.nodeValue;
    }
    return;
  }
  if (fromNode.nodeType !== 1) return;

  // 同步属性
  const fromAttrs = Array.from(fromNode.attributes);
  for (const attr of fromAttrs) {
    if (fromNode.getAttribute('aria-controls')==='lookup-results' &&
        ['role','aria-expanded','aria-controls','aria-activedescendant','aria-autocomplete'].includes(attr.name)) continue;
    if (fromNode.tagName === 'IMG' && attr.name === 'src' && fromNode.dataset.photo && fromNode.dataset.photo === toNode.getAttribute('data-photo')) continue;
    if (!toNode.hasAttribute(attr.name)) {
      fromNode.removeAttribute(attr.name);
    }
  }
  for (const attr of Array.from(toNode.attributes)) {
    if (fromNode.getAttribute(attr.name) !== attr.value) {
      fromNode.setAttribute(attr.name, attr.value);
    }
  }

  // A clicked checkbox has a dirty checked property; attributes alone cannot clear it.
  if (fromNode.tagName === 'INPUT' && fromNode.classList.contains('dn-check')) {
    fromNode.checked = toNode.checked;
    return;
  }

  // 正在聚焦输入的控件绝不打断光标与未提交内容
  if (fromNode.tagName === 'INPUT' || fromNode.tagName === 'TEXTAREA') {
    if (globalThis.document?.activeElement !== fromNode) {
      const nextVal = toNode.getAttribute('value') ?? toNode.value ?? '';
      if (fromNode.value !== nextVal) fromNode.value = nextVal;
    }
    return;
  }

  // SVG 画布内部节点结构随筛选变化较大时直接同步内部子树，外层容器零抖动
  if (fromNode.tagName === 'svg' || fromNode.tagName === 'SVG') {
    if (fromNode.innerHTML !== toNode.innerHTML) {
      fromNode.innerHTML = toNode.innerHTML;
    }
    return;
  }

  morphChildren(fromNode, toNode);
}
