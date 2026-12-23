// ソケットへ返すときの小さな道具。
import { EV, ERR } from '../shared/constants.js';

const MSG = {
  [ERR.NOT_IMPLEMENTED]: 'まだ作っていない機能',
  [ERR.BAD_REQUEST]: '送られた内容がおかしい',
  [ERR.RATE_LIMIT]: 'メッセージが多すぎる',
  [ERR.ROOM_NOT_FOUND]: 'その部屋は見つからない',
  [ERR.ROOM_FULL]: '部屋が満員',
  [ERR.ALREADY_IN_ROOM]: 'もう部屋に入っている',
  [ERR.NOT_IN_ROOM]: '部屋に入っていない',
  [ERR.NOT_HOST]: 'ホストだけができる',
  [ERR.TEAM_FULL]: 'そのチームは満員',
  [ERR.BAD_PHASE]: '今はできない',
  [ERR.TIMEOUT]: '操作が無かったので部屋から外れた',
};

export function errorMessage(code) { return MSG[code] || code; }

/** `error` を1つ送る */
export function sendError(target, code) {
  target.emit(EV.ERROR, { code, msg: errorMessage(code) });
}

/** ack の失敗の形 */
export function fail(code) { return { ok: false, code }; }
