---
"@lisachandra/matter": minor
---

fix(matter): tolerate replication change records for entities despawned earlier in the frame by treating a missing component entity as scope-admitted while preserving the replication tracker's known-entity removal gate. Adds the `componentIsWithinScope` and `shouldReplicateComponentChange` replication scope seam to the package root.
