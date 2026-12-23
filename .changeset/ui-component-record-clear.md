---
"@lisachandra/ui": patch
---

fix(ui): clear `useComponentRecord`'s returned record when the observed entity is absent from the world or lacks the observed component, instead of returning the previous entity's record until a connector update arrives.
