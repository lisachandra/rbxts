import { Components } from "@lisachandra/matter/components";
import type { Item } from "@lisachandra/matter/components";
import type { ValidItemPath } from "@lisachandra/matter/items";
import { getItemFromGUID, moveItem, removeItem } from "@lisachandra/matter/utils/item/state";
import { describe, expect, it } from "@rbxts/jest-globals";
import { type AnyEntity, World } from "@rbxts/matter";

const potionPath = ["Consumable", "Potion"] as unknown as ValidItemPath;

function potion(guid: string, amount = 1): Item {
	return { amount, data: { healAmount: 25 }, guid, id: potionPath };
}

describe("item pointer state helpers", () => {
	it("should read the supplied pointer map instead of the store", () => {
		expect.assertions(6);

		const world = new World();

		const inventoryEntity = world.spawn(
			Components.Inventory({ items: [potion("g1")] }),
		) as AnyEntity;
		const pointers = { g1: `${inventoryEntity}_Inventory` };

		const found = getItemFromGUID(world, "g1", pointers);

		expect(found?.guid).toBe("g1");
		expect(getItemFromGUID(world, "g1", {})).toBeUndefined();

		const player = world.spawn(
			Components.Inventory({ items: [potion("g2")] }),
			Components.Hotbar({ equipped: "", items: [], order: [] }),
		) as AnyEntity;
		const playerPointers = { g2: `${player}_Inventory` };

		moveItem(world, player, "g2", "Hotbar", playerPointers);

		expect(world.get(player, Components.Inventory)!.items.size()).toBe(0);
		expect(world.get(player, Components.Hotbar)!.items[0]!.guid).toBe("g2");

		const container = world.spawn(Components.Inventory({ items: [potion("g3")] })) as AnyEntity;
		const removed = removeItem(world, "g3", undefined, { g3: `${container}_Inventory` });

		expect(removed?.guid).toBe("g3");
		expect(world.get(container, Components.Inventory)!.items.size()).toBe(0);
	});
});
