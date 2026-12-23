// game のテスト用の道具。
import baseCfg from '../../shared/config.js';
import { TEAM } from '../../shared/constants.js';
import { createGame } from '../../server/game/index.js';

/** 拡散の無い設定（狙った所へまっすぐ飛ぶ） */
export function testCfg() {
  const cfg = structuredClone(baseCfg);
  cfg.weapons.rifle.spreadDeg = 0;
  cfg.weapons.rifle.adsSpreadDeg = 0;
  return cfg;
}

export const flat = (solids = []) => ({ id: 'flat', bounds: { x0: -60, x1: 60, z0: -60, z1: 60 }, solids, spawns: { A: [], B: [] } });

/** 配列の Input を作る: [seq, mx, mz, yaw, pitch, buttons, viewTick] */
export const wire = (seq, o = {}) => [seq, o.mx ?? 0, o.mz ?? 0, o.yaw ?? 0, o.pitch ?? 0, o.buttons ?? 0, o.viewTick ?? 0];

/** 目の位置 from から点 to を向く yaw・pitch（前は (-sin yaw, -cos yaw)） */
export function aimAt(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

/**
 * 戦闘ひとそろい。players = [{ slot, team, x, z, yaw? }]
 * → { game, cfg, kills, seq, send(slot, o), idleAll(except), run(n, fn) }
 */
export function setup(players, { map = flat(), cfg = testCfg() } = {}) {
  const kills = [];
  const game = createGame({ map, cfg, hooks: { onKill: (k) => kills.push(k) } });
  const seq = new Map();
  for (const p of players) {
    game.addPlayer(p.slot, p.team ?? TEAM.A, { x: p.x ?? 0, z: p.z ?? 0, yaw: p.yaw ?? 0 });
    seq.set(p.slot, 0);
  }
  /** その slot の次の番号で入力を1個送る */
  const send = (slot, o = {}) => {
    const n = seq.get(slot) + 1; seq.set(slot, n);
    game.pushInputs(slot, [wire(n, o)]);
    return n;
  };
  /** n ティック進める。fn(i) で、そのティックの前に入力を送る。fn が無ければ全員が何もしない入力を送る */
  const run = (n, fn) => {
    for (let i = 0; i < n; i++) {
      if (fn) fn(i); else for (const s of seq.keys()) if (game.getPlayer(s)) send(s);
      game.step();
    }
  };
  return { game, cfg, kills, seq, send, run };
}
