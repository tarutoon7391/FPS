// チーム分け（docs/02_仕様書.md §1.2）。
import { TEAM } from '../../shared/constants.js';

export function otherTeam(team) { return team === TEAM.A ? TEAM.B : TEAM.A; }

/** → { A: 人数, B: 人数 }。CPU は数えない（humansOnly を false にすると CPU も数える） */
export function countTeams(members, humansOnly = true) {
  const c = { [TEAM.A]: 0, [TEAM.B]: 0 };
  for (const m of members) if (!humansOnly || !m.bot) c[m.team] += 1;
  return c;
}

/** 人数の少ないチーム。同数なら A */
export function pickTeam(members) {
  const c = countTeams(members);
  return c[TEAM.B] < c[TEAM.A] ? TEAM.B : TEAM.A;
}

/** そのチームにまだ（人が）入れるか。teamSize は部屋で選んだ1チームの人数 */
export function teamHasRoom(members, team, teamSize) {
  return countTeams(members)[team] < teamSize;
}
