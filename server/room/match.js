// 試合の進行（docs/02_仕様書.md §1.3・§1.4）。スコア・復活・勝敗・配信。
// 戦闘そのもの（移動・当たり）は game 側。ここは game の関数（§5.1）だけを使う。
import { EV, ERR, FLAG, GEV, PHASE, TEAM, LOOK_BODY, LOOK_GUN } from '../../shared/constants.js';

const BOT_BODIES = Object.values(LOOK_BODY), BOT_GUNS = Object.values(LOOK_GUN);   // CPU の見た目は、番号の順に回す
import { sendError } from '../io.js';
import { otherTeam, countTeams } from './teams.js';
import { pickSpawn } from './spawn.js';
import { buildNav } from '../bot/nav.js';
import { createBot } from '../bot/ai.js';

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
    brains: new Map(),                        // CPU の頭。member.id → bot（server/bot/ai.js）
    nav: null,                                // CPU の道さがし（CPU が出るときに作る）
    zones: null,                              // チームごとの、スポーンのまわり（相手チームの CPU は入らない）
  };
  room.match = m;
  room.score = m.score;
  room.game = createGame({ map, cfg, hooks: { onKill: (k) => onKill(room, k, deps) } });
  room.phase = PHASE.PLAYING;
  for (const mem of room.sortedMembers()) {
    deploy(room, mem, false);
    io.to(mem.id).emit(EV.MATCH_START, startPayload(room, mem, deps));
  }
  fillWithBots(room, deps, false);
}

/**
 * 空きを CPU で埋める（部屋の fillBots が入のときだけ）。どちらのチームも teamSize 人になるまで足す。
 * awayFromEnemies: 試合の途中で足すときは、敵から遠いスポーン点に出す
 */
export function fillWithBots(room, deps, awayFromEnemies) {
  const { cfg } = deps;
  const m = room.match;
  if (!room.fillBots || !m || !room.game) return 0;
  if (!m.nav) {
    m.nav = buildNav(m.map, cfg);
    m.zones = { [TEAM.A]: m.nav.spawnZone(TEAM.A, cfg.bot.spawnAvoidRadius), [TEAM.B]: m.nav.spawnZone(TEAM.B, cfg.bot.spawnAvoidRadius) };
  }
  let added = 0;
  for (const team of [TEAM.A, TEAM.B]) {
    for (;;) {
      if (countTeams(room.members.values(), false)[team] >= room.teamSize) break;
      const slot = room.freeSlot(cfg.room.maxMembers);
      if (slot < 0) break;
      const n = ++room.botSeq;
      const mem = {
        id: `bot:${n}`, slot, name: `${cfg.bot.namePrefix}${n}`, team, order: Infinity, bot: true,
        body: BOT_BODIES[n % BOT_BODIES.length], gun: BOT_GUNS[(n + 1) % BOT_GUNS.length],
      };
      room.members.set(mem.id, mem);
      m.brains.set(mem.id, createBot({ cfg, map: m.map, nav: m.nav, slot, seed: n, avoid: m.zones[otherTeam(team)] }));
      deploy(room, mem, awayFromEnemies);
      added += 1;
    }
  }
  return added;
}

/** 人が team に入れるように、そのチームがいっぱいなら CPU を1体外す（倒れている CPU を先に選ぶ） */
export function makeRoomForHuman(room, team) {
  const m = room.match;
  if (!m || !room.game) return;
  if (countTeams(room.members.values(), false)[team] < room.teamSize) return;
  let pick = null;
  for (const mem of room.members.values()) {
    if (!mem.bot || mem.team !== team) continue;
    const p = room.game.getPlayer(mem.slot);
    if (!pick || (p && p.dead)) pick = mem;
    if (p && p.dead) break;
  }
  if (pick) removeBot(room, pick);
}

function removeBot(room, mem) {
  const m = room.match;
  if (room.game) room.game.removePlayer(mem.slot);
  if (m) { m.respawns = m.respawns.filter((r) => r.id !== mem.id); m.brains.delete(mem.id); }
  room.members.delete(mem.id);
}

// CPU の入力を作って、人の入力と同じ道で入れる
function driveBots(room) {
  const m = room.match, game = room.game;
  if (m.brains.size === 0) return;
  // チームごとの、いま場にいる人たち
  const byTeam = { [TEAM.A]: [], [TEAM.B]: [] };
  for (const mem of room.members.values()) {
    const p = game.getPlayer(mem.slot);
    if (p) byTeam[mem.team].push({ slot: mem.slot, x: p.x, y: p.y, z: p.z, duck: p.duck, dead: p.dead });
  }
  for (const [id, brain] of m.brains) {
    const mem = room.members.get(id);
    const p = mem ? game.getPlayer(mem.slot) : null;
    if (!p) continue;
    game.pushInputs(mem.slot, [brain.think(game.tick, p, byTeam[otherTeam(mem.team)])]);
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
  m.stats.set(mem.id, mem.bot
    ? { slot: mem.slot, name: mem.name, team: mem.team, kills: 0, deaths: 0, bot: true }
    : { slot: mem.slot, name: mem.name, team: mem.team, kills: 0, deaths: 0 });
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
  driveBots(room);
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
  for (const mem of room.humans()) {
    if (game.idleTicks(mem.slot) >= idleLimit) kick(mem);
  }
  if (room.humanCount() === 0) return false;   // 部屋ごと消えた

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
  // CPU は試合のあいだだけ居る
  for (const mem of [...room.members.values()]) if (mem.bot) room.members.delete(mem.id);
  room.phase = PHASE.RESULT;
  room.game = null;
  room.match = null;
  room.resultTicksLeft = cfg.room.resultSec * cfg.net.tickRate;
  const payload = { winner, score: [a, b], stats };
  for (const mem of room.humans()) io.to(mem.id).emit(EV.MATCH_END, payload);
}

/** `game:ev` と `game:snap` を配る（送信のタイミングで呼ぶ） */
export function sendMatch(room, { io }) {
  const m = room.match, game = room.game;
  if (!m || !game) return;
  const events = m.out;
  m.out = [];
  const r = Math.max(0, m.timeLimitTicks - game.tick);
  for (const mem of room.humans()) {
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
