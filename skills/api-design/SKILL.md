---
name: api-design
description: What to look for in an API from its caller's side, as sourced questions, never fixes. Read it when a design adds or changes an API, or when you judge one that a diff adds or changes.
---

# API design

Questions to ask of an API, each with the source it comes from. None of them is a fix: the answer, and what to do about it, is yours. They are transport-agnostic, because most of the APIs here are not HTTP: a module's exports, a CLI verb and the lines it prints, a deck route, an MCP tool schema, a hook's payload, a file format, an agent's brief and report.

An **API surface** is every entry point one kind of caller crosses into a module or system, with what it promises. It is the whole that `codebase-design` calls the module's **Interface**, seen from one kind of caller; read that skill for depth, seams and leverage. Say "API surface", not "API", when you mean the whole.

## The whole surface

A change to one part of an API is read against the whole API surface it belongs to, or the larger part of the system it serves, never the diff alone. Name that surface, and its callers, before you judge the part.

- Once a caller knows the rest of this surface, could it guess the changed part? (Steven Clarke, Measuring API Usability, 2004)
- Do the changed part's names and parameter order keep the symmetry the rest of the surface has? (Joshua Bloch, How to Design a Good API, 2006, via InfoQ)
- Does the change add a second, slightly different way to do a job the surface already does? (Casey Muratori, Designing and Evaluating Reusable Components, 2004, via notes gist)
- Does one design decision now show in more than one module? (John Ousterhout, A Philosophy of Software Design, 2018, via lethain.com)
- Is the surface still much simpler than what it hides? (John Ousterhout, A Philosophy of Software Design, 2018, via lethain.com)

## Whether it should exist

- Is an API missing, so a caller reaches into another module's data or repeats boilerplate the module declined to own? (Joshua Bloch, How to Design a Good API, 2006, via InfoQ)
- Is an API missing, so a caller is handed every item at once where a boundary that loads in steps would serve? (Steven Clarke, Measuring API Usability, 2004)
- Is this API needless: a pass-through with one caller and nothing varying across it? (John Ousterhout, A Philosophy of Software Design, 2018, via lethain.com)
- Is any part of the surface there only in case, a needless entry point with no caller yet? (Joshua Bloch, How to Design a Good API, 2006, via InfoQ)

## What the caller experiences

- Was the code that uses the API written first, and what does it look like? (Casey Muratori, Designing and Evaluating Reusable Components, 2004, via notes gist)
- Is the simple job simple, and does misuse take effort? (Joshua Bloch, How to Design a Good API, 2006, via InfoQ)
- Does each name do the least surprising thing it could? (Joshua Bloch, How to Design a Good API, 2006, via InfoQ)
- How much must a caller hold in mind to do one job? (Steven Clarke, Measuring API Usability, 2004)
- What must a caller decide before it can write anything at all? (Steven Clarke, Measuring API Usability, 2004)
- Can a caller run part of its work and see a result before the whole is written? (Steven Clarke, Measuring API Usability, 2004)
- Which requirement does the caller meet without being told, such as an order of calls or state that must mirror the module's? (Casey Muratori, Designing and Evaluating Reusable Components, 2004, via notes gist)
- Which error cases could the semantics have removed instead of handing them to the caller? (John Ousterhout, A Philosophy of Software Design, 2018, via lethain.com)
- Does an operation over about a second give the caller something before it ends, and one over ten seconds show progress? (Jakob Nielsen, Response Times: The 3 Important Limits, 1993)

## What crosses the boundary

- Does the API hand its caller every item at once where steps, pages or increments would serve? (Steven Clarke, Measuring API Usability, 2004)
- How many round trips does one job take to follow related things? (graphql.org, GraphQL announcement, 2015)
- Can the caller choose the shape and fields it gets back, or is it sent a fixed payload? (graphql.org, GraphQL announcement, 2015)
- Is each call across the boundary priced as an in-process call, so one job takes many fine-grained calls? (Martin Fowler, Remote Facade, 2002)
- Is a large payload carried through every step where a reference to it would do? (Gregor Hohpe and Bobby Woolf, Claim Check, 2003)
- Are the steps split so fine that the caller pays in calls, or so coarse that it loses control? (Casey Muratori, Designing and Evaluating Reusable Components, 2004, via notes gist)

## How it changes

- Which observable behaviour, never promised, will callers come to depend on? (Hyrum Wright, Hyrum's Law, undated, read 2026)
- Which input does the API tolerate now that will become the contract nobody can tighten? (Martin Thomson and David Schinazi, RFC 9413, 2023)
- Does tolerated bad input hide a problem the caller should have seen? (Martin Thomson and David Schinazi, RFC 9413, 2023)
- Is there a designed place new fields and options are expected through? (Martin Thomson and David Schinazi, RFC 9413, 2023)
- Does a rename, removal or type change break a caller, and is it counted as breaking? (Google, AIP-180, 2019)
- What does an upgrade cost each caller, and who pays it? (Brandur Leach, Stripe, API versioning, 2017)
- Can old and new shapes live side by side while callers move, and is the old one ever removed? (Danilo Sato, Parallel Change, 2014)
- Can the surface grow without forcing existing callers to move? (graphql.org, GraphQL announcement, 2015)
- Once published, what here can never be taken back? (Joshua Bloch, How to Design a Good API, 2006, via InfoQ)
- How much code that already uses it must change when it changes? (Steven Clarke, Measuring API Usability, 2004)
