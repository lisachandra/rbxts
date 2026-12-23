---
"@lisachandra/matter": patch
---

fix(matter): search every item on a ground entity in `findNearestItem` so multi-item entities are found when the matching item is not first, preserving the existing `moved`/`knownPoints` filters and return shape.
