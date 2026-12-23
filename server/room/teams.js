// チーム分け（docs/02_仕様書.md §1.2）。
import { TEAM } from '../../shared/constants.js';

export function otherTeam(team) { return team === TEAM.A ? TEAM.B : TEAM.A; }

/** → { A: 人数, B: 人数 } */
export function countTeams(members) {
  const c = { [TEAM.A]: 0, [TEAM.B]: 0 };
  for (const m of members) c[m.team] += 1;
  return c;
}

/** 人数の少ないチーム。同数なら A */
export function pickTeam(members) {
  const c = countTeams(members);
  return c[TEAM.B] < c[TEAM.A] ? TEAM.B : TEAM.A;
}

/** そのチームにまだ入れるか */
export function teamHasRoom(members, team, cfg) {
  return countTeams(members)[team] < cfg.room.teamMax;
}
