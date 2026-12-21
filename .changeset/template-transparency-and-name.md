---
"@lisachandra/react-template": patch
---

fix(react-template): drop the deprecated `GuiObject.Transparency` alias and preserve the authored `Name` when fetching template properties.

`GuiObject.Transparency` is no longer fetched, so React applies the real `BackgroundTransparency` and `TextTransparency` members instead of replaying an authored transparent control's background onto its label. A template's authored `Name` is now kept as the `Name` prop instead of being written to the React `key`.
