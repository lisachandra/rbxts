---
"@lisachandra/platform": patch
---

fix(platform): warn and stop on non-retryable teleport init failures instead of halting, and bound and de-duplicate `TeleportInitFailed` retries per player and place.
