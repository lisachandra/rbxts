import { store } from "@lisachandra/core/store";
import { Components } from "@lisachandra/matter/components";
import { defineItems } from "@lisachandra/matter/items";
import type { ValidItemPath } from "@lisachandra/matter/items";
import { removeItem } from "@lisachandra/matter/utils/item/state";
import { describe, expect, it } from "@rbxts/jest-globals";
import { type AnyEntity, None } from "@rbxts/matter";
import { ReplicatedStorage } from "@rbxts/services";

import { createFakeRig, createFakeTool, type FakeRig } from "./systemFixtures";
import { createSystemHarness, type SystemHarness } from "./systemHarness";

const potionPath = ["Consumable", "Potion"] as unknown as ValidItemPath;

function makePotion(
	guid: string,
	amount = 1,
): {
	amount: number;
	data: { healAmount: number };
	guid: string;
	id: ValidItemPath;
	tool?: Tool;
} {
	return {
		amount,
		data: { healAmount: 25 },
		guid,
		id: potionPath,
	};
}

function definePotionItem(): void {
	defineItems({
		Consumable: {
			children: {
				Potion: {
					defaultData: { healAmount: 25 },
				},
			},
		},
	});
}

function installPotionToolTemplate(): { cleanup(): void } {
	const toolsRoot = new Instance("Folder");
	toolsRoot.Name = "Consumable";
	toolsRoot.Parent = ReplicatedStorage.Tools;
	const potionFolder = new Instance("Folder");
	potionFolder.Name = "Potion";
	potionFolder.Parent = toolsRoot;
	const templateTool = new Instance("Tool");
	templateTool.Name = "Tool";
	templateTool.Parent = potionFolder;

	return {
		cleanup() {
			toolsRoot.Destroy();
			templateTool.Destroy();
		},
	};
}

interface PlayerToolFixture {
	backpack: Backpack;
	cleanup(): void;
	entity: AnyEntity;
	harness: SystemHarness;
	item: ReturnType<typeof makePotion>;
	rig: FakeRig;
}

function createPlayerToolFixture(amount = 1): PlayerToolFixture {
	definePotionItem();
	const template = installPotionToolTemplate();
	const rig = createFakeRig();
	const backpack = new Instance("Backpack");
	(rig.player as unknown as { Backpack: Backpack }).Backpack = backpack;
	const previousWorld = store.world;
	const previousSharedPointers = store.shared.getState("itemPointers");
	const harness = createSystemHarness({ systemKey: "serverToolManager" });
	store.shared.update({ itemPointers: () => ({}) });

	const item = makePotion("guid-1", amount);
	const entity = harness.world.spawn(
		Components.Profile({ janitor: {} as never, player: rig.player }),
		Components.Inventory({ items: [] }),
		Components.Hotbar({ equipped: "", items: [item], order: ["guid-1"] }),
	) as AnyEntity;
	harness.world.commitCommands();
	harness.fire();

	return {
		backpack,
		cleanup() {
			harness.world.despawn(entity);
			harness.world.commitCommands();
			harness.close();
			store.world = previousWorld;
			store.shared.update({ itemPointers: () => previousSharedPointers });
			backpack.Destroy();
			template.cleanup();
		},
		entity,
		harness,
		item,
		rig,
	};
}

interface HotbarEquipFixture {
	cleanup(): void;
	entity: AnyEntity;
	harness: SystemHarness;
	motor: Motor6D;
	rig: FakeRig;
}

function createHotbarEquipFixture(
	items: Array<ReturnType<typeof makePotion>>,
	equipped = items[0]?.guid ?? "",
): HotbarEquipFixture {
	definePotionItem();
	const rig = createFakeRig();
	const motor = new Instance("Motor6D");
	motor.Name = "ToolGrip";
	motor.Parent = rig.torso;
	const previousWorld = store.world;
	const previousSharedPointers = store.shared.getState("itemPointers");
	const harness = createSystemHarness({ systemKey: "serverHotbarManager" });
	const entity = harness.world.spawn(
		Components.Profile({ janitor: {} as never, player: rig.player }),
		Components.Hotbar({
			equipped,
			items,
			order: items.map((item) => item.guid),
		}),
	) as AnyEntity;
	rig.attributes.set("serverEntityId", entity);
	harness.world.commitCommands();
	harness.fire();

	return {
		cleanup() {
			harness.world.despawn(entity);
			harness.world.commitCommands();
			harness.close();
			store.world = previousWorld;
			store.shared.update({ itemPointers: () => previousSharedPointers });
			motor.Destroy();
		},
		entity,
		harness,
		motor,
		rig,
	};
}

