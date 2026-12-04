# @lisachandra/matter

## 2.1.0

### Minor Changes

- [`7e17460`](https://github.com/lisachandra/rbxts/commit/7e174609a71079f1b9a3487bedf39b77bbe0f7a9) Thanks [@lisachandra](https://github.com/lisachandra)! - feat(matter): cooperate with registry-backed schema keys and use explicit constant group identities

  Replication registration declarations opt into the compiler's `mangle-keys` metadata contract. This requires a compiler supporting that contract when mangling is enabled; schema vocabulary and literal values are not field keys.

  The sound and player systems use stable opaque constant group IDs instead of call-stack paths. Consumers must use the constant package's explicit-key API and migrate persisted groups to `g_3529caaed310b6728c1713b1` (sound) and `g_5bef86985d551ad91f645cac` (player), preserving their existing values and defaults. Keep these IDs stable across releases. This change does not rotate game storage keys or provide a secrecy boundary.

  The package also includes its owning `src`, `rotor.toml` and standalone `tsconfig.source.json` for reproducible release-only source transforms. Consumers must install compatible compiler/configuration and dependency inputs; source inclusion alone does not enable tuning protection, provide a full dependency lock or authorize cross-package mangling. The normal runtime entry points remain compiled `out`.

## 2.0.0

### Major Changes

- [`df4ba8f`](https://github.com/lisachandra/rbxts/commit/df4ba8fda7513d047ee66758a279f3fe1e5c9b44) Thanks [@lisachandra](https://github.com/lisachandra)! - Require exactly one of `store` / `collection` on `DocumentConfig`

  `DocumentConfig` accepted both handles as independent optional fields, so supplying neither — or
  both — was a misconfiguration that ran the no-document flow silently instead of failing at compile
  time. It is now a discriminated union: `{ store }` or `{ collection }`, never `{}` and never both.

  `getDocumentStore()` resolves the union and is what `playerManager` uses; the previous
  `documentConfig?.store ?? documentConfig?.collection` is gone. A `??` could not make the value total
  because `?: never` is still optional, so the resolver narrows explicitly and documents that a present
  config has exactly one arm.

  ## Breaking change

  `DocumentConfig` is a published type on a post-1.0 package, so narrowing it is a **major** bump: a
  consumer whose config typechecked because it named neither arm, or both, now fails to compile. Such
  a config was already wrong at runtime — it silently persisted nothing — but the build break is the
  point of the change, and it reaches consumers as a type error, so it cannot ship as a patch.

  Nothing else moved. A config that named exactly one arm keeps compiling, `getDocumentConfig()`'s
  return type and `RuntimeAdapters.document` are unchanged, and `collection` remains a deprecated
  alias.

- [`eea02f9`](https://github.com/lisachandra/rbxts/commit/eea02f94eb9028c44456240753bced5c6d2df17e) Thanks [@lisachandra](https://github.com/lisachandra)! - Remove the unread `persistedComponents` document field

  `DocumentConfig.persistedComponents` was declared with a TSDoc promise of change-triggered component
  persistence and a default of `{ Hotbar: "hotbar", Inventory: "inventory" }`. Neither existed: no code
  read the field and no code mapped a component name to a document key. It was specified against Lapis
  in the 2026-04-25 refactor plan, and the Dataforge migration removed the document manager that would
  have carried those steps; the field outlived both.

  A game persists components today by writing them into `store.documents` itself, which is the one
  write path into Dataforge. The field is gone rather than deprecated because it promised behaviour that
  was never implemented, and both package READMEs already told consumers it had no effect.

  ## Breaking change

  Removing the property is a **major** bump on a post-1.0 package: a consumer that still spells
  `persistedComponents` in a `DocumentConfig` object literal now fails the excess-property check at
  compile time. The removal is deliberate — the property never did anything, so the alternative was
  keeping a field whose only observable effect is to mislead — but "no runtime behaviour changed" is
  not the test for a bump when the published type surface loses a member.

  Delete the property from the config. `configureRuntimeAdapters({ document })` and
  `getDocumentConfig()` are unchanged; a config carries exactly the keys it was given.

### Patch Changes

- [`0f6ad4a`](https://github.com/lisachandra/rbxts/commit/0f6ad4a6e6d1402062a7c7ba47f15494b266d101) Thanks [@lisachandra](https://github.com/lisachandra)! - Give every item path a distinct numeric ID, and stop handing out the replication tracker's live set

  **Item IDs collided.** `createItemRegistry` incremented its counter _after_ recursing, so a parent
  and its first child were assigned the same number: for `{ None, Consumable: { Potion } }` both
  `Consumable` and `Consumable.Potion` received `1`. Two items sharing one wire ID made
  `getItemIdFromNumericId` return whichever path map iteration yielded last, so the same round-trip
  returned `["Consumable", "Potion"]` in one run and `["Consumable"]` in another.

  The counter is now pre-order — a node takes its ID before its children are visited — so each path
  reaches `itemId++` exactly once. This changes the numeric ID assigned to any item that follows a
  parent in the tree, so a persisted numeric ID from an earlier build will not match. Numeric IDs are
  wire/persistence values, not a stable public constant; re-derive them from `getNumericItemIdFromId`
  rather than storing a literal.

  **`ReplicationTracker.entitiesFor` returned its internal `Set`.** A caller could `clear()` or
  rewrite a player's known entities without the tracker knowing, which undercut the seam that [#4](https://github.com/lisachandra/rbxts/issues/4)
  introduced. It now returns a snapshot, so state changes go through `trackEntity` and
  `forgetEntity` only. `forgetEntity` is new: the reconciliation in the server replication system
  used to express "this player no longer sees these" by clearing the live set, and now says it
  directly.

  `test/matter` covers the distinct-ID invariant, `forgetEntity`, and the snapshot guarantee; the
  `itemList` codec specs derive the Sword ID from the registry instead of hardcoding `0`, which only
  held because of the collision.

- [`63a963e`](https://github.com/lisachandra/rbxts/commit/63a963ef0e8868f0d6c864ac6fe4171e5e788484) Thanks [@lisachandra](https://github.com/lisachandra)! - Bound item mutation requests and stop a stale pointer from aborting the item tick

  `DropItem` carried a client-supplied `amount` straight into item arithmetic. `removeItem` clamped
  the upper bound with `math.min(amount, stack)`, so `0` survived, left the stack untouched, and minted
  a zero-amount item under a **fresh GUID** that was then spawned as a ground entity. One packet burned
  one of 65536 GUIDs and created one live entity; repeat until the space is exhausted, at which point
  item replication halts on `Log.Fatal`. The mutation policy now lives in
  `@lisachandra/matter/utils/item/mutation` and rejects an amount below 1 before any arithmetic, so a
  rejected request leaves item state and the GUID space untouched.

  The same module answers "does the owner still hold this?" once, for both move and drop. The move path
  used to assert the answer with `getItemFromGUID(world, guid)!`; when a pointer was live but the item
  was gone, that threw out of `system()` and discarded every other player's queued packet for the frame,
  because `useMessage` had already removed them from its queue. A miss is now a logged `Log.Warn`
  rejection and the remaining packets still apply.

  The enabler was `cleanupItemPointers`: its predicate `record.old.items.some((item) => key !== item.guid)`
  is true for every key as soon as the removed component held two items, so pointers outlived their items
  and nothing was ever cleaned. It now drops the pointers of exactly the items the removed component held,
  and still keeps them when the ground entity's items were moved to another container.

  `MessageData` is unchanged — `amount` stays a Serio `u16` — and the 15-stud pickup range is unchanged.

- [`9bbc768`](https://github.com/lisachandra/rbxts/commit/9bbc7685d92bb3d30e12ce07703992b72d8b0228) Thanks [@lisachandra](https://github.com/lisachandra)! - Fix `moveItem` so it can complete a move at all

  Every `moveItem` call threw `attempt to index nil with 'items'`: inventory→hotbar, hotbar→inventory,
  and ground pickup alike. The function destructured one multi-value `world.get` through an array cast,
  which told roblox-ts the result was an ordinary tuple — so it compiled to indexing the _first_ return
  value (`local inventory = component[1]`) instead of binding both returns. Both containers were nil
  and every branch dereferenced one.

  The cast is gone and the destructuring compiles as the multiple-assignment it always should have been.
  The two `!` assertions that guarded "the entity has no such container" are now named `assert`s with
  the failing container in the message, so a caller that moves an item on an entity missing its
  Inventory or Hotbar gets a diagnosis instead of a nil index.

  `test/matter/src/itemLifecycle.spec.ts` previously pinned the crash as three defect observations; the
  same three specs now assert the transfers — the item leaves the source, arrives in the destination
  with its GUID, and a ground pickup marks the source entity `moved`.

- [`9bbc768`](https://github.com/lisachandra/rbxts/commit/9bbc7685d92bb3d30e12ce07703992b72d8b0228) Thanks [@lisachandra](https://github.com/lisachandra)! - Stop `useDocument` poisoning a discriminator, and make the no-player overload load

  Two paths skipped the cache write after claiming a load with the `LOADING` sentinel: a player who
  left mid-load, and a call with no `player` at all. Neither cleared the sentinel, and only
  `on_closed` ever deleted an entry — so a later call for that discriminator saw the sentinel,
  concluded a load was in flight, and started nothing. A player who rejoined inside one server lifetime
  was never loaded again, with no warning and no kick.

  - **The slot is cleared on every path that does not cache.** A leaver's abandoned load and a failed
    load both release their claim, so the next call retries.
  - **Omitting `player` no longer means "the player left".** The check is `player !== undefined &&
!player.Parent`; the overload loads and caches the document without a kick target, which is what its
    signature always promised.
  - **The retry is bounded.** A failed load increments a per-discriminator count and clears its slot;
    after three failures the hook stops touching the store and kicks the player who supplied one, rather
    than polling a DataStore that is not answering — `waitForPlayerLoaded` polls once a second and a
    render loop can poll every frame, so an unbounded reset is a load storm.
  - **A late close cannot evict a live session.** `on_closed` only deletes the slot when it still holds
    the profile that closed, so a rejoining player's profile is not removed by the previous one's
    callback.

  The two specs that pinned the sentinel as a defect now assert the fix, and a third drives the bound
  through a closed Dataforge store (whose `load` answers `store_closed` without yielding) and checks
  that the player is kicked exactly once.

- Updated dependencies [[`b7a86b2`](https://github.com/lisachandra/rbxts/commit/b7a86b26522c7dc1715403a9c20ce80251532865)]:
  - @lisachandra/core@1.0.2

## 1.0.1

### Patch Changes

- [`94effd9`](https://github.com/lisachandra/rbxts/commit/94effd98e6dad8dd7c24db1d8cbad28b9afa9d92) Thanks [@lisachandra](https://github.com/lisachandra)! - Migrated all `print`/`warn`/`error` callsites to structured logging via `@rbxts/log` (`Log.Info`/`Log.Warn`). Corrected non-halting `Log.Error` usages that were expected to terminate control flow to `Log.Fatal` (the throwing level), and removed unnecessary `pcall` wrapping in the logger sink now that `LogService.Log` with `MessageError` no longer needs defensive error handling.

- Updated dependencies [[`a4e8bd7`](https://github.com/lisachandra/rbxts/commit/a4e8bd7ef903286ccff155d8481a15f1c84ab087), [`94effd9`](https://github.com/lisachandra/rbxts/commit/94effd98e6dad8dd7c24db1d8cbad28b9afa9d92)]:
  - @lisachandra/core@1.0.1

## 1.0.0

### Major Changes

- [#22](https://github.com/lisachandra/rbxts/pull/22) [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492) Thanks [@lisachandra](https://github.com/lisachandra)! - Replace `@rbxts/lapis` persistence with the `@rbxts/dataforge` store.

  - `@lisachandra/core` now types server documents as `dataforge.Profile<CollectionData>`. The crate
    `documents` middleware performs immutable updates via `profile.update()` instead of `document.write()`.
    `waitForDocument`/`configureDocumentAccessor` return `Profile<CollectionData>`.
  - `@lisachandra/matter` `DocumentConfig.collection` is replaced by `store: dataforge.Store<CollectionData>`
    (the old `collection` key is deprecated but still accepted). `useDocument` loads via
    `store.load(\`Player_${userId}\`, [userId])`, caches profiles in `store.documents`, binds
`profile.on_closed`cleanup, and unloads via`profile.unload()`.
  - `@lisachandra/platform` drops the `@rbxts/lapis-mockdatastore` test config in favor of a
    `createTestStore()` helper backed by the dataforge memory hook and virtual scheduler. The centurion
    `document` command now reads via `document.get_data()` and unloads via `document.unload()`.

  Consumers must install `@rbxts/dataforge` (^0.1.0) and replace any `@rbxts/lapis` collections with a
  dataforge store created via `dataforge.create_store()`. Live-game data migrations are handled by the
  game repo, not this package.

### Minor Changes

- [#22](https://github.com/lisachandra/rbxts/pull/22) [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492) Thanks [@lisachandra](https://github.com/lisachandra)! - Deepen the audio-node lifecycle behind a single emitter module: `@lisachandra/matter/utils/audioEmitter`.

  - New `emitAudioNode(options)` owns cache-part acquisition (or reuse of a provided node), positioning on a `Model` pivot or `Vector3`, and the two-layer playback transport (authored `Sound` profile + `AudioPlayback` overrides).
  - New `recycleAudioNode(node)` re-parents the node to `Workspace.Caches.Sound`, returns it to `soundEmitterCache`, and records diagnostics via `recordNodeReturned()`.
  - New `getNodeFromEmitter(emitter)` resolves the containing node `Part` via an ancestor walk and validates its audio attachment, replacing fragile `emitter.Parent!.Parent!` guessing in the client sound manager.
  - New `assembleSoundComponent(node, soundId)` is the single authoritative construction of the `Sound` component payload (`effects`, `emitter`, `id`, `players`), eliminating the previously duplicated creation logic across spawn sites and systems.
  - `utils/sound` public APIs (`spawnAudioNode`, `placeModelAudioInWorld`, `placeAudioToModelWithPlayback`, `placeAudioAtPosition`, `connectAudio`, `rearrangeAudio`) remain backward-compatible thin wrappers delegating to the emitter module.
  - The `Sound`/`Node` ECS component shapes and network wire format are unchanged.

- [#22](https://github.com/lisachandra/rbxts/pull/22) [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492) Thanks [@lisachandra](https://github.com/lisachandra)! - Introduce `@lisachandra/matter/utils/itemPointer` to centralize item pointer encoding (`encodeItemPointer`), parsing (`parseItemPointer`), and field accessors (`itemLocation`, `itemEntityId`). Migrate all raw `split("_")` parsing in `utils/item.ts`, server `itemManager`, and client `itemManager` to the new module.

- [#22](https://github.com/lisachandra/rbxts/pull/22) [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492) Thanks [@lisachandra](https://github.com/lisachandra)! - Narrow item utilities behind lookup and state seams:

  - Add `@lisachandra/matter/utils/item/lookup` with 17 pure lookup helpers
  - Add `@lisachandra/matter/utils/item/state` with 9 world-dependent helpers taking `world: World` as first parameter
  - Deprecate barrel exports in `@lisachandra/matter/utils/item` while keeping full backward compatibility

- [`7602c35`](https://github.com/lisachandra/rbxts/commit/7602c35979ac1d4d78391f49053bc48365119edb) Thanks [@lisachandra](https://github.com/lisachandra)! - Refactor the `utils/sound` playback interface to accept a whole authored `Sound` profile **or** per-key overrides — `AudioPlayback` is now `Sound | PlaybackOverrides` instead of a fixed three-field struct.

  - `PlaybackOverrides` is a partial over the `AudioPlayer`'s writable properties (minus identity/lifecycle keys), so a caller passes only what actually varies per spawn — and gets `LoopRegion`/`PlaybackRegion`/`TimePosition`/etc. for free instead of `{ looping, playbackSpeed, volume }`.
  - Passing a `Sound` as playback is **wholesale replacement** — `applyPlayback` copies the whole authored profile (`SoundId → Asset`, `Looped → Looping`, `LoopRegion`, `PlaybackRegion`, `PlaybackSpeed`, `Volume`) onto the player, ignoring `Pitch` (the player has no separate pitch surface).
  - `applySoundProfile` (the `SOUND_PROFILE_MAP` adapter) is now internal to the module, not exported.
  - `applyPlayback` iterates the writable surface instead of assigning per-field, so future `AudioPlayer` properties need a type-level change only.
  - `placeAudioToModelWithPlayback` and `placeAudioAtPosition` apply the authored profile (both regions included) and then the optional playback config, instead of copying only `LoopRegion` by hand.

  **Breaking:** callers of `applyPlayback`/`placeAudioToModelWithPlayback`/`placeAudioAtPosition`/`spawnAudioNode` that pass an override must switch from `{ looping, playbackSpeed, volume }` to the `AudioPlayer`-surface shape (`{ Looping, PlaybackSpeed, Volume }`), or pass a whole `Sound` instance.

### Patch Changes

- [#22](https://github.com/lisachandra/rbxts/pull/22) [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492) Thanks [@lisachandra](https://github.com/lisachandra)! - Consolidate Inventory, Hotbar, and Items replication codecs behind one `network/builtins/itemList` factory (`createItemListSerializer`, `createItemListDeserializer`, `createItemListCodecRegistration`).

  - Fixes Hotbar cross-entity delta pollution by tracking `lastReplicatedItems` per entity ID.
  - Wire format (`ItemData`, `InventoryPayload`, `HotbarPayload`, `ItemsPayload`) and replication modes (`owner`/`owner`/`all`) are unchanged.

- [#22](https://github.com/lisachandra/rbxts/pull/22) [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492) Thanks [@lisachandra](https://github.com/lisachandra)! - Give replication codecs a state seam for testability: a `CodecStateReader` interface with a production store-backed adapter (`defaultStateReader`) and an `InMemoryCodecStateReader` for unit tests.

  - `network/builtins/item.ts` (`itemsSerializer`, `itemsDeserializer`), `network/builtins/itemList.ts` (`createItemListSerializer`, `createItemListDeserializer`, `createItemListCodecRegistration`), and `network/builtins/stream.ts` (`createStreamDeserializer`) accept an optional reader and default to the production adapter.
  - `inventory.ts`, `hotbar.ts`, `items.ts`, `item.ts`, `itemList.ts`, and `stream.ts` no longer import `@lisachandra/core/store` directly.
  - Wire format (`ItemData`, payload schemas) and replication modes (`owner`/`all`) are unchanged.

- Updated dependencies [[`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492), [`199d306`](https://github.com/lisachandra/rbxts/commit/199d30653dab520eff1968ec7f54994c95233492)]:
  - @lisachandra/core@1.0.0

## 0.1.2

### Patch Changes

- [`e5aeaa7`](https://github.com/lisachandra/rbxts/commit/e5aeaa7c9ffb211a09cf09ef87b9bf30b7c409c1) Thanks [@lisachandra](https://github.com/lisachandra)! - Fix client crash when a component removal packet arrives for an entity the client has never spawned.

  The client replication manager no longer deserializes nil payloads (which crashed
  `component.patch(nil)` inside `immutable.merge`), and the server skips sending component
  removals for entities that were never replicated to the target client.

- Updated dependencies [[`d3bc2dd`](https://github.com/lisachandra/rbxts/commit/d3bc2dd5258c3f7ff2781d305e34e951d9c91fe2)]:
  - @lisachandra/types@0.1.2
  - @lisachandra/core@0.1.1
