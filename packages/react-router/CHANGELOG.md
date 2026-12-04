# @lisachandra/react-router

## 1.1.0

### Minor Changes

- [`b7a86b2`](https://github.com/lisachandra/rbxts/commit/b7a86b26522c7dc1715403a9c20ce80251532865) Thanks [@lisachandra](https://github.com/lisachandra)! - Make `Path` match and export it

  The path matcher could not match. Its constructor wrapped the rewritten pattern in
  `.match("^(.+)/*$")` and indexed `[0]`, which returned the capture rather than the match, and the
  trailing `/*` was not part of the pattern it produced; `match` then built
  `{[path.match(pattern)]}` and indexed that table's _pairs_ into `_captureNames`, so a pattern with
  captures produced no captures at all. Both are fixed:

  - The pattern is the token-rewritten string, used verbatim, with `^` prepended and `$` appended only
    for `exact`.
  - Captures are read positionally. Lua returns only the capture groups when a pattern has any, so
    index 0 is the first capture and index `n` is `_captureNames[n]`. A pattern with no `:name` token
    compiles to a regex with no groups, matches, and yields an empty record.

  `Path`, `PathMatchOptions`, and `PathMatchResults` are exported from the package root, along with
  `useRouteMatch`, so a consumer can match a route pattern instead of branching on `location.path` by
  hand. That is the consumer-visible change, which is why this is a `minor` rather than a `patch`.

## 1.0.2

### Patch Changes

- [`94effd9`](https://github.com/lisachandra/rbxts/commit/94effd98e6dad8dd7c24db1d8cbad28b9afa9d92) Thanks [@lisachandra](https://github.com/lisachandra)! - Migrated all `print`/`warn`/`error` callsites to structured logging via `@rbxts/log` (`Log.Info`/`Log.Warn`). Corrected non-halting `Log.Error` usages that were expected to terminate control flow to `Log.Fatal` (the throwing level), and removed unnecessary `pcall` wrapping in the logger sink now that `LogService.Log` with `MessageError` no longer needs defensive error handling.
