// ほかの人の補間（docs/02_仕様書.md §3.7）。
// 届いた状態をためておき、少し前のティック（viewTick）の位置を前後から直線でつないで出す。DOM は使わない。
export function createInterp(cfg) {
  const bufs = new Map();   // slot → [{ t, x, y, z, yaw, pitch, flags }, ...]（t の小さい順）
  const keep = cfg.net.historyTicks;
  const snapD2 = cfg.net.snapDistance * cfg.net.snapDistance;

  function lerpAngle(a, b, f) {
    let d = (b - a) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2;
    return a + d * f;
  }

  return {
    reset() { bufs.clear(); },
    remove(slot) { bufs.delete(slot); },
    slots() { return [...bufs.keys()]; },
    /** スナップショットの o の1行 [slot, x, y, z, yaw, pitch, flags] を入れる */
    push(t, row) {
      const slot = row[0];
      let b = bufs.get(slot);
      if (!b) { b = []; bufs.set(slot, b); }
      if (b.length && t <= b[b.length - 1].t) return;   // 古いものは捨てる
      b.push({ t, x: row[1], y: row[2], z: row[3], yaw: row[4], pitch: row[5], flags: row[6] });
      while (b.length > 2 && b[0].t < t - keep) b.shift();
    },
    /** このスナップショットに居なかった slot を片づける */
    prune(present) {
      for (const slot of [...bufs.keys()]) if (!present.has(slot)) bufs.delete(slot);
    },
    /** viewTick の位置を out に書く。記録が無ければ false */
    sample(slot, viewTick, out) {
      const b = bufs.get(slot);
      if (!b || !b.length) return false;
      let a = b[0], c = b[b.length - 1];
      if (viewTick <= a.t) c = a;
      else if (viewTick >= c.t) a = c;
      else {
        for (let i = b.length - 2; i >= 0; i--) {
          if (b[i].t <= viewTick) { a = b[i]; c = b[i + 1]; break; }
        }
      }
      if (a === c) {
        out.x = a.x; out.y = a.y; out.z = a.z; out.yaw = a.yaw; out.pitch = a.pitch; out.flags = a.flags;
        return true;
      }
      const dx = c.x - a.x, dy = c.y - a.y, dz = c.z - a.z;
      if (dx * dx + dy * dy + dz * dz > snapD2) {
        // 復活などで大きく飛んだときは、つながずに前の位置のまま待つ
        out.x = a.x; out.y = a.y; out.z = a.z; out.yaw = a.yaw; out.pitch = a.pitch; out.flags = a.flags;
        return true;
      }
      const f = (viewTick - a.t) / (c.t - a.t);
      out.x = a.x + dx * f; out.y = a.y + dy * f; out.z = a.z + dz * f;
      out.yaw = lerpAngle(a.yaw, c.yaw, f); out.pitch = a.pitch + (c.pitch - a.pitch) * f;
      out.flags = a.flags;
      return true;
    },
  };
}
