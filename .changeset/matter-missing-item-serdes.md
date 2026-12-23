---
"@lisachandra/matter": patch
---

fix(matter): halt item replication with a descriptive fatal error when a replicated item path has no SerDes on itself or any ancestor instead of looping forever.
