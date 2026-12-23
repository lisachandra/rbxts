import { store } from "@lisachandra/core/store";
import { Message } from "@lisachandra/matter";
import { Components } from "@lisachandra/matter/components";
import type { Item } from "@lisachandra/matter/components";
import { defineItems } from "@lisachandra/matter/items";
import type { ValidItemPath } from "@lisachandra/matter/items";
import { describe, expect, it } from "@rbxts/jest-globals";
import type { AnyEntity } from "@rbxts/matter";
import { ReplicatedStorage, Workspace } from "@rbxts/services";

import { createFakeRig, createFakeTool } from "./systemFixtures";
import type { FakeRig } from "./systemFixtures";
import { createCrate, createSystemHarness } from "./systemHarness";
import type { CrateHarness, SystemHarness } from "./systemHarness";

const potionPath = ["Consumable", "Potion"] as unknown as ValidItemPath;
const rockPath = ["Consumable", "Rock"] as unknown as ValidItemPath;

function potion(guid: string, amount = 1) {
	return { amount, data: { healAmount: 25 }, guid, id: potionPath };
}

function rock(guid: string, amount = 1) {
	return { amount, data: {}, guid, id: rockPath };
}

interface ItemFixtures {
	modelRoot: Instance;
	toolRoot: Instance;
}

function installItemFixtures(): ItemFixtures {
	defineItems({
		Consumable: {
			children: {
				Potion: { defaultData: { healAmount: 25 } },
				Rock: { defaultData: {} },
			},
		},
	});

	const toolRoot = new Instance("Folder");
	toolRoot.Name = "Consumable";
	toolRoot.Parent = ReplicatedStorage.Tools;
	const potionFolder = new Instance("Folder");
	potionFolder.Name = "Potion";
	potionFolder.Parent = toolRoot;
	const tool = new Instance("Tool");
	tool.Name = "Tool";
	tool.Parent = potionFolder;

	const modelRoot = new Instance("Folder");
	modelRoot.Name = "Consumable";
	modelRoot.Parent = ReplicatedStorage.FindFirstChild("Models")!.FindFirstChild("Items")!;
	const modelFolder = new Instance("Folder");
	modelFolder.Name = "Potion";
	modelFolder.Parent = modelRoot;
	const model = new Instance("Model");
	model.Name = "Model";
	const part = new Instance("Part");
	part.Parent = model;
	model.PrimaryPart = part;
	model.Parent = modelFolder;

	return { modelRoot, toolRoot };
}

function destroyItemFixtures(fixtures: ItemFixtures): void {
	fixtures.modelRoot.Destroy();
	fixtures.toolRoot.Destroy();
}

interface DropSetup {
	crate: CrateHarness;
	entity: AnyEntity;
	fixtures: ItemFixtures;
	harness: SystemHarness;
	rig: FakeRig;
}

function setUpDrop(
	items: Array<Item>,
	itemGUIDMap: Record<string, number>,
	hotbarItems: Array<Item> = [],
): DropSetup {
	const fixtures = installItemFixtures();
	const rig = createFakeRig();
	rig.rootPart.CFrame = new CFrame(new Vector3(0, 5, 0));
	const crate = createCrate({ itemGUIDMap, itemPointers: {} });
	const harness = createSystemHarness({ crate, systemKey: "serverItemManager" });
	const entity = harness.world.spawn(
		Components.Profile({ janitor: {} as never, player: rig.player }),
		Components.Inventory({ items }),
		Components.Hotbar({
			equipped: "",
			items: hotbarItems,
			order: hotbarItems.map((item) => item.guid),
		}),
	) as AnyEntity;
	rig.attributes.set("serverEntityId", entity);
	harness.world.commitCommands();
	harness.fire();

	return { crate, entity, fixtures, harness, rig };
}

function dropItemPacket(setup: DropSetup, amount: number, numericGuid: number): void {
	setup.harness.messaging.dispatch("server", Message.DropItem, setup.rig.player, {
		amount,
		guid: numericGuid,
	});
}

function groundItems(setup: DropSetup): Array<{ entityId: AnyEntity; item: Item }> {
	const result = new Array<{ entityId: AnyEntity; item: Item }>();
	for (const [entityId, component] of setup.harness.world.query(Components.Items)) {
		for (const item of component.items) {
			result.push({ entityId, item });
		}
	}

	return result;
}

