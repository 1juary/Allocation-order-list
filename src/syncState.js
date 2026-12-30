/**
 * Derive the compact toolbar sync badge from the store's observable state.
 * Green is reserved for a completed live sync with no queued writes.
 */
export function syncBadge(state = {}) {
  const queued = Array.isArray(state.queue) ? state.queue.length : 0;
  const live = state.mode === 'live';
  if (!live) {
    return {
      kind: 'mock',
      label: '本地演示模式',
      detail: '演示数据只保存在当前浏览器会话中'
    };
  }
  if (state.syncing) {
    return {
      kind: 'sync',
      label: '正在同步…',
      detail: state.schemaVersion ? `正在连接 GAS ${state.schemaVersion}` : '正在核对连接与数据'
    };
  }
  if (queued > 0) {
    return {
      kind: 'pending',
      label: `待同步 ${queued}`,
      detail: state.lastError ? `上次同步提示：${state.lastError}` : `${queued} 条写入等待补传`
    };
  }
  if (state.lastError) {
    return {
      kind: 'error',
      label: '同步异常',
      detail: `当前显示缓存快照：${state.lastError}`
    };
  }
  if (!state.schemaVersion) {
    return {
      kind: 'sync',
      label: '等待同步',
      detail: '尚未取得 GAS 版本与最新快照'
    };
  }
  return {
    kind: 'live',
    label: '已同步',
    detail: `已连接 GAS ${state.schemaVersion}${state.lastSyncAt ? ` · 最近同步 ${state.lastSyncAt}` : ''}`
  };
}
