// `game:input` の受け口（docs/02_仕様書.md §5.3）。
import { EV, ERR, PHASE } from '../../shared/constants.js';
import { sendError } from '../io.js';

export function register(socket, ctx) {
  const { cfg, rooms, limiter, validate } = ctx;
  socket.on(EV.GAME_INPUT, (payload) => {
    if (!limiter.allow(socket.id)) {
      if (limiter.shouldWarn(socket.id)) sendError(socket, ERR.RATE_LIMIT);
      return;
    }
    const inputs = validate.inputs(payload, cfg);
    if (!inputs) { sendError(socket, ERR.BAD_REQUEST); return; }
    const room = rooms.roomOf(socket.id);
    // 試合の前後に届いたぶんは、だまって捨てる（終わった直後に届くのはふつうのこと）
    if (!room || room.phase !== PHASE.PLAYING || !room.game) return;
    const slot = room.slotOf(socket.id);
    if (slot < 0) return;
    room.game.pushInputs(slot, inputs);
  });
}
