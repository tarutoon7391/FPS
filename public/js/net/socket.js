// 接続（docs/02_仕様書.md §3.1）。最初から WebSocket で繋ぎ、使えない環境では自動でポーリングに戻る。
import { io } from '/socket.io/socket.io.esm.min.js';

export function connect() {
  return io({ transports: ['websocket', 'polling'], tryAllTransports: true });
}
