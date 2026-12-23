// エラーコードを画面の短い文に直す。
import { ERR } from '../../../shared/constants.js';

const TEXT = {
  [ERR.NOT_IMPLEMENTED]: 'その機能はまだ使えない',
  [ERR.BAD_REQUEST]: '送った内容が正しくない',
  [ERR.RATE_LIMIT]: '操作が多すぎる。少し待ってから試して',
  [ERR.ROOM_NOT_FOUND]: 'その部屋は見つからない',
  [ERR.ROOM_FULL]: 'その部屋は満員',
  [ERR.ALREADY_IN_ROOM]: 'すでに部屋に入っている',
  [ERR.NOT_IN_ROOM]: '部屋に入っていない',
  [ERR.NOT_HOST]: 'ホストだけができる操作',
  [ERR.TEAM_FULL]: 'そのチームは満員',
  [ERR.BAD_PHASE]: '今はその操作ができない',
  NOT_READY: 'まだサーバーにつながっていない',
  DISCONNECTED: 'サーバーとの接続が切れた',
};

/** actions の返事（{ ok: false, code }）に出す文 */
export function actionErrorText(code) {
  if (code === ERR.TIMEOUT) return 'サーバーから返事が無い。もう一度試して';
  return TEXT[code] || `うまくいかなかった（${code || '理由不明'}）`;
}

/** サーバーからの error（bus の 'error'）に出す文 */
export function serverErrorText(code, msg) {
  if (code === ERR.TIMEOUT) return 'しばらく操作が無かったので、部屋から外れた';
  return TEXT[code] || msg || `エラーが起きた（${code || '理由不明'}）`;
}
