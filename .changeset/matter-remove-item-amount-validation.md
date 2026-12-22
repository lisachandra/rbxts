---
"@lisachandra/matter": patch
---

fix(matter): reject non-positive or `NaN` amounts in `removeItem` before pointer lookup or mutation, so direct calls cannot burn GUIDs or corrupt live stacks. Legal partial, whole-stack, and upper-bound-clamped removal behavior is unchanged.
