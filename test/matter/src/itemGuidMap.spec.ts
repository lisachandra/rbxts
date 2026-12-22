import { deriveItemGUIDMap } from "@lisachandra/matter/utils/item/guidMap";
import { describe, expect, it } from "@rbxts/jest-globals";

describe("item GUID map derivation", () => {
	it("should keep existing ids and give new GUIDs the lowest free ids", () => {
		expect.assertions(2);

		const itemGUIDMap = { a: 0, c: 2 };
		const result = deriveItemGUIDMap(
			itemGUIDMap,
			{ a: "1_Inventory", b: "1_Inventory", c: "1_Inventory" },
			10,
		);

		expect(result).toEqual({ a: 0, b: 1, c: 2 });
		expect(itemGUIDMap).toEqual({ a: 0, c: 2 });
	});

	it("should derive free ids from the used set without a full-range scan", () => {
		expect.assertions(2);

		const itemGUIDMap = { a: 40000 };
		const itemPointers = { a: "1_Inventory", b: "1_Inventory" };
		const result = deriveItemGUIDMap(itemGUIDMap, itemPointers, 65535);

		expect(result).toEqual({ a: 40000, b: 0 });
		expect(itemGUIDMap).toEqual({ a: 40000 });
	});

	it("should return undefined without partial assignment when ids are exhausted", () => {
		expect.assertions(2);

		const itemGUIDMap = { a: 0, c: 2 };
		const itemPointers = {
			a: "1_Inventory",
			b: "1_Inventory",
			c: "1_Inventory",
			d: "1_Inventory",
		};

		expect(deriveItemGUIDMap(itemGUIDMap, itemPointers, 3)).toBeUndefined();
		expect(itemGUIDMap).toEqual({ a: 0, c: 2 });
	});
});
