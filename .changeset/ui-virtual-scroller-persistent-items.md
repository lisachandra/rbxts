---
"@lisachandra/ui": patch
---

fix(ui): stop `VirtualScroller` mutating the caller's `persistentItems` array so scrolling renders only persistent items plus the current visible window.