function cleanupDrop(setup: DropSetup): void {
	const groundEntities = new Array<AnyEntity>();
	for (const [entityId, component] of setup.harness.world.query(Components.Items)) {
		component.model.Destroy();
		groundEntities.push(entityId);
	}

	for (const entityId of groundEntities) {
		setup.harness.world.despawn(entityId);
	}

	setup.harness.world.despawn(setup.entity);
	setup.harness.close();
	destroyItemFixtures(setup.fixtures);
}

describe("server item system", () => {
	it("should sync player tools and assign item pointers and GUIDs", async () => {
		expect.assertions(8);

		const fixtures = installItemFixtures();
		const rig = createFakeRig();
		rig.state.humanoidEnabled = false;
		const equippedTool = createFakeTool("equipped");
		const backpackTool = createFakeTool("backpack");
		const ownedTool = createFakeTool("owned");
		const nonTool = { IsA: (_self: unknown, _name: string) => false };
		rig.state.characterTool = equippedTool;
		rig.backpackChildren.push(backpackTool);
		rig.playerChildren.push(ownedTool, nonTool);

		const crate = createCrate({ itemGUIDMap: {}, itemPointers: {} });
		const harness = createSystemHarness({ crate, systemKey: "serverItemManager" });
		const previousWorld = store.world;
		const previousPointers = store.shared.getState("itemPointers");
		store.shared.update({ itemPointers: () => ({}) });

		const itemInv = potion("g-inv");
		const itemHot = potion("g-hot");
		const entity = harness.world.spawn(
			Components.Profile({ janitor: {} as never, player: rig.player }),
			Components.Inventory({ items: [itemInv] }),
			Components.Hotbar({ equipped: "", items: [itemHot], order: ["g-hot"] }),
		) as AnyEntity;
		harness.world.commitCommands();
		harness.fire();

		expect(equippedTool.Parent).toBe(rig.player);
		expect(backpackTool.Parent).toBe(rig.player);
		expect(crate.state.itemPointers).toEqual({
			"g-hot": `${entity}_Hotbar`,
			"g-inv": `${entity}_Inventory`,
		});

		const guidMap = crate.state.itemGUIDMap as Record<string, number>;

		expect(guidMap["g-inv"]).toBeDefined();
		expect(guidMap["g-hot"]).toBeDefined();

		const emittedMap = harness.messaging.emitted.find(
			(entry) =>
				entry.side === "client-all" &&
				(entry.args[0] as unknown) === (Message.ItemGUIDMap as unknown),
		);

		expect(emittedMap).toBeDefined();

		harness.fire();

		rig.characterAdded.fire(rig.character);

		expect(ownedTool.Parent).toBe(rig.backpack);
		expect(rig.state.characterTool).toBe(equippedTool);

		harness.world.despawn(entity);
		harness.close();
		store.world = previousWorld;
		store.shared.update({ itemPointers: () => previousPointers });
		destroyItemFixtures(fixtures);
	});

	it("should handle move item messages with validation and pickup ranges", async () => {
		expect.assertions(6);

		const fixtures = installItemFixtures();
		const rig = createFakeRig();
		rig.rootPart.Position = new Vector3(0, 0, 0);
		rig.rootPart.CFrame = new CFrame(0, 0, 0);

		const crate = createCrate({
			itemGUIDMap: { "g-alive": 9, "g-ground": 7, "g-hot": 5, "g-hot-2": 6, "g-rock": 8 },
			itemPointers: {},
		});
		const harness = createSystemHarness({ crate, systemKey: "serverItemManager" });
		const previousWorld = store.world;
		const previousPointers = store.shared.getState("itemPointers");

		const itemHot = potion("g-hot");
		const itemHot2 = { ...potion("g-hot-2"), tool: createFakeTool() as never };
		const itemRock = rock("g-rock");
		const itemGround = potion("g-ground");
		const itemAlive = potion("g-alive");

		const groundModel = new Instance("Model");
		const groundPart = new Instance("Part");
		groundPart.Parent = groundModel;
		groundModel.PrimaryPart = groundPart;
		groundModel.PivotTo(new CFrame(100, 0, 0));

		const entity = harness.world.spawn(
			Components.Profile({ janitor: {} as never, player: rig.player }),
			Components.Inventory({ items: [itemRock, itemAlive] }),
			Components.Hotbar({
				equipped: "g-hot",
				items: [itemHot, itemHot2],
				order: ["g-hot", "g-hot-2"],
			}),
		) as AnyEntity;
		const groundEntity = harness.world.spawn(
			Components.Items({ items: [itemGround], model: groundModel }),
		) as AnyEntity;
		rig.attributes.set("serverEntityId", entity);
		harness.world.commitCommands();

		const pointers: Record<string, string> = {
			"g-alive": `${entity}_Inventory`,
			"g-ground": `${groundEntity}`,
			"g-hot": `${entity}_Hotbar`,
			"g-hot-2": `${entity}_Hotbar`,
			"g-rock": `${entity}_Inventory`,
		};
		crate.state.itemPointers = { ...pointers };
		crate.state.itemGUIDMap = {
			"g-alive": 9,
			"g-ground": 7,
			"g-hot": 5,
			"g-hot-2": 6,
			"g-rock": 8,
		};
		store.shared.update({ itemPointers: () => ({ ...pointers }) });
		await Promise.delay(0.02);
		harness.fire();

		// Unknown numeric GUID: flip returns nil and the held-item lookup rejects it.
		harness.messaging.dispatch("server", Message.MoveItemTo, rig.player, {
			destination: true,
			guid: 999,
		});
		// Hotbar -> Inventory with equipped hotbar item: another tool-item is moved first.
		harness.messaging.dispatch("server", Message.MoveItemTo, rig.player, {
			destination: true,
			guid: 5,
		});
		harness.fire();
		await Promise.delay(0.02);

		expect((crate.state.itemPointers as Record<string, string>)["g-hot-2"]).toBe(
			`${entity}_Inventory`,
		);
		expect(
			harness.world
				.get(entity, Components.Inventory)!
				.items.some((item) => item.guid === "g-hot-2"),
		).toBe(true);

		// Already in Inventory: arrival equals location and is ignored.
		store.shared.update({
			itemPointers: () => ({
				...pointers,
				"g-hot-2": `${entity}_Inventory`,
			}),
		});
		await Promise.delay(0.02);
		harness.messaging.dispatch("server", Message.MoveItemTo, rig.player, {
			destination: true,
			guid: 6,
		});
		// Rock has no tool: cannot move to Hotbar.
		harness.messaging.dispatch("server", Message.MoveItemTo, rig.player, {
			destination: false,
			guid: 8,
		});
		harness.fire();
		await Promise.delay(0.02);

		expect((crate.state.itemPointers as Record<string, string>)["g-hot-2"]).toBe(
			`${entity}_Inventory`,
		);
		expect((crate.state.itemPointers as Record<string, string>)["g-rock"]).toBe(
			`${entity}_Inventory`,
		);

		// Far ground item fails pickup range validation.
		harness.messaging.dispatch("server", Message.MoveItemTo, rig.player, {
			destination: false,
			guid: 7,
		});
		harness.fire();
		await Promise.delay(0.02);

		expect((crate.state.itemPointers as Record<string, string>)["g-ground"]).toBe(
			`${groundEntity}`,
		);

		// Bringing the ground item within range lets it move onto the player.
		groundModel.PivotTo(new CFrame(0, 0, 0));
		harness.messaging.dispatch("server", Message.MoveItemTo, rig.player, {
			destination: false,
			guid: 7,
		});
		harness.fire();
		await Promise.delay(0.02);

		expect(
			harness.world
				.get(entity, Components.Hotbar)!
				.items.some((item) => item.guid === "g-ground"),
		).toBe(true);

		harness.world.despawn(entity);
		harness.world.despawn(groundEntity);
		harness.close();
		store.world = previousWorld;
		store.shared.update({ itemPointers: () => previousPointers });
		groundModel.Destroy();
		destroyItemFixtures(fixtures);
	});

	it("should handle drops, resyncs and component pointer cleanup", async () => {
		expect.assertions(8);

		const fixtures = installItemFixtures();
		const rig = createFakeRig();
		rig.rootPart.CFrame = new CFrame(new Vector3(5, 6, 7));

		const crate = createCrate({
			itemGUIDMap: { "g-drop": 1, "g-keep": 2, "g-moved": 3 },
			itemPointers: {},
		});
		const harness = createSystemHarness({ crate, systemKey: "serverItemManager" });
		const previousWorld = store.world;
		const previousPointers = store.shared.getState("itemPointers");

		const itemDrop = potion("g-drop", 3);
		const itemKeep = potion("g-keep", 2);
		const movedModel = new Instance("Model");
		const movedGround = harness.world.spawn(
			Components.Items({ items: [potion("g-moved", 1)], model: movedModel }),
		) as AnyEntity;
		const entity = harness.world.spawn(
			Components.Profile({ janitor: {} as never, player: rig.player }),
			Components.Inventory({ items: [itemDrop, itemKeep] }),
		) as AnyEntity;
		rig.attributes.set("serverEntityId", entity);
		harness.world.commitCommands();

		const pointers = {
			"g-drop": `${entity}_Inventory`,
			"g-keep": `${entity}_Inventory`,
			"g-moved": `${movedGround}`,
		};
		crate.state.itemPointers = { ...pointers };
		store.shared.update({ itemPointers: () => ({ ...pointers }) });
		await Promise.delay(0.02);

		// Resync existing GUID emits nothing; unknown GUID asks the client to resync.
		harness.fire();
		harness.messaging.dispatch("server", Message.ResyncItem, rig.player, "g-drop");
		harness.messaging.dispatch("server", Message.ResyncItem, rig.player, "missing-guid");
		harness.fire();

		expect(
			harness.messaging.emitted.some(
				(entry) =>
					entry.side === "client" &&
					entry.args[1] === (Message.ResyncItem as unknown) &&
					entry.args[2] === "missing-guid",
			),
		).toBe(true);

		// Invalid drops are rejected before any mutation.
		harness.messaging.dispatch("server", Message.DropItem, rig.player, {
			amount: 0,
			guid: 1,
		});
		harness.messaging.dispatch("server", Message.DropItem, rig.player, {
			amount: 1,
			guid: 404,
		});
		harness.fire();
		await Promise.delay(0.02);

		expect(harness.world.get(entity, Components.Inventory)!.items.size()).toBe(2);

		// Valid drop removes the stack and spawns a ground entity.
		harness.messaging.dispatch("server", Message.DropItem, rig.player, {
			amount: 3,
			guid: 1,
		});
		harness.fire();
		await Promise.delay(0.02);

		const inventory = harness.world.get(entity, Components.Inventory)!;

		expect(harness.errors.size()).toBe(0);
		expect(inventory.items.size()).toBe(1);
		expect(inventory.items[0]!.guid).toBe("g-keep");
		expect(Workspace.Items.GetChildren().size()).toBeGreaterThan(0);

		// Removing a moved ground Items component destroys its model but keeps pointers.
		harness.world.insert(
			movedGround,
			Components.Items({ items: [potion("g-moved")], model: movedModel, moved: true }),
		);
		harness.world.commitCommands();
		harness.fire();
		await Promise.delay(0.02);
		harness.world.remove(movedGround, Components.Items);
		harness.world.commitCommands();
		harness.fire();
		await Promise.delay(0.02);

		expect((crate.state.itemPointers as Record<string, string>)["g-moved"]).toBe(
			`${movedGround}`,
		);

		// Removing the player inventory cleans item pointers.
		harness.world.remove(entity, Components.Inventory);
		harness.world.commitCommands();
		harness.fire();
		await Promise.delay(0.02);

		expect((crate.state.itemPointers as Record<string, string>)["g-keep"]).toBeUndefined();

		harness.world.despawn(entity);
		harness.world.despawn(movedGround);
		harness.close();
		store.world = previousWorld;
		store.shared.update({ itemPointers: () => previousPointers });
		destroyItemFixtures(fixtures);
	});
});

