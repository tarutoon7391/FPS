// マップの一覧。id から引く。
import arena1 from './arena1.js';

export const MAPS = { [arena1.id]: arena1 };
export const DEFAULT_MAP_ID = arena1.id;
export function getMap(id) { return MAPS[id] || null; }
