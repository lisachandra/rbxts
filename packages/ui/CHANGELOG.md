# @lisachandra/ui

## 3.0.0

### Patch Changes

- Updated dependencies [[`7e17460`](https://github.com/lisachandra/rbxts/commit/7e174609a71079f1b9a3487bedf39b77bbe0f7a9)]:
  - @lisachandra/matter@2.1.0

## 2.0.0

### Patch Changes

- [`9bbc768`](https://github.com/lisachandra/rbxts/commit/9bbc7685d92bb3d30e12ce07703992b72d8b0228) Thanks [@lisachandra](https://github.com/lisachandra)! - Stop `usePropertyBinding` rebuilding its bindings on every render

  The hook listed `propertyNames` — a rest parameter, and therefore a fresh table on every call — as a
  `useMemo` dependency in all three memos. A dependency whose identity never repeats means the memo
  never hits, so `createBinding` ran again each render and returned new `Binding` objects. A value
  written through a `Change` handler did land, but in the binding from the handler's own render, while
  the element had been handed the previous render's binding: nothing updated the one the element was
  subscribed to, so a change appeared to do nothing.

  Every dependency list now spreads the names (`[...propertyNames]`), so the memo compares them element
  by element and a fixed call site reuses one binding per property for the life of the component. The
  final memo keys on the property count, which is what it actually uses.

  `useProperty` had the same rest-parameter shape. It was only wasteful rather than wrong, because it
  stores plain values in `useState`, and it is corrected the same way.

  The spec that pinned the rebuild as a defect now asserts that two renders hand back the same binding,
  and its sibling fires a change and reads the binding after a rerender — the value the element is
  actually subscribed to, which the old behaviour could not deliver.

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

### Patch Changes

- Updated dependencies [[`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492), [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492), [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492), [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492), [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492), [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492), [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492), [`7602c35`](https://github.com/lisachandra/rbxts/commit/7602c35979ac1d4d78391f49053bc48365119edb)]:
  - @lisachandra/matter@1.0.0
  - @lisachandra/core@1.0.0
