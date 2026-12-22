# Emulator tooling fixtures

`reflection.json` is a copy of
[Anime-Vanguards/r-engine](https://github.com/Anime-Vanguards/r-engine)'s
`data/reflection.json` at the release the `r-engine` binary pin in `mise.toml`
refers to (currently `0.33.0`, engine version `0.747.0.7471481`).

The emulator staging pipeline regenerates `@rbxts/react`'s `tags.lua`
from it, because `ReflectionService:GetClasses()` is not emulated under
`r-engine`. When bumping the `r-engine` pin, re-copy the file from the new
upstream release tag so the generated class table matches the emulated engine.
Upstream license: GPL-2.0-or-later (the file is a generated API dump;
consumed as data, no source is vendored into this repo).
