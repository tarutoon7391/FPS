// 部屋の管理（docs/02_仕様書.md §1.1・§1.2・§5.2）。部屋と試合はメモリに持つ。
import { EV, ERR, PHASE, LOOK_DEFAULT, LOOK_STAGE_DEFAULT } from '../../shared/constants.js';
import { getMap, DEFAULT_MAP_ID } from '../../shared/maps/index.js';
import { fail } from '../io.js';
import { pickTeam, teamHasRoom, countTeams } from './teams.js';
import { startMatch, joinMatch, leaveMatch, tickMatch, sendMatch, notifyTimeout, makeRoomForHuman, fillWithBots } from './match.js';

class Room {
  constructor(code, teamSize) {
    this.code = code;
    this.teamSize = teamSize;   // 1チームの人数（1〜cfg.room.teamMax。ホストがロビーで変える）
    this.fillBots = false;      // 試合のあいだ、空きを CPU で埋めるか
    this.stage = LOOK_STAGE_DEFAULT;   // ステージの見た目（ホストがロビーで変える。形と当たりは同じ）
    this.botSeq = 0;            // CPU につける番号
    this.phase = PHASE.LOBBY;
    this.hostId = null;
    this.members = new Map();   // id → { id, slot, name, team, body, gun, order, bot? }。人は socketId、CPU は 'bot:番号'。body・gun は見た目
    this.score = [0, 0];
    this.game = null;           // playing の間だけ Game
    this.match = null;
    this.resultTicksLeft = 0;
  }
  slotOf(socketId) {
    const m = this.members.get(socketId);
    return m ? m.slot : -1;
  }
  memberBySlot(slot) {
    for (const m of this.members.values()) if (m.slot === slot) return m;
    return null;
  }
  humans() {
    const out = [];
    for (const m of this.members.values()) if (!m.bot) out.push(m);
    return out;
  }
  humanCount() {
    let n = 0;
    for (const m of this.members.values()) if (!m.bot) n += 1;
    return n;
  }
  sortedMembers() {
    return [...this.members.values()].sort((a, b) => a.slot - b.slot);
  }
  freeSlot(max) {
    const used = new Set();
    for (const m of this.members.values()) used.add(m.slot);
    for (let s = 0; s < max; s++) if (!used.has(s)) return s;
    return -1;
  }
  /** RoomState（§3.4） */
  state() {
    return {
      code: this.code, phase: this.phase, hostId: this.hostId,
      members: this.sortedMembers().map((m) => (m.bot
        ? { id: m.id, slot: m.slot, name: m.name, team: m.team, body: m.body, gun: m.gun, bot: true }
        : { id: m.id, slot: m.slot, name: m.name, team: m.team, body: m.body, gun: m.gun })),
      score: [this.score[0], this.score[1]],
      teamSize: this.teamSize, fillBots: this.fillBots, stage: this.stage,
    };
  }
}

/**
 * @param {{ io: Object, cfg: Object, createGame: Function, map?: Object }} opts
 *   map は省くと既定のマップ（テストでは小さなマップを渡せる）
 * @returns {import('../contract.js').RoomManager}
 */
