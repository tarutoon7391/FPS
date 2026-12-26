// クライアント内部の約束（docs/02_仕様書.md §6）。
// net（通信）が書きこみ、view（描画）と ui（画面）が読む。view と ui はここを書きかえない。

/** 画面と試合の状態 */
export const state = {
  screen: 'title',        // 'title' | 'lobby' | 'game' | 'result'
  room: null,             // RoomState（{ code, phase, hostId, members: [{ id, slot, name, team, body, gun, bot? }], score, teamSize, fillBots, stage }）か null
  you: null,              // { id, slot, team, body, gun } か null（body・gun は自分の見た目）
  me: null,               // 予測ずみの自分。Player（shared/sim.js）に rx, ry, rz（描画用のなめらかな位置）を足したもの
  players: new Map(),     // Map<slot, { slot, name, team, body, gun, x, y, z, yaw, pitch, flags }>（補間ずみ。自分は入らない）
  match: null,            // { mapId, score: [a, b], timeLeftSec, killTarget } か null
  result: null,           // match:end の中身（{ winner, score, stats }）か null
  net: { pingMs: 0, connected: false },
};

/**
 * 出来事の受け渡し。bus.on(名前, fn) / bus.emit(名前, データ)
 *
 * net が出すもの:
 *   'screen'  { screen }                         画面が切りかわった
 *   'sim'     sim.step の出来事（jump・land・fire・reloadStart・reloadEnd）。自分のぶんだけ
 *   'shot'    { by, o: [x,y,z], h: [x,y,z] }     ほかの人が撃った
 *   'hit'     { by, to, dmg, head, hp }          当たった（by・to は slot）
 *   'kill'    { by, to, head }                   倒した
 *   'spawn'   { slot, p: [x,y,z], yaw }          出撃・復活
 *   'error'   { code, msg }
 * view が出すもの:
 *   'pointerlock' { locked }                     マウスを捕まえた／放した
 * ui が出すもの:
 *   'resume'   なし                              「再開」を押した（view がマウスを捕まえ直す。クリックの中で emit すること）
 *   'settings' { sens, vol }                     設定が変わった（localStorage の fps.settings.v1 にも入っている）
 */
const handlers = new Map();
export const bus = {
  on(name, fn) {
    if (!handlers.has(name)) handlers.set(name, new Set());
    handlers.get(name).add(fn);
    return () => handlers.get(name).delete(fn);
  },
  emit(name, data) {
    const set = handlers.get(name);
    if (!set) return;
    for (const fn of [...set]) {
      try { fn(data); } catch (e) { console.error(`bus '${name}' の処理で失敗`, e); }
    }
  },
};

/**
 * 画面から呼ぶ操作。中身は net/actions.js が入れる。どれも Promise<{ ok, code? }> を返す。
 */
const notReady = async () => ({ ok: false, code: 'NOT_READY' });
export const actions = {
  createRoom: notReady,   // (name)
  joinRoom: notReady,     // (code, name)
  leaveRoom: notReady,    // ()
  setTeam: notReady,      // (team)
  startMatch: notReady,   // ()
  setLook: notReady,      // ({ body?, gun? })。自分の見た目（人と銃）を変える。ロビーの間だけ
  setConfig: notReady,    // ({ teamSize?, fillBots?, stage? })。ホストがロビーで、1チームの人数・「空きを CPU で埋める」・ステージの見た目を変える
};

/** 設定の置き場所（ui が書き、view が読む） */
export const SETTINGS_KEY = 'fps.settings.v1';
export const DEFAULT_SETTINGS = { sens: 1.0, vol: 0.6 };
export function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    const sens = Number(s.sens), vol = Number(s.vol);
    return {
      sens: Number.isFinite(sens) && sens > 0 ? Math.min(5, Math.max(0.1, sens)) : DEFAULT_SETTINGS.sens,
      vol: Number.isFinite(vol) ? Math.min(1, Math.max(0, vol)) : DEFAULT_SETTINGS.vol,
    };
  } catch { return { ...DEFAULT_SETTINGS }; }
}
