// 1人が1秒に送れるメッセージの数を数える（docs/02_仕様書.md §3.1）。

/**
 * @param opts.max      1つの窓（windowMs）で通す数
 * @param opts.windowMs 窓の長さ（既定 1000ms）
 * @param opts.now      時刻（テスト用に差しかえられる）
 */
export function createRateLimiter({ max, windowMs = 1000, now = Date.now }) {
  const table = new Map();   // id → { start, n, warned }
  function entry(id) {
    const t = now();
    let e = table.get(id);
    if (!e || t - e.start >= windowMs) { e = { start: t, n: 0, warned: false }; table.set(id, e); }
    return e;
  }
  return {
    /** 1つ数えて、通してよければ true */
    allow(id) {
      const e = entry(id);
      e.n += 1;
      return e.n <= max;
    },
    /** 超えたことを知らせるのは窓ごとに1回だけにする。知らせてよければ true */
    shouldWarn(id) {
      const e = entry(id);
      if (e.warned) return false;
      e.warned = true;
      return true;
    },
    drop(id) { table.delete(id); },
  };
}
