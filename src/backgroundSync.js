export const BACKGROUND_SYNC_INTERVAL_MS = 60000;

/** Background polling is limited to visible, idle live connections. */
export function canBackgroundSync(state = {}, visible = true) {
  return visible === true &&
    state.mode === 'live' &&
    Boolean(state.config?.gasUrl && state.config?.token) &&
    !state.initialLoading &&
    !state.syncing &&
    !(Array.isArray(state.queue) && state.queue.length > 0);
}

/**
 * Schedule one non-overlapping refresh after each completed cycle.
 * Timers are injected so the controller can be verified without waiting 60s.
 */
export function createBackgroundSync({
  getState,
  refresh,
  isVisible = () => globalThis.document?.visibilityState === 'visible',
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = id => clearTimeout(id),
  intervalMs = BACKGROUND_SYNC_INTERVAL_MS,
  onError = () => {}
}) {
  let timer = null;
  let running = false;
  let stopped = false;

  function clear() {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  }

  function eligible() {
    return !stopped && !running && canBackgroundSync(getState(), isVisible());
  }

  function arm() {
    clear();
    if (eligible()) timer = setTimer(run, intervalMs);
  }

  async function run() {
    timer = null;
    if (!eligible()) {
      arm();
      return { skipped: true };
    }
    running = true;
    try {
      return await refresh({ background: true });
    } catch (error) {
      onError(error);
      return { ok: false, error };
    } finally {
      running = false;
      arm();
    }
  }

  /** Re-evaluate after store notifications or a visibility change. */
  function sync() {
    clear();
    if (!running) arm();
  }

  function stop() {
    stopped = true;
    clear();
  }

  return {
    sync,
    run,
    stop,
    get scheduled() { return timer !== null; },
    get running() { return running; }
  };
}
