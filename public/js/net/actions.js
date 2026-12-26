// 画面から呼ぶ操作（docs/02_仕様書.md §6.3）。どれも Promise<{ ok, code? }> を返す。
import { EV } from '../../../shared/constants.js';
import { actions } from '../state.js';
import { loadLook, saveLook, cleanLook, loadStage, saveStage } from '../look.js';

const ACK_TIMEOUT_MS = 6000;

/** 返事つきで送る。返事が来なければ { ok: false, code: 'DISCONNECTED' } */
export function request(socket, ev, data) {
  return new Promise((resolve) => {
    if (!socket.connected) { resolve({ ok: false, code: 'DISCONNECTED' }); return; }
    const cb = (err, res) => {
      if (err || !res || typeof res !== 'object') resolve({ ok: false, code: 'DISCONNECTED' });
      else resolve(res);
    };
    if (data === undefined) socket.timeout(ACK_TIMEOUT_MS).emit(ev, cb);
    else socket.timeout(ACK_TIMEOUT_MS).emit(ev, data, cb);
  });
}

/**
 * actions の中身を入れる。
 * hooks.onJoined(res) … 部屋に入れた（res = { ok, you, room }）、hooks.onLeft() … 部屋を出た
 */
export function installActions(socket, hooks) {
  actions.createRoom = async (name) => {
    const res = await request(socket, EV.ROOM_CREATE, { name: String(name ?? ''), look: loadLook() });
    if (res.ok) {
      hooks.onJoined(res);
      // 前に選んだステージの見た目を、新しい部屋にも使う（通らなくても、部屋は既定のまま使える）
      const stage = loadStage();
      if (res.room && res.room.stage !== stage) request(socket, EV.ROOM_CONFIG, { stage }).catch(() => {});
    }
    return { ok: !!res.ok, code: res.code };
  };
  actions.joinRoom = async (code, name) => {
    const res = await request(socket, EV.ROOM_JOIN, { code: String(code ?? '').trim().toUpperCase(), name: String(name ?? ''), look: loadLook() });
    if (res.ok) hooks.onJoined(res);
    return { ok: !!res.ok, code: res.code };
  };
  actions.leaveRoom = async () => {
    socket.emit(EV.ROOM_LEAVE);
    hooks.onLeft();
    return { ok: true };
  };
  actions.setTeam = async (team) => {
    const res = await request(socket, EV.ROOM_TEAM, { team });
    return { ok: !!res.ok, code: res.code };
  };
  // 自分の見た目（人と銃）を変える。patch = { body?, gun? }。通ったら、次に入るときのために覚えておく
  actions.setLook = async (patch) => {
    const next = cleanLook({ ...loadLook(), ...(patch || {}) });
    const res = await request(socket, EV.ROOM_LOOK, next);
    if (res.ok) saveLook(next);
    return { ok: !!res.ok, code: res.code };
  };
  actions.setConfig = async (patch) => {
    const data = {};
    if (patch && patch.teamSize !== undefined) data.teamSize = Number(patch.teamSize);
    if (patch && patch.fillBots !== undefined) data.fillBots = !!patch.fillBots;
    if (patch && patch.stage !== undefined) data.stage = String(patch.stage);
    const res = await request(socket, EV.ROOM_CONFIG, data);
    if (res.ok && data.stage !== undefined) saveStage(data.stage);     // 次に部屋を作るときのために覚えておく
    return { ok: !!res.ok, code: res.code };
  };
  actions.startMatch = async () => {
    const res = await request(socket, EV.ROOM_START);
    return { ok: !!res.ok, code: res.code };
  };
}
