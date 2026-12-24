// 射撃の判定（docs/02_仕様書.md §3.6）。即着弾。相手を「撃った人が見ていたティック」まで巻き戻して当てる。
import { GEV, WEAPON_ID } from '../../shared/constants.js';
import { raycastWorld, rayPlayer } from '../../shared/collide.js';
import { crouchDrop } from '../../shared/sim.js';
import { sampleAt } from './history.js';

const r2 = (v) => Math.round(v * 100) / 100;
const tmp = { x: 0, y: 0, z: 0, duck: 0 };

/**
 * 弾1発を判定する。出来事（shot・hit）を events へ足し、倒したら hooks.onKill を呼ぶ。
 * @param g        { cfg, map, players, tick, hooks, events }
 * @param shooter  撃った人（game の中のプレイヤー）
 * @param o        目の位置 { x, y, z }
 * @param d        弾の向き { x, y, z }（長さ1）
 * @param viewTick 撃った人が、ほかの人をどのティックの位置で見ていたか
 */
export function resolveShot(g, shooter, o, d, viewTick) {
  const { cfg, map, players, tick, hooks, events } = g;
  const w = cfg.weapons[WEAPON_ID];

  // まずマップと当てて、壁までの距離を出す（射程を超えない）
  const wall = raycastWorld(map.solids, o, d, w.range);
  let bestT = wall ? wall.t : w.range;

  // 巻き戻すティックは [今 - maxRewindTicks, 今] に収める
  const lo = tick - cfg.net.maxRewindTicks;
  const vt = viewTick < lo ? lo : viewTick > tick ? tick : viewTick;

  let target = null, head = false;
  const drop = crouchDrop(cfg);
  for (const pl of players.values()) {
    if (pl === shooter || pl.team === shooter.team) continue;   // 自分と味方には当たらない
    if (pl.p.dead) continue;                                     // 今倒れている人には当たらない
    const pos = sampleAt(pl.hist, vt, tick, pl.p, tmp);
    if (!pos) continue;                                          // そのとき倒れていた・居なかった
    const hit = rayPlayer(o, d, pos.x, pos.y, pos.z, cfg, drop * pos.duck);   // しゃがんでいたぶん、当たりの形を下げる
    if (hit && hit.t < bestT) { bestT = hit.t; target = pl; head = hit.head; }
  }

  events.push({
    k: GEV.SHOT, by: shooter.slot,
    o: [r2(o.x), r2(o.y), r2(o.z)],
    h: [r2(o.x + d.x * bestT), r2(o.y + d.y * bestT), r2(o.z + d.z * bestT)],
  });
  if (!target) return;

  const dmg = head ? w.damage * w.headMul : w.damage;
  const tp = target.p;
  tp.hp = Math.max(0, tp.hp - dmg);
  events.push({ k: GEV.HIT, by: shooter.slot, to: target.slot, dmg, head: head ? 1 : 0, hp: tp.hp });
  if (tp.hp <= 0) {
    tp.dead = true;
    if (hooks.onKill) hooks.onKill({ by: shooter.slot, to: target.slot, head });
  }
}
