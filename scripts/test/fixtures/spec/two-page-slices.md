## 8. Slices

Expected size: 2250 changed lines in 2 layers and 1 slice

Width 2; longest stem 2

By part: S1 600, S2 850, S3 800. S2 is slightly over the usual 800. It stays whole because repeats and waiting use the same clash rules and the same screen.

| Slice | Title | Spec | Files owned | After | Why separate | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S1 | Members sign in with email and password | 1, 2, 3 | `lib/store.mjs`, `lib/member.mjs`, `lib/accounts.mjs`, `server.mjs`, `routes/home.mjs`, `routes/session.mjs`, `scripts/invite.mjs`, `public/index.html`, `public/sign-in.html`, `public/set-password.html`, `public/shell.mjs`, `public/club.css`, `test-support/club.mjs`, `test/server.test.mjs`, `test/store.test.mjs`, `test/accounts.test.mjs`, `package.json`, `.gitignore`, `README.md` | – | shared part: both pages need the same session, route table, member record and safe store | `pilot:typescript-reviewer` | [S1](slices/S1.md) |
| S2 | Members book boats on a week calendar | 4, 5, 6, 7, 8, 9, 10, 11, 17 | `lib/bookings.mjs`, `routes/bookings.mjs`, `public/calendar.html`, `public/calendar.mjs`, `public/calendar.css`, `test/bookings.test.mjs` | S1 (`server.mjs` route table, `lib/store.mjs`, `lib/member.mjs`) | too big: with the members page it would be about 1,650 lines; this is one whole page | `pilot:typescript-reviewer` | [S2](slices/S2.md) |
| S3 | The committee keeps the membership list | 12, 13, 14, 15, 16, 18 | `lib/roster.mjs`, `lib/csv.mjs`, `routes/members.mjs`, `public/members.html`, `public/members.mjs`, `public/members.css`, `test/members.test.mjs`, `test/fixtures/members.csv` | S1 (`server.mjs` route table, `lib/member.mjs`, `lib/accounts.mjs`) | too big: with the calendar it would be about 1,650 lines; this is one whole page | `pilot:typescript-reviewer` | [S3](slices/S3.md) |

S2 and S3 share no file and no seam of their own, so they are built at once. Security is reviewed once on the whole feature, which touches sign-in, user input and API routes.

This is one run, with one feature branch.
