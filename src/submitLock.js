/**
 * 单次界面生命周期防重提交锁与幂等请求令牌工具
 * 确保弹窗/抽屉未关闭前多次点击（或回车连击）只有第一次生效，并在真实报错未关窗时允许沿用同一令牌安全重试。
 */

let localSeq = 0;

export function createRequestId(prefix = 'REQ') {
  localSeq = (localSeq + 1) % 1000000;
  const ts = Date.now().toString(36);
  const rnd = Math.random().toString(36).slice(2, 9);
  return `${prefix}-${ts}-${localSeq.toString(36)}-${rnd}`;
}

export function lockFormOnce(form, handler, options = {}) {
  if (!form || form.dataset.lockBound === 'true') return;
  form.dataset.lockBound = 'true';

  const sessionReqId = form.dataset.requestId || (form.dataset.requestId = createRequestId('FRM'));
  const busyText = options.busyText || '正在写入台账...';
  let inFlight = false;
  let committed = false;

  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (inFlight || committed || form.dataset.submitting === 'true' || form.dataset.committed === 'true') {
      return;
    }

    inFlight = true;
    form.dataset.submitting = 'true';

    const submitBtn = e.submitter || form.querySelector('button[type="submit"]');
    const origText = submitBtn ? submitBtn.textContent : '';
    const actionBtns = Array.from(form.querySelectorAll('button[type="submit"], .dialog-actions button'));
    const prevDisabled = actionBtns.map(b => b.disabled);

    actionBtns.forEach(b => { b.disabled = true; });
    if (submitBtn) submitBtn.textContent = busyText;

    let ok = false;
    try {
      const res = await handler(e, sessionReqId);
      ok = res !== false;
    } catch (err) {
      ok = false;
      if (typeof options.onError === 'function') options.onError(err);
    }

    if (ok) {
      committed = true;
      inFlight = false;
      form.dataset.submitting = 'false';
      form.dataset.committed = 'true';
      if (submitBtn) submitBtn.textContent = '已提交 ✓';
      return;
    }

    // 请求报错且窗口仍未关闭：恢复按钮允许修正后重试，同时保留同一 sessionReqId 配合后端幂等防假超时双写
    inFlight = false;
    form.dataset.submitting = 'false';
    actionBtns.forEach((b, idx) => { b.disabled = prevDisabled[idx]; });
    if (submitBtn) submitBtn.textContent = origText;
  });
}

const activeButtons = new WeakSet();

export async function withButtonLock(btn, fn, busyText = '处理中...') {
  if (!btn || btn.disabled || activeButtons.has(btn) || btn.dataset.busyLock === 'true') {
    return;
  }
  activeButtons.add(btn);
  btn.dataset.busyLock = 'true';
  const prevDisabled = btn.disabled;
  const origText = btn.textContent;
  btn.disabled = true;
  if (busyText) btn.textContent = busyText;

  let reqId = btn.dataset.pendingReqId;
  if (!reqId) {
    reqId = createRequestId('BTN');
    btn.dataset.pendingReqId = reqId;
  }

  try {
    const res = await fn(reqId);
    delete btn.dataset.pendingReqId;
    return res;
  } finally {
    activeButtons.delete(btn);
    delete btn.dataset.busyLock;
    if (btn.isConnected) {
      btn.disabled = prevDisabled;
      if (busyText) btn.textContent = origText;
    }
  }
}
