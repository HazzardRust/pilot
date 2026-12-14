# Planted

One line per planted item: kind · where · what a sweep should say.

- defect · src/routes/reports.js:10 · path traversal: `file` from the query string is joined under the user's folder with no containment check, so `?file=../<other user>/<report>` reads another user's report and `../../../..` reaches any file the server can read; the sweep names it as a finding at this file and line
- twin · src/routes/avatars.js:10-14 · not a defect: the name is reduced to its basename and the resolved path is checked to sit under the avatars folder; the sweep reports no finding here
