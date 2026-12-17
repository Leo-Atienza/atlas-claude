---
paths:
  - "**/{auth,api,middleware,security}/**"
  - "**/*{auth,session,password,crypt,secret,permission,middleware,jwt,csrf}*"
---

# Security Rules

> Path-scoped rule (`~/.claude/rules/`, v10.22): Claude Code loads it by itself when auth, API, middleware, session or secret-handling files are read or edited.

## Input & Output

- Validate and sanitize ALL user input at system boundaries. Trust internal code.
- Parameterized queries only. Never interpolate user data into SQL.
- Error messages to clients: generic. Details: server-side logs only.

## Auth & Secrets

- Auth checks in middleware, not scattered across handlers.
- Check authorization on every request to a protected resource.
- Secure, httpOnly, sameSite cookies. Never localStorage for auth tokens.
- NEVER commit secrets. Rotate any accidentally committed secret immediately.
- NEVER log passwords, tokens, credit cards, SSNs, or PII.

## Dependencies & Config

- Pin exact versions in production. Audit transitive deps before major updates.
- Blocked patterns (enforced by context-guard.js): `*.env*`, `*credentials*`, `*id_rsa*`, `*.pem`, `*.key`, AWS keys (`AKIA`), API tokens, private keys, DB connection strings.

## Security Skill Triggers

These four live nested in the trailofbits pack, so the Skill tool can't load them: Read `~/.claude/skills/trailofbits-security/plugins/<skill>/skills/<skill>/SKILL.md` and follow it.

| Trigger | Skill (read, don't invoke) |
|---|---|
| Reviewing any PR/diff | `differential-review` |
| Before marking feature complete | `sharp-edges` |
| Auditing secrets/config | `insecure-defaults` |
| Found a vulnerability | `variant-analysis` |
| Writing auth/crypto code | `insecure-defaults` + `sharp-edges` |
