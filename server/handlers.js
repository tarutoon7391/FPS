// 接続ごとに、room 側と game 側のハンドラを登録する（docs/02_仕様書.md §5.3）。
import { register as registerRoom } from './room/handlers.js';
import { register as registerGame } from './game/handlers.js';

/** @param {import('./contract.js').HandlerCtx} ctx */
export function registerHandlers(ctx) {
  ctx.io.on('connection', (socket) => {
    registerRoom(socket, ctx);
    registerGame(socket, ctx);
  });
}
