// 状態の送信（docs/02_仕様書.md §3.4 の game:snap）。t・s・r は room 側が足す。
import { pack, flagsOf } from '../../shared/sim.js';

const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

/** → { a, me, o } か、その slot が居なければ null */
export function buildSnapshot(players, order, slot) {
  const self = players.get(slot);
  if (!self) return null;
  const o = [];
  for (const s of order) {
    if (s === slot) continue;
    const q = players.get(s).p;
    o.push([s, r2(q.x), r2(q.y), r2(q.z), r3(q.yaw), r3(q.pitch), flagsOf(q)]);
  }
  return { a: self.inp.ack, me: pack(self.p), o };
}
