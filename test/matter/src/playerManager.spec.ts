import { store } from "@lisachandra/core/store";
import {
	Components,
	configureRuntimeAdapters,
	Message,
	type PlayerLifecycleHooks,
} from "@lisachandra/matter";
import type { Janitor } from "@rbxts/janitor";
import { describe, expect, it } from "@rbxts/jest-globals";
import type { AnyEntity } from "@rbxts/matter";
import { Players } from "@rbxts/services";

import { createSystemHarness, type SystemHarness } from "./systemHarness";

async function settle(harness: SystemHarness): Promise<void> {
	// First tick queues the player bootstrap sync; the second flushes the event queue.
	harness.fire();
	harness.fire();
	for (const _ of $range(0, 5)) {
		await Promise.delay(0.02);
	}
}

function clearPlayerAttribute(): void {
	Players.LocalPlayer.SetAttribute("serverEntityId", undefined as never);
}

function timeMessagesFor(player: Player, harness: SystemHarness): Array<defined> {
	const payloads = new Array<defined>();
	for (const entry of harness.messaging.emitted) {
		if (
			entry.side === "client" &&
			entry.args[0] === player &&
			entry.args[1] === (Message.Time as unknown)
		) {
			payloads.push(entry.args[2] as defined);
		}
	}

	return payloads;
}

