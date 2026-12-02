# api-design-skill: design notes and research log

What was read for the `api-design` skill (spec 1). Fetched through WebFetch by two
`pilot:pilot-explorer` researchers on 2026-12-02; a quote marked *summary* came back
paraphrased by the fetch model and is checked verbatim before the skill quotes it.
A source marked **not read** is not cited by the skill.

## R2: incremental change, step-by-step callers, wire minimisation

### Change made in steps, not one chunk

| Look-for | Source | Passage |
| --- | --- | --- |
| Old and new interface swapped in one commit, no period where both exist | Sato, *Parallel Change*, martinfowler.com/bliki/ParallelChange.html | "lowers the risk of change by allowing you to migrate clients and to test the new version incrementally." |
| Old interface left with no removal step, two live versions remain | same | "If the contract phase is not executed you might end up in a worse state than you started." |
| Structural cleanup mixed into the behaviour change | Google, *Small CLs*, google.github.io/eng-practices/review/developer/small-cls.html | "It's usually best to do refactorings in a separate CL from feature changes or bug fixes." |
| Diff too large to review in short sittings | same | "It's easier for a reviewer to find five minutes several times to review small CLs" |
| No behaviour-preserving prep step before the feature | Fowler, preparatory refactoring example, martinfowler.com/articles/preparatory-refactoring-example.html | *summary*: Beck, "make the change easy, then make the easy change"; tests green through each step |
| Whole rewrite where gradual replacement was possible | Fowler, *StranglerFigApplication*, martinfowler.com/bliki/StranglerFigApplication.html | "The alternative that my colleagues and I prefer, is to do a gradual process of modernization." |

Not read: Fowler's PreparatoryRefactoring bliki (404); Beck, *Tidy First?* (book).

### A caller that can proceed step by step

| Look-for | Source | Passage |
| --- | --- | --- |
| An interactive operation over about 1 s with no intermediate feedback | Nielsen, *Response Times: The 3 Important Limits*, nngroup.com/articles/response-times-3-important-limits/ | "1.0 second is about the limit for the user's flow of thought to stay uninterrupted." |
| A wait over 10 s with no progress | same | "percent-done progress indicators should be used for operations taking more than about 10 seconds." |
| One boundary around everything, nothing shown until all is ready | React, *Suspense*, react.dev/reference/react/Suspense | "React will display your loading fallback until all the code and data needed by the children has been loaded." |
| Over-granular staging (the opposite failure) | same | "Don't put a Suspense boundary around every component." |
| Response not flushed early when the whole is slow | web.dev, *TTFB*, web.dev/articles/ttfb | "There is real value in sending back data early if the full response is going to take some more time." |

Not read: Stylos and Myers VL/HCC 2007; Clarke on progressive disclosure; Bloch's slides (binary PDF).

### Only what is needed crosses the boundary

| Look-for | Source | Passage |
| --- | --- | --- |
| Fine-grained remote calls where one coarse call would do | Fowler, *Remote Facade*, PoEAA, martinfowler.com/eaaCatalog/remoteFacade.html | an interface that "minimizes the number of calls needed to get something done." |
| Per-call cost treated as in-process | same | "any inter-process call is orders of magnitude more expensive than an in-process call" |
| A boundary that need not exist | Fowler, *First Law*, martinfowler.com/bliki/FirstLaw.html | "Don't distribute your objects" |
| A fixed payload, not the fields the caller needs | GraphQL, *Queries*, graphql.org/learn/queries/ | "the server knows exactly what fields the client is asking for." |
| Several round trips to assemble related data | same | "instead of making several roundtrips as one would need in a classic REST architecture" |
| A large payload carried through every step | Hohpe and Woolf, *Claim Check*, enterpriseintegrationpatterns.com/patterns/messaging/StoreInLibrary.html | "Store message data in a persistent store and pass a Claim Check to subsequent components." |

Researcher's reading: the change-in-steps sources fit a review of a built feature best;
the step-by-step-caller sources fit where the feature has user-visible latency; the wire
sources where it makes calls across a process.

## R1: what an expert looks for in an API, from its caller's side

Themes: (a) what the caller experiences, (b) only what is needed crosses, (c) the whole
surface when one part changes, (d) how it changes over time. *Via* names a secondary
source read in place of an unreadable primary; the skill cites the primary and says "via".

