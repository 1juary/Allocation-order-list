import {sharedOrder,queueOrder} from './sharedSort.js';
import { placeQty } from './warehouse.js?v=scrap52';

export const BOM_CHILD_ORDER_KEY = 'allocation_bom_child_order_v1';

function readAllPrefs(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return {};
  try {
    const raw = storage.getItem(BOM_CHILD_ORDER_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (_) {
    return {};
  }
}

function writeAllPrefs(map, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return;
  try {
    const keys = Object.keys(map || {});
    if (!keys.length) storage.removeItem(BOM_CHILD_ORDER_KEY);
    else storage.setItem(BOM_CHILD_ORDER_KEY, JSON.stringify(map));
  } catch (_) {}
}

export function getBomChildPref(parentId, storage) {
  if (!parentId) return null;
  const cloud=storage===undefined&&sharedOrder('bom-children:'+parentId);
  if(cloud)return cloud.length?{ids:cloud,sortKey:'manual',sortDir:'asc'}:null;
  const all = readAllPrefs(storage);
  const entry = all[parentId];
  if (!entry || !Array.isArray(entry.ids) || !entry.ids.length) return null;
  return {
    ids: entry.ids.filter(Boolean),
    sortKey: entry.sortKey || 'manual',
    sortDir: entry.sortDir === 'desc' ? 'desc' : 'asc'
  };
}

export function saveBomChildPref(parentId, pref, storage) {
  if (!parentId) return;
  const all = readAllPrefs(storage);
  if (!pref || !Array.isArray(pref.ids) || !pref.ids.length) {
    delete all[parentId];
  } else {
    all[parentId] = {
      ids: pref.ids.filter(Boolean),
      sortKey: pref.sortKey || 'manual',
      sortDir: pref.sortDir === 'desc' ? 'desc' : 'asc'
    };
  }
  writeAllPrefs(all, storage);
  if(storage===undefined)queueOrder('bom-children:'+parentId,pref?.ids||[]);
}

export function sortBomChildren(parentId, list, storage) {
  if (!Array.isArray(list) || list.length <= 1 || !parentId) return Array.isArray(list) ? list.slice() : [];
  const pref = getBomChildPref(parentId, storage);
  if (!pref) return list.slice();
  const rank = new Map(pref.ids.map((id, idx) => [id, idx]));
  return list
    .map((item, origIdx) => ({ item, origIdx }))
    .sort((a, b) => {
      const ra = rank.has(a.item.Child_Item_ID) ? rank.get(a.item.Child_Item_ID) : 999999;
      const rb = rank.has(b.item.Child_Item_ID) ? rank.get(b.item.Child_Item_ID) : 999999;
      return ra !== rb ? ra - rb : a.origIdx - b.origIdx;
    })
    .map(x => x.item);
}

export function compareBomRows(a, b, sortKey, sortDir, { byId, inv, place = '主仓库' } = {}) {
  const dir = sortDir === 'desc' ? -1 : 1;
  const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
  const itemA = byId?.get(a.Child_Item_ID) || {};
  const itemB = byId?.get(b.Child_Item_ID) || {};

  let cmp = 0;
  if (sortKey === 'name') {
    cmp = collator.compare(itemA.Item_Name || a.Child_Item_ID || '', itemB.Item_Name || b.Child_Item_ID || '');
  } else if (sortKey === 'id') {
    cmp = collator.compare(a.Child_Item_ID || '', b.Child_Item_ID || '');
  } else if (sortKey === 'qty') {
    cmp = Number(a.Qty_Per_Unit || 0) - Number(b.Qty_Per_Unit || 0);
  } else if (sortKey === 'supply') {
    const sa = a.Supply_Mode === 'SUPPLIER' ? 1 : 0;
    const sb = b.Supply_Mode === 'SUPPLIER' ? 1 : 0;
    cmp = sa - sb;
  } else if (sortKey === 'opt') {
    const oa = (a.Is_Optional === true || String(a.Is_Optional).toLowerCase() === 'true') ? 1 : 0;
    const ob = (b.Is_Optional === true || String(b.Is_Optional).toLowerCase() === 'true') ? 1 : 0;
    cmp = oa - ob;
  } else if (sortKey === 'notes') {
    const na = String(a.Notes || itemA.Notes || '').trim();
    const nb = String(b.Notes || itemB.Notes || '').trim();
    cmp = collator.compare(na, nb);
  } else if (sortKey === 'stock') {
    const qa = a.Supply_Mode === 'SUPPLIER' ? Number.POSITIVE_INFINITY : placeQty(inv?.get(a.Child_Item_ID), place);
    const qb = b.Supply_Mode === 'SUPPLIER' ? Number.POSITIVE_INFINITY : placeQty(inv?.get(b.Child_Item_ID), place);
    cmp = qa === qb ? 0 : (qa < qb ? -1 : 1);
  }

  if (cmp === 0) {
    cmp = collator.compare(a.Child_Item_ID || '', b.Child_Item_ID || '');
  }
  return cmp * dir;
}
