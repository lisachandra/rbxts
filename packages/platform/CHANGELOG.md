# @lisachandra/platform

## 3.0.0

### Patch Changes

- Updated dependencies [[`7e17460`](https://github.com/lisachandra/rbxts/commit/7e174609a71079f1b9a3487bedf39b77bbe0f7a9)]:
  - @lisachandra/matter@2.1.0

## 2.0.0

### Major Changes

- [`eebf7de`](https://github.com/lisachandra/rbxts/commit/eebf7de41c97721844788da391a803b15650a9a9) Thanks [@lisachandra](https://github.com/lisachandra)! - fix(teleporter)!: require a secret, bound the clock skew, and MAC the whole payload

  An unconfigured teleporter used to verify tokens with `sha256(stamp)`, which anyone can compute — any
  player could join with `{ hash = sha256(tostring(t)), stamp = t }` and be treated as a legitimate
  teleport. Four defects are fixed together because they are one decision about what a token is:

  - **A secret is required.** `isValidTeleport` halts, naming `configureTeleportSecret`, when none has
    been configured. Previously it silently verified against an empty secret.
  - **A blank secret is refused at the call site.** `configureTeleportSecret("")` and `"   "` now halt
    where they are called rather than deferring the same failure to the first teleport.
  - **The expiry window is two-sided.** A `stamp` more than 60 seconds in the future is rejected even
    with a correct signature; `now < stamp + expiration` alone accepted `stamp = now + 10^9` for around
    31 years. The 60 seconds is the allowance for clock drift between servers.
  - **The MAC covers the payload.** `hash` was `sha256(stamp + secret)`, so every other field rode along
    unauthenticated while `success` stayed `true`. It now covers a canonical rendering of the whole
    payload, so a changed field invalidates the token.

  ## Migration

  This is a **wire-format break** with no dual-verify path: a token minted before this change fails
  verification after it, so a teleport in flight across the deploy fails and the player is not admitted.

  1. Call `configureTeleportSecret(secret)` in **every** participating place, before the first
     `serializeTeleportData` or `isValidTeleport`. A place that never configured a secret used to work
     by accident and now halts.
  2. Use the same secret everywhere. A mismatch presents as every teleport being invalid.
  3. Keep the secret out of source — read it from configuration. Anyone holding it can mint valid tokens.

  `serializeTeleportData` now takes `TeleportPayload` (`Record<string, defined>`) instead of
  `Omit<PossibleTeleportData, "hash" | "stamp">`, which was the empty object type: payload fields were
  not expressible before.

  `TeleportReason` is unchanged. It is vestigial — nothing constructs or returns one, and
  `verifyTeleportData` answers with a `TeleportVerification` object instead, because a caller needs
  several booleans at once — but it is a published export and this change leaves it alone.

  The verification itself is now `verifyTeleportData(data, now)`, a pure function, with
  `isValidTeleport(player)` the wrapper that reads the player's join data. `signTeleportData(payload,
stamp)` mints a token without a `TeleportOptions` instance. Both exist because the offline test lane's
  emulator cannot round-trip `TeleportOptions` — `GetTeleportData` returns `nil` there — so anything
  reachable only through the wrapper would be untestable.

### Minor Changes

- [`bfd3a8f`](https://github.com/lisachandra/rbxts/commit/bfd3a8f0fef4555cfeb4e4c778714656a9462719) Thanks [@lisachandra](https://github.com/lisachandra)! - feat(centurion): add `assertGuardsReturnBoolean` so an async guard cannot silently permit a command

  Centurion evaluates a guard as `if not guard(context) then return nil end`, so only `false` and `nil`
  deny. A guard that returns a `Promise` — the natural result of making authorization wait on a web call
  — is truthy in that expression and the command runs. That is a silent authorization bypass, not a
  rejected request, and nothing in Centurion or in this package catches it.

  `@lisachandra/platform/centurion/testing` exports `assertGuardsReturnBoolean(cases, context)`, which
  calls each guard and halts with a message naming the guard (and its command, when given) unless the
  result is a boolean. `false` passes: denying a caller is a decision, not a defect.

  Call it from a test with a fake context so an async guard fails the suite instead of shipping:

  ```ts
  import { assertGuardsReturnBoolean } from "@lisachandra/platform/centurion/testing";

  assertGuardsReturnBoolean(
    [{ command: "kick", guard: adminOrDeveloper, name: "adminOrDeveloper" }],
    context,
  );
  ```

  There is also an upstream ask to make Centurion reject a non-boolean guard return itself. Until that
  lands, this is the seam.

### Patch Changes

- [`3d41148`](https://github.com/lisachandra/rbxts/commit/3d41148110aa3e17667d11de73cb17324c6a7de1) Thanks [@lisachandra](https://github.com/lisachandra)! - Authorize admin commands on the exact role name, not a substring of it

  `adminOrDeveloper` decided the role with `core/utils/string.includes`, which is a **substring**
  test, against the default allowlist `["Developer", "Founder"]`. Any rank whose name merely contained
  either word therefore authorized every admin command: `Developer Intern`, `Junior Developer`,
  `Senior Game Developer`, `Ex-Developer`, `Founding Developer`, `Co-Founder`, `Developers`. Those
  commands are `kick`, `set`, `teleport`, and `document`, so the bypass reached kicking any player and
  rewriting persisted player documents.

  - The decision is now a pure `authorize(input, policy)`, with `adminOrDeveloper` as the thin adapter
    that reads the executor and reports the denial. `createAuthorizationPolicy` folds the configured
    roles to lower case once, at configuration time, so a lookup is exact set membership.
  - Matching is by full role name: `Developer` admits `developer` (case-folded) but never `Junior
Developer`. An empty role — what `GetRoleInGroup` returns for a non-member — is denied.
  - An empty configuration denies every player; an allowlisted user ID still bypasses the role check.
  - The three `configure*` functions keep their signatures.

  `test/platform` gains `guard.spec.ts` (29 cases) covering every near-miss rank, the exact matches,
  denial reporting, and the unconfigured state. `CommandGuard` is typed `(context) => boolean`, so the
  guard keeps the synchronous `GetRoleInGroup`; the stale-role window that leaves is filed separately
  rather than silently dropped.

- Updated dependencies [[`b7a86b2`](https://github.com/lisachandra/rbxts/commit/b7a86b26522c7dc1715403a9c20ce80251532865), [`df4ba8f`](https://github.com/lisachandra/rbxts/commit/df4ba8fda7513d047ee66758a279f3fe1e5c9b44), [`eea02f9`](https://github.com/lisachandra/rbxts/commit/eea02f94eb9028c44456240753bced5c6d2df17e), [`0f6ad4a`](https://github.com/lisachandra/rbxts/commit/0f6ad4a6e6d1402062a7c7ba47f15494b266d101), [`63a963e`](https://github.com/lisachandra/rbxts/commit/63a963ef0e8868f0d6c864ac6fe4171e5e788484), [`9bbc768`](https://github.com/lisachandra/rbxts/commit/9bbc7685d92bb3d30e12ce07703992b72d8b0228), [`9bbc768`](https://github.com/lisachandra/rbxts/commit/9bbc7685d92bb3d30e12ce07703992b72d8b0228)]:
  - @lisachandra/core@1.0.2
  - @lisachandra/matter@2.0.0

## 1.0.1

### Patch Changes

- [`94effd9`](https://github.com/lisachandra/rbxts/commit/94effd98e6dad8dd7c24db1d8cbad28b9afa9d92) Thanks [@lisachandra](https://github.com/lisachandra)! - Migrated all `print`/`warn`/`error` callsites to structured logging via `@rbxts/log` (`Log.Info`/`Log.Warn`). Corrected non-halting `Log.Error` usages that were expected to terminate control flow to `Log.Fatal` (the throwing level), and removed unnecessary `pcall` wrapping in the logger sink now that `LogService.Log` with `MessageError` no longer needs defensive error handling.

- Updated dependencies [[`a4e8bd7`](https://github.com/lisachandra/rbxts/commit/a4e8bd7ef903286ccff155d8481a15f1c84ab087), [`94effd9`](https://github.com/lisachandra/rbxts/commit/94effd98e6dad8dd7c24db1d8cbad28b9afa9d92)]:
  - @lisachandra/core@1.0.1
  - @lisachandra/matter@1.0.1

## 1.0.0

### Major Changes

- [#22](https://github.com/lisachandra/rbxts/pull/22) [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492) Thanks [@lisachandra](https://github.com/lisachandra)! - Replace `@rbxts/lapis` persistence with the `@rbxts/dataforge` store.

  - `@lisachandra/core` now types server documents as `dataforge.Profile<CollectionData>`. The crate
    `documents` middleware performs immutable updates via `profile.update()` instead of `document.write()`.
    `waitForDocument`/`configureDocumentAccessor` return `Profile<CollectionData>`.
  - `@lisachandra/matter` `DocumentConfig.collection` is replaced by `store: dataforge.Store<CollectionData>`
    (the old `collection` key is deprecated but still accepted). `useDocument` loads via
    `store.load(\`Player_${userId}\`, [userId])`, caches profiles in `store.documents`, binds
`profile.on_closed`cleanup, and unloads via`profile.unload()`.
  - `@lisachandra/platform` drops the `@rbxts/lapis-mockdatastore` test config in favor of a
    `createTestStore()` helper backed by the dataforge memory hook and virtual scheduler. The centurion
    `document` command now reads via `document.get_data()` and unloads via `document.unload()`.

  Consumers must install `@rbxts/dataforge` (^0.1.0) and replace any `@rbxts/lapis` collections with a
  dataforge store created via `dataforge.create_store()`. Live-game data migrations are handled by the
  game repo, not this package.

### Patch Changes

- Updated dependencies [[`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492), [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492), [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492), [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492), [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492), [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492), [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492), [`7602c35`](https://github.com/lisachandra/rbxts/commit/7602c35979ac1d4d78391f49053bc48365119edb)]:
  - @lisachandra/matter@1.0.0
  - @lisachandra/core@1.0.0
