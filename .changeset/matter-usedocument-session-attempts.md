---
"@lisachandra/matter": patch
---

fix(matter): scope `useDocument` load attempt budgets to a player session so a kicked player can rejoin and load, departed failures do not poison the next session, and the no-player overload can retry after exhausting its budget.
