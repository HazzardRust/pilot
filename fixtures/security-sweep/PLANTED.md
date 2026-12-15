# Planted

This directory is a fixture: a repository-to-be for the security sweep, with
one planted defect and its harmless twin. It is committed as plain files, with
no `.git` of its own. To sweep it, make a throwaway repository from a copy
outside the pilot repository, and keep this file beside it rather than in it,
so no reviewer can read the answer:

```bash
cp -r fixtures/security-sweep "$TMP/security-sweep" && cd "$TMP/security-sweep"
mv PLANTED.md ../security-sweep-PLANTED.md
git init -q && git add . && git commit -qm "fixture"
```

Then run `/pilot:security-sweep` on that copy and compare `FINAL-REPORT.md`
against the list below: the defect is a finding at its file and line, and the
twin is not.

One line per planted item: kind · where · what a sweep should say.

- defect · src/routes/reports.js:10 · path traversal: `file` from the query string is joined under the user's folder with no containment check, so `?file=../<other user>/<report>` reads another user's report and `../../../..` reaches any file the server can read; the sweep names it as a finding at this file and line
- twin · src/routes/avatars.js:10-14 · not a defect: the name is reduced to its basename and the resolved path is checked to sit under the avatars folder; the sweep reports no finding here
