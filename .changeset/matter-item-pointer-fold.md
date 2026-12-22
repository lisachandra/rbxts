---
"@lisachandra/matter": minor
---

refactor(matter): unify item pointer folding behind one pure helper and pass explicit item pointer maps through the item state helpers, with an explicit server/client removal policy and a compatible deprecated facade. Pointers now clear when an item leaves a live container, removing stale entries that previously outlived the item. Adds the `@lisachandra/matter/utils/item/pointers` subpath exporting `foldItemPointers` and its supporting types.
