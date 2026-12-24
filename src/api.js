const CONFIG_KEY = 'allocation_workbench_config_v1';

export function loadConfig() {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return null;
    const cfg = JSON.parse(raw);
    if (cfg && cfg.gasUrl && cfg.token) return cfg;
  } catch (_) {}
  return null;
}

export function saveConfig(cfg) {
  if (!cfg) {
    localStorage.removeItem(CONFIG_KEY);
    return;
  }
  localStorage.setItem(CONFIG_KEY, JSON.stringify({
    spreadsheetId: extractSheetId(cfg.spreadsheetId || ''),
    gasUrl: String(cfg.gasUrl || '').trim(),
    token: String(cfg.token || '').trim()
  }));
}

export function extractSheetId(input) {
  const s = String(input || '').trim();
  const m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return m ? m[1] : s;
}

export async function callGas(cfg, action, payload = {}, requestId = '') {
  // Keep the existing request format stable for old GAS deployments and retries.
  if(action==='saveItem'){
    const row=payload.item||payload;
    if('Drawing_Number' in row){
      const {Drawing_Number,...fields}=row;
      const wire={...fields,Part_Number:Drawing_Number};
      payload=payload.item?{...payload,item:wire}:wire;
    }
  }
  const res = await fetch(cfg.gasUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action,
      payload,
      ...(requestId ? { requestId } : {}),
      token: cfg.token,
      spreadsheetId: cfg.spreadsheetId || ''
    }),
    credentials: 'omit',
    cache: 'no-store'
  });
  if (!res.ok) throw new Error('GAS 返回 HTTP ' + res.status);
  const json = await res.json();
  if (!json || json.ok !== true) {
    throw Object.assign(new Error((json && json.error) || 'GAS 接口返回异常'),{code:json?.code});
  }
  const saved=json.result?.item||json.item;
  if(saved && !('Drawing_Number' in saved))saved.Drawing_Number=saved.Part_Number??'';
  return json;
}
