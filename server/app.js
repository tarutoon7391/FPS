// サーバーの組み立て。Express（配信）＋ Socket.io（通信）＋ ゲームループ。
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import defaultCfg from '../shared/config.js';
import { startLoop } from './loop.js';
import { registerHandlers } from './handlers.js';
import { createRateLimiter } from './util/rateLimit.js';
import * as validate from './util/validate.js';
import { createRoomManager } from './room/index.js';
import { createGame } from './game/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * @param {{ cfg?: Object, map?: Object }} [opts]  cfg と map はテストで差しかえられる
 * @returns {{ app, httpServer, io, rooms, close: () => Promise<void> }}
 */
export function createGameServer({ cfg = defaultCfg, map } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.get('/healthz', (_req, res) => { res.type('text/plain').send('ok'); });
  app.use(express.static(path.join(ROOT, 'public')));
  app.use('/shared', express.static(path.join(ROOT, 'shared')));
  app.use('/vendor/three', express.static(path.join(ROOT, 'node_modules', 'three', 'build')));
  // 確認用の簡易描画（?svg）が使う。ふだんは読まれない
  app.use('/vendor/three-addons', express.static(path.join(ROOT, 'node_modules', 'three', 'examples', 'jsm')));

  const httpServer = createServer(app);
  const io = new Server(httpServer);   // WebSocket とポーリングの両方（既定）

  const rooms = createRoomManager({ io, cfg, createGame, map });
  const limiter = createRateLimiter({ max: cfg.net.maxMessagesPerSec });
  registerHandlers({ io, cfg, rooms, limiter, validate });

  const stopLoop = startLoop({
    tickRate: cfg.net.tickRate, sendRate: cfg.net.sendRate,
    onTick: () => rooms.tickAll(), onSend: () => rooms.sendAll(),
  });

  let closed = false;
  function close() {
    if (closed) return Promise.resolve();
    closed = true;
    stopLoop();
    return new Promise((resolve) => {
      io.close(() => resolve());          // つながっている人を切って、http も閉じる
      setTimeout(resolve, 2000).unref();  // 閉じきらなくても待ちつづけない
    });
  }

  return { app, httpServer, io, rooms, close };
}