describe("server item system drop pointers", () => {
	it("should preserve the source pointer and map the split GUID to the spawned ground item when a stack is split", () => {
		expect.assertions(6);

		const setup = setUpDrop([potion("g-drop", 4), potion("g-keep", 2)], {
			"g-drop": 1,
			"g-keep": 2,
		});
		dropItemPacket(setup, 2, 1);
		setup.harness.fire();

		const ground = groundItems(setup);
		const inventory = setup.harness.world.get(setup.entity, Components.Inventory)!;
		const splitItem = ground[0]!.item;
		const groundEntityId = ground[0]!.entityId;

		expect(setup.harness.errors.size()).toBe(0);
		expect(ground.size()).toBe(1);
		expect(splitItem.guid).never.toBe("g-drop");
		expect(splitItem.amount).toBe(2);
		expect(inventory.items.find((item) => item.guid === "g-drop")?.amount).toBe(2);
		expect(setup.crate.state.itemPointers).toEqual({
			"g-drop": `${setup.entity}_Inventory`,
			"g-keep": `${setup.entity}_Inventory`,
			[splitItem.guid]: `${groundEntityId}`,
		});

		cleanupDrop(setup);
	});

	it("should map the original GUID to the spawned ground entity when dropping a whole stack", () => {
		expect.assertions(6);

		const setup = setUpDrop([potion("g-drop", 4), potion("g-keep", 2)], {
			"g-drop": 1,
			"g-keep": 2,
		});
		dropItemPacket(setup, 4, 1);
		setup.harness.fire();

		const ground = groundItems(setup);
		const inventory = setup.harness.world.get(setup.entity, Components.Inventory)!;
		const groundItem = ground[0]!.item;
		const groundEntityId = ground[0]!.entityId;

		expect(setup.harness.errors.size()).toBe(0);
		expect(ground.size()).toBe(1);
		expect(groundItem.guid).toBe("g-drop");
		expect(groundItem.amount).toBe(4);
		expect(inventory.items).toEqual([potion("g-keep", 2)]);
		expect(setup.crate.state.itemPointers).toEqual({
			"g-drop": `${groundEntityId}`,
			"g-keep": `${setup.entity}_Inventory`,
		});

		cleanupDrop(setup);
	});

	it("should resolve the remaining stack for a second DropItem in the same system pass after a split drop", () => {
		expect.assertions(10);

		const setup = setUpDrop([potion("g-drop", 4)], { "g-drop": 1 });
		dropItemPacket(setup, 1, 1);
		dropItemPacket(setup, 1, 1);
		setup.harness.fire();

		const ground = groundItems(setup);
		const inventory = setup.harness.world.get(setup.entity, Components.Inventory)!;
		const expectedPointers: Record<string, string> = {
			"g-drop": `${setup.entity}_Inventory`,
		};
		for (const { entityId, item } of ground) {
			expectedPointers[item.guid] = `${entityId}`;
		}

		expect(setup.harness.errors.size()).toBe(0);
		expect(ground.size()).toBe(2);
		expect(ground[0]!.item.guid).never.toBe("g-drop");
		expect(ground[1]!.item.guid).never.toBe("g-drop");
		expect(ground[0]!.item.guid).never.toBe(ground[1]!.item.guid);
		expect(ground[0]!.item.amount).toBe(1);
		expect(ground[1]!.item.amount).toBe(1);
		expect(inventory.items.size()).toBe(1);
		expect(inventory.items[0]!.guid).toBe("g-drop");
		expect(setup.crate.state.itemPointers).toEqual(expectedPointers);

		cleanupDrop(setup);
	});

	it("should apply both partial DropItem amounts when packets share one system pass", () => {
		expect.assertions(12);

		const setup = setUpDrop([potion("g-drop", 4)], { "g-drop": 1 });
		dropItemPacket(setup, 1, 1);
		dropItemPacket(setup, 1, 1);
		setup.harness.fire();

		const ground = groundItems(setup);
		const inventory = setup.harness.world.get(setup.entity, Components.Inventory)!;
		const inventoryItem = inventory.items[0]!;
		const expectedPointers: Record<string, string> = {
			"g-drop": `${setup.entity}_Inventory`,
		};
		for (const { entityId, item } of ground) {
			expectedPointers[item.guid] = `${entityId}`;
		}

		expect(setup.harness.errors.size()).toBe(0);
		expect(ground.size()).toBe(2);
		expect(ground[0]!.item.guid).never.toBe("g-drop");
		expect(ground[1]!.item.guid).never.toBe("g-drop");
		expect(ground[0]!.item.guid).never.toBe(ground[1]!.item.guid);
		expect(ground[0]!.item.amount).toBe(1);
		expect(ground[1]!.item.amount).toBe(1);
		expect(inventory.items.size()).toBe(1);
		expect(inventoryItem.guid).toBe("g-drop");
		expect(inventoryItem.amount).toBe(2);
		expect(inventoryItem.amount + ground[0]!.item.amount + ground[1]!.item.amount).toBe(4);
		expect(setup.crate.state.itemPointers).toEqual(expectedPointers);

		cleanupDrop(setup);
	});

	it("should let a same-pass DropItem see an earlier MoveItemTo transfer", () => {
		expect.assertions(10);

		const setup = setUpDrop([], { "g-mixed": 1 }, [potion("g-mixed", 3)]);
		setup.harness.messaging.dispatch("server", Message.MoveItemTo, setup.rig.player, {
			destination: true,
			guid: 1,
		});
		dropItemPacket(setup, 1, 1);
		setup.harness.fire();

		const ground = groundItems(setup);
		const hotbar = setup.harness.world.get(setup.entity, Components.Hotbar)!;
		const inventory = setup.harness.world.get(setup.entity, Components.Inventory)!;
		const inventoryItem = inventory.items[0]!;
		const groundItem = ground[0]!.item;
		const expectedPointers = {
			"g-mixed": `${setup.entity}_Inventory`,
			[groundItem.guid]: `${ground[0]!.entityId}`,
		};

		expect(setup.harness.errors.size()).toBe(0);
		expect(hotbar.items.size()).toBe(0);
		expect(inventory.items.size()).toBe(1);
		expect(inventoryItem.guid).toBe("g-mixed");
		expect(inventoryItem.amount).toBe(2);
		expect(ground.size()).toBe(1);
		expect(groundItem.guid).never.toBe("g-mixed");
		expect(groundItem.amount).toBe(1);
		expect(inventoryItem.amount + groundItem.amount).toBe(3);
		expect(setup.crate.state.itemPointers).toEqual(expectedPointers);

		cleanupDrop(setup);
	});
});

