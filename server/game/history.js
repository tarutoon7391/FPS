// 位置の記録（docs/02_仕様書.md §3.6 の 5）。全員の位置を historyTicks ぶん覚えておき、
// 撃った人が見ていたティックまで相手を巻き戻すのに使う。

export function createHistory(cfg) {
  const size = cfg.net.historyTicks + 1;
  return { size, buf: new Array(size).fill(null), first: -1 };
}

/** そのティックの位置を記録する */
export function record(h, tick, p) {
  if (h.first < 0) h.first = tick;
  const i = tick % h.size;
  const e = h.buf[i] || (h.buf[i] = { tick: 0, x: 0, y: 0, z: 0, duck: 0, dead: false });
  e.tick = tick; e.x = p.x; e.y = p.y; e.z = p.z; e.duck = p.duck || 0; e.dead = p.dead;
}

// ティック t の記録。今のティック以降は今の位置、古すぎるものは一番古い記録、居なかったら null
function entry(h, t, curTick, live) {
  if (t >= curTick) return live;
  if (h.first < 0 || t < h.first) return null;
  const e = h.buf[t % h.size];
  if (e && e.tick === t) return e;
  const oldest = Math.max(h.first, curTick - h.size);
  const o = h.buf[oldest % h.size];
  return o && o.tick === oldest ? o : null;
}

/**
 * ティック vt（小数あり）での位置としゃがみの度合い（duck）。ティックの間は直線でつなぐ。
 * そのティックで倒れていた・まだ居なかったなら null。
 * @param live 今の位置（{ x, y, z, duck, dead }）。curTick ぶんの記録はまだ無いので、これを使う
 */
export function sampleAt(h, vt, curTick, live, out) {
  const t0 = Math.floor(vt), f = vt - t0;
  const a = entry(h, t0, curTick, live);
  if (!a || a.dead) return null;
  const b = f > 0 ? entry(h, t0 + 1, curTick, live) : null;
  if (!b || b.dead) { out.x = a.x; out.y = a.y; out.z = a.z; out.duck = a.duck || 0; return out; }
  out.x = a.x + (b.x - a.x) * f;
  out.y = a.y + (b.y - a.y) * f;
  out.z = a.z + (b.z - a.z) * f;
  out.duck = (a.duck || 0) + ((b.duck || 0) - (a.duck || 0)) * f;
  return out;
}
