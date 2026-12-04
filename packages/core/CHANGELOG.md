# @lisachandra/core

## 1.0.2

### Patch Changes

- [`b7a86b2`](https://github.com/lisachandra/rbxts/commit/b7a86b26522c7dc1715403a9c20ce80251532865) Thanks [@lisachandra](https://github.com/lisachandra)! - Persist a changed document instead of only removed ones

  The `documents` middleware derived its write set from
  `removeValues(oldValue, ...values(newValue))`, which keeps a key only when its _value_ is absent
  from the new record. A changed value is therefore never a difference: every update to a document
  that already existed was silently dropped, and the profile kept whatever it was last seeded with.
  The middleware now writes each key that is new or whose data changed.

  Removing a key from the store still leaves its persisted data alone, which is the behaviour the
  existing spec pins.

  The decision moved into `documentsToPersist` in `@lisachandra/core/utils/documents` because the
  middleware itself is unreachable in the test suite: it is registered inside `if
(RunService.IsServer())`, and the offline emulator always boots a client, so the middleware never
  exists during a run. A spec that drove the middleware read the profile's template back and failed
  for a reason unrelated to this logic — the removal spec had been failing that way, hidden behind its
  `reeparityPaths` exclusion entry. The extracted function is what the specs cover; the middleware
  calls it.

  The comparison is `equalsDeep`, not `equals`: sift's `equals` compares nested tables by reference,
  and a store update that changes any field rebuilds the document table, so a reference comparison
  would report every touched document as changed and spend a write on each.

## 1.0.1

### Patch Changes

- [`a4e8bd7`](https://github.com/lisachandra/rbxts/commit/a4e8bd7ef903286ccff155d8481a15f1c84ab087) Thanks [@lisachandra](https://github.com/lisachandra)! - Restored non-halting `Log.Error` semantics in `LogEventSFTOutputSink`: only the `Error` level's
  `LogService.Log` dispatch is `pcall`'d (`MessageError` throws in-engine), so `Error` stays a
  non-halting record while `Log.Fatal` remains the halting level and the patched `Fatal(): never`
  contract stays honest.

- [`94effd9`](https://github.com/lisachandra/rbxts/commit/94effd98e6dad8dd7c24db1d8cbad28b9afa9d92) Thanks [@lisachandra](https://github.com/lisachandra)! - Migrated all `print`/`warn`/`error` callsites to structured logging via `@rbxts/log` (`Log.Info`/`Log.Warn`). Corrected non-halting `Log.Error` usages that were expected to terminate control flow to `Log.Fatal` (the throwing level), and removed unnecessary `pcall` wrapping in the logger sink now that `LogService.Log` with `MessageError` no longer needs defensive error handling.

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

### Minor Changes

- [#22](https://github.com/lisachandra/rbxts/pull/22) [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492) Thanks [@lisachandra](https://github.com/lisachandra)! - Route log events through `LogService` (structured output) with automatic fallback to standard console output in test and unsupported environments.