interface GuardEnvironment {
	crate: CrateHarness;
	fixtures: ItemFixtures;
	ground: AnyEntity;
	harness: SystemHarness;
	rig: FakeRig;
}

function createGuardEnvironment(itemGUIDMap: Record<string, number>): GuardEnvironment {
	const fixtures = installItemFixtures();
	const rig = createFakeRig();
	rig.rootPart.Position = new Vector3(0, 5, 0);
	rig.rootPart.CFrame = new CFrame(new Vector3(0, 5, 0));
	const crate = createCrate({ itemGUIDMap, itemPointers: {} });
	const harness = createSystemHarness({ crate, systemKey: "serverItemManager" });
	const groundModel = new Instance("Model");
	const groundPart = new Instance("Part");
	groundPart.Parent = groundModel;
	groundModel.PrimaryPart = groundPart;
	groundModel.PivotTo(new CFrame(new Vector3(0, 5, 0)));
	const ground = harness.world.spawn(
		Components.Items({ items: [potion("g-ground")], model: groundModel }),
	) as AnyEntity;
	harness.world.commitCommands();

	return { crate, fixtures, ground, harness, rig };
}

function cleanupGuard(environment: GuardEnvironment, actors: Array<AnyEntity> = []): void {
	for (const actor of actors) {
		if (environment.harness.world.contains(actor)) {
			environment.harness.world.despawn(actor);
		}
	}

	const groundEntities = new Array<AnyEntity>();
	for (const [entityId, component] of environment.harness.world.query(Components.Items)) {
		component.model.Destroy();
		groundEntities.push(entityId);
	}

	for (const entityId of groundEntities) {
		environment.harness.world.despawn(entityId);
	}

	environment.harness.close();
	destroyItemFixtures(environment.fixtures);
}

