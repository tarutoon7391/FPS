// 試合1回ぶんの戦闘（docs/02_仕様書.md §5.1）。入力の処理・位置の記録・巻き戻し判定・状態の送信。
// 部屋・チーム分け・スコア・復活の時期は room 側が決める。ここは slot と team だけを知っている。
import { SEV } from '../../shared/constants.js';
import { createPlayer, spawn, step as simStep } from '../../shared/sim.js';
import { createInputState, enqueue, consume } from './inputs.js';
import { createHistory, record } from './history.js';
import { resolveShot } from './hitscan.js';
import { buildSnapshot } from './snapshot.js';

/**
 * @param {{ map: Object, cfg: Object, hooks?: import('../contract.js').GameHooks }} opts
 * @returns {import('../contract.js').Game}
 */
export function createGame({ map, cfg, hooks = {} }) {
  const players = new Map();   // slot → { slot, team, p, inp, hist }
  let order = [];              // slot の小さい順
  let events = [];

  const game = {
    tick: 0,

    addPlayer(slot, team, point) {
      const p = createPlayer(cfg, slot);
      spawn(p, cfg, point);
      const pl = { slot, team, p, inp: createInputState(), hist: createHistory(cfg) };
      players.set(slot, pl);
      order = [...players.keys()].sort((a, b) => a - b);
      record(pl.hist, game.tick, p);
    },

    removePlayer(slot) {
      players.delete(slot);
      order = [...players.keys()].sort((a, b) => a - b);
    },

    respawn(slot, point) {
      const pl = players.get(slot);
      if (pl) spawn(pl.p, cfg, point);
    },

    pushInputs(slot, inputs) {
      const pl = players.get(slot);
      if (pl) enqueue(pl.inp, inputs, cfg);
    },

    step() {
      game.tick += 1;
      const g = { cfg, map, players, tick: game.tick, hooks, events };
      for (const slot of order) {
        const pl = players.get(slot);
        if (!pl) continue;
        consume(pl.inp, cfg,
          (inp) => runStep(g, pl, inp),
          () => ({ seq: pl.inp.ack, mx: 0, mz: 0, yaw: pl.p.yaw, pitch: pl.p.pitch, buttons: 0, viewTick: game.tick }));
      }
      // このティックの位置を全員ぶん記録する
      for (const slot of order) {
        const pl = players.get(slot);
        if (pl) record(pl.hist, game.tick, pl.p);
      }
    },

    snapshotFor(slot) { return buildSnapshot(players, order, slot); },

    drainEvents() { const out = events; events = []; return out; },

    alivePositions(team) {
      const out = [];
      for (const pl of players.values()) if (pl.team === team && !pl.p.dead) out.push({ x: pl.p.x, z: pl.p.z });
      return out;
    },

    idleTicks(slot) {
      const pl = players.get(slot);
      return pl ? pl.inp.idle : 0;
    },

    /** テストと確認用: その slot の Player（shared/sim.js の形）。居なければ null */
    getPlayer(slot) {
      const pl = players.get(slot);
      return pl ? pl.p : null;
    },
  };

  function runStep(g, pl, inp) {
    const evs = simStep(pl.p, inp, map, cfg);
    for (const e of evs) {
      if (e.k !== SEV.FIRE) continue;
      const o = { x: e.o[0], y: e.o[1], z: e.o[2] };
      for (const dir of e.d) {
        resolveShot(g, pl, o, { x: dir[0], y: dir[1], z: dir[2] }, inp.viewTick ?? g.tick);
      }
    }
  }

  return game;
}
