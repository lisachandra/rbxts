---
"@lisachandra/react-template": patch
---

fix(react-template): refresh template defaults on Studio property edits regardless of truthiness, updating a captured default only when its new value differs and ignoring properties the template did not fetch. `refreshTemplateDefault` is exported for callers that apply template default updates themselves.
