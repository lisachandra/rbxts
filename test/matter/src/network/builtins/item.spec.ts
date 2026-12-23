import {
	Components,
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
const privateSerdes = createSerializer<{ damage?: u16; durability?: u16; secret?: u16 }>();
const requiredDeltaSerdes = createSerializer<{ damage: u16; maxDurability: u16 }>();
const requiredPrivateSerdes = createSerializer<{
	damage: u16;
	maxDurability: u16;
	secret?: u16;
}>();
const nestedAncestorPrivateKeys = ["secret"];
const nestedChildPrivateKeys = ["durability"];
const missingSerdesPath = ["MissingSerdes", "Leaf"] as unknown as ValidItemPath;
const inheritedSerdesPath = ["InheritedSerdes", "Leaf"] as unknown as ValidItemPath;
const requiredDeltaPath = ["RequiredDelta", "Blade"] as unknown as ValidItemPath;
const requiredPrivatePath = ["RequiredDeltaPrivate", "Blade"] as unknown as ValidItemPath;
const categoryPrivatePath = ["PrivateCategoryRoot", "Blades", "Dagger"] as unknown as ValidItemPath;
const categoryPublicPath = ["PrivateCategoryRoot", "Blades", "Axe"] as unknown as ValidItemPath;
const leafPrivatePath = ["PrivateLeafPrivateRoot", "Tools", "Blade"] as unknown as ValidItemPath;
const leafPublicPath = ["PrivateLeafPublicRoot", "Other", "Blade"] as unknown as ValidItemPath;
const nestedPrivatePath = ["PrivateNestedRoot", "Container", "Charm"] as unknown as ValidItemPath;
const nestedSiblingPath = [
	"PrivateNestedRoot",
	"Container",
	"Talisman",
] as unknown as ValidItemPath;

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
	RequiredDelta: {
		children: {
			Blade: {
				defaultData: { damage: 10, maxDurability: 100 },
				serdes: requiredDeltaSerdes as never,
			},
		},
	},
	RequiredDeltaPrivate: {
		children: {
			Blade: {
				defaultData: { damage: 10, maxDurability: 100, secret: 42 },
				privateKeys: ["secret"],
				serdes: requiredPrivateSerdes as never,
			},
		},
	},
	PrivateCategoryRoot: {
		children: {
			Blades: {
				children: {
					Axe: {
						defaultData: { damage: 5, durability: 50 },
						serdes: privateSerdes as never,
					},
					Dagger: {
						defaultData: { damage: 10, durability: 100 },
						privateKeys: ["durability"],
						serdes: privateSerdes as never,
					},
				},
			},
		},
	},
	PrivateLeafPrivateRoot: {
		children: {
			Tools: {
				children: {
					Blade: {
						defaultData: { damage: 7, durability: 80 },
						privateKeys: ["durability"],
						serdes: privateSerdes as never,
					},
				},
			},
		},
	},
	PrivateLeafPublicRoot: {
		children: {
			Other: {
				children: {
					Blade: {
						defaultData: { damage: 9, durability: 90 },
						serdes: privateSerdes as never,
					},
				},
			},
		},
	},
	PrivateNestedRoot: {
		children: {
			Container: {
				children: {
					Charm: {
						defaultData: { damage: 10, durability: 100, secret: 42 },
						privateKeys: nestedChildPrivateKeys,
						serdes: privateSerdes as never,
					},
					Talisman: {
						defaultData: { damage: 7, durability: 70, secret: 9 },
						serdes: privateSerdes as never,
					},
				},
				privateKeys: nestedAncestorPrivateKeys,
			},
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

interface PrivateTestData {
	damage?: number;
	durability?: number;
	secret?: number;
}

interface RequiredDeltaTestData {
	damage?: number;
	maxDurability?: number;
}

function decodePrivatePayload(serializedItem: ItemData): Partial<PrivateTestData> {
	return privateSerdes.deserialize({
		blobs: (serializedItem as { blobs?: Array<defined> }).blobs,
		buf: (serializedItem as { buf?: buffer }).buf,
	}) as Partial<PrivateTestData>;
}

function decodeRequiredDeltaPayload(serializedItem: ItemData): Partial<RequiredDeltaTestData> {
	return requiredDeltaSerdes.deserialize({
		blobs: (serializedItem as { blobs?: Array<defined> }).blobs,
		buf: (serializedItem as { buf?: buffer }).buf,
	}) as Partial<RequiredDeltaTestData>;
}

function decodeRequiredPrivatePayload(
	serializedItem: ItemData,
): RequiredDeltaTestData & { secret?: number } {
	return requiredPrivateSerdes.deserialize({
		blobs: (serializedItem as { blobs?: Array<defined> }).blobs,
		buf: (serializedItem as { buf?: buffer }).buf,
	}) as RequiredDeltaTestData & { secret?: number };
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

describe("item replication private keys", () => {
	it("should strip private keys only from the matching path and keep a category sibling's keys", () => {
		expect.assertions(2);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1, "guid-2": 2 });
		const dagger = serializeList(
			[makeItem(categoryPrivatePath, { damage: 10, durability: 100 }, 1, "guid-1")],
			reader,
		);
		const axe = serializeList(
			[makeItem(categoryPublicPath, { damage: 5, durability: 50 }, 1, "guid-2")],
			reader,
		);

		expect(decodePrivatePayload(dagger.items[0]!)).toEqual({ damage: 10 });
		expect(decodePrivatePayload(axe.items[0]!)).toEqual({ damage: 5, durability: 50 });
	});

	it("should not strip keys from an item that only shares a leaf segment with a private definition", () => {
		expect.assertions(2);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1, "guid-2": 2 });
		const privateBlade = serializeList(
			[makeItem(leafPrivatePath, { damage: 7, durability: 80 }, 1, "guid-1")],
			reader,
		);
		const publicBlade = serializeList(
			[makeItem(leafPublicPath, { damage: 9, durability: 90 }, 1, "guid-2")],
			reader,
		);

		expect(decodePrivatePayload(privateBlade.items[0]!)).toEqual({ damage: 7 });
		expect(decodePrivatePayload(publicBlade.items[0]!)).toEqual({ damage: 9, durability: 90 });
	});

	it("should strip the union of private keys from nested matching definitions", () => {
		expect.assertions(1);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1 });
		const payload = serializeList(
			[makeItem(nestedPrivatePath, { damage: 10, durability: 100, secret: 42 })],
			reader,
		);

		expect(decodePrivatePayload(payload.items[0]!)).toEqual({ damage: 10 });
	});

	it("should inherit ancestor private keys without mutating privateDefinitions entries", () => {
		expect.assertions(3);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1, "guid-2": 2 });
		serializeList(
			[makeItem(nestedPrivatePath, { damage: 10, durability: 100, secret: 42 }, 1, "guid-1")],
			reader,
		);
		const sibling = serializeList(
			[makeItem(nestedSiblingPath, { damage: 7, durability: 70, secret: 9 }, 1, "guid-2")],
			reader,
		);

		expect(decodePrivatePayload(sibling.items[0]!)).toEqual({ damage: 7, durability: 70 });
		expect(nestedAncestorPrivateKeys).toEqual(["secret"]);
		expect(nestedChildPrivateKeys).toEqual(["durability"]);
	});

	it("should round-trip public data and omit private keys from the deserialized client item", () => {
		expect.assertions(4);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1 });
		const payload = serializeList(
			[makeItem(nestedPrivatePath, { damage: 10, durability: 100, secret: 42 })],
			reader,
		);
		const clientItem = deserializeList(payload.items, reader).items[0]!;
		const data = clientItem.data as PrivateTestData;

		expect(clientItem.guid).toBe("guid-1");
		expect(data.damage).toBe(10);
		expect(data.durability).toBeUndefined();
		expect(data.secret).toBeUndefined();
	});
});

