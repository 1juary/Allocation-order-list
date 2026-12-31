// Persistent drafts for long forms. Storage is scoped by database/account and
// every record is scoped by action plus its source order. Sensitive contact
// details are deliberately omitted; restored recipient IDs are rehydrated
// from the current master data instead of copied into browser storage.
export const DRAFT_VERSION = 1;
const PREFIX = 'allocation_workbench_form_drafts_v1_';
const MAX_DRAFTS = 60;

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function draftScope(state) {
  const cfg = state?.config || {};
  if (!cfg.gasUrl) return 'demo';
  return hash([cfg.gasUrl, cfg.spreadsheetId || '', cfg.token || ''].join('\n'));
}

export function draftStorageKey(state) {
  return PREFIX + draftScope(state);
}

export function isSensitiveField(key) {
  const normalized = String(key || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return /phone|mobile|telephone|tel$|address|addr$|email|wechat|shiptoname|sendername|recipientname/.test(normalized);
}

export function sanitizeSnapshot(value) {
  if (Array.isArray(value)) return value.map(sanitizeSnapshot).filter(item => item !== undefined);
  if (!value || typeof value !== 'object') return value;
  // Never retain a scalar record whose control name identifies sensitive
  // contact, sender or shipping information.
  if (typeof value.key === 'string' && isSensitiveField(value.key.split(':').pop().replace(/^.*#/, ''))) return undefined;
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (isSensitiveField(key)) continue;
    out[key] = sanitizeSnapshot(item);
  }
  return out;
}

function readAll(storage, state) {
  try {
    const parsed = JSON.parse(storage?.getItem(draftStorageKey(state)) || '[]');
    return Array.isArray(parsed) ? parsed.filter(item => item && item.id && item.action && item.snapshot) : [];
  } catch (_) {
    return [];
  }
}

function writeAll(storage, state, list) {
  try {
    if (list.length) storage?.setItem(draftStorageKey(state), JSON.stringify(list.slice(0, MAX_DRAFTS)));
    else storage?.removeItem(draftStorageKey(state));
  } catch (_) {}
}

export function listDrafts(storage, state, action, sourceKey = '') {
  const source = String(sourceKey || '').trim();
  return readAll(storage, state)
    .filter(item => item.action === action && (!source || item.sourceKey === source))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export function saveDraft(storage, state, draft) {
  const now = new Date().toISOString();
  const list = readAll(storage, state);
  const existing = list.find(item => item.id === draft.id);
  const record = {
    version: DRAFT_VERSION,
    id: existing?.id || draft.id,
    action: draft.action,
    sourceKey: String(draft.sourceKey || '').trim(),
    title: String(draft.title || ''),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    snapshot: sanitizeSnapshot(draft.snapshot)
  };
  const next = [record, ...list.filter(item => item.id !== record.id)]
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  writeAll(storage, state, next);
  return record;
}

export function removeDraft(storage, state, id) {
  if (!id) return;
  writeAll(storage, state, readAll(storage, state).filter(item => item.id !== id));
}

export function newDraftId() {
  return 'DRF-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}
