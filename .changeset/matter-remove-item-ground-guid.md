---
"@lisachandra/matter": patch
---

fix(matter): resolve `removeItem` targets by GUID through `getHeldItem` for ground containers, so multi-item ground entities remove only the requested item and unknown GUIDs return `undefined` without mutating or despawning the entity.
