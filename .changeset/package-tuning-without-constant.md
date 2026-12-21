---
"@lisachandra/matter": patch
"@lisachandra/ui": patch
---

`@lisachandra/matter` no longer depends on `@lisachandra/constant` or persists opaque `g_*` constant groups. Games configure the player load timeout and shared sound GC timings through `configureRuntimeAdapters({ tuning: { playerLoadTimeoutSeconds, soundGcIntervalSeconds, soundGcIdleSeconds } })`, with the previous values (`60`, `1`, `10`) as defaults. `@lisachandra/ui`'s story viewport no longer calls `configureConstant`.
