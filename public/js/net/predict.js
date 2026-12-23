// 自機の予測と合わせ直し（docs/02_仕様書.md §3.7）。
// 入力を押した瞬間に shared/sim で先に動かし、サーバーの返事が来たら、そこから未処理の入力をやり直す。DOM は使わない。
import { createPlayer, step, unpack, inputFromWire } from '../../../shared/sim.js';

const MAX_PENDING = 240;   // 覚えておく入力の数（4秒ぶん。これより遅れたら古いものは捨てる）

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const r2 = (v) => Math.round(v * 100) / 100;
const r4 = (v) => Math.round(v * 10000) / 10000;
function wrapAngle(a) {
  a %= Math.PI * 2;
  if (a > Math.PI) a -= Math.PI * 2; else if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function createPredictor({ cfg, map, slot }) {
  const me = createPlayer(cfg, slot);
  me.rx = 0; me.ry = 0; me.rz = 0;
  const stepSec = 1 / cfg.net.tickRate;
  const snapD2 = cfg.net.snapDistance * cfg.net.snapDistance;
  const decay = Math.LN10 / (cfg.net.correctionMs / 1000);   // correctionMs で、ずれの9割を直す
  let pending = [];          // まだサーバーの返事が無い入力 [{ seq, input }]
  let seq = 0;
  let px = 0, py = 0, pz = 0;        // 1ステップ前の位置（描画でステップの間をつなぐ）
  let ex = 0, ey = 0, ez = 0;        // 合わせ直しで出たずれ（少しずつ 0 へ）
  let started = false;

  return {
    me,
    get seq() { return seq; },
    get pendingCount() { return pending.length; },

    /**
     * 入力を1個作って先に動かす。
     * sample = { mx, mz, yaw, pitch, buttons }（mx・mz は -1〜1）、viewTick = ほかの人を描いているティック
     * → { wire, events }（wire はそのまま送る配列、events は sim.step の出来事）
     */
    tick(sample, viewTick) {
      seq += 1;
      const wire = [
        seq,
        Math.round(clamp(sample.mx || 0, -1, 1) * 127),
        Math.round(clamp(sample.mz || 0, -1, 1) * 127),
        r4(wrapAngle(sample.yaw || 0)),
        r4(clamp(sample.pitch || 0, -cfg.player.pitchLimit, cfg.player.pitchLimit)),
        sample.buttons | 0,
        r2(Math.max(0, viewTick)),
      ];
      // サーバーとまったく同じ値で動かすため、送る配列から入力を作り直す
      const input = inputFromWire(wire);
      px = me.x; py = me.y; pz = me.z;
      const events = step(me, input, map, cfg);
      pending.push({ seq, input });
      if (pending.length > MAX_PENDING) pending.shift();
      return { wire, events };
    },

    /** スナップショットが届いた。a = 処理ずみの入力の番号、meArr = sim.pack() の配列 */
    onSnapshot(a, meArr) {
      const bx = me.x, by = me.y, bz = me.z;
      unpack(meArr, me);
      let i = 0;
      while (i < pending.length && pending[i].seq <= a) i++;
      if (i > 0) pending = pending.slice(i);
      for (const p of pending) step(me, p.input, map, cfg);   // やり直し。出来事は最初の予測で出しているので捨てる
      const dx = bx - me.x, dy = by - me.y, dz = bz - me.z;
      if (!started || dx * dx + dy * dy + dz * dz > snapD2) {
        // 最初と、大きくずれたとき（復活も含む）は一気に直す
        started = true;
        ex = 0; ey = 0; ez = 0;
        px = me.x; py = me.y; pz = me.z;
      } else {
        ex += dx; ey += dy; ez += dz;
        px -= dx; py -= dy; pz -= dz;
      }
    },

    /** 描画用の位置（rx, ry, rz）を更新する。alpha = 次のステップまでの進み具合（0〜1） */
    render(dt, alpha) {
      const k = Math.exp(-decay * dt);
      ex *= k; ey *= k; ez *= k;
      const f = clamp(alpha, 0, 1);
      me.rx = px + (me.x - px) * f + ex;
      me.ry = py + (me.y - py) * f + ey;
      me.rz = pz + (me.z - pz) * f + ez;
    },

    stepSec,
  };
}
