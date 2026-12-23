// サーバーのティックの見積もり（docs/02_仕様書.md §3.7）。
// 届いたスナップショットの t と届いた時刻から作り、揺れをならす。DOM は使わない。
export function createClock(cfg) {
  const rate = cfg.net.tickRate;
  let offset = null;   // サーバーのティック − 手元の時刻（ティック単位）
  return {
    reset() { offset = null; },
    ready() { return offset !== null; },
    /** t: スナップショットのティック、nowMs: 届いた時刻 */
    onSnapshot(t, nowMs) {
      const sample = t - nowMs / 1000 * rate;
      // 最初と、大きくずれたとき（0.5秒以上）は一気に合わせる
      if (offset === null || Math.abs(sample - offset) > rate * 0.5) offset = sample;
      else offset += (sample - offset) * 0.1;
    },
    /** 今のサーバーのティックの見積もり（小数あり）。まだ分からなければ -1 */
    now(nowMs) { return offset === null ? -1 : nowMs / 1000 * rate + offset; },
  };
}
