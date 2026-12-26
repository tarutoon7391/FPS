// イベント名・ボタン・フラグ・エラーコードなど（docs/02_仕様書.md §3.2 と1対1）。
// 文字列を直接書かず、必ずここから読む。
export const EV = {
  // ブラウザ → サーバー
  ROOM_CREATE: 'room:create', ROOM_JOIN: 'room:join', ROOM_LEAVE: 'room:leave',
  ROOM_TEAM: 'room:team', ROOM_START: 'room:start', ROOM_CONFIG: 'room:config', ROOM_LOOK: 'room:look',
  GAME_INPUT: 'game:input', NET_PING: 'net:ping',
  // サーバー → ブラウザ
  ROOM_STATE: 'room:state', MATCH_START: 'match:start', MATCH_END: 'match:end',
  GAME_SNAP: 'game:snap', GAME_EVENTS: 'game:ev', ERROR: 'error',
};
export const BTN  = { JUMP: 1, SPRINT: 2, FIRE: 4, ADS: 8, RELOAD: 16, CROUCH: 32 };
export const FLAG = { ON_GROUND: 1, SPRINT: 2, ADS: 4, DEAD: 8, RELOADING: 16, CROUCH: 32 };
export const TEAM = { A: 'A', B: 'B' };
export const PHASE = { LOBBY: 'lobby', PLAYING: 'playing', RESULT: 'result' };
export const ERR = {
  NOT_IMPLEMENTED: 'NOT_IMPLEMENTED', BAD_REQUEST: 'BAD_REQUEST', RATE_LIMIT: 'RATE_LIMIT',
  ROOM_NOT_FOUND: 'ROOM_NOT_FOUND', ROOM_FULL: 'ROOM_FULL', ALREADY_IN_ROOM: 'ALREADY_IN_ROOM',
  NOT_IN_ROOM: 'NOT_IN_ROOM', NOT_HOST: 'NOT_HOST', TEAM_FULL: 'TEAM_FULL', BAD_PHASE: 'BAD_PHASE',
  TIMEOUT: 'TIMEOUT',
};
export const GEV = { SHOT: 'shot', HIT: 'hit', KILL: 'kill', SPAWN: 'spawn' };
// sim.step が返す出来事の名前
export const SEV = { JUMP: 'jump', LAND: 'land', FIRE: 'fire', RELOAD_START: 'reloadStart', RELOAD_END: 'reloadEnd' };
// 見た目（人と銃）。各自が選ぶ。見た目だけで、強さは変わらない（§1.10）
export const LOOK_BODY = { FIELD: 'field', BLACK: 'black', TEAM: 'team' };
export const LOOK_GUN = { CARBINE: 'carbine', TAN: 'tan', WOOD: 'wood' };
export const LOOK_DEFAULT = { body: LOOK_BODY.FIELD, gun: LOOK_GUN.CARBINE };
// ステージの見た目。部屋ごとにホストが選ぶ。形と当たりは変わらない（§1.11）
export const LOOK_STAGE = { YARD: 'yard', DESERT: 'desert', CITY: 'city' };
export const LOOK_STAGE_DEFAULT = LOOK_STAGE.YARD;
// 段階1で持てる武器は1つだけ
export const WEAPON_ID = 'rifle';
