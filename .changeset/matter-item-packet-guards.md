---
"@lisachandra/matter": patch
---

fix(matter): guard item packet handlers against missing player entities, item containers, and unresolved numeric GUIDs so early or malformed client packets are rejected without throwing out of `system()`.