describe("player lifecycle manager", () => {
	it("should bootstrap early players with the default components and no document", async () => {
		expect.assertions(9);

		const emptyLifecycle: PlayerLifecycleHooks = {};
		configureRuntimeAdapters({ playerLifecycle: emptyLifecycle });
		const harness = createSystemHarness({
			systemKey: "serverPlayerManager",
		});
		const previousWorld = store.world;
		const localPlayer = Players.LocalPlayer;
		harness.ui.set(true, false);

		await settle(harness);

		const entityId = localPlayer.GetAttribute<AnyEntity>("serverEntityId");

		expect(entityId).toBeDefined();
		expect(harness.world.contains(entityId!)).toBe(true);
		expect(harness.world.get(entityId!, Components.Profile)?.player).toBe(localPlayer);
		expect(harness.world.get(entityId!, Components.Inventory)).toBeDefined();
		expect(harness.world.get(entityId!, Components.Hotbar)).toBeDefined();
		expect(harness.world.get(entityId!, Components.Forces)).toBeDefined();
		expect(timeMessagesFor(localPlayer, harness).size()).toBe(1);
		expect(harness.errors.size()).toBe(0);

		const profile = harness.world.get(entityId!, Components.Profile);
		profile?.janitor.Destroy();
		harness.world.despawn(entityId!);
		harness.world.commitCommands();

		expect(harness.world.contains(entityId!)).toBe(false);

		harness.close();
		store.world = previousWorld;
		clearPlayerAttribute();
	});

	it("should invoke lifecycle hooks and use a custom component factory", async () => {
		expect.assertions(9);

		let preSpawnCalled = false;
		let factoryCalled = false;
		let postSpawnCalled = false;
		let factoryJanitor: Janitor | undefined;
		let postEntity: AnyEntity | undefined;

		configureRuntimeAdapters({
			playerLifecycle: {
				componentFactory: (_player, janitor) => {
					factoryCalled = true;
					factoryJanitor = janitor;
					return [
						Components.Profile({ janitor, player: Players.LocalPlayer }),
						Components.Inventory({ items: [] }),
					];
				},
				postSpawn: (_world, _player, entityId) => {
					postSpawnCalled = true;
					postEntity = entityId;
				},
				preSpawn: async (player) => {
					preSpawnCalled = player === Players.LocalPlayer;
					return [true] as const;
				},
			},
		});

		const harness = createSystemHarness({
			systemKey: "serverPlayerManager",
		});
		const previousWorld = store.world;
		const localPlayer = Players.LocalPlayer;

		await settle(harness);

		const entityId = localPlayer.GetAttribute<AnyEntity>("serverEntityId");

		expect(preSpawnCalled).toBe(true);
		expect(factoryCalled).toBe(true);
		expect(factoryJanitor).toBeDefined();
		expect(postSpawnCalled).toBe(true);
		expect(postEntity).toBe(entityId);
		expect(harness.world.get(entityId!, Components.Profile)).toBeDefined();
		expect(harness.world.get(entityId!, Components.Hotbar)).toBeUndefined();
		expect(harness.errors.size()).toBe(0);
		expect(timeMessagesFor(localPlayer, harness).size()).toBe(1);

		harness.world.despawn(entityId!);
		harness.close();
		store.world = previousWorld;
		clearPlayerAttribute();
	});

	it("should call a configured onPlayerAdded hook instead of the default flow", () => {
		expect.assertions(6);

		const calls = new Array<Player>();
		let seenWorld: unknown;
		configureRuntimeAdapters({
			playerLifecycle: {
				onPlayerAdded: (world, player) => {
					seenWorld = world;
					calls.push(player);
				},
			},
		});

		const harness = createSystemHarness({
			systemKey: "serverPlayerManager",
		});
		const previousWorld = store.world;

		harness.fire();

		expect(calls.size()).toBe(1);
		expect(calls[0]).toBe(Players.LocalPlayer);
		expect(seenWorld).toBe(harness.world);
		expect(harness.errors.size()).toBe(0);
		expect(harness.messaging.emitted.size()).toBe(0);
		expect(Players.LocalPlayer.GetAttribute("serverEntityId")).toBeUndefined();

		harness.close();
		store.world = previousWorld;
	});

	it("should bootstrap players with a cached document and unload it on cleanup", async () => {
		expect.assertions(8);

		let unloaded = 0;
		const fakeDocument = {
			get_data: () => ({}),
			on_closed: () => {},
			unload: () => {
				unloaded += 1;
			},
		};
		const fakeStore = {
			load: () => ({ error: "unused", success: false }),
		};
		configureRuntimeAdapters({
			document: { store: fakeStore as never },
			playerLifecycle: {},
		});

		const localPlayer = Players.LocalPlayer;
		const discriminant = `Player_${localPlayer.UserId}`;
		const previousDocument = store.documents[discriminant];
		store.documents[discriminant] = fakeDocument as never;

		const harness = createSystemHarness({
			systemKey: "serverPlayerManager",
		});
		const previousWorld = store.world;

		harness.fire();
		harness.fire();
		for (const _ of $range(0, 5)) {
			await Promise.delay(0.02);
		}

		// Other players and duplicate Loaded packets are ignored by the pending loader.
		harness.messaging.dispatch("server", Message.Loaded, {} as Player);
		harness.messaging.dispatch("server", Message.Loaded, localPlayer);
		harness.messaging.dispatch("server", Message.Loaded, localPlayer);
		for (const _ of $range(0, 5)) {
			await Promise.delay(0.02);
		}

		const entityId = localPlayer.GetAttribute<AnyEntity>("serverEntityId");
		const profile =
			entityId !== undefined ? harness.world.get(entityId, Components.Profile) : undefined;

		expect(entityId).toBeDefined();
		expect(harness.world.contains(entityId!)).toBe(true);
		expect(profile?.player).toBe(localPlayer);
		expect(harness.world.get(entityId!, Components.Inventory)).toBeDefined();
		expect(harness.errors.size()).toBe(0);
		expect(timeMessagesFor(localPlayer, harness).size()).toBe(1);

		profile?.janitor.Destroy();
		for (const _ of $range(0, 5)) {
			await Promise.delay(0.02);
		}

		expect(unloaded).toBe(1);
		expect(harness.world.contains(entityId!)).toBe(true);

		harness.world.despawn(entityId!);
		harness.close();
		store.world = previousWorld;
		if (previousDocument !== undefined) {
			store.documents[discriminant] = previousDocument;
		} else {
			delete store.documents[discriminant];
		}

		clearPlayerAttribute();
	});
});
