# Principles review of analyst-redesign at 1014a8eb43c9d5a6906ebc92d9c963f28f8a2366

The principles review of analyst-redesign at 1014a8eb is done: 4 findings and 4 nits, about 12 lines fewer if you take them all. I sent the full report, with the decisions, surface and tools tables, to the co-pilot (`ad1901daf7835268d`).

| # | file:line | consequence | fix size |
| --- | --- | --- | --- |
| F1 | `deck/question-shape.mjs:39, 73` | The check covers the problem analyst, which no longer posts proposals. | about -4 |
| F2 | `skills/ticket-making/SKILL.md:126-128` | Trim, repair and redesign are defined here as well as in problem-analysis and the glossary. | about -1 |
| F3 | `skills/opportunity-analysis/SKILL.md:134` | This rule is said again at lines 141-144, and costs tokens on every run. | -1 |
| F4 | `deck/scratch.mjs:55-56` | The port guard is not needed: with it deleted, all six bad ports I tried were still refused. | -2 |
| N1 | `deck/scratch.mjs:30, 230` | Two health limits (1 s and 10 s) where one of 10 s would do. | 0, one parameter fewer |
| N2 | `deck/scratch.mjs:62-64` | The status branch is not needed. | -2 |
| N3 | `deck/question-shape.mjs:49-61` | Three patterns and index arithmetic where one pair pattern would do. | -2 |
| N4 | `deck/question-shape.mjs:48` | A cost range such as `cost 2-4 slices` is refused, though the method asks for ranges. | 0 |

**S3's limits and checks:** the fresh connection, the 30 s start limit and the held test port earn their place. The 10 s stop limit does too, but as the only health limit (N1). The port guard does not (F4).

**Not run:** diff coverage and diff mutation, because `pilot evidence` cannot be limited to the touched test files. Run it before Sign off, once the other suite ends.