| # | Look-for | Source | Passage | Themes |
| --- | --- | --- | --- | --- |
| 1 | Simple tasks stay simple and misuse takes effort | Bloch, *How to Design a Good API*, 2006, via InfoQ infoq.com/articles/API-Design-Joshua-Bloch | "APIs should be easy to use and hard to misuse." | a |
| 2 | The API reads as a small language a newcomer can learn | Bloch, same | "Every API is a little language, and people must learn to read and write it." | a |
| 4 | Surface that exists only in case | Bloch, same | "When in doubt, leave it out." | a c d |
| 5 | Boilerplate every caller repeats because the module declined to | Bloch, same | "Violating this rule leads to boilerplate code in the client." | a |
| 6 | A name whose behaviour differs from its promise | Bloch, same | "Every method should do the least surprising thing it could, given its name." | a |
| 7 | Symmetry of names and parameter order across the surface | Bloch, same | "intelligibility, consistency, and symmetry" | a c |
| 8 | A published shape that cannot be taken back | Bloch, same | "Public APIs, like diamonds, are forever." | d |
| 9 | Behaviour callers rely on that was never promised | Hyrum Wright, *Hyrum's Law*, hyrumslaw.com | "all observable behaviors of your system will be depended on by somebody." | c d |
| 10 | Leniency that quietly becomes the contract | Thomson and Schinazi, RFC 9413, 2023, §4.1 | "A flaw can become entrenched as a de facto standard." | d |
| 11 | Tolerated errors that hide problems | RFC 9413 §4.2 | "Tolerating unexpected input instead conceals problems, making it harder, if not impossible, to fix them later." | a d |
| 12 | A designed extension point new fields are expected through | RFC 9413 §2.2 | "New messages or parameters thereby become entirely expected." | d |
| 13 | How much of the rest a caller infers from one part | Clarke, *Measuring API Usability*, Dr Dobb's 2004 | Consistency: "How much of the rest of an API can be inferred once part of it is learned." | a c |
| 14 | The working set a caller holds to do one task | Clarke, same | Working framework: "The size of the conceptual chunk ... needed to work effectively." | a |
| 15 | Decisions forced before the caller can write anything | Clarke, same | Premature commitment | a |
| 16 | How much of a task fits in one step | Clarke, same | Work-step unit: "How much of a programming task must/can be completed in a single step." | a b |
| 18 | The cost of changing code that already uses it | Clarke, same | Viscosity: "The barriers to change inherent in the API" | c d |
| 19 | Partial use that gives no feedback until complete | Clarke, same | Progressive evaluation | a |
| 20 | An interface much simpler than its implementation | Ousterhout, *A Philosophy of Software Design*, 2018, via lethain.com notes | "The best modules are where interface is much simpler than implementation." | a c |
| 21 | One design decision spread across modules | Ousterhout, same, via lethain | information leakage | c d |
| 22 | Error cases the semantics could have removed | Ousterhout, same, via lethain | define errors out of existence | a |
| 24 | Two slightly different ways to do one job | Muratori, *Designing and Evaluating Reusable Components*, 2004, via notes gist | Redundancy: "having slightly different API for the same purpose." | a c |
| 25 | A hidden requirement the caller cannot avoid | Muratori, same | Coupling | a |
| 26 | Who owns the order of execution; state that must mirror the caller's | Muratori, same; caseymuratori.com/blog_0024 | "you have to talk about flow control!" | a |
| 27 | Steps split fine (control, more calls) vs coarse | Muratori, same | Granularity | a b |
| 28 | Whether the usage code was written first | Muratori, same | "The first thing you did was write the code that uses the API." | a |
| 29 | Round trips to follow related objects | GraphQL announcement, 2015, graphql.org/blog/2015-09-14-graphql/ | "may require multiple round-trips (resource-intensive on mobile networks)." | a b |
| 30 | A response shape the caller cannot choose | same | "The shape of the returned data is determined entirely by the client's query." | b |
| 31 | Growth that never forces existing callers to move | same | "This gradual, backward-compatible process removes the need for an incrementing version number." | d |
| 33 | A rename or type change counted as breaking | Google, AIP-180, google.aip.dev/180 | "Removing a component is a backwards incompatible change." | c d |
| 35 | Upgrade cost borne by the caller | Stripe, *API versioning*, stripe.com/blog/api-versioning | "major version changes tend to make upgrades painful" | d |

Not read (primary unreadable, not cited as read): Bloch's slides PDF; Myers and Stylos,
CACM 2016 (403; CMU summary page only); Ousterhout's book itself; Muratori's talk;
Amann et al. TSE 2018 and Piccioni, Furia, Meyer ESEM 2013 (abstracts only, dropped);
Ousterhout's "pull complexity downwards" argument (headings only, dropped).

Excluded as generic rules a model already knows: resource naming and plurals, HTTP verb
semantics, status codes, pagination parameters, casing, URL vs header versioning, auth
schemes, rate-limit headers, ISO 8601 dates, OpenAPI.

Tension worth a look-for: strictness protects evolution (RFC 9413) while making the first
mistake costly to the caller; Hyrum's Law and RFC 9413 are distinct claims.

## What the pilot's own APIs are

The surfaces a pilot feature adds or changes: an exported function of a module under
`deck/` or `scripts/`; a `pilot` CLI verb and its printed lines; a deck HTTP route; an MCP
tool schema (`deck_post`, `deck_status`); a hook's payload and its injected text; a file
format (`run.json`, slice files, `architecture.md`); an agent definition's brief and report
shape. HTTP rules cover one of seven, which is why the skill's look-fors are
transport-agnostic.

## The user's worked case (A4 answer)

Probe 2026-12-02, read-only: the Rune deck's `GET /api/view` parses only screen, run, all,
ticket, id (`deck/server-routes.mjs:197-203`; Rust `Query`, `deck/rune/src/client.rs:59-65`),
no limit, page or cursor. Every item is sent and rendered at once on archive
(`deck/view/archive.mjs:13-21`, `deck/rune/src/regions/archive.rs:161-169`), items and
settled home (`deck/view/history.mjs:18-35`), thread messages (`deck/view/thread.mjs:67`,
`thread.rs:336`), status tables, agents, tickets, reports, notifications. Exception: the
home queue drops folded cards server-side (`deck/view/queue.mjs:77-78`). Not checked: the
store read behind `listItems()`.
