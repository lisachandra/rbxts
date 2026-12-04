---
"@lisachandra/matter": minor
---

feat(matter): cooperate with registry-backed schema keys and use explicit constant group identities

Replication registration declarations opt into the compiler's `mangle-keys` metadata contract. This requires a compiler supporting that contract when mangling is enabled; schema vocabulary and literal values are not field keys.

The sound and player systems use stable opaque constant group IDs instead of call-stack paths. Consumers must use the constant package's explicit-key API and migrate persisted groups to `g_3529caaed310b6728c1713b1` (sound) and `g_5bef86985d551ad91f645cac` (player), preserving their existing values and defaults. Keep these IDs stable across releases. This change does not rotate game storage keys or provide a secrecy boundary.

The package also includes its owning `src`, `rotor.toml` and standalone `tsconfig.source.json` for reproducible release-only source transforms. Consumers must install compatible compiler/configuration and dependency inputs; source inclusion alone does not enable tuning protection, provide a full dependency lock or authorize cross-package mangling. The normal runtime entry points remain compiled `out`.
