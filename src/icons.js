/**
 * Google Workspace / Material Symbols 风格统一线性矢量图标库
 */
const PATHS = {
  brand: '<rect x="3" y="4" width="11" height="11" rx="2.5"/><path d="M10 9h8.5A2.5 2.5 0 0 1 21 11.5v6A2.5 2.5 0 0 1 18.5 20h-6A2.5 2.5 0 0 1 10 17.5V9z"/>',
  dashboard: '<rect x="3" y="3" width="7.5" height="8.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="5.5" rx="2"/><rect x="13.5" y="11.5" width="7.5" height="9.5" rx="2"/><rect x="3" y="14.5" width="7.5" height="6.5" rx="2"/>',
  orders: '<rect x="4.5" y="3.5" width="15" height="17" rx="2.2"/><path d="M8.5 8.5h7M8.5 12.5h7M8.5 16.5h4.5"/>',
  partners: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19.5c0-2.9 2.5-5 5.5-5s5.5 2.1 5.5 5"/><circle cx="17" cy="8.8" r="2.4"/><path d="M16.2 14.8c2.4.3 4.3 2 4.3 4.5"/>',
  ledger: '<path d="M4 7h13m0 0-3-3m3 3-3 3M20 17H7m0 0 3-3m-3 3 3 3"/>',
  master: '<rect x="9" y="3" width="6" height="5" rx="1.4"/><rect x="3" y="15.5" width="6" height="5" rx="1.4"/><rect x="15" y="15.5" width="6" height="5" rx="1.4"/><path d="M12 8v3.8M6 15.5v-2.2a1.5 1.5 0 0 1 1.5-1.5h9a1.5 1.5 0 0 1 1.5 1.5v2.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  inbound: '<path d="M12 4v10m0 0-3.5-3.5M12 14l3.5-3.5"/><path d="M4.5 15.5v2.2A2.3 2.3 0 0 0 6.8 20h10.4a2.3 2.3 0 0 0 2.3-2.3v-2.2"/>',
  outbound: '<path d="M7 17 17 7m0 0H8.5M17 7v8.5"/>',
  assy: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.08a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  kit: '<path d="M12 2.8 20 7.2v9.6l-8 4.4-8-4.4V7.2l8-4.4z"/><path d="M4 7.2 12 11.6l8-4.4M12 11.6v9.6M8 5l8 4.4"/>',
  trash: '<path d="M4.5 6.5h15M9.5 6.5V4.8c0-.7.6-1.3 1.3-1.3h2.4c.7 0 1.3.6 1.3 1.3v1.7M6.5 6.5l.8 12.2c.1 1 .9 1.8 1.9 1.8h5.6c1 0 1.8-.8 1.9-1.8l.8-12.2M10 10.5v5.5M14 10.5v5.5"/>',
  doc: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8.5 8h7M8.5 12h7M8.5 16h4"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="12" rx="2"/><path d="M5.5 15.5h-1a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1"/>',
  print: '<path d="M7 8V4h10v4"/><rect x="4" y="8" width="16" height="8" rx="2"/><rect x="7" y="14" width="10" height="6" rx="1"/>',
  edit: '<path d="M16.2 4.3a1.9 1.9 0 0 1 2.7 2.7L8.2 17.7 4 18.8l1.1-4.2L16.2 4.3z"/>',
  search: '<circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.5 15.5 4.5 4.5"/>',
  warn: '<path d="M10.3 4.3a2 2 0 0 1 3.4 0l6.8 11.8A2 2 0 0 1 18.8 19H5.2a2 2 0 0 1-1.7-2.9l6.8-11.8z"/><path d="M12 9.2v4M12 16.2h.01"/>',
  close: '<path d="M6.5 6.5 17.5 17.5M17.5 6.5 6.5 17.5"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.3-4.8M4 4v4.5h4.5"/><path d="M4 13a8 8 0 0 0 14.3 4.8M20 20v-4.5h-4.5"/>',
  settings: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2.2"/><circle cx="10" cy="17" r="2.2"/>',
  chevronLeft: '<path d="m14.5 6-6 6 6 6"/>',
  chevronRight: '<path d="m9.5 6 6 6-6 6"/>',
  chevronDown: '<path d="m6.5 9.5 5.5 5.5 5.5-5.5"/>',
  chevronUp: '<path d="m6.5 14.5 5.5-5.5 5.5 5.5"/>',
  check: '<path d="m5 12.5 4.5 4.5 9.5-9.5"/>',
  arrowRight: '<path d="M5 12h14m0 0-5-5m5 5-5 5"/>',
  zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  grip: '<circle cx="9" cy="6.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="6.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="17.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="17.5" r="1.2" fill="currentColor" stroke="none"/>'
};

export function icon(name, extraClass = '') {
  const body = PATHS[name] || PATHS.doc;
  const cls = extraClass ? `ui-icon ${extraClass}` : 'ui-icon';
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
