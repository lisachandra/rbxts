import { Components, HookConnector, Message, registry } from "@lisachandra/matter";
import { describe, expect, it } from "@rbxts/jest-globals";
import { type AnyEntity, None } from "@rbxts/matter";
import { Workspace } from "@rbxts/services";

import { createFakeRig } from "./systemFixtures";
import { createCrate, createSystemHarness, createUi } from "./systemHarness";

function soundPayload(id: number): unknown {
	const codec = registry.get("Sound")!;
	return codec.payloadSerializer.serialize({ id } as never);
}

function itemOf(guid: string, amount = 1) {
	return {
		amount,
		data: {},
		guid,
		id: ["Consumable", "Potion"] as unknown as Array<string>,
	};
}

describe("client systems", () => {
	it("should synchronize hotbar order with its items", () => {
		expect.assertions(4);

		const crate = createCrate({ playerEntityId: 1 });
		const harness = createSystemHarness({
			crate,
			systemKey: "clientHotbarSynchronizer",
		});

		const entity = harness.world.spawn(
			Components.Hotbar({
				equipped: "",
				items: [itemOf("a") as never, itemOf("b") as never],
				order: ["stale", "a"],
			}),
		) as AnyEntity;
		crate.state.playerEntityId = entity;
		harness.world.commitCommands();
		harness.fire();

		expect(harness.world.get(entity, Components.Hotbar)!.order).toEqual(["a", "b"]);

		harness.fire();

		expect(harness.world.get(entity, Components.Hotbar)!.order).toEqual(["a", "b"]);

		const missingOrderEntity = harness.world.spawn(
			Components.Hotbar({
				equipped: "",
				items: [itemOf("c") as never],
				order: None as never,
			}),
		) as AnyEntity;
		crate.state.playerEntityId = missingOrderEntity;
		harness.world.commitCommands();
		harness.fire();

		expect(harness.world.get(missingOrderEntity, Components.Hotbar)!.order).toEqual(["c"]);

		crate.state.playerEntityId = undefined;
		harness.fire();

		expect(crate.state.playerEntityId).toBeUndefined();

		harness.world.despawn(entity);
		harness.world.despawn(missingOrderEntity);
		harness.close();
	});

	it("should dispatch component record hook callbacks", () => {
		expect.assertions(5);

		const crate = createCrate({ playerEntityId: 0 });
		const harness = createSystemHarness({
			crate,
			systemKey: "clientHookConnectorManager",
		});

		const entity = harness.world.spawn(Components.Inventory({ items: [] })) as AnyEntity;
		const other = harness.world.spawn(Components.Inventory({ items: [] })) as AnyEntity;
		crate.state.playerEntityId = entity;
		harness.world.commitCommands();

		let received = 0;
		let otherReceived = 0;
		HookConnector.addComponentRecordRequest(
			entity,
			Components.Inventory,
			(record) => {
				if (record.new !== undefined) {
					received += 1;
				}
			},
			"request-match",
		);
		HookConnector.addComponentRecordRequest(
			other,
			Components.Inventory,
			() => {
				otherReceived += 1;
			},
			"request-other",
		);

		harness.fire();

		expect(received).toBeGreaterThan(0);
		expect(otherReceived).toBeGreaterThan(0);

		delete HookConnector.componentRecordRequests["request-match"];
		delete HookConnector.componentRecordRequests["request-other"];

		crate.state.playerEntityId = undefined;
		harness.fire();

		expect(received).toBeGreaterThan(0);

		harness.world.despawn(entity);
		harness.world.despawn(other);
		harness.close();

		expect(harness.errors.size()).toBe(0);
		expect(harness.messaging.emitted.size()).toBe(0);
	});

	it("should tag inserted client components and clean deleted ones", () => {
		expect.assertions(6);

		const rig = createFakeRig();
		const partition = new Instance("Folder");
		partition.Name = "Partition";
		partition.SetAttribute("serverEntityId", 42);
		partition.SetAttribute("clientEntityId", 43);
		partition.Parent = Workspace.Characters;
		const character = new Instance("Model");
		character.SetAttribute("serverEntityId", 44);
		character.Parent = Workspace.Characters;

		const harness = createSystemHarness({ systemKey: "clientEntityManager" });

		const profileEntity = harness.world.spawn(
			Components.Profile({
				janitor: { Destroy: () => {} } as never,
				player: rig.player,
			}),
		) as AnyEntity;
		const itemModel = new Instance("Model");
		const nodePart = new Instance("Part");
		const itemsEntity = harness.world.spawn(
			Components.Items({ items: [], model: itemModel }),
		) as AnyEntity;
		const nodeEntity = harness.world.spawn(
			Components.Node({ type: 1, model: nodePart }),
		) as AnyEntity;
		harness.world.commitCommands();
		harness.fire();

		expect(rig.attributes.get("clientEntityId")).toBe(profileEntity);
		expect(itemModel.GetAttribute("clientEntityId")).toBe(itemsEntity);
		expect(nodePart.GetAttribute("clientEntityId")).toBe(nodeEntity);

		harness.world.remove(profileEntity, Components.Profile);
		harness.world.remove(itemsEntity, Components.Items);
		harness.world.remove(nodeEntity, Components.Node);
		harness.world.commitCommands();
		harness.fire();

		expect(harness.world.get(profileEntity, Components.Profile)).toBeUndefined();
		expect(harness.errors.size()).toBe(0);

		expect(partition.GetAttribute("clientEntityId")).toBe(43);

		harness.world.despawn(profileEntity);
		harness.world.despawn(itemsEntity);
		harness.world.despawn(nodeEntity);
		harness.close();
		partition.Destroy();
		character.Destroy();
		itemModel.Destroy();
		nodePart.Destroy();
	});

	it("should inspect streamable entities on the client", () => {
		expect.assertions(2);

		const clientCrate = createCrate({ entityIdMap: {} });
		const harness = createSystemHarness({
			clientCrate,
			systemKey: "clientStreamer",
		});

		const entity = harness.world.spawn(
			Components.Stream({ container: Workspace, value: "out" }),
		) as AnyEntity;
		const model = new Instance("Model");
		const streamable = harness.world.spawn(
			Components.Stream({ container: Workspace, value: "out" }),
			Components.Items({ items: [], model }),
		) as AnyEntity;
		clientCrate.state.entityIdMap = { "7": streamable };
		harness.world.commitCommands();
		harness.fire();

		expect(harness.world.contains(entity)).toBe(true);
		expect(harness.errors.size()).toBe(0);

		harness.world.despawn(entity);
		harness.world.despawn(streamable);
		harness.close();
		model.Destroy();
	});

	it("should apply incoming replication packets and despawns", () => {
		expect.assertions(17);

		const ui = createUi();
		ui.set(true, false);
		const clientCrate = createCrate({
			entityIdMap: {},
			itemGUIDMap: { existing: 1 },
		});
		const harness = createSystemHarness({
			clientCrate,
			crate: clientCrate,
			systemKey: "clientReplicationManager",
			ui,
		});

		harness.fire();

		harness.messaging.dispatch("client", Message.Time, {
			startClock: 12,
			startEpoch: 34,
		});
		harness.messaging.dispatch("client", Message.ItemGUIDMap, {
			added: 6,
			existing: 5,
		});
		harness.fire();

		expect(clientCrate.state.serverStartClock).toBe(12);
		expect(clientCrate.state.serverStartEpoch).toBe(34);
		expect((clientCrate.state.itemGUIDMap as Record<string, number>).added).toBe(6);

		const soundCodec = registry.get("Sound")!;

		// Unknown codec ids are ignored.
		harness.messaging.dispatch("client", Message.Component, {
			componentId: 65535,
			payload: undefined,
			serverEntityId: 10,
		});
		// Spawn path: batch two Sound updates for one server entity before spawning.
		harness.messaging.dispatch("client", Message.Component, {
			componentId: soundCodec.id,
			payload: soundPayload(7),
			serverEntityId: 10,
		});
		harness.messaging.dispatch("client", Message.Component, {
			componentId: soundCodec.id,
			payload: soundPayload(8),
			serverEntityId: 10,
		});
		// Empty spawn is ignored.
		harness.messaging.dispatch("client", Message.SpawnEntity, 11);
		harness.messaging.dispatch("client", Message.SpawnEntity, 10);
		harness.fire();

		const entityIdMap = clientCrate.state.entityIdMap as Record<number, AnyEntity>;
		const clientEntityId = entityIdMap[10];

		expect(clientEntityId).toBeDefined();
		expect(harness.world.get(clientEntityId!, Components.Sound)?.id).toBe(8);

		// Existing entity update path.
		harness.messaging.dispatch("client", Message.Component, {
			componentId: soundCodec.id,
			payload: soundPayload(9),
			serverEntityId: 10,
		});
		harness.fire();

		expect(harness.world.get(clientEntityId!, Components.Sound)?.id).toBe(9);

		// Duplicate spawn and removal for a bound entity.
		harness.messaging.dispatch("client", Message.SpawnEntity, 10);
		harness.messaging.dispatch("client", Message.Component, {
			componentId: soundCodec.id,
			payload: undefined,
			serverEntityId: 10,
		});
		harness.fire();

		expect(harness.world.get(clientEntityId!, Components.Sound)).toBeUndefined();

		// Removal for an unknown entity is a no-op.
		harness.messaging.dispatch("client", Message.Component, {
			componentId: soundCodec.id,
			payload: undefined,
			serverEntityId: 999,
		});
		harness.fire();

		expect(harness.errors.size()).toBe(0);

		// Despawn known and unknown server entity ids.
		harness.messaging.dispatch("client", Message.DespawnEntity, 10);
		harness.messaging.dispatch("client", Message.DespawnEntity, 999);
		harness.fire();

		expect(harness.world.contains(clientEntityId!)).toBe(false);
		expect((clientCrate.state.entityIdMap as Record<number, unknown>)[10]).toBeUndefined();
		expect(harness.errors.size()).toBe(0);

		// Second entity spawns with the existing Sound component class deduplicated.
		harness.messaging.dispatch("client", Message.Component, {
			componentId: soundCodec.id,
			payload: soundPayload(1),
			serverEntityId: 20,
		});
		harness.messaging.dispatch("client", Message.Component, {
			componentId: soundCodec.id,
			payload: soundPayload(2),
			serverEntityId: 20,
		});
		harness.messaging.dispatch("client", Message.SpawnEntity, 20);
		harness.fire();

		const secondId = (clientCrate.state.entityIdMap as Record<number, AnyEntity>)[20];

		expect(secondId).toBeDefined();
		expect(harness.world.get(secondId!, Components.Sound)?.id).toBe(2);
		expect(harness.world.get(secondId!, Components.Sound)?.id).toBeDefined();
		expect(harness.errors.size()).toBe(0);
		expect(harness.messaging.emitted.size()).toBe(0);
		expect(ui.checked).toBe(true);

		harness.close();
	});
});
