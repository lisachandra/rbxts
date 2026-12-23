---
"@lisachandra/platform": minor
---

fix(platform): warn and stop on non-retryable teleport init failures instead of halting, and bound and de-duplicate `TeleportInitFailed` retries per player and place. Adds the exported `classifyTeleportInitResult`, `decideTeleportInitRetry`, and `createTeleportInitFailureHandler` policy helpers and their types.
