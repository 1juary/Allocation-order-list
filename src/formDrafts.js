// Persistent drafts for long forms. Storage is scoped by database/account and
// every record is scoped by action plus its source order. Sensitive contact
// details are deliberately omitted; restored recipient IDs are rehydrated
// from the current master data instead of copied into browser storage.
export const DRAFT_VERSION = 1;
export const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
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

// Structured phone/address controls are removed above. Notes and other free
// text are useful work content, so detect likely contact details and warn the
// user rather than silently changing what they wrote.
export function containsLikelySensitiveText(value) {
  if (typeof value === 'string') {
    return /(?:^|\D)1[3-9]\d{9}(?:\D|$)|(?:电话|手机|座机|联系)[：:\s]*\d{7,}/.test(value)
      || /(?:路|街|大道|巷|弄).{0,8}\d{1,5}\s*(?:号|栋|单元|室)/.test(value);
  }
  if (Array.isArray(value)) return value.some(containsLikelySensitiveText);
  if (value && typeof value === 'object') return Object.values(value).some(containsLikelySensitiveText);
  return false;
}

function readAll(storage, state) {
  try {
    const parsed = JSON.parse(storage?.getItem(draftStorageKey(state)) || '[]');
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    const active = parsed.filter(item => {
      if (!item || !item.id || !item.action || !item.snapshot) return false;
      const at = Date.parse(item.updatedAt || '');
      return Number.isFinite(at) && now - at <= DRAFT_TTL_MS;
    });
    // Purge expired records on the next read so shared-device data does not
    // remain indefinitely after the retention window.
    if (active.length !== parsed.length) {
      if (active.length) storage.setItem(draftStorageKey(state), JSON.stringify(active));
      else storage.removeItem(draftStorageKey(state));
    }
    return active;
  } catch (_) {
    return [];
  }
}

function writeAll(storage, state, list) {
  try {
    if (!storage) return false;
    if (list.length) storage.setItem(draftStorageKey(state), JSON.stringify(list.slice(0, MAX_DRAFTS)));
    else storage.removeItem(draftStorageKey(state));
    return true;
  } catch (_) { return false; }
}

export function listDrafts(storage, state, action = '', sourceKey = '') {
  const source = String(sourceKey || '').trim();
  return readAll(storage, state)
    .filter(item => (!action || item.action === action) && (!source || item.sourceKey === source))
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
  const persisted = writeAll(storage, state, next);
  return { ...record, persisted };
}

export function removeDraft(storage, state, id) {
  if (!id) return false;
  return writeAll(storage, state, readAll(storage, state).filter(item => item.id !== id));
}

export function clearAllDrafts(storage, state) {
  try { storage?.removeItem(draftStorageKey(state)); return Boolean(storage); } catch (_) { return false; }
}

export function newDraftId() {
  return 'DRF-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}