describe("item replication delta serdes", () => {
	it("should serialize a required-field item delta after a prior snapshot without throwing", () => {
		expect.assertions(7);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1 });
		const serializer = createItemListSerializer<TestComponent, TestPayload>(undefined, reader);
		const viewer = 1 as never;
		const entityId = 400 as never;
		const initialItems = () => [
			makeItem(requiredDeltaPath, { damage: 10, maxDurability: 100 }, 1, "guid-1"),
		];

		const initial = serializer(
			{ new: TestListComponent({ items: initialItems() }) },
			viewer,
			entityId,
			false,
			true,
		) as TestPayload;

		expect(initial.items).toHaveLength(1);

		const firstDelta = serializer(
			{
				new: TestListComponent({
					items: [
						makeItem(
							requiredDeltaPath,
							{ damage: 11, maxDurability: 100 },
							1,
							"guid-1",
						),
					],
				}),
				old: TestListComponent({ items: initialItems() }),
			},
			viewer,
			entityId,
			false,
			true,
		) as TestPayload;

		expect(firstDelta.items).toHaveLength(1);
		expect(firstDelta.items[0]!.guid).toBe(1);
		expect(decodeRequiredDeltaPayload(firstDelta.items[0]!)).toEqual({
			damage: 11,
			maxDurability: 100,
		});

		const secondDelta = serializer(
			{
				new: TestListComponent({
					items: [
						makeItem(
							requiredDeltaPath,
							{ damage: 12, maxDurability: 100 },
							1,
							"guid-1",
						),
					],
				}),
				old: TestListComponent({
					items: [
						makeItem(
							requiredDeltaPath,
							{ damage: 11, maxDurability: 100 },
							1,
							"guid-1",
						),
					],
				}),
			},
			viewer,
			entityId,
			false,
			true,
		) as TestPayload;

		expect(secondDelta.items).toHaveLength(1);
		expect(secondDelta.items[0]!.guid).toBe(1);
		expect(decodeRequiredDeltaPayload(secondDelta.items[0]!)).toEqual({
			damage: 12,
			maxDurability: 100,
		});
	});

	it("should round-trip a required-field item delta onto a prior client snapshot", () => {
		expect.assertions(6);

		const serverReader = new InMemoryCodecStateReader({ "guid-1": 1 });
		const serializer = createItemListSerializer<TestComponent, TestPayload>(
			undefined,
			serverReader,
		);
		const viewer = 2 as never;
		const entityId = 401 as never;
		const initialItems = [
			makeItem(requiredDeltaPath, { damage: 10, maxDurability: 100 }, 1, "guid-1"),
		];

		serializer(
			{ new: TestListComponent({ items: initialItems }) },
			viewer,
			entityId,
			false,
			true,
		);

		const delta = serializer(
			{
				new: TestListComponent({
					items: [
						makeItem(
							requiredDeltaPath,
							{ damage: 11, maxDurability: 100 },
							1,
							"guid-1",
						),
					],
				}),
				old: TestListComponent({ items: initialItems }),
			},
			viewer,
			entityId,
			false,
			true,
		) as TestPayload;

		const clientReader = new InMemoryCodecStateReader({ "guid-1": 1 });
		const clientEntityId = 99 as never;
		const clientItem = makeItem(
			requiredDeltaPath,
			{ damage: 10, maxDurability: 100, client: { local: true } },
			1,
			"guid-1",
		);
		clientReader.setComponent(
			clientEntityId,
			"Inventory",
			Components.Inventory({ items: [clientItem] }) as never,
		);

		const deserializer = createItemListDeserializer<TestPayload, TestComponent>(
			"Inventory",
			undefined,
			clientReader,
		);
		const result = deserializer(delta, 500 as never, clientEntityId) as TestComponent;
		const data = result.items[0]!.data as RequiredDeltaTestData & {
			client?: { local?: boolean };
		};

		expect(result.items).toHaveLength(1);
		expect(result.items[0]!.guid).toBe("guid-1");
		expect(result.items[0]!.amount).toBe(1);
		expect(data.damage).toBe(11);
		expect(data.maxDurability).toBe(100);
		expect(data.client).toEqual({ local: true });
	});

	it("should omit private keys when a required-field delta falls back to full item data", () => {
		expect.assertions(4);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1 });
		const serializer = createItemListSerializer<TestComponent, TestPayload>(undefined, reader);
		const viewer = 3 as never;
		const entityId = 402 as never;
		const initialItems = [
			makeItem(
				requiredPrivatePath,
				{ damage: 10, maxDurability: 100, secret: 42 },
				1,
				"guid-1",
			),
		];

		serializer(
			{ new: TestListComponent({ items: initialItems }) },
			viewer,
			entityId,
			false,
			true,
		);

		const delta = serializer(
			{
				new: TestListComponent({
					items: [
						makeItem(
							requiredPrivatePath,
							{ damage: 11, maxDurability: 100, secret: 42 },
							1,
							"guid-1",
						),
					],
				}),
				old: TestListComponent({ items: initialItems }),
			},
			viewer,
			entityId,
			false,
			true,
		) as TestPayload;

		expect(delta.items).toHaveLength(1);
		expect(delta.items[0]!.guid).toBe(1);

		const decoded = decodeRequiredPrivatePayload(delta.items[0]!);

		expect(decoded).toEqual({ damage: 11, maxDurability: 100 });
		expect(decoded.secret).toBeUndefined();
	});
});
