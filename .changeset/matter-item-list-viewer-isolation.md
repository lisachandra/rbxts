---
"@lisachandra/matter": patch
---

fix(matter): isolate item list replication deltas per viewer and retain complete per-viewer snapshots so unchanged siblings stay cached and removals/despawns and entity ID reuse do not leak stale delta state.
