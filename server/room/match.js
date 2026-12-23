// 試合の進行（docs/02_仕様書.md §1.3・§1.4）。スコア・復活・勝敗・配信。
// 戦闘そのもの（移動・当たり）は game 側。ここは game の関数（§5.1）だけを使う。
import { EV, ERR, FLAG, GEV, PHASE, TEAM } from '../../shared/constants.js';
import { sendError } from '../io.js';
import { otherTeam } from './teams.js';
import { pickSpawn } from './spawn.js';

const teamIndex = (team) => (team === TEAM.A ? 0 : 1);
const spawnEvent = (slot, x, y, z, yaw) => ({ k: GEV.SPAWN, slot, p: [x, y, z], yaw });

/** 試合を始める。全員へ `match:start` を送り、全員を出撃させる */
export function startMatch(room, deps) {
  const { io, cfg, createGame, map } = deps;
  const m = {
    map,
    score: [0, 0],
    stats: new Map(),                         // member.id → { slot, name, team, kills, deaths }
    respawns: [],                             // { id, slot, at }
    tickKills: [],                            // このティックで出た kill（hit のあとに並べる）
    out: [],                                  // まだ配っていない出来事
    spawnSeq: { [TEAM.A]: 0, [TEAM.B]: 0 },
    timeLimitTicks: cfg.match.timeLimitSec * cfg.net.tickRate,
    ended: false,
  };
  room.match = m;
  room.score = m.score;
  room.game = createGame({ map, cfg, hooks: { onKill: (k) => onKill(room, k, deps) } });
  room.phase = PHASE.PLAYING;
  for (const mem of room.sortedMembers()) {
    deploy(room, mem, false);
    io.to(mem.id).emit(EV.MATCH_START, startPayload(room, mem, deps));
  }
}

function startPayload(room, mem, { cfg }) {
  return {
    mapId: room.match.map.id, you: { slot: mem.slot, team: mem.team },
    killTarget: cfg.match.killTarget, timeLimitTicks: room.match.timeLimitTicks,
  };
}

// 1人を出撃させる。awayFromEnemies なら、生きている敵から一番遠い点を選ぶ
function deploy(room, mem, awayFromEnemies) {
  const m = room.match;
  const enemies = awayFromEnemies ? room.game.alivePositions(otherTeam(mem.team)) : [];
  const pt = pickSpawn(m.map, mem.team, enemies, m.spawnSeq[mem.team]++);
  room.game.addPlayer(mem.slot, mem.team, pt);
  m.stats.set(mem.id, { slot: mem.slot, name: mem.name, team: mem.team, kills: 0, deaths: 0 });
  m.out.push(spawnEvent(mem.slot, pt.x, 0, pt.z, pt.yaw));
}

/** 試合の途中で入った人を出撃させる（§1.2）。本人には `match:start` と、いま出ている全員ぶんの `spawn` を送る */
export function joinMatch(room, mem, deps) {
  const { io } = deps;
  io.to(mem.id).emit(EV.MATCH_START, startPayload(room, mem, deps));
  deploy(room, mem, true);
  // いま出ているほかの人（本人のぶんは、次の配信で全員と一緒に届く）
  const snap = room.game.snapshotFor(mem.slot);
  const evs = [];
  for (const o of snap.o) {
    const dead = (o[6] & FLAG.DEAD) !== 0;
    if (!dead) evs.push(spawnEvent(o[0], o[1], o[2], o[3], o[4]));
  }
  if (evs.length) io.to(mem.id).emit(EV.GAME_EVENTS, evs);
}

/** 試合の途中で抜けた（キルはチームのスコアに残る） */
export function leaveMatch(room, mem) {
  const m = room.match;
  if (!m || !room.game) return;
  room.game.removePlayer(mem.slot);
  m.respawns = m.respawns.filter((r) => r.id !== mem.id);
}

