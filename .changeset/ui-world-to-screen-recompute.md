---
"@lisachandra/ui": patch
---

fix(ui): recompute `useWorldToScreen` when the `size` binding or context `px` function changes, so the projection updates without waiting for a `worldPosition` update.
