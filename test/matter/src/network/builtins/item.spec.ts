import {
	createItemListDeserializer,
	createItemListSerializer,
	InMemoryCodecStateReader,
	type ItemData,
} from "@lisachandra/matter";
import type { Item } from "@lisachandra/matter/components";
import { defineItems } from "@lisachandra/matter/items";
import type { ValidItemPath } from "@lisachandra/matter/items";
import {
	getItemIdFromNumericId,
	getNumericItemIdFromId,
} from "@lisachandra/matter/utils/item/lookup";
import { describe, expect, it } from "@rbxts/jest-globals";
import { component } from "@rbxts/matter";
import createSerializer, { type u16 } from "@rbxts/serio";

const inheritedSerdes = createSerializer<{ damage?: u16 }>();
const missingSerdesPath = ["MissingSerdes", "Leaf"] as unknown as ValidItemPath;
const inheritedSerdesPath = ["InheritedSerdes", "Leaf"] as unknown as ValidItemPath;

defineItems({
	InheritedSerdes: {
		children: {
			Leaf: { defaultData: { damage: 5 } },
		},
		serdes: inheritedSerdes as never,
	},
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

function deserializeList(items: Array<ItemData>, reader: InMemoryCodecStateReader): TestComponent {
	const deserializer = createItemListDeserializer<TestPayload, TestComponent>(
		"Inventory",
		undefined,
		reader,
	);
	return deserializer({ items }, 99 as never, undefined) as TestComponent;
}

describe("item replication serdes lookup", () => {
	it("should halt with a missing-SerDes error when serializing a leaf with defaultData and no SerDes", () => {
		expect.assertions(1);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1 });

		expect(() => serializeList([makeItem(missingSerdesPath, { weight: 1 })], reader)).toThrow(
			"Missing SerDes for item path (MissingSerdes.Leaf)",
		);
	});

	it("should halt with a missing-SerDes error when deserializing a buffered payload for a leaf with no SerDes", () => {
		expect.assertions(1);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1 });
		const encoded = serializeList([makeItem(inheritedSerdesPath, { damage: 1 })], reader)
			.items[0]!;
		const missingSerdesId = getNumericItemIdFromId(missingSerdesPath)!;

		expect(() => deserializeList([{ ...encoded, id: missingSerdesId }], reader)).toThrow(
			"Missing SerDes for item path (MissingSerdes.Leaf)",
		);
	});

	it("should use an ancestor SerDes when a leaf defines none", () => {
		expect.assertions(2);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1 });
		const serialized = serializeList([makeItem(inheritedSerdesPath, { damage: 7 })], reader);
		const serializedItem = serialized.items[0] as { blobs: unknown; buf?: buffer };

		expect(serializedItem.buf).toBeDefined();

		const deserialized = deserializeList(serialized.items, reader);

		expect((deserialized.items[0]!.data as { damage?: number }).damage).toBe(7);
	});

	it("should halt with a numeric-id error when serializing an item with an unknown item path", () => {
		expect.assertions(1);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1 });
		const unknownPath = ["UnknownSerdes", "Leaf"] as unknown as ValidItemPath;

		expect(() => serializeList([makeItem(unknownPath, { weight: 1 })], reader)).toThrow(
			"Numeric itemId is nil",
		);
	});

	it("should halt with a replicated-ID error when deserializing a payload with an unknown numeric item id", () => {
		expect.assertions(1);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1 });
		const encoded = serializeList([makeItem(inheritedSerdesPath, { damage: 1 })], reader)
			.items[0]!;
		let unknownId = 65535;
		while (getItemIdFromNumericId(unknownId) !== undefined) {
			unknownId -= 1;
		}

		expect(() => deserializeList([{ ...encoded, id: unknownId }], reader)).toThrow(
			"Replicated ID for Item is nil",
		);
	});
});
