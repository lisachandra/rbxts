import { store } from "@lisachandra/core/store";
import { Message, registry } from "@lisachandra/matter";
import { Components } from "@lisachandra/matter/components";
import { defineItems, type ValidItemPath } from "@lisachandra/matter/items";
import type { Janitor } from "@rbxts/janitor";
import { describe, expect, it } from "@rbxts/jest-globals";
import type { AnyEntity } from "@rbxts/matter";
import { Workspace } from "@rbxts/services";

import { createFakeRig } from "./systemFixtures";
import {
	createCrate,
	createSystemHarness,
	createUi,
	type MessagingHarness,
	type SystemHarness,
} from "./systemHarness";

const replicationProbePath = ["ReplicationProbe", "Object"] as unknown as ValidItemPath;

defineItems({
	ReplicationProbe: {
		children: {
			Object: { defaultData: {} },
		},
	},
});

function probeItem(guid = "probe-guid") {
	return {
		amount: 1,
		data: {},
		guid,
		id: replicationProbePath,
	};
}

async function seedProbeItemMap(): Promise<() => Promise<void>> {
	const previous = store.shared.getState("itemGUIDMap");
	store.shared.update({ itemGUIDMap: () => ({ "probe-guid": 1 }) });
	await Promise.delay(0.02);

	return async () => {
		store.shared.update({ itemGUIDMap: () => previous });
		await Promise.delay(0.02);
	};
}

function itemListSnapshotCleared(
	harness: SystemHarness,
	viewerEntityId: AnyEntity,
	targetEntityId: AnyEntity,
	model: Model,
): boolean {
	const codec = registry.get("Items")!;
	const record = {
		new: Components.Items({ items: [probeItem()], model }),
		old: Components.Items({ items: [probeItem()], model }),
	};
	const payload = codec.serializer(record, viewerEntityId, targetEntityId, false, true) as {
		items: Array<unknown>;
	};

	return payload.items.size() === 1;
}

interface FakeJanitor {
	callbacks: Array<() => void>;
	janitor: Janitor;
}

function createFakeJanitor(): FakeJanitor {
	const callbacks = new Array<() => void>();
	const janitor = {
		Add: (_self: unknown, callback: () => void) => {
			callbacks.push(callback);
		},
		Destroy: (_self: unknown) => {
			for (const callback of callbacks) {
				callback();
			}

			callbacks.clear();
		},
	} as unknown as Janitor;

	return { callbacks, janitor };
}

function namedRig(name: string) {
	const rig = createFakeRig();
	(rig.player as unknown as { Name: string }).Name = name;
	return rig;
}

function messagesFor(
	messaging: MessagingHarness,
	player: Player,
	message: Message,
): Array<defined> {
	const payloads = new Array<defined>();
	for (const entry of messaging.emitted) {
		if (
			entry.side === "client" &&
			entry.args[0] === player &&
			entry.args[1] === (message as unknown)
		) {
			payloads.push(entry.args[2] as defined);
		}
	}

	return payloads;
}

function despawnedEntities(messaging: MessagingHarness, player: Player): Array<defined> {
	return messagesFor(messaging, player, Message.DespawnEntity);
}

function spawnedEntities(messaging: MessagingHarness, player: Player): Array<defined> {
	return messagesFor(messaging, player, Message.SpawnEntity);
}

interface ComponentPacket {
	componentId: number;
	payload: unknown;
	serverEntityId: number;
}

function componentPackets(messaging: MessagingHarness, player: Player): Array<ComponentPacket> {
	const packets = new Array<ComponentPacket>();
	for (const payload of messagesFor(messaging, player, Message.Component)) {
		packets.push(payload as never);
	}

	return packets;
}

function codecId(name: string): number {
	const codec = registry.get(name);
	assert(codec !== undefined, `Missing codec ${name}`);
	return codec.id;
}

