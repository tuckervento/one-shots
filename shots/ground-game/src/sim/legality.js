// Formation rules, as friendly warnings. An illegal formation still runs: it's a lab.
const ON_LINE_DEPTH = -1.2;

/** @returns {string[]} one short sentence per problem, empty if the formation is legal */
export function formationWarnings(players) {
  const warnings = [];
  const onLine = players.filter((p) => p.y >= ON_LINE_DEPTH).length;
  if (onLine < 7) warnings.push(`Illegal formation: only ${onLine} on the line (7 needed)`);
  return warnings;
}
