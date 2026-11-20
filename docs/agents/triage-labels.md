# Triage Labels

Canonical workflow labels map directly to repo labels. Fetch them from `gh` (`pnpm issues:labels`).

Skill says role, use repo label.

## State labels

Every open issue carries **exactly one** state label. The three are mutually exclusive because the
dispatcher reads the state label as its own instruction, and two labels that disagree leave it
nothing it can trust:

- **`ready-for-agent`** — the Sandcastle pickup gate (`pnpm sandcastle:issue`, queue: `pnpm
sandcastle queue list`). Apply only when the issue has enough context, acceptance criteria,
  boundaries, validation expectations, and names the affected `@lisachandra/*` packages. A ticket
  with this label is the only kind `queue run` will dispatch.
- **`ready-for-human`** — work only a person can do: a credential, a Studio run, a live-testing
  gate, a decision session. It is never placed in a batch and never counts as queue drift, so the
  label is the whole record of why it is not running. An issue carrying both this and
  `ready-for-agent` is drift (`queue check` names it), because the queue cannot tell which label to
  believe.
- **`wayfinder:<type>`** — a decision session rather than an implementation ticket. The queue
  excludes these from placement entirely instead of parking them, so a wayfinder ticket is never
  drift however long it stays open.

Do not mark broad roadmap/pass/milestone/design-discovery issues `ready-for-agent`. Keep as any other
label until split into narrow slices.