function onKill(room, { by, to, head }, { cfg }) {
  const m = room.match;
  const killer = room.memberBySlot(by), victim = room.memberBySlot(to);
  if (killer) {
    m.score[teamIndex(killer.team)] += 1;
    const ks = m.stats.get(killer.id); if (ks) ks.kills += 1;
  }
  if (victim) {
    const vs = m.stats.get(victim.id); if (vs) vs.deaths += 1;
    m.respawns.push({ id: victim.id, slot: to, at: room.game.tick + cfg.match.respawnSec * cfg.net.tickRate });
  }
  m.tickKills.push({ k: GEV.KILL, by, to, head: head ? 1 : 0 });
}

/**
 * 1ティック進める。試合が終わったら true。
 * @param kick (member) => void  入力が長く無い人を部屋から外す
 */
export function tickMatch(room, deps, kick) {
  const { cfg } = deps;
  const m = room.match, game = room.game;
  game.step();
  // 出来事は起きた順に: shot・hit → kill
  const evs = game.drainEvents();
  for (const e of evs) m.out.push(e);
  for (const e of m.tickKills) m.out.push(e);
  m.tickKills.length = 0;

  // 復活
  if (m.respawns.length) {
    const rest = [];
    for (const r of m.respawns) {
      if (r.at > game.tick) { rest.push(r); continue; }
      const mem = room.members.get(r.id);
      if (!mem || mem.slot !== r.slot) continue;
      const pt = pickSpawn(m.map, mem.team, game.alivePositions(otherTeam(mem.team)), m.spawnSeq[mem.team]++);
      game.respawn(mem.slot, pt);
      m.out.push(spawnEvent(mem.slot, pt.x, 0, pt.z, pt.yaw));
    }
    m.respawns = rest;
  }

  // 入力が長く無い人を外す
  const idleLimit = cfg.net.idleKickSec * cfg.net.tickRate;
  for (const mem of [...room.members.values()]) {
    if (game.idleTicks(mem.slot) >= idleLimit) kick(mem);
  }
  if (room.members.size === 0) return false;   // 部屋ごと消えた

  // 勝敗
  const target = cfg.match.killTarget;
  if (m.score[0] >= target || m.score[1] >= target || game.tick >= m.timeLimitTicks) {
    endMatch(room, deps);
    return true;
  }
  return false;
}

function endMatch(room, deps) {
  const { io, cfg } = deps;
  const m = room.match;
  sendMatch(room, deps);   // 最後の出来事と状態を配ってから終わりを知らせる
  const [a, b] = m.score;
  const winner = a > b ? TEAM.A : b > a ? TEAM.B : 'draw';
  const stats = [...m.stats.values()].map((s) => ({ ...s }));
  room.phase = PHASE.RESULT;
  room.game = null;
  room.match = null;
  room.resultTicksLeft = cfg.room.resultSec * cfg.net.tickRate;
  const payload = { winner, score: [a, b], stats };
  for (const mem of room.members.values()) io.to(mem.id).emit(EV.MATCH_END, payload);
}

/** `game:ev` と `game:snap` を配る（送信のタイミングで呼ぶ） */
export function sendMatch(room, { io }) {
  const m = room.match, game = room.game;
  if (!m || !game) return;
  const events = m.out;
  m.out = [];
  const r = Math.max(0, m.timeLimitTicks - game.tick);
  for (const mem of room.members.values()) {
    const snap = game.snapshotFor(mem.slot);
    if (!snap) continue;
    if (events.length) {
      // shot は撃った本人には送らない
      const evs = events.filter((e) => !(e.k === GEV.SHOT && e.by === mem.slot));
      if (evs.length) io.to(mem.id).emit(EV.GAME_EVENTS, evs);
    }
    io.to(mem.id).emit(EV.GAME_SNAP, { t: game.tick, a: snap.a, me: snap.me, o: snap.o, s: [m.score[0], m.score[1]], r });
  }
}

/** 入力が長く無かった人へ知らせる */
export function notifyTimeout(io, id) {
  sendError(io.to(id), ERR.TIMEOUT);
}
