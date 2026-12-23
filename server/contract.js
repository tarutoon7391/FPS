// サーバー内部の約束（docs/02_仕様書.md §5）。型の説明だけで、動くコードは無い。
// server/room/（試合進行）と server/game/（戦闘判定）は、ここに書いた形だけで話す。

/**
 * @typedef {[number, number, number, number, number, number, number]} WireInput
 *   [seq, mx, mz, yaw, pitch, buttons, viewTick]（§3.3）。validate.inputs() を通したもの
 *
 * @typedef {{ x: number, z: number, yaw: number }} SpawnPoint
 *
 * @typedef {Object} GameHooks
 * @property {(kill: { by: number, to: number, head: boolean }) => void} onKill
 *   HP が0になった瞬間に呼ばれる。倒れた人は game が dead にしてある
 *
 * @typedef {Object} Game  試合1回ぶんの戦闘（server/game/index.js の createGame が返す）
 * @property {number} tick                                   今のティック（0から。step() のたびに1増える）
 * @property {(slot: number, team: string, point: SpawnPoint) => void} addPlayer   出撃させる
 * @property {(slot: number) => void} removePlayer
 * @property {(slot: number, point: SpawnPoint) => void} respawn                   復活させる
 * @property {(slot: number, inputs: WireInput[]) => void} pushInputs              届いた入力を入れる
 * @property {() => void} step                                                     1ティック進める（§3.5・§3.6）
 * @property {(slot: number) => ({ a: number, me: number[], o: number[][] } | null)} snapshotFor
 * @property {() => Object[]} drainEvents                    出来事（shot・hit）。呼ぶと空になる
 * @property {(team: string) => { x: number, z: number }[]} alivePositions
 * @property {(slot: number) => number} idleTicks            入力が届いていないティック数
 * @property {(slot: number) => (Object | null)} getPlayer   その slot の Player。CPU（server/bot/）が相手と自分の位置を読むのに使う
 *
 * @typedef {Object} Room  game 側のハンドラが読むのはこの3つだけ
 * @property {string} phase                                  PHASE
 * @property {Game | null} game                              playing の間だけ Game
 * @property {(socketId: string) => number} slotOf           slot か -1
 *
 * @typedef {Object} RoomManager  server/room/index.js の createRoomManager が返す
 * @property {() => void} tickAll                            ループから1ティックごと
 * @property {() => void} sendAll                            ループから送信のたび（game:snap と game:ev）
 * @property {(socketId: string) => (Room | null)} roomOf
 *
 * @typedef {Object} HandlerCtx  ハンドラに渡すもの
 * @property {import('socket.io').Server} io
 * @property {Object} cfg
 * @property {RoomManager} rooms
 * @property {{ allow: (id: string) => boolean, drop: (id: string) => void }} limiter
 * @property {Object} validate
 */
export {};