export function createRoomManager({ io, cfg, createGame, map }) {
  const byCode = new Map();     // code → Room
  const bySocket = new Map();   // socketId → Room
  const deps = { io, cfg, createGame, map: map || getMap(DEFAULT_MAP_ID) };
  let order = 0;                // 入った順（ホストの引き継ぎに使う）

  function newCode() {
    const { codeLength, codeChars } = cfg.room;
    for (;;) {
      let c = '';
      for (let i = 0; i < codeLength; i++) c += codeChars[Math.floor(Math.random() * codeChars.length)];
      if (!byCode.has(c)) return c;
    }
  }

  function broadcastState(room) {
    const st = room.state();
    for (const m of room.members.values()) if (!m.bot) io.to(m.id).emit(EV.ROOM_STATE, st);
  }

  function addMember(room, socketId, name, look = LOOK_DEFAULT) {
    const team = pickTeam(room.members.values());   // 人の少ないほう（CPU は数えない）
    // 試合中でそのチームが CPU で埋まっていたら、CPU を1体外して席を空ける
    if (room.phase === PHASE.PLAYING && room.game) makeRoomForHuman(room, team);
    const mem = {
      id: socketId, slot: room.freeSlot(cfg.room.maxMembers), name,
      team, body: look.body, gun: look.gun, order: order++,
    };
    room.members.set(socketId, mem);
    bySocket.set(socketId, room);
    if (!room.hostId) room.hostId = socketId;
    return mem;
  }

  const joined = (room, mem) => ({ ok: true, you: { id: mem.id, slot: mem.slot }, room: room.state() });

  const rooms = {
    /** `room:create` */
    create(socketId, name, look) {
      if (bySocket.has(socketId)) return fail(ERR.ALREADY_IN_ROOM);
      const room = new Room(newCode(), cfg.room.teamMax);
      byCode.set(room.code, room);
      const mem = addMember(room, socketId, name, look);
      return joined(room, mem);
    },

    /**
     * `room:join`。reply を渡すと、返事（ack）→ `room:state` → （試合中なら）`match:start` の順で届くように、
     * 返事を先に送る
     */
    join(socketId, code, name, reply, look) {
      const answer = (res) => { if (reply) reply(res); return res; };
      if (bySocket.has(socketId)) return answer(fail(ERR.ALREADY_IN_ROOM));
      const room = byCode.get(code);
      if (!room) return answer(fail(ERR.ROOM_NOT_FOUND));
      if (room.humanCount() >= room.teamSize * 2) return answer(fail(ERR.ROOM_FULL));
      const mem = addMember(room, socketId, name, look);
      const res = answer(joined(room, mem));
      broadcastState(room);
      // 試合の途中なら、すぐ出撃する
      if (room.phase === PHASE.PLAYING && room.game) joinMatch(room, mem, deps);
      return res;
    },

    /** `room:leave`・切断・タイムアウト。部屋に居なければ何もしない */
    leave(socketId) {
      const room = bySocket.get(socketId);
      if (!room) return false;
      const mem = room.members.get(socketId);
      leaveMatch(room, mem);
      room.members.delete(socketId);
      bySocket.delete(socketId);
      if (room.humanCount() === 0) {
        // 人が全員抜けたら部屋を消す（CPU だけでは続けない）
        room.members.clear();
        room.game = null; room.match = null;
        byCode.delete(room.code);
        return true;
      }
      if (room.hostId === socketId) {
        // 一番古くからいる人が引き継ぐ
        let oldest = null;
        for (const m of room.humans()) if (!oldest || m.order < oldest.order) oldest = m;
        room.hostId = oldest.id;
      }
      // 試合中なら、抜けた人の席を CPU で埋め直す
      if (room.phase === PHASE.PLAYING && room.game) fillWithBots(room, deps, true);
      broadcastState(room);
      return true;
    },

    /** `room:team` */
    setTeam(socketId, team) {
      const room = bySocket.get(socketId);
      if (!room) return fail(ERR.NOT_IN_ROOM);
      if (room.phase !== PHASE.LOBBY) return fail(ERR.BAD_PHASE);
      const mem = room.members.get(socketId);
      if (mem.team === team) return { ok: true };
      if (!teamHasRoom(room.members.values(), team, room.teamSize)) return fail(ERR.TEAM_FULL);
      mem.team = team;
      broadcastState(room);
      return { ok: true };
    },

    /** `room:look`。自分の見た目（人と銃）を変える。ロビーの間だけ */
    setLook(socketId, { body, gun }) {
      const room = bySocket.get(socketId);
      if (!room) return fail(ERR.NOT_IN_ROOM);
      if (room.phase !== PHASE.LOBBY) return fail(ERR.BAD_PHASE);
      const mem = room.members.get(socketId);
      if (body !== undefined) mem.body = body;
      if (gun !== undefined) mem.gun = gun;
      broadcastState(room);
      return { ok: true };
    },

    /** `room:config`。ホストがロビーで、1チームの人数・「空きを CPU で埋める」・ステージの見た目を変える */
    setConfig(socketId, { teamSize, fillBots, stage }) {
      const room = bySocket.get(socketId);
      if (!room) return fail(ERR.NOT_IN_ROOM);
      if (room.hostId !== socketId) return fail(ERR.NOT_HOST);
      if (room.phase !== PHASE.LOBBY) return fail(ERR.BAD_PHASE);
      if (teamSize !== undefined) {
        // 今いる人数より小さくはできない
        const c = countTeams(room.members.values());
        if (c.A > teamSize || c.B > teamSize) return fail(ERR.TEAM_FULL);
        room.teamSize = teamSize;
      }
      if (fillBots !== undefined) room.fillBots = fillBots;
      if (stage !== undefined) room.stage = stage;
      broadcastState(room);
      return { ok: true };
    },

    /** `room:start` */
    start(socketId) {
      const room = bySocket.get(socketId);
      if (!room) return fail(ERR.NOT_IN_ROOM);
      if (room.hostId !== socketId) return fail(ERR.NOT_HOST);
      if (room.phase !== PHASE.LOBBY) return fail(ERR.BAD_PHASE);
      startMatch(room, deps);
      broadcastState(room);
      return { ok: true };
    },

    /** ループから1ティックごと */
    tickAll() {
      for (const room of [...byCode.values()]) {
        if (room.phase === PHASE.PLAYING && room.game) {
          const ended = tickMatch(room, deps, (mem) => {
            rooms.leave(mem.id);
            notifyTimeout(io, mem.id);
          });
          if (ended) broadcastState(room);
        } else if (room.phase === PHASE.RESULT) {
          room.resultTicksLeft -= 1;
          if (room.resultTicksLeft <= 0) {
            room.phase = PHASE.LOBBY;
            broadcastState(room);
          }
        }
      }
    },

    /** ループから送信のたび */
    sendAll() {
      for (const room of byCode.values()) {
        if (room.phase === PHASE.PLAYING && room.game) sendMatch(room, deps);
      }
    },

    roomOf(socketId) { return bySocket.get(socketId) || null; },

    /** 確認用: 今ある部屋の数 */
    count() { return byCode.size; },
  };
  return rooms;
}
