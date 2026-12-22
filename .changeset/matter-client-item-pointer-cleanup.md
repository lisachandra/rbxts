---
"@lisachandra/matter": patch
---

fix(matter): prune stale client item pointers when an item component is removed, using the shared server/client fold cleanup policy and pointer-equality guard so moved destination pointers survive regardless of record order.
