// `room:*` と `net:ping` の受け口（docs/02_仕様書.md §3.3・§5.3）。
import { EV, ERR } from '../../shared/constants.js';
import { sendError, fail } from '../io.js';

const noop = () => {};

export function register(socket, ctx) {
  const { cfg, rooms, limiter, validate } = ctx;

  // 中身なしで ack だけ送られてくることもあるので、引数をそろえる。回数の上限もここで見る
  const on = (ev, fn) => socket.on(ev, (a, b) => {
    const ack = typeof a === 'function' ? a : typeof b === 'function' ? b : noop;
    const payload = typeof a === 'function' ? undefined : a;
    if (!limiter.allow(socket.id)) {
      if (limiter.shouldWarn(socket.id)) sendError(socket, ERR.RATE_LIMIT);
      return;
    }
    try { fn(payload, ack); } catch (e) { console.error(`${ev} の処理で失敗`, e); }
  });
  const bad = (ack) => { sendError(socket, ERR.BAD_REQUEST); ack(fail(ERR.BAD_REQUEST)); };

  on(EV.ROOM_CREATE, (payload, ack) => {
    const v = validate.createPayload(payload, cfg);
    if (!v) return bad(ack);
    ack(rooms.create(socket.id, v.name, v.look));
  });

  on(EV.ROOM_JOIN, (payload, ack) => {
    const v = validate.joinPayload(payload, cfg);
    if (!v) return bad(ack);
    rooms.join(socket.id, v.code, v.name, ack, v.look);
  });

  on(EV.ROOM_LEAVE, () => { rooms.leave(socket.id); });

  on(EV.ROOM_TEAM, (payload, ack) => {
    const v = validate.teamPayload(payload);
    if (!v) return bad(ack);
    ack(rooms.setTeam(socket.id, v.team));
  });

  on(EV.ROOM_LOOK, (payload, ack) => {
    const v = validate.lookPayload(payload);
    if (!v) return bad(ack);
    ack(rooms.setLook(socket.id, v));
  });

  on(EV.ROOM_CONFIG, (payload, ack) => {
    const v = validate.configPayload(payload, cfg);
    if (!v) return bad(ack);
    ack(rooms.setConfig(socket.id, v));
  });

  on(EV.ROOM_START, (_payload, ack) => { ack(rooms.start(socket.id)); });

  on(EV.NET_PING, (payload, ack) => {
    const v = validate.pingPayload(payload);
    if (!v) return bad(ack);
    const room = rooms.roomOf(socket.id);
    ack({ c: v.c, t: room && room.game ? room.game.tick : -1 });
  });

  // 切断は room:leave と同じ扱い
  socket.on('disconnect', () => {
    rooms.leave(socket.id);
    limiter.drop(socket.id);
  });
}
