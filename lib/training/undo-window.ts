/**
 * 一键操作先等几秒再落库，期间可以撤销。历史 Attempt 不可修改，所以只能在写入之前拦。
 */
export function createUndoWindow(delayMs: number, onChange: (label: string | null) => void) {
  let pending: { run: () => void; timer: ReturnType<typeof setTimeout> } | null = null;

  function take() {
    const current = pending;
    if (!current) return null;
    pending = null;
    clearTimeout(current.timer);
    onChange(null);
    return current;
  }
  const flush = () => take()?.run();

  return {
    schedule(label: string, run: () => void) {
      if (pending) return;
      pending = { run, timer: setTimeout(flush, delayMs) };
      onChange(label);
    },
    cancel() {
      take();
    },
    flush,
  };
}
