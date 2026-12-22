import { store } from "@lisachandra/core/store";
import { Components } from "@lisachandra/matter/components";
import { describe, expect, it } from "@rbxts/jest-globals";
import { type AnyEntity, None } from "@rbxts/matter";
import { Players } from "@rbxts/services";

import { createCrate, createSystemHarness } from "./systemHarness";

function itemOf(guid: string, tool?: unknown) {
	return {
		amount: 1,
		data: {},
		guid,
		id: ["Consumable", "Potion"] as unknown as Array<string>,
		...(tool !== undefined ? { tool } : {}),
	};
}

function getLocalPlayerBackpack(): { backpack: Backpack; created: boolean; player: Player } {
	const player = Players.LocalPlayer;
	const existing = player.FindFirstChildWhichIsA("Backpack");
	if (existing !== undefined) {
		return { backpack: existing, created: false, player };
	}

	const backpack = new Instance("Backpack");
	backpack.Parent = player;
	return { backpack, created: true, player };
}

function createGuidTool(guid: string, parent?: Instance): Tool {
	const tool = new Instance("Tool");
	tool.Name = guid;
	tool.SetAttribute("guid", guid);
	if (parent !== undefined) {
		tool.Parent = parent;
	}

	return tool;
}

describe("client item systems", () => {
	it("should update item pointers, tools and resync GUIDs", async () => {
		expect.assertions(11);

		const { backpack, created, player } = getLocalPlayerBackpack();
		const localTool = createGuidTool("g-inv", player);
		const backpackTool = createGuidTool("g-hot", backpack);
		const unmatchedTool = createGuidTool("g-other", player);

		const crate = createCrate({
			itemGUIDMap: { "g-hot": 2, "g-inv": 1, "g-remove": 3 },
			itemPointers: {},
		});
		const harness = createSystemHarness({
			crate,
			systemKey: "clientItemManager",
		});
		const previousWorld = store.world;

		const groundModel = new Instance("Model");
		const entity = harness.world.spawn(
			Components.Inventory({
				items: [itemOf("g-inv") as never, itemOf("g-missing") as never],
			}),
			Components.Hotbar({
				equipped: "",
				items: [
					itemOf("g-hot") as never,
					itemOf("g-hastool", createGuidTool("g-has")) as never,
				],
				order: ["g-hot", "g-hastool"],
			}),
		) as AnyEntity;
		const ground = harness.world.spawn(
			Components.Items({ items: [itemOf("g-ground") as never], model: groundModel }),
		) as AnyEntity;
		crate.state.playerEntityId = entity;
		harness.world.commitCommands();
		harness.fire();

		const inventoryItems = harness.world.get(entity, Components.Inventory)!.items;
		const hotbarItems = harness.world.get(entity, Components.Hotbar)!.items;
		const pointers = crate.state.itemPointers as Record<string, string>;

		expect(inventoryItems[0]!.tool).toBe(localTool);
		expect(inventoryItems[1]!.tool).toBeUndefined();
		expect(hotbarItems[0]!.tool).toBe(backpackTool);
		expect(pointers["g-inv"]).toBe(`${entity}_Inventory`);
		expect(pointers["g-hot"]).toBe(`${entity}_Hotbar`);
		expect(pointers["g-ground"]).toBe(`${ground}`);

		harness.world.insert(
			entity,
			Components.Inventory({
				items: [itemOf("g-missing") as never, itemOf("g-new") as never],
			}),
		);
		harness.world.insert(
			ground,
			Components.Items({
				items: [itemOf("g-ground") as never, itemOf("g-ground-2") as never],
				model: groundModel,
			}),
		);
		harness.world.commitCommands();
		harness.fire();

		const updatedPointers = crate.state.itemPointers as Record<string, string>;

		expect(updatedPointers["g-new"]).toBe(`${entity}_Inventory`);
		expect(updatedPointers["g-ground-2"]).toBe(`${ground}`);

		harness.messaging.dispatch("client", 5, "g-inv");
		harness.fire();

		const guidMap = crate.state.itemGUIDMap as Record<string, number>;

		expect(guidMap["g-inv"]).toBeUndefined();
		expect(guidMap["g-hot"]).toBe(2);

		crate.state.playerEntityId = undefined;
		harness.fire();
		harness.world.despawn(entity);
		harness.world.despawn(ground);
		harness.close();
		store.world = previousWorld;
		groundModel.Destroy();
		localTool.Destroy();
		backpackTool.Destroy();
		unmatchedTool.Destroy();
		if (created) {
			backpack.Destroy();
		}

		expect(player).toBe(Players.LocalPlayer);
	});

	it("should synchronize the equipped tool with hotbar and humanoid state", async () => {
		expect.assertions(7);

		const { backpack, created, player } = getLocalPlayerBackpack();
		const character = new Instance("Model");
		character.Parent = player;
		const rootPart = new Instance("Part");
		rootPart.Name = "HumanoidRootPart";
		rootPart.Parent = character;
		const humanoid = new Instance("Humanoid");
		humanoid.Parent = character;
		const torso = new Instance("Part");
		torso.Name = "Torso";
		torso.Parent = character;
		const motor = new Instance("Motor6D");
		motor.Name = "ToolGrip";
		motor.Parent = torso;
		const attach = new Instance("Part");
		attach.Name = "Attach";
		const tool = createGuidTool("g-tool", character);
		attach.Parent = tool;
		const previousCharacter = player.Character;
		player.Character = character;

		expect(humanoid.RootPart).toBe(rootPart);

		const crate = createCrate({ playerEntityId: 0 });
		const harness = createSystemHarness({
			crate,
			systemKey: "clientToolManager",
		});
		const previousWorld = store.world;
		const previousPointers = store.shared.getState("itemPointers");

		const entity = harness.world.spawn(
			Components.Hotbar({
				equipped: "g-tool",
				items: [itemOf("g-tool", tool) as never],
				order: ["g-tool"],
			}),
		) as AnyEntity;
		crate.state.playerEntityId = entity;
		crate.state.itemPointers = { "g-tool": `${entity}_Hotbar` };
		store.shared.update({
			itemPointers: () => ({ "g-tool": `${entity}_Hotbar` }),
		});
		await Promise.delay(0.02);
		harness.world.commitCommands();
		harness.fire();

		expect(motor.Part1).toBe(attach);

		// Re-parenting the tool off the character reaches the equip path.
		tool.Parent = backpack;
		harness.fire();

		expect(harness.errors.size()).toBe(0);

		const emptyEquipped = harness.world.spawn(
			Components.Hotbar({
				equipped: None as never,
				items: [],
				order: [],
			}),
		) as AnyEntity;
		crate.state.playerEntityId = emptyEquipped;
		harness.world.commitCommands();
		harness.fire();

		expect(harness.errors.size()).toBe(0);
		expect(harness.world.contains(emptyEquipped)).toBe(true);

		player.Character = undefined as never;
		harness.fire();

		expect(harness.errors.size()).toBe(0);
		expect(harness.world.contains(emptyEquipped)).toBe(true);

		harness.world.despawn(entity);
		harness.world.despawn(emptyEquipped);
		harness.close();
		store.world = previousWorld;
		store.shared.update({ itemPointers: () => previousPointers });
		player.Character = previousCharacter;
		character.Destroy();
		torso.Destroy();
		rootPart.Destroy();
		motor.Destroy();
		attach.Destroy();
		tool.Destroy();
		if (created) {
			backpack.Destroy();
		}
	});
});
