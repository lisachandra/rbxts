---
"@lisachandra/matter": minor
---

perf(matter): derive the item GUID-to-id map from the used-id set with a cursor instead of scanning the full 16-bit space, and fail explicitly without writing a partial map when the id space is exhausted. Adds the `@lisachandra/matter/utils/item/guidMap` subpath exporting `deriveItemGUIDMap`.
