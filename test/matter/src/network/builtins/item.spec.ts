import {
	createItemListSerializer,
	InMemoryCodecStateReader,
	type ItemData,
} from "@lisachandra/matter";
import type { Item } from "@lisachandra/matter/components";
import { defineItems } from "@lisachandra/matter/items";
import type { ValidItemPath } from "@lisachandra/matter/items";
import { describe, expect, it } from "@rbxts/jest-globals";
import { component } from "@rbxts/matter";

const missingSerdesPath = ["MissingSerdes", "Leaf"] as unknown as ValidItemPath;

defineItems({
	MissingSerdes: {
		children: {
			Leaf: { defaultData: { weight: 1 } },
		},
	},
});

const TestListComponent = component<{ items: Array<Item> }>("ItemSerdesTestList", { items: [] });

interface TestPayload {
	items: Array<ItemData>;
}
interface TestComponent {
	items: Array<Item>;
}

function makeItem(
	id: ValidItemPath,
	data: Record<string, unknown>,
	amount = 1,
	guid = "guid-1",
): Item {
	return {
		amount,
		data: data as Item["data"],
		guid,
		id,
		tool: undefined,
	} as unknown as Item;
}

function serializeList(items: Array<Item>, reader: InMemoryCodecStateReader): TestPayload {
	const serializer = createItemListSerializer<TestComponent, TestPayload>(undefined, reader);
	return serializer(
		{ new: TestListComponent({ items }) },
		1 as never,
		400 as never,
		false,
		true,
	) as TestPayload;
}

describe("item replication serdes lookup", () => {
	it("should halt with a missing-SerDes error when serializing a leaf with defaultData and no SerDes", () => {
		expect.assertions(1);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1 });

		expect(() => serializeList([makeItem(missingSerdesPath, { weight: 1 })], reader)).toThrow(
			"Missing SerDes for item path (MissingSerdes.Leaf)",
		);
	});
});
