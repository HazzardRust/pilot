/**
 * One shared fixture plan for the gate1 tests: a §2 spec with a full `### 2.1 Edge cases` table and a
 * §8 slice table, so the deck's edge-case and function-list refusals (edge-cases-in-plans S2, picture-first S8) pass and each test pins only
 * its own check. `plan(...sections)` puts the caller's own sections (a §5, a §6 of A‹n› bullets) between §2 and §8.
 */

export const EDGE_HEADER = '| # | Spec | Category | Where it shows | What it says | What they can do next | Slice | Evidence |';
export const EDGE_RULE = '|---|---|---|---|---|---|---|---|';
export const EDGE_ROW = '| E1 | 1 | empty | the deck | `nothing to do` | carry on | S1 | test |';

/** §2.2 of a plan that changes no screen (picture-first S8). */
export const NO_SCREEN = '### 2.2 Functions\n\nNo screen: the fixture changes no screen.\n';

/** §2 with one spec line, no screen, its edge table holding `rows`, and a None found line when `none` is given. */
export function specSection(rows = [EDGE_ROW], none) {
  const table = rows.length > 0 ? `${EDGE_HEADER}\n${EDGE_RULE}\n${rows.join('\n')}\n` : '';
  const quiet = none === undefined ? '' : `\nNone found: ${none}\n`;
  return `## 2. Spec\n\n1. A line.\n\n### 2.1 Edge cases\n\n${table}${quiet}\n${NO_SCREEN}`;
}

export const SLICES = '## 8. Slices\n\n| Slice | Title |\n|---|---|\n| S1 | the one slice |\n';

/** A whole plan: a title, §2 with a full edge table, the caller's `sections`, then §8. */
export function plan(...sections) {
  return ['# X\n', specSection(), ...sections.map((s) => s.replace(/\n*$/, '\n')), SLICES].join('\n');
}