describe("server item system packet guards", () => {
	it("should ignore item packets when the player has no serverEntityId attribute", () => {
		expect.assertions(4);

		const setup = createGuardEnvironment({ "g-ground": 7 });
		setup.harness.fire();

		setup.harness.messaging.dispatch("server", Message.MoveItemTo, setup.rig.player, {
			destination: true,
			guid: 7,
		});
		setup.harness.messaging.dispatch("server", Message.DropItem, setup.rig.player, {
			amount: 1,
			guid: 7,
		});
		setup.harness.fire();

		const groundComponent = setup.harness.world.get(setup.ground, Components.Items);

		expect(setup.harness.errors.size()).toBe(0);
		expect(setup.crate.state.itemPointers).toEqual({ "g-ground": `${setup.ground}` });
		expect(groundComponent?.items.size()).toBe(1);
		expect(groundComponent?.items[0]?.guid).toBe("g-ground");

		cleanupGuard(setup);
	});

	it("should ignore item packets when the actor entity is missing from the world", () => {
		expect.assertions(4);

		const setup = createGuardEnvironment({ "g-ground": 7 });
		setup.rig.attributes.set("serverEntityId", 999999 as AnyEntity);
		setup.harness.fire();

		setup.harness.messaging.dispatch("server", Message.MoveItemTo, setup.rig.player, {
			destination: true,
			guid: 7,
		});
		setup.harness.messaging.dispatch("server", Message.DropItem, setup.rig.player, {
			amount: 1,
			guid: 7,
		});
		setup.harness.fire();

		const groundComponent = setup.harness.world.get(setup.ground, Components.Items);

		expect(setup.harness.errors.size()).toBe(0);
		expect(setup.crate.state.itemPointers).toEqual({ "g-ground": `${setup.ground}` });
		expect(groundComponent?.items.size()).toBe(1);
		expect(groundComponent?.items[0]?.guid).toBe("g-ground");

		cleanupGuard(setup);
	});

	it("should ignore item packets when the actor entity has no item containers", () => {
		expect.assertions(7);

		const setup = createGuardEnvironment({ "g-ground": 7 });
		const actor = setup.harness.world.spawn() as AnyEntity;
		setup.rig.attributes.set("serverEntityId", actor);
		setup.harness.world.commitCommands();
		setup.harness.fire();

		setup.harness.messaging.dispatch("server", Message.MoveItemTo, setup.rig.player, {
			destination: true,
			guid: 7,
		});
		setup.harness.messaging.dispatch("server", Message.MoveItemTo, setup.rig.player, {
			destination: false,
			guid: 7,
		});
		setup.harness.messaging.dispatch("server", Message.DropItem, setup.rig.player, {
			amount: 1,
			guid: 7,
		});
		setup.harness.fire();

		const groundComponent = setup.harness.world.get(setup.ground, Components.Items);

		expect(setup.harness.errors.size()).toBe(0);
		expect(setup.crate.state.itemPointers).toEqual({ "g-ground": `${setup.ground}` });
		expect(groundComponent?.items.size()).toBe(1);
		expect(groundComponent?.items[0]?.guid).toBe("g-ground");
		expect(setup.harness.world.contains(actor)).toBe(true);
		expect(setup.harness.world.get(actor, Components.Inventory)).toBeUndefined();
		expect(setup.harness.world.get(actor, Components.Hotbar)).toBeUndefined();

		cleanupGuard(setup, [actor]);
	});

	it("should reject MoveItemTo to Inventory when the actor entity has no Hotbar", () => {
		expect.assertions(5);

		const setup = createGuardEnvironment({ "g-ground": 7 });
		const actor = setup.harness.world.spawn(Components.Inventory({ items: [] })) as AnyEntity;
		setup.rig.attributes.set("serverEntityId", actor);
		setup.harness.world.commitCommands();
		setup.harness.fire();

		setup.harness.messaging.dispatch("server", Message.MoveItemTo, setup.rig.player, {
			destination: true,
			guid: 7,
		});
		setup.harness.fire();

		const groundComponent = setup.harness.world.get(setup.ground, Components.Items);
		const inventory = setup.harness.world.get(actor, Components.Inventory);

		expect(setup.harness.errors.size()).toBe(0);
		expect(setup.crate.state.itemPointers).toEqual({ "g-ground": `${setup.ground}` });
		expect(groundComponent?.items.size()).toBe(1);
		expect(groundComponent?.items[0]?.guid).toBe("g-ground");
		expect(inventory?.items.size()).toBe(0);

		cleanupGuard(setup, [actor]);
	});

	it("should ignore item packets with an unknown numeric guid", () => {
		expect.assertions(6);

		const setup = createGuardEnvironment({ "g-ground": 7 });
		const actor = setup.harness.world.spawn(
			Components.Inventory({ items: [] }),
			Components.Hotbar({ equipped: "", items: [], order: [] }),
		) as AnyEntity;
		setup.rig.attributes.set("serverEntityId", actor);
		setup.harness.world.commitCommands();
		setup.harness.fire();

		setup.harness.messaging.dispatch("server", Message.MoveItemTo, setup.rig.player, {
			destination: true,
			guid: 999,
		});
		setup.harness.messaging.dispatch("server", Message.MoveItemTo, setup.rig.player, {
			destination: false,
			guid: 999,
		});
		setup.harness.messaging.dispatch("server", Message.DropItem, setup.rig.player, {
			amount: 1,
			guid: 999,
		});
		setup.harness.fire();

		const groundComponent = setup.harness.world.get(setup.ground, Components.Items);
		const inventory = setup.harness.world.get(actor, Components.Inventory);
		const hotbar = setup.harness.world.get(actor, Components.Hotbar);

		expect(setup.harness.errors.size()).toBe(0);
		expect(setup.crate.state.itemPointers).toEqual({ "g-ground": `${setup.ground}` });
		expect(groundComponent?.items.size()).toBe(1);
		expect(groundComponent?.items[0]?.guid).toBe("g-ground");
		expect(inventory?.items.size()).toBe(0);
		expect(hotbar?.items.size()).toBe(0);

		cleanupGuard(setup, [actor]);
	});

	it("should apply valid item packets after rejected packets in the same system pass", () => {
		expect.assertions(9);

		const setup = createGuardEnvironment({ "g-drop": 2, "g-ground": 7, "g-move": 1 });
		const dropRig = createFakeRig();
		const moveActor = setup.harness.world.spawn(
			Components.Profile({ janitor: {} as never, player: setup.rig.player }),
			Components.Inventory({ items: [potion("g-move")] }),
			Components.Hotbar({ equipped: "", items: [], order: [] }),
		) as AnyEntity;
		const dropActor = setup.harness.world.spawn(
			Components.Profile({ janitor: {} as never, player: dropRig.player }),
			Components.Inventory({ items: [potion("g-drop", 2)] }),
		) as AnyEntity;
		setup.rig.attributes.set("serverEntityId", moveActor);
		dropRig.attributes.set("serverEntityId", dropActor);
		setup.harness.world.commitCommands();
		setup.harness.fire();

		const badRig = createFakeRig();
		setup.harness.messaging.dispatch("server", Message.MoveItemTo, badRig.player, {
			destination: true,
			guid: 7,
		});
		setup.harness.messaging.dispatch("server", Message.MoveItemTo, setup.rig.player, {
			destination: false,
			guid: 1,
		});
		setup.harness.messaging.dispatch("server", Message.DropItem, dropRig.player, {
			amount: 2,
			guid: 2,
		});
		setup.harness.fire();

		const moveInventory = setup.harness.world.get(moveActor, Components.Inventory);
		const moveHotbar = setup.harness.world.get(moveActor, Components.Hotbar);
		const dropInventory = setup.harness.world.get(dropActor, Components.Inventory);
		const groundComponent = setup.harness.world.get(setup.ground, Components.Items);
		const allGroundItems = new Array<{ entityId: AnyEntity; item: Item }>();
		for (const [entityId, component] of setup.harness.world.query(Components.Items)) {
			for (const item of component.items) {
				allGroundItems.push({ entityId, item });
			}
		}

		const dropped = allGroundItems.find(({ item }) => item.guid === "g-drop")!;
		const pointers = setup.crate.state.itemPointers as Record<string, string>;

		expect(setup.harness.errors.size()).toBe(0);
		expect(moveHotbar?.items.some((item) => item.guid === "g-move")).toBe(true);
		expect(moveInventory?.items.size()).toBe(0);
		expect(pointers["g-move"]).toBe(`${moveActor}_Hotbar`);
		expect(dropInventory?.items.size()).toBe(0);
		expect(dropped.item.amount).toBe(2);
		expect(pointers["g-drop"]).toBe(`${dropped.entityId}`);
		expect(pointers["g-ground"]).toBe(`${setup.ground}`);
		expect(groundComponent?.items.size()).toBe(1);

		cleanupGuard(setup, [moveActor, dropActor]);
	});
});
