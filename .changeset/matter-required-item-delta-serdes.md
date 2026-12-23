---
"@lisachandra/matter": patch
---

fix(matter): serialize item deltas for serdes with required fields by falling back to the item's full replicated data when a partial table cannot be encoded, while keeping field-level partial deltas for serdes that accept them and preserving unchanged client item data on merge.
