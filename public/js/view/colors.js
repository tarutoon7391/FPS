// 見た目だけの色。チームの色は ui（CSS）と同じ値にそろえる。
export const TEAM_COLOR = { A: 0x4aa3ff, B: 0xff6b5e };
export const TEAM_CSS = { A: '#4aa3ff', B: '#ff6b5e' };
export const NEUTRAL_COLOR = 0xb8bcc4;
export function teamColor(team) { return TEAM_COLOR[team] ?? NEUTRAL_COLOR; }
export function teamCss(team) { return TEAM_CSS[team] ?? '#d0d4da'; }
