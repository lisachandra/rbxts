---
"@lisachandra/matter": patch
---

fix(matter): make `moveItem` resolve through `getHeldItem` and remove only the requested item from multi-item ground entities, keeping siblings and their pointers alive while preserving single-item pickup and deferred despawn. `getItemFromGUID` now returns `undefined` for stale or missing-container pointers instead of throwing.
