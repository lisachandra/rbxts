---
"@lisachandra/matter": patch
---

fix(matter): key the spawned ground item's pointer by the dropped item's GUID so partial stack drops keep the remaining stack's pointer and map the split GUID immediately, without waiting for the component fold.
