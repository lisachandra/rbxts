---
"@lisachandra/react-router": patch
---

fix(react-router): clamp `History`'s initial index to the valid entry bounds and normalize empty initial entries to `"/"` instead of leaving `location` nil, and make `replace` update the active entry in place while preserving forward entries, history length, and active index.
