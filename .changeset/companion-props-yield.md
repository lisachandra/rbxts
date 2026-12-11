---
"@lisachandra/react-template": patch
---

A consumer write to a property now wins over the template's authored value of its engine-mirrored companion (`BackgroundColor3`/`BackgroundColor`, `Image`/`ImageContent`, `FontFace`/`Font`, and the other modern/legacy pairs). Previously the authored companion could be applied after the write and silently revert it. `withoutShadowedCompanions` is exported for consumers that merge template defaults themselves.