describe("server replication manager", () => {
	it("should replicate initial component state according to ownership and scope", () => {
		expect.assertions(19);

		const rigA = namedRig("Alice");
		const rigB = namedRig("Bob");
		const janitorA = createFakeJanitor();
		const janitorB = createFakeJanitor();
		const ui = createUi();
		ui.set(true, false);
		const crate = createCrate({ itemGUIDMap: { potion: 77 } });
		const harness = createSystemHarness({
			crate,
			systemKey: "serverReplicationManager",
			ui,
		});
		const previousWorld = store.world;

		const partT = new Instance("Part");
		const partU = new Instance("Part");
		const entityA = harness.world.spawn(
			Components.Profile({ janitor: janitorA.janitor, player: rigA.player }),
			Components.Inventory({ items: [] }),
			Components.Sound({ id: 1 }),
		) as AnyEntity;
		const entityB = harness.world.spawn(
			Components.Profile({ janitor: janitorB.janitor, player: rigB.player }),
			Components.Inventory({ items: [] }),
		) as AnyEntity;
		const entityT = harness.world.spawn(
			Components.Sound({ id: 7 }),
			Components.Node({ type: 2, model: partT }),
			Components.Stream({ container: Workspace, value: "out" }),
			Components.ReplicationScope([
				{ components: ["Node"], ids: [entityA], mode: "include" },
				{ components: ["Stream"], ids: [entityB], mode: "exclude" },
			]),
		) as AnyEntity;
		const entityU = harness.world.spawn(
			Components.Node({ type: 5, model: partU }),
			Components.ReplicationScope([
				{ components: ["Node"], ids: [entityA, entityB], mode: "exclude" },
			]),
		) as AnyEntity;
		harness.world.commitCommands();
		harness.fire();

		const initialMapsA = messagesFor(harness.messaging, rigA.player, Message.ItemGUIDMap);
		const initialMapsB = messagesFor(harness.messaging, rigB.player, Message.ItemGUIDMap);

		expect(initialMapsA.size()).toBe(1);
		expect(initialMapsA[0]).toEqual({ potion: 77 });
		expect(initialMapsB.size()).toBe(1);
		expect(janitorA.callbacks.size()).toBe(1);
		expect(janitorB.callbacks.size()).toBe(1);

		const packetsA = componentPackets(harness.messaging, rigA.player);
		const packetsB = componentPackets(harness.messaging, rigB.player);
		const packetFor = (
			packets: Array<ComponentPacket>,
			entityId: AnyEntity,
			componentId: number,
		) => {
			for (const packet of packets) {
				if (packet.componentId === componentId && packet.serverEntityId === entityId) {
					return packet;
				}
			}

			return undefined;
		};

		const nodeId = codecId("Node");
		const streamId = codecId("Stream");
		const inventoryId = codecId("Inventory");
		const soundId = codecId("Sound");
		const profileId = codecId("Profile");

		expect(packetFor(packetsA, entityT, nodeId)).toBeDefined();
		expect(packetFor(packetsA, entityT, streamId)).toBeDefined();
		expect(packetFor(packetsB, entityT, nodeId)).toBeUndefined();
		expect(packetFor(packetsB, entityT, streamId)).toBeUndefined();
		expect(packetFor(packetsA, entityA, soundId)).toBeDefined();
		expect(packetFor(packetsA, entityB, inventoryId)).toBeUndefined();
		expect(packetFor(packetsB, entityA, inventoryId)).toBeUndefined();
		expect(packetFor(packetsB, entityA, soundId)).toBeUndefined();
		expect(packetFor(packetsA, entityT, soundId)).toBeUndefined();
		expect(packetFor(packetsA, entityU, nodeId)).toBeUndefined();
		expect(packetFor(packetsB, entityU, nodeId)).toBeUndefined();
		expect(packetFor(packetsA, entityB, profileId)).toBeDefined();
		expect(spawnedEntities(harness.messaging, rigA.player).size()).toBe(3);
		expect(spawnedEntities(harness.messaging, rigB.player).size()).toBe(2);

		harness.world.despawn(entityA);
		harness.world.despawn(entityB);
		harness.world.despawn(entityT);
		harness.world.despawn(entityU);
		harness.close();
		store.world = previousWorld;
		partT.Destroy();
		partU.Destroy();
	});

	it("should reconcile known entities and replicate scoped component changes", () => {
		expect.assertions(13);

		const rigC = namedRig("Carol");
		const rigD = namedRig("Dave");
		const janitorC = createFakeJanitor();
		const janitorD = createFakeJanitor();
		const harness = createSystemHarness({
			systemKey: "serverReplicationManager",
		});
		const previousWorld = store.world;

		const partT = new Instance("Part");
		const partU = new Instance("Part");
		const entityC = harness.world.spawn(
			Components.Profile({ janitor: janitorC.janitor, player: rigC.player }),
			Components.Inventory({ items: [] }),
		) as AnyEntity;
		const entityD = harness.world.spawn(
			Components.Profile({ janitor: janitorD.janitor, player: rigD.player }),
			Components.Inventory({ items: [] }),
			Components.Sound({ id: 1 }),
		) as AnyEntity;
		const entityT = harness.world.spawn(
			Components.Node({ type: 2, model: partT }),
			Components.Stream({ container: Workspace, value: "out" }),
			Components.ReplicationScope([
				{ components: ["Node", "Stream"], ids: [entityC], mode: "include" },
			]),
		) as AnyEntity;
		const entityU = harness.world.spawn(
			Components.Node({ type: 5, model: partU }),
			Components.ReplicationScope([
				{ components: ["Node"], ids: [entityC, entityD], mode: "exclude" },
			]),
		) as AnyEntity;
		harness.world.commitCommands();
		harness.fire();

		const nodeId = codecId("Node");
		const soundId = codecId("Sound");

		expect(spawnedEntities(harness.messaging, rigC.player)).toContain(entityT as defined);
		expect(spawnedEntities(harness.messaging, rigD.player)).never.toContain(entityT as defined);

		harness.messaging.emitted.clear();

		// Excluding Carol from T's scope makes T ineligible: its known entity is despawned.
		harness.world.insert(
			entityT,
			Components.ReplicationScope([
				{
					components: ["Node", "Stream"],
					ids: [entityC, entityD],
					mode: "exclude",
				},
			]),
		);
		harness.world.commitCommands();
		harness.fire();

		expect(despawnedEntities(harness.messaging, rigC.player)).toEqual([entityT]);
		expect(despawnedEntities(harness.messaging, rigD.player)).toEqual([]);
		expect(messagesFor(harness.messaging, rigC.player, Message.ItemGUIDMap)).toEqual([]);

		harness.messaging.emitted.clear();

		/*
		 * Re-including T for Carol re-tracks it; changing Node sends the update only to her.
		 * Removing U's Node (never tracked) must not emit a removal packet.
		 */
		harness.world.insert(
			entityT,
			Components.ReplicationScope([
				{ components: ["Node", "Stream"], ids: [entityC], mode: "include" },
			]),
		);
		harness.world.insert(entityT, Components.Node({ type: 9, model: partT }));
		harness.world.insert(entityD, Components.Sound({ id: 3 }));
		harness.world.remove(entityU, Components.Node);
		harness.world.commitCommands();
		harness.fire();

		const carolPackets = componentPackets(harness.messaging, rigC.player);
		const davePackets = componentPackets(harness.messaging, rigD.player);

		expect(
			carolPackets.some(
				(packet) =>
					packet.componentId === nodeId &&
					packet.serverEntityId === entityT &&
					packet.payload !== undefined,
			),
		).toBe(true);
		expect(
			davePackets.some(
				(packet) =>
					packet.componentId === soundId &&
					packet.serverEntityId === entityD &&
					packet.payload !== undefined,
			),
		).toBe(true);
		expect(
			carolPackets.some(
				(packet) => packet.componentId === soundId && packet.serverEntityId === entityD,
			),
		).toBe(false);
		expect(despawnedEntities(harness.messaging, rigC.player)).toEqual([]);
		expect(
			carolPackets.some(
				(packet) => packet.componentId === nodeId && packet.serverEntityId === entityU,
			),
		).toBe(false);

		harness.messaging.emitted.clear();

		// Removing a component from a known entity emits a removal packet without a spawn.
		harness.world.remove(entityT, Components.Node);
		harness.world.commitCommands();
		harness.fire();

		const removalPackets = componentPackets(harness.messaging, rigC.player);
		const removal = removalPackets.find(
			(packet) => packet.componentId === nodeId && packet.serverEntityId === entityT,
		);

		expect(removal).toBeDefined();
		expect(removal?.payload).toBeUndefined();
		expect(spawnedEntities(harness.messaging, rigC.player)).toEqual([]);

		harness.world.despawn(entityC);
		harness.world.despawn(entityD);
		harness.world.despawn(entityT);
		harness.world.despawn(entityU);
		harness.close();
		store.world = previousWorld;
		partT.Destroy();
		partU.Destroy();
	});

	it("should skip empty replication frames and redeliver after tracker disposal", () => {
		expect.assertions(6);

		const empty = createSystemHarness({ systemKey: "serverReplicationManager" });
		empty.fire();

		expect(empty.errors.size()).toBe(0);
		expect(empty.messaging.emitted.size()).toBe(0);

		empty.close();

		const rig = namedRig("Eve");
		const janitor = createFakeJanitor();
		const harness = createSystemHarness({ systemKey: "serverReplicationManager" });
		const previousWorld = store.world;
		const entity = harness.world.spawn(
			Components.Profile({ janitor: janitor.janitor, player: rig.player }),
		) as AnyEntity;
		harness.world.commitCommands();
		harness.fire();

		expect(messagesFor(harness.messaging, rig.player, Message.ItemGUIDMap).size()).toBe(1);
		expect(janitor.callbacks.size()).toBe(1);

		janitor.janitor.Destroy();
		harness.fire();

		expect(messagesFor(harness.messaging, rig.player, Message.ItemGUIDMap).size()).toBe(2);
		expect(janitor.callbacks.size()).toBe(1);

		harness.world.despawn(entity);
		harness.close();
		store.world = previousWorld;
	});

	it("should clear an item-list snapshot when initial replication forgets a despawned entity", async () => {
		expect.assertions(4);

		const restoreGuidMap = await seedProbeItemMap();
		const rig = namedRig("ProbeDespawn");
		const janitor = createFakeJanitor();
		const harness = createSystemHarness({ systemKey: "serverReplicationManager" });
		const previousWorld = store.world;
		const model = new Instance("Model");

		try {
			const viewer = harness.world.spawn(
				Components.Profile({ janitor: janitor.janitor, player: rig.player }),
			) as AnyEntity;
			const target = harness.world.spawn(
				Components.Items({ items: [probeItem()], model }),
			) as AnyEntity;
			harness.world.commitCommands();
			harness.fire();

			expect(
				componentPackets(harness.messaging, rig.player).some(
					(packet) =>
						packet.componentId === codecId("Items") &&
						packet.serverEntityId === target,
				),
			).toBe(true);

			harness.messaging.emitted.clear();
			harness.world.despawn(target);
			harness.world.commitCommands();
			harness.fire();

			expect(harness.errors.size()).toBe(0);
			expect(despawnedEntities(harness.messaging, rig.player)).toContain(target as defined);
			expect(itemListSnapshotCleared(harness, viewer, target, model)).toBe(true);

			harness.world.despawn(viewer);
			janitor.janitor.Destroy();
			harness.close();
			model.Destroy();
		} finally {
			store.world = previousWorld;
			await restoreGuidMap();
		}
	});

	it("should clear an item-list snapshot when initial replication forgets a scope-excluded entity", async () => {
		expect.assertions(3);

		const restoreGuidMap = await seedProbeItemMap();
		const rig = namedRig("ProbeScope");
		const janitor = createFakeJanitor();
		const harness = createSystemHarness({ systemKey: "serverReplicationManager" });
		const previousWorld = store.world;
		const model = new Instance("Model");

		try {
			const viewer = harness.world.spawn(
				Components.Profile({ janitor: janitor.janitor, player: rig.player }),
			) as AnyEntity;
			const target = harness.world.spawn(
				Components.Items({ items: [probeItem()], model }),
			) as AnyEntity;
			harness.world.commitCommands();
			harness.fire();

			harness.messaging.emitted.clear();
			harness.world.insert(
				target,
				Components.ReplicationScope([
					{ components: ["Items"], ids: [viewer], mode: "exclude" },
				]),
			);
			harness.world.commitCommands();
			harness.fire();

			expect(harness.world.contains(target)).toBe(true);
			expect(despawnedEntities(harness.messaging, rig.player)).toContain(target as defined);
			expect(itemListSnapshotCleared(harness, viewer, target, model)).toBe(true);

			harness.world.despawn(viewer);
			harness.world.despawn(target);
			janitor.janitor.Destroy();
			harness.close();
			model.Destroy();
		} finally {
			store.world = previousWorld;
			await restoreGuidMap();
		}
	});

	it("should clear all item-list snapshots when the player janitor disposes the viewer", async () => {
		expect.assertions(3);

		const restoreGuidMap = await seedProbeItemMap();
		const rig = namedRig("ProbeViewerDispose");
		const janitor = createFakeJanitor();
		const harness = createSystemHarness({ systemKey: "serverReplicationManager" });
		const previousWorld = store.world;
		const modelA = new Instance("Model");
		const modelB = new Instance("Model");

		try {
			const viewer = harness.world.spawn(
				Components.Profile({ janitor: janitor.janitor, player: rig.player }),
			) as AnyEntity;
			const targetA = harness.world.spawn(
				Components.Items({ items: [probeItem()], model: modelA }),
			) as AnyEntity;
			const targetB = harness.world.spawn(
				Components.Items({ items: [probeItem()], model: modelB }),
			) as AnyEntity;
			harness.world.commitCommands();
			harness.fire();

			expect(janitor.callbacks.size()).toBe(1);

			janitor.janitor.Destroy();

			expect(itemListSnapshotCleared(harness, viewer, targetA, modelA)).toBe(true);
			expect(itemListSnapshotCleared(harness, viewer, targetB, modelB)).toBe(true);

			harness.world.despawn(viewer);
			harness.world.despawn(targetA);
			harness.world.despawn(targetB);
			harness.close();
			modelA.Destroy();
			modelB.Destroy();
		} finally {
			store.world = previousWorld;
			await restoreGuidMap();
		}
	});
});
