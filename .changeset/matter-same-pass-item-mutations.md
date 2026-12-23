---
"@lisachandra/matter": patch
---

fix(matter): flush deferred item-manager world commands after each item packet so same-pass MoveItemTo and DropItem handlers observe earlier mutations and preserve source stack amounts without duplicating stack arithmetic.
