import { Components } from "@lisachandra/matter/components";
import type { ChangeRecord, Item } from "@lisachandra/matter/components";
import type { ValidItemPath } from "@lisachandra/matter/items";
import type { ItemComponent } from "@lisachandra/matter/utils/item/pointers";
import { foldItemPointers } from "@lisachandra/matter/utils/item/pointers";
import { describe, expect, it } from "@rbxts/jest-globals";
import type { AnyEntity } from "@rbxts/matter";

const potionPath = ["Consumable", "Potion"] as unknown as ValidItemPath;

function potion(guid: string, amount = 1): Item {
	return { amount, data: { healAmount: 25 }, guid, id: potionPath };
}

function removedInventory(guid: string): ChangeRecord<ItemComponent> {
	return {
		new: Components.Inventory({ items: [] }),
		old: Components.Inventory({ items: [potion(guid)] }),
	};
}

describe("item pointer fold", () => {
	it("should add a pointer for an added item without mutating the input", () => {
		expect.assertions(3);

		const pointers = {};
		const entityId = 1 as AnyEntity;
		const result = foldItemPointers(
			pointers,
			entityId,
			"Inventory",
			{ new: Components.Inventory({ items: [potion("g1")] }) },
			false,
		);

		expect(result).toEqual({ g1: "1_Inventory" });
		expect(pointers).toEqual({});
		expect(result).never.toBe(pointers);
	});

	it("should clear a removed item's pointer only while it still names the changed component", () => {
		expect.assertions(2);

		const entityId = 1 as AnyEntity;
		const record = removedInventory("g1");

		expect(
			foldItemPointers(
				{ g1: "1_Inventory", g2: "2_Inventory" },
				entityId,
				"Inventory",
				record,
				false,
			),
		).toEqual({ g2: "2_Inventory" });

		// A move processed before this old container's record already re-pointed the item.
		expect(foldItemPointers({ g1: "2_Hotbar" }, entityId, "Inventory", record, false)).toEqual({
			g1: "2_Hotbar",
		});
	});

	it("should re-point an item moved between containers regardless of component-change order", () => {
		expect.assertions(2);

		const source = removedInventory("g1");
		const destination: ChangeRecord<ItemComponent> = {
			new: Components.Hotbar({
				equipped: "",
				items: [potion("g1")],
				order: [],
			}),
		};
		const pointers = { g1: "1_Inventory" };

		const sourceFirst = foldItemPointers(
			foldItemPointers(pointers, 1 as AnyEntity, "Inventory", source, false),
			2 as AnyEntity,
			"Hotbar",
			destination,
			false,
		);
		const destinationFirst = foldItemPointers(
			foldItemPointers(pointers, 2 as AnyEntity, "Hotbar", destination, false),
			1 as AnyEntity,
			"Inventory",
			source,
			false,
		);

		expect(sourceFirst).toEqual({ g1: "2_Hotbar" });
		expect(destinationFirst).toEqual({ g1: "2_Hotbar" });
	});

	it("should preserve moved ground-item pointers and clear non-moved ones on removal", () => {
		expect.assertions(2);

		const entityId = 1 as AnyEntity;
		const pointers = { g1: "1" };
		const movedRecord: ChangeRecord<ItemComponent> = {
			old: Components.Items({
				items: [potion("g1")],
				model: new Instance("Model"),
				moved: true,
			}),
		};
		const unmovedRecord: ChangeRecord<ItemComponent> = {
			old: Components.Items({
				items: [potion("g1")],
				model: new Instance("Model"),
			}),
		};

		expect(foldItemPointers(pointers, entityId, "Items", movedRecord, false)).toEqual(pointers);
		expect(foldItemPointers(pointers, entityId, "Items", unmovedRecord, false)).toEqual({});
	});

	it("should honor the caller's removed-pointer policy", () => {
		expect.assertions(2);

		const entityId = 1 as AnyEntity;
		const pointers = { g1: "1_Inventory" };
		const record: ChangeRecord<ItemComponent> = {
			old: Components.Inventory({ items: [potion("g1")] }),
		};

		expect(foldItemPointers(pointers, entityId, "Inventory", record, true)).toBe(pointers);
		expect(foldItemPointers(pointers, entityId, "Inventory", record, false)).toEqual({});
	});
});