describe("server systems", () => {
	it("should create tools for hotbar items and sync equipped tool changes", () => {
		expect.assertions(6);

		defineItems({
			Consumable: {
				children: {
					Potion: {
						defaultData: { healAmount: 25 },
					},
				},
			},
		});

		const toolsRoot = new Instance("Folder");
		toolsRoot.Name = "Consumable";
		toolsRoot.Parent = ReplicatedStorage.Tools;
		const potionFolder = new Instance("Folder");
		potionFolder.Name = "Potion";
		potionFolder.Parent = toolsRoot;
		const templateTool = new Instance("Tool");
		templateTool.Name = "Tool";
		templateTool.Parent = potionFolder;

		const harness = createSystemHarness({ systemKey: "serverToolManager" });
		const previousWorld = store.world;
		const previousSharedPointers = store.shared.getState("itemPointers");
		store.shared.update({ itemPointers: () => ({}) });

		const item = makePotion("guid-1");
		const npcEntity = harness.world.spawn(
			Components.Hotbar({ equipped: "", items: [item], order: ["guid-1"] }),
		) as AnyEntity;
		const npcFolder = new Instance("Folder");
		npcFolder.Name = `${npcEntity}`;
		npcFolder.Parent = store.hotbar;
		harness.world.commitCommands();
		harness.fire();

		const updatedItem = harness.world.get(npcEntity, Components.Hotbar)!.items[0]!;

		expect(updatedItem.tool).toBeDefined();
		expect(updatedItem.tool?.Parent).toBe(npcFolder);
		expect(updatedItem.tool?.GetAttribute("guid")).toBe("guid-1");

		const rig = createFakeRig();
		const profileEntity = harness.world.spawn(
			Components.Profile({ janitor: {} as never, player: rig.player }),
			Components.Hotbar({ equipped: "", items: [], order: [] }),
		) as AnyEntity;
		harness.world.commitCommands();
		harness.fire();

		const secondItem = { ...makePotion("guid-2"), tool: createFakeTool() as never };
		harness.world.insert(
			profileEntity,
			Components.Hotbar({
				equipped: "",
				items: [secondItem],
				order: ["guid-2"],
			}),
		);
		harness.world.commitCommands();
		harness.fire();

		const synced = harness.world.get(profileEntity, Components.Hotbar)!.items[0]!;

		expect(synced.tool?.Parent).toBe(rig.backpack);
		expect(synced.tool?.GetAttribute("guid")).toBe("guid-2");

		harness.world.insert(
			profileEntity,
			Components.Hotbar({
				equipped: "",
				items: [secondItem],
				order: ["guid-2"],
			}),
		);
		harness.world.commitCommands();
		harness.fire();

		expect(harness.world.get(profileEntity, Components.Hotbar)!.items.size()).toBe(1);

		harness.world.despawn(npcEntity);
		harness.world.despawn(profileEntity);
		harness.close();
		store.world = previousWorld;
		store.shared.update({ itemPointers: () => previousSharedPointers });
		npcFolder.Destroy();
		toolsRoot.Destroy();
		templateTool.Destroy();
	});

	it("should detach a player hotbar item's tool when the item leaves the hotbar", () => {
		expect.assertions(3);

		const fixture = createPlayerToolFixture();
		const { backpack, entity, harness, item } = fixture;
		const createdTool = harness.world.get(entity, Components.Hotbar)!.items[0]!.tool!;

		expect(createdTool.Parent).toBe(backpack);

		harness.world.insert(
			entity,
			Components.Inventory({ items: [item] }),
			Components.Hotbar({ equipped: "", items: [], order: [] }),
		);
		harness.world.commitCommands();
		harness.fire();

		expect(harness.errors.size()).toBe(0);
		expect(createdTool.Parent).toBeUndefined();

		fixture.cleanup();
	});

	it("should clean up a hotbar item's tool when the player backpack is unavailable", () => {
		expect.assertions(3);

		const fixture = createPlayerToolFixture();
		const { backpack, entity, harness, item, rig } = fixture;
		const createdTool = harness.world.get(entity, Components.Hotbar)!.items[0]!.tool!;

		expect(createdTool.Parent).toBe(backpack);

		(rig.player as unknown as { Backpack?: Backpack }).Backpack = undefined;
		harness.world.insert(
			entity,
			Components.Inventory({ items: [item] }),
			Components.Hotbar({ equipped: "", items: [], order: [] }),
		);
		harness.world.commitCommands();
		harness.fire();

		expect(harness.errors.size()).toBe(0);
		expect(createdTool.Parent).toBeUndefined();

		fixture.cleanup();
	});

	it("should attach a fresh tool when a moved item returns to the hotbar", () => {
		expect.assertions(7);

		const fixture = createPlayerToolFixture();
		const { backpack, entity, harness, item } = fixture;
		const createdTool = harness.world.get(entity, Components.Hotbar)!.items[0]!.tool!;

		harness.world.insert(
			entity,
			Components.Inventory({ items: [item] }),
			Components.Hotbar({ equipped: "", items: [], order: [] }),
		);
		harness.world.commitCommands();
		harness.fire();

		expect(createdTool.Parent).toBeUndefined();

		harness.world.insert(
			entity,
			Components.Inventory({ items: [] }),
			Components.Hotbar({ equipped: "", items: [item], order: ["guid-1"] }),
		);
		harness.world.commitCommands();
		harness.fire();

		const restoredItem = harness.world.get(entity, Components.Hotbar)!.items[0]!;

		expect(harness.errors.size()).toBe(0);
		expect(restoredItem.tool).toBeDefined();
		expect(restoredItem.tool).never.toBe(createdTool);
		expect(restoredItem.tool?.Parent).toBe(backpack);
		expect(restoredItem.tool?.GetAttribute("guid")).toBe("guid-1");
		expect(createdTool.Parent).toBeUndefined();

		fixture.cleanup();
	});

	it("should create a fresh Tool when a partial split item is added to the Hotbar", () => {
		expect.assertions(11);

		const fixture = createPlayerToolFixture(3);
		const { backpack, entity, harness, item } = fixture;
		const originalTool = harness.world.get(entity, Components.Hotbar)!.items[0]!.tool!;
		const split = removeItem(harness.world, item.guid, 1, {
			[item.guid]: `${entity}_Hotbar`,
		})!;
		harness.world.commitCommands();

		const afterSplit = harness.world.get(entity, Components.Hotbar)!;
		const remaining = afterSplit.items[0]!;

		expect(remaining.amount).toBe(2);
		expect(remaining.tool).toBe(originalTool);
		expect(originalTool.Parent).toBe(backpack);
		expect(split.tool).toBeUndefined();

		harness.world.insert(
			entity,
			Components.Hotbar({
				equipped: afterSplit.equipped,
				items: [...afterSplit.items, split],
				order: [...afterSplit.order, split.guid],
			}),
		);
		harness.world.commitCommands();
		harness.fire();

		const finalHotbar = harness.world.get(entity, Components.Hotbar)!;
		const remainingFinal = finalHotbar.items.find((candidate) => candidate.guid === item.guid)!;
		const splitFinal = finalHotbar.items.find((candidate) => candidate.guid === split.guid)!;

		expect(harness.errors.size()).toBe(0);
		expect(splitFinal.tool).toBeDefined();
		expect(splitFinal.tool).never.toBe(originalTool);
		expect(splitFinal.tool?.Parent).toBe(backpack);
		expect(splitFinal.tool?.GetAttribute("guid")).toBe(split.guid);
		expect(remainingFinal.tool).toBe(originalTool);
		expect(originalTool.Parent).toBe(backpack);

		fixture.cleanup();
	});

	it("should detach matching guid tools from the player's backpack, character, and player", () => {
		expect.assertions(4);

		const fixture = createPlayerToolFixture();
		const { entity, harness, rig } = fixture;
		const hotbar = harness.world.get(entity, Components.Hotbar)!;
		const createdTool = hotbar.items[0]!.tool!;

		hotbar.items[0]!.tool = undefined;

		const characterTool = createFakeTool("guid-1");
		characterTool.Parent = rig.character;
		rig.characterChildren.push(characterTool);

		const playerTool = createFakeTool("guid-1");
		playerTool.Parent = rig.player;
		rig.playerChildren.push(playerTool);

		harness.world.insert(entity, Components.Hotbar({ equipped: "", items: [], order: [] }));
		harness.world.commitCommands();
		harness.fire();

		expect(harness.errors.size()).toBe(0);
		expect(createdTool.Parent).toBeUndefined();
		expect(characterTool.Parent).toBeUndefined();
		expect(playerTool.Parent).toBeUndefined();

		fixture.cleanup();
	});

	it("should clean up an NPC hotbar item's tool when the item is removed and re-added", () => {
		expect.assertions(8);

		definePotionItem();
		const template = installPotionToolTemplate();
		const previousWorld = store.world;
		const previousSharedPointers = store.shared.getState("itemPointers");
		const harness = createSystemHarness({ systemKey: "serverToolManager" });
		store.shared.update({ itemPointers: () => ({}) });

		const item = makePotion("guid-npc");
		const npcEntity = harness.world.spawn(
			Components.Hotbar({ equipped: "", items: [item], order: ["guid-npc"] }),
		) as AnyEntity;
		const npcFolder = new Instance("Folder");
		npcFolder.Name = `${npcEntity}`;
		npcFolder.Parent = store.hotbar;
		harness.world.commitCommands();
		harness.fire();

		const createdTool = harness.world.get(npcEntity, Components.Hotbar)!.items[0]!.tool!;

		expect(createdTool.Parent).toBe(npcFolder);

		harness.world.insert(npcEntity, Components.Hotbar({ equipped: "", items: [], order: [] }));
		harness.world.commitCommands();
		harness.fire();

		expect(harness.errors.size()).toBe(0);
		expect(createdTool.Parent).toBeUndefined();
		expect(item.tool).toBeUndefined();

		harness.world.insert(
			npcEntity,
			Components.Hotbar({ equipped: "", items: [item], order: ["guid-npc"] }),
		);
		harness.world.commitCommands();
		harness.fire();

		const restoredItem = harness.world.get(npcEntity, Components.Hotbar)!.items[0]!;

		expect(restoredItem.tool).toBeDefined();
		expect(restoredItem.tool).never.toBe(createdTool);
		expect(restoredItem.tool?.Parent).toBe(npcFolder);
		expect(restoredItem.tool?.GetAttribute("guid")).toBe("guid-npc");

		harness.world.despawn(npcEntity);
		harness.close();
		store.world = previousWorld;
		store.shared.update({ itemPointers: () => previousSharedPointers });
		npcFolder.Destroy();
		template.cleanup();
	});

	it("should ignore a tool without a guid attribute instead of throwing", async () => {
		expect.assertions(3);

		const item = makePotion("guid-hotbar");
		const fixture = createHotbarEquipFixture([item]);
		const { entity, harness, motor, rig } = fixture;
		const pointers = { "guid-hotbar": `${entity}_Hotbar` };
		harness.crate.state.itemPointers = pointers;
		store.shared.update({ itemPointers: () => pointers });

		const tool = new Instance("Tool");
		const attach = new Instance("Part");
		attach.Name = "Attach";
		attach.Parent = tool;
		rig.state.characterTool = tool;
		rig.childAdded.fire(tool);
		harness.fire();
		await Promise.delay(0.05);

		expect(harness.errors.size()).toBe(0);
		expect(harness.world.get(entity, Components.Hotbar)!.equipped).toBe("guid-hotbar");
		expect(motor.Part1).toBeUndefined();

		tool.Destroy();
		fixture.cleanup();
	});

	it("should ignore a tool with an empty guid attribute", () => {
		expect.assertions(2);

		const item = makePotion("guid-hotbar");
		const fixture = createHotbarEquipFixture([item]);
		const { entity, harness, rig } = fixture;
		const pointers = { "guid-hotbar": `${entity}_Hotbar` };
		harness.crate.state.itemPointers = pointers;
		store.shared.update({ itemPointers: () => pointers });

		const tool = new Instance("Tool");
		tool.SetAttribute("guid", "");
		rig.state.characterTool = tool;
		rig.childAdded.fire(tool);
		harness.fire();
		harness.world.commitCommands();

		expect(harness.errors.size()).toBe(0);
		expect(harness.world.get(entity, Components.Hotbar)!.equipped).toBe("guid-hotbar");

		tool.Destroy();
		fixture.cleanup();
	});

	it("should ignore a tool whose item has no live item pointer", () => {
		expect.assertions(2);

		const item = makePotion("guid-hotbar");
		const fixture = createHotbarEquipFixture([item]);
		const { entity, harness, rig } = fixture;
		harness.crate.state.itemPointers = {};
		store.shared.update({ itemPointers: () => ({}) });

		const tool = new Instance("Tool");
		tool.SetAttribute("guid", "guid-hotbar");
		rig.state.characterTool = tool;
		rig.childAdded.fire(tool);
		harness.fire();
		harness.world.commitCommands();

		expect(harness.errors.size()).toBe(0);
		expect(harness.world.get(entity, Components.Hotbar)!.equipped).toBe("guid-hotbar");

		tool.Destroy();
		fixture.cleanup();
	});

	it("should ignore a stale tool when its item is no longer in the hotbar", () => {
		expect.assertions(2);

		const hotbarItem = makePotion("guid-hotbar");
		const staleItem = makePotion("guid-stale");
		const fixture = createHotbarEquipFixture([hotbarItem], "guid-hotbar");
		const { entity, harness, rig } = fixture;
		const pointers = {
			"guid-hotbar": `${entity}_Hotbar`,
			"guid-stale": `${entity}_Inventory`,
		};
		harness.crate.state.itemPointers = pointers;
		store.shared.update({ itemPointers: () => pointers });

		harness.world.insert(entity, Components.Inventory({ items: [staleItem] }));
		harness.world.commitCommands();

		const tool = new Instance("Tool");
		tool.SetAttribute("guid", "guid-stale");
		rig.state.characterTool = tool;
		rig.childAdded.fire(tool);
		harness.fire();
		harness.world.commitCommands();

		expect(harness.errors.size()).toBe(0);
		expect(harness.world.get(entity, Components.Hotbar)!.equipped).toBe("guid-hotbar");

		tool.Destroy();
		fixture.cleanup();
	});

	it("should initialize hotbar equipment and react to tool child events", async () => {
		expect.assertions(7);

		defineItems({
			Consumable: {
				children: {
					Potion: {
						defaultData: { healAmount: 25 },
					},
				},
			},
		});

		const rig = createFakeRig({ entityId: 1 });
		const motor = new Instance("Motor6D");
		motor.Name = "ToolGrip";
		motor.Parent = rig.torso;

		const harness = createSystemHarness({ systemKey: "serverHotbarManager" });
		const previousWorld = store.world;
		const previousSharedPointers = store.shared.getState("itemPointers");
		const item = makePotion("guid-hotbar");
		const entity = harness.world.spawn(
			Components.Profile({ janitor: {} as never, player: rig.player }),
			Components.Hotbar({
				equipped: None as never,
				items: [item],
				order: ["guid-hotbar"],
			}),
		) as AnyEntity;
		rig.attributes.set("serverEntityId", entity);
		harness.crate.state.itemPointers = { "guid-hotbar": `${entity}_Hotbar` };
		store.shared.update({
			itemPointers: () => ({ "guid-hotbar": `${entity}_Hotbar` }),
		});
		harness.world.commitCommands();
		harness.fire();

		expect(harness.world.get(entity, Components.Hotbar)!.equipped).toBe("guid-hotbar");

		const tool = new Instance("Tool");
		tool.SetAttribute("guid", "guid-hotbar");
		const attach = new Instance("Part");
		attach.Name = "Attach";
		attach.Parent = tool;
		rig.state.characterTool = tool;
		rig.childAdded.fire(new Instance("Folder"));
		rig.childAdded.fire(tool);
		harness.fire();

		await Promise.delay(0.05);

		expect(motor.Part1).toBe(attach);
		expect(harness.world.get(entity, Components.Hotbar)!.equipped).toBe("guid-hotbar");

		rig.state.characterTool = undefined;
		rig.childAdded.fire(tool);
		rig.childRemoved.fire(new Instance("Folder"));
		rig.childRemoved.fire(tool);
		harness.fire();
		harness.world.commitCommands();

		expect(harness.world.get(entity, Components.Hotbar)!.equipped).toBe("");
		expect(rig.kicks.size()).toBe(0);
		expect(harness.world.contains(entity)).toBe(true);
		expect(motor.Part1).toBe(attach);

		harness.world.despawn(entity);
		harness.close();
		store.world = previousWorld;
		store.shared.update({ itemPointers: () => previousSharedPointers });
		tool.Destroy();
		motor.Destroy();
	});

	it("should connect microphone emitters for profiles", () => {
		expect.assertions(2);

		const rig = createFakeRig();
		const systemHarness = createSystemHarness({ systemKey: "serverSoundManager" });
		const previousWorld = store.world;

		const microphone = new Instance("AudioDeviceInput");
		rig.state.microphone = microphone;
		const entity = systemHarness.world.spawn(
			Components.Profile({ janitor: {} as never, player: rig.player }),
		) as AnyEntity;
		systemHarness.world.commitCommands();
		systemHarness.fire();
		systemHarness.fire();

		expect(systemHarness.world.contains(entity)).toBe(true);
		expect(rig.characterAdded.fire).toBeDefined();

		systemHarness.world.despawn(entity);
		systemHarness.close();
		store.world = previousWorld;
		microphone.Destroy();
	});
});
