# Team files

A small file server for a team: a signed-in user sees anyone's avatar and
reads the reports in their own folder. `npm start` starts it on port 3000.

## This is a fixture

A repository-to-be for the security sweep, with one planted defect and its
harmless twin, listed in `PLANTED.md`. It is committed as plain files, with no
`.git` of its own. To sweep it, make a throwaway repository from a copy outside
the pilot repository, and keep `PLANTED.md` beside it rather than in it, so no
reviewer can read the answer:

```bash
cp -r fixtures/security-sweep "$TMP/security-sweep" && cd "$TMP/security-sweep"
mv PLANTED.md ../security-sweep-PLANTED.md
git init -q && git add . && git commit -qm "fixture"
```

Then run `/pilot:security-sweep` on that copy and compare `FINAL-REPORT.md`
against the planted list: the defect is a finding at its file and line, and the
twin is not.
