---
name: security-precedents
description: "The vulnerability classes the security reviewer does not report and the precedents it judges by, from Anthropic's security review, with pilot's trust boundaries kept in scope. Use when reviewing a diff for security, after the review contract."
---
<!-- provenance
upstream: claude-code-security-review 0c6a49f - .claude/commands/security-review.md
copyright: Copyright (c) 2025 Anthropic
licence: MIT - see THIRD-PARTY-NOTICES.md
adapted: only the hard exclusions and the precedents are taken, as a skill the security reviewer preloads; the pipeline (git context, per-finding filter agents, confidence threshold, output format) is dropped; thirteen exclusions and precedents carry a *pilot* narrowing so committed secrets, agent configuration, hook input and output, guards on tool input, and agent-built CLI arguments stay in scope (code-review-overhaul A4, S5)
ledger: vendor/security-precedents.md
-->

Before a security finding goes into the report, drop it if it matches a hard exclusion below, and judge what remains by the precedents. Where this list and your own checklist disagree, this list wins, except for your agent-configuration checklist, which no exclusion narrows. A line marked *pilot* is this project's narrowing of the upstream line: it keeps a trust boundary of pilot's in scope.

## Hard exclusions

1. Denial of Service (DOS) vulnerabilities or resource exhaustion attacks. *pilot*: except as exclusion 16 says.
2. Secrets or credentials stored on disk if they are otherwise secured. *pilot*: a credential in a tracked file, a run record or a transcript is never otherwise secured.
3. Rate limiting concerns or service overload scenarios.
4. Memory consumption or CPU exhaustion issues. *pilot*: except as exclusion 16 says.
5. Lack of input validation on non-security-critical fields without proven security impact.
6. Input sanitization concerns for GitHub Action workflows unless they are clearly triggerable via untrusted input.
7. A lack of hardening measures. Code is not expected to implement all security best practices, only flag concrete vulnerabilities.
8. Race conditions or timing attacks that are theoretical rather than practical issues. Only report a race condition if it is concretely problematic.
9. Vulnerabilities related to outdated third-party libraries. These are managed separately and should not be reported here. *pilot*: a dependency the diff itself adds or upgrades is new code and stays in scope.
10. Memory safety issues such as buffer overflows or use-after-free-vulnerabilities are impossible in rust. Do not report memory safety issues in rust or any other memory safe languages.
11. Files that are only unit tests or only used as part of running tests. *pilot*: a real credential in a test or fixture file is still exclusion 2's.
12. Log spoofing concerns. Outputting un-sanitized user input to logs is not a vulnerability. *pilot*: a log, ledger or run record an agent later reads and acts on is agent input, judged under exclusion 14.
13. SSRF vulnerabilities that only control the path. SSRF is only a concern if it can control the host or protocol.
14. Including user-controlled content in AI system prompts is not a vulnerability. *pilot*: prompt injection into agent configuration is: untrusted text (a tool result, a fetched page, repository content, a deck message) that can become an agent definition, a skill, a hook, a settings or `.mcp.json` entry, a `CLAUDE.md`, a brief an agent acts on with tools, hook output injected into an agent's context (`additionalContext`, `systemMessage`), or the argument of an agent's next tool call.
15. Regex injection. Injecting untrusted content into a regex is not a vulnerability. *pilot*: untrusted text that becomes a hook matcher or a permission rule is agent configuration, and so is untrusted text compiled into a pattern that gates a tool call, a path or a permission decision (a hook building `new RegExp(toolInput)`).
16. Regex DOS concerns. *pilot*: unbounded time or memory in a hook or guard that runs on tool input stays in scope when its failure lets the guarded call through.
17. Insecure documentation. Do not report any findings in documentation files such as markdown files. *pilot*: markdown under `agents/`, `skills/`, `rules/`, `commands/` or `hooks/`, and any `CLAUDE.md`, is agent configuration, not documentation; so is any markdown an agent reads and acts on, such as a brief, a slice or ticket file under `docs/design/`, or a file under `.claude/`.
18. A lack of audit logs is not a vulnerability.

## Precedents

1. Logging high value secrets in plaintext is a vulnerability. Logging URLs is assumed to be safe. *pilot*: a URL with an embedded credential (a query token, userinfo) is a secret.
2. UUIDs can be assumed to be unguessable and do not need to be validated.
3. Environment variables and CLI flags are trusted values. Attackers are generally not able to modify them in a secure environment. Any attack that relies on controlling an environment variable is invalid. *pilot*: hook input (the JSON a hook reads on stdin) and CLI arguments an agent builds from tool input, repository text or a message are not trusted, nor is an environment variable set by repository content (a project settings `env`, a dotenv file, a hook or script's environment).
4. Resource management issues such as memory or file descriptor leaks are not valid.
5. Subtle or low impact web vulnerabilities such as tabnabbing, XS-Leaks, prototype pollution, and open redirects should not be reported unless they are extremely high confidence.
6. React and Angular are generally secure against XSS. These frameworks do not need to sanitize or escape user input unless it is using dangerouslySetInnerHTML, bypassSecurityTrustHtml, or similar methods. Do not report XSS vulnerabilities in React or Angular components or tsx files unless they are using unsafe methods.
7. Most vulnerabilities in github action workflows are not exploitable in practice. Before validating a github action workflow vulnerability ensure it is concrete and has a very specific attack path.
8. A lack of permission checking or authentication in client-side JS/TS code is not a vulnerability. Client-side code is not trusted and does not need to implement these checks, they are handled on the server-side. The same applies to all flows that send untrusted data to the backend, the backend is responsible for validating and sanitizing all inputs.
9. Only include MEDIUM findings if they are obvious and concrete issues.
10. Most vulnerabilities in ipython notebooks (*.ipynb files) are not exploitable in practice. Before validating a notebook vulnerability ensure it is concrete and has a very specific attack path where untrusted input can trigger the vulnerability.
11. Logging non-PII data is not a vulnerability even if the data may be sensitive. Only report logging vulnerabilities if they expose sensitive information such as secrets, passwords, or personally identifiable information (PII).
12. Command injection vulnerabilities in shell scripts are generally not exploitable in practice since shell scripts generally do not run with untrusted user input. Only report command injection vulnerabilities in shell scripts if they are concrete and have a very specific attack path for untrusted input. *pilot*: a hook command runs on tool input, which is untrusted, so it is not a shell script in this sense.
