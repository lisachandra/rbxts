import { store } from "@lisachandra/core/store";
import {
	Components,
	createItemListCodecRegistration,
	createItemListDeserializer,
	createItemListSerializer,
	InMemoryCodecStateReader,
	type ItemData,
	registry,
} from "@lisachandra/matter";
import type { Item } from "@lisachandra/matter/components";
import { defineItems } from "@lisachandra/matter/items";
import { getNumericItemIdFromId } from "@lisachandra/matter/utils/item/lookup";
import { beforeAll, beforeEach, describe, expect, it } from "@rbxts/jest-globals";
import { type AnyEntity, component, World } from "@rbxts/matter";
import createSerializer, { type u16 } from "@rbxts/serio";
import { Workspace } from "@rbxts/services";

/*
 * Register a test-only item hierarchy so the item ID registry and serdes tree are populated.
 * This must happen before any codec logic runs, and must share the same module instance as the
 * codecs (achieved by importing `@lisachandra/matter/items`).
 */
/*
 * Optional fields exercise the partial-delta encoding path: a changed data key serializes without
 * its unchanged sibling, so the #110 snapshot spec can assert only the changed field reaches the
 * wire. Required-field serdes fall back to full replicated item data for changed items (covered in
 * item.spec.ts); see #125.
 */
const swordSerdes = createSerializer<{ damage?: u16; maxDurability?: u16 }>();

defineItems({
	Weapon: {
		children: {
			Sword: {
				defaultData: { damage: 10, maxDurability: 100 },
				serdes: swordSerdes as never,
			},
		},
		description: "Weapons category",
		image: "rbxassetid://123",
	},
});

/** Payload/data shape used by the test item list. */
interface TestData {
	damage: number;
	maxDurability: number;
}
/** Test component: an item list keyed under a dedicated component key. */
const TestListComponent = component<{ items: Array<Item> }>("TestList", { items: [] });

interface TestPayload {
	items: Array<ItemData>;
}
interface TestComponent {
	items: Array<Item>;
}

/** Builds a valid Sword item for tests with the widest `id` shape. */
function makeItem(data: Partial<TestData> = {}, amount = 1, guid = "guid-1"): Item {
	return {
		amount,
		data: { damage: 10, maxDurability: 100, ...data } as Item["data"],
		guid,
		id: ["Weapon", "Sword"],
		tool: undefined,
	} as unknown as Item;
}

/**
 * The numeric id the registry assigned to `Weapon.Sword`, read from the registry rather than
 * hardcoded: the allocator's counter is module-level and shared across spec files, so a literal
 * only holds for whichever file happens to run first.
 */
const SWORD_ID = getNumericItemIdFromId(["Weapon", "Sword"] as never)!;

/** Populates the shared crate's itemGUIDMap so serializer/deserializer can resolve numeric IDs. */
function seedGUIDMap(): void {
	const map = store.client.getState("itemGUIDMap");
	(map as unknown as Record<string, number>)["guid-1"] = 1;
	(map as unknown as Record<string, number>)["guid-2"] = 2;
	(map as unknown as Record<string, number>)["guid-3"] = 3;
}

describe("createItemListDeserializer", () => {
	it("should merge incoming items with existing client items and drop removed GUIDs", () => {
		expect.assertions(4);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1, "guid-2": 2 });
		const entityId = 100 as never;
		reader.setComponent(
			entityId,
			"Inventory",
			Components.Inventory({ items: [makeItem({ damage: 5 }, 1, "guid-1")] }) as never,
		);

		const deserializer = createItemListDeserializer<TestPayload, TestComponent>(
			"Inventory",
			undefined,
			reader,
		);
		const result = deserializer(
			{ items: [{ amount: 1, blobs: undefined, buf: undefined, guid: 1, id: SWORD_ID }] },
			99 as never,
			entityId,
		) as TestComponent;

		/*
		 * The incoming item id 0 (Sword) merges with the existing damaged item, preserving the
		 * existing item whose GUID was not re-sent.
		 */
		expect(result.items).toHaveLength(1);
		expect(result.items[0]!.guid).toBe("guid-1");
		expect(result.items[0]!.amount).toBe(1);
		expect((result.items[0]!.data as TestData).damage).toBe(5);
	});

	it("should strip server-removed GUIDs while preserving unsent items", () => {
		expect.assertions(3);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1, "guid-2": 2 });
		const entityId = 100 as never;
		reader.setComponent(
			entityId,
			"Inventory",
			Components.Inventory({
				items: [makeItem({ damage: 5 }, 1, "guid-1"), makeItem({}, 1, "guid-2")],
			}) as never,
		);

		const deserializer = createItemListDeserializer<TestPayload, TestComponent>(
			"Inventory",
			undefined,
			reader,
		);
		// `{ guid: 1 }` without `id` signals removal of guid-1; guid-2 is unsent and preserved.
		const result = deserializer(
			{ items: [{ guid: 1 }] },
			99 as never,
			entityId,
		) as TestComponent;

		expect(result.items).toHaveLength(1);
		expect(result.items[0]!.guid).toBe("guid-2");
		expect((result.items[0]!.data as TestData).damage).toBe(10);
	});

	it("should tolerate removal payloads when the client entity is absent", () => {
		expect.assertions(1);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1 });
		const deserializer = createItemListDeserializer<TestPayload, TestComponent>(
			"Inventory",
			undefined,
			reader,
		);
		const result = deserializer(
			{ items: [{ guid: 1 }] },
			99 as never,
			undefined,
		) as TestComponent;

		expect(result.items).toHaveLength(0);
	});

	it("should return deserialized items without error when client entity is not yet in world", () => {
		expect.assertions(2);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1, "guid-2": 2 });
		const deserializer = createItemListDeserializer<TestPayload, TestComponent>(
			"Inventory",
			undefined,
			reader,
		);
		const result = deserializer(
			{ items: [{ amount: 1, blobs: undefined, buf: undefined, guid: 1, id: SWORD_ID }] },
			99 as never,
			undefined,
		) as TestComponent;

		expect(result.items).toHaveLength(1);
		expect(result.items[0]!.guid).toBe("guid-1");
	});

	it("should deserialize items using provided CodecStateReader without accessing store", () => {
		expect.assertions(2);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1, "guid-2": 2 });
		const deserializer = createItemListDeserializer<TestPayload, TestComponent>(
			"Inventory",
			undefined,
			reader,
		);

		// Incoming numeric guid 1 maps back to guid-1 via the reader's GUID map.
		const result = deserializer(
			{ items: [{ amount: 1, blobs: undefined, buf: undefined, guid: 1, id: SWORD_ID }] },
			99 as never,
			undefined,
		) as TestComponent;

		expect(result.items).toHaveLength(1);
		expect(result.items[0]!.guid).toBe("guid-1");
	});
});

describe("createItemListSerializer", () => {
	beforeAll(() => {
		seedGUIDMap();
	});

	it("should serialize full payload on first replication and delta on subsequent replications for the same entity", () => {
		expect.assertions(3);

		const serializer = createItemListSerializer<TestComponent, TestPayload>();
		const entityId = 123 as never;

		const first = serializer(
			{
				new: TestListComponent({ items: [makeItem()] }),
				old: undefined,
			},
			1 as never,
			entityId,
			false,
			true,
		) as TestPayload;

		// First replication: full item serialized.
		expect(first.items).toHaveLength(1);
		expect(first.items[0]!).toMatchObject({ amount: 1, guid: 1, id: SWORD_ID });

		// Second replication with identical items: delta is empty.
		const second = serializer(
			{
				new: TestListComponent({ items: [makeItem()] }),
				old: TestListComponent({ items: [makeItem()] }),
			},
			1 as never,
			entityId,
			false,
			true,
		) as TestPayload;

		expect(second.items).toHaveLength(0);
	});

	it("should send the full initial item list to each viewer of the same component entity", () => {
		expect.assertions(8);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1, "guid-2": 2 });
		const serializer = createItemListSerializer<TestComponent, TestPayload>(undefined, reader);
		const entityId = 500 as never;
		const viewerA = 10 as never;
		const viewerB = 11 as never;

		const items = () => [
			makeItem({ damage: 10 }, 1, "guid-1"),
			makeItem({ damage: 20 }, 2, "guid-2"),
		];

		const aInitial = serializer(
			{ new: TestListComponent({ items: items() }) },
			viewerA,
			entityId,
			false,
			true,
		) as TestPayload;
		const bInitial = serializer(
			{ new: TestListComponent({ items: items() }) },
			viewerB,
			entityId,
			false,
			true,
		) as TestPayload;

		expect(aInitial.items.size()).toBe(2);
		expect(bInitial.items.size()).toBe(2);
		expect((bInitial.items[0] as { amount: number }).amount).toBe(1);
		expect(bInitial.items[0]!.guid).toBe(1);

		const aDelta = serializer(
			{
				new: TestListComponent({
					items: [
						makeItem({ damage: 11 }, 1, "guid-1"),
						makeItem({ damage: 20 }, 2, "guid-2"),
					],
				}),
				old: TestListComponent({ items: items() }),
			},
			viewerA,
			entityId,
			false,
			true,
		) as TestPayload;

		expect(aDelta.items.size()).toBe(1);
		expect(aDelta.items[0]!.guid).toBe(1);

		const bDelta = serializer(
			{
				new: TestListComponent({
					items: [
						makeItem({ damage: 10 }, 1, "guid-1"),
						makeItem({ damage: 21 }, 2, "guid-2"),
					],
				}),
				old: TestListComponent({ items: items() }),
			},
			viewerB,
			entityId,
			false,
			true,
		) as TestPayload;

		expect(bDelta.items.size()).toBe(1);
		expect(bDelta.items[0]!.guid).toBe(2);
	});

	it("should send only the changed item's delta after an unchanged sibling survives a prior update", () => {
		expect.assertions(6);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1, "guid-2": 2 });
		const serializer = createItemListSerializer<TestComponent, TestPayload>(undefined, reader);
		const viewer = 20 as never;
		const entityId = 501 as never;

		const initialItems = () => [
			makeItem({ damage: 10, maxDurability: 100 }, 1, "guid-1"),
			makeItem({ damage: 20, maxDurability: 100 }, 1, "guid-2"),
		];

		const initial = serializer(
			{ new: TestListComponent({ items: initialItems() }) },
			viewer,
			entityId,
			false,
			true,
		) as TestPayload;

		expect(initial.items.size()).toBe(2);

		const firstUpdateItems = () => [
			makeItem({ damage: 11, maxDurability: 100 }, 1, "guid-1"),
			makeItem({ damage: 20, maxDurability: 100 }, 1, "guid-2"),
		];
		const first = serializer(
			{
				new: TestListComponent({ items: firstUpdateItems() }),
				old: TestListComponent({ items: initialItems() }),
			},
			viewer,
			entityId,
			false,
			true,
		) as TestPayload;

		expect(first.items.size()).toBe(1);
		expect(first.items[0]!.guid).toBe(1);

		const second = serializer(
			{
				new: TestListComponent({
					items: [
						makeItem({ damage: 11, maxDurability: 100 }, 1, "guid-1"),
						makeItem({ damage: 21, maxDurability: 100 }, 1, "guid-2"),
					],
				}),
				old: TestListComponent({ items: firstUpdateItems() }),
			},
			viewer,
			entityId,
			false,
			true,
		) as TestPayload;

		expect(second.items.size()).toBe(1);
		expect(second.items[0]!.guid).toBe(2);

		const decoded = swordSerdes.deserialize({
			blobs: (second.items[0] as { blobs?: Array<defined> }).blobs,
			buf: (second.items[0] as { buf?: buffer }).buf,
		}) as Partial<TestData>;

		expect(decoded).toEqual({ damage: 21 });
	});

	it("should return a removal and reset the viewer's items when the component is removed", () => {
		expect.assertions(5);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1 });
		const serializer = createItemListSerializer<TestComponent, TestPayload>(undefined, reader);
		const viewer = 30 as never;
		const entityId = 502 as never;
		const items = () => [makeItem({ damage: 10 }, 1, "guid-1")];
		const itemListComponent = TestListComponent({ items: items() });

		const initial = serializer(
			{ new: itemListComponent },
			viewer,
			entityId,
			false,
			true,
		) as TestPayload;

		expect(initial.items.size()).toBe(1);

		const removal = serializer({ old: itemListComponent }, viewer, entityId, false, true);

		expect(removal).toBeUndefined();

		const unknownViewerRemoval = serializer(
			{ old: itemListComponent },
			99 as never,
			entityId,
			false,
			true,
		);

		expect(unknownViewerRemoval).toBeUndefined();

		const fresh = serializer(
			{ new: TestListComponent({ items: items() }) },
			viewer,
			entityId,
			false,
			true,
		) as TestPayload;

		expect(fresh.items.size()).toBe(1);
		expect(fresh.items[0]!.guid).toBe(1);
	});

	it("should skip extras hooks when returning a component removal", () => {
		expect.assertions(3);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1 });
		let extrasCalls = 0;
		const serializer = createItemListSerializer<TestComponent, TestPayload>(() => {
			extrasCalls += 1;
			return {};
		}, reader);
		const viewer = 31 as never;
		const entityId = 506 as never;
		const itemListComponent = TestListComponent({ items: [makeItem({}, 1, "guid-1")] });

		serializer({ new: itemListComponent }, viewer, entityId, false, true);

		expect(extrasCalls).toBe(1);

		const removal = serializer({ old: itemListComponent }, viewer, entityId, false, true);

		expect(removal).toBeUndefined();
		expect(extrasCalls).toBe(1);
	});

	it("should send a full item list when an entity id is reused without a prior removal", () => {
		expect.assertions(6);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1, "guid-2": 2 });
		const serializer = createItemListSerializer<TestComponent, TestPayload>(undefined, reader);
		const viewer = 40 as never;
		const entityA = 503 as never;
		const entityB = 504 as never;

		const entityAItems = () => [makeItem({ damage: 10, maxDurability: 100 }, 1, "guid-1")];
		const entityBItems = () => [makeItem({ damage: 20, maxDurability: 100 }, 1, "guid-2")];

		const aInitial = serializer(
			{ new: TestListComponent({ items: entityAItems() }) },
			viewer,
			entityA,
			false,
			true,
		) as TestPayload;

		expect(aInitial.items.size()).toBe(1);

		const bInitial = serializer(
			{ new: TestListComponent({ items: entityBItems() }) },
			viewer,
			entityB,
			false,
			true,
		) as TestPayload;

		expect(bInitial.items.size()).toBe(1);

		// A fresh entity lifetime reuses the same viewer/entity key without a removal record.
		const reused = serializer(
			{ new: TestListComponent({ items: entityAItems() }) },
			viewer,
			entityA,
			false,
			true,
		) as TestPayload;

		expect(reused.items.size()).toBe(1);
		expect(reused.items[0]!.guid).toBe(1);

		const bDelta = serializer(
			{
				new: TestListComponent({
					items: [makeItem({ damage: 21, maxDurability: 100 }, 1, "guid-2")],
				}),
				old: TestListComponent({ items: entityBItems() }),
			},
			viewer,
			entityB,
			false,
			true,
		) as TestPayload;

		expect(bDelta.items.size()).toBe(1);

		const decoded = swordSerdes.deserialize({
			blobs: (bDelta.items[0] as { blobs?: Array<defined> }).blobs,
			buf: (bDelta.items[0] as { buf?: buffer }).buf,
		}) as Partial<TestData>;

		expect(decoded).toEqual({ damage: 21 });
	});

	it("should keep amount-only updates and guid-only removals working per viewer", () => {
		expect.assertions(10);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1, "guid-2": 2 });
		const serializer = createItemListSerializer<TestComponent, TestPayload>(undefined, reader);
		const viewer = 50 as never;
		const entityId = 505 as never;
		const items = () => [
			makeItem({ damage: 10 }, 1, "guid-1"),
			makeItem({ damage: 20 }, 1, "guid-2"),
		];

		const initial = serializer(
			{ new: TestListComponent({ items: items() }) },
			viewer,
			entityId,
			false,
			true,
		) as TestPayload;

		expect(initial.items.size()).toBe(2);

		const amountItems = () => [
			makeItem({ damage: 10 }, 2, "guid-1"),
			makeItem({ damage: 20 }, 1, "guid-2"),
		];
		const amountUpdate = serializer(
			{
				new: TestListComponent({ items: amountItems() }),
				old: TestListComponent({ items: items() }),
			},
			viewer,
			entityId,
			false,
			true,
		) as TestPayload;

		expect(amountUpdate.items.size()).toBe(1);
		expect(amountUpdate.items[0]!.guid).toBe(1);
		expect((amountUpdate.items[0] as { amount: number }).amount).toBe(2);

		const unchanged = serializer(
			{
				new: TestListComponent({ items: amountItems() }),
				old: TestListComponent({ items: amountItems() }),
			},
			viewer,
			entityId,
			false,
			true,
		) as TestPayload;

		expect(unchanged.items.size()).toBe(0);

		const withoutGuid2 = () => [makeItem({ damage: 10 }, 2, "guid-1")];
		const removal = serializer(
			{
				new: TestListComponent({ items: withoutGuid2() }),
				old: TestListComponent({ items: amountItems() }),
			},
			viewer,
			entityId,
			false,
			true,
		) as TestPayload;

		expect(removal.items.size()).toBe(1);
		expect(removal.items[0]!.guid).toBe(2);
		expect("id" in removal.items[0]!).toBe(false);

		const finalAmount = serializer(
			{
				new: TestListComponent({
					items: [makeItem({ damage: 10 }, 3, "guid-1")],
				}),
				old: TestListComponent({ items: withoutGuid2() }),
			},
			viewer,
			entityId,
			false,
			true,
		) as TestPayload;

		expect(finalAmount.items.size()).toBe(1);
		expect((finalAmount.items[0] as { amount: number }).amount).toBe(3);
	});

	it("should isolate replication state between distinct entity IDs", () => {
		expect.assertions(2);

		const serializer = createItemListSerializer<TestComponent, TestPayload>();
		const entityA = 1 as never;
		const entityB = 2 as never;

		// Entity A gets full first replication.
		serializer(
			{
				new: TestListComponent({ items: [makeItem({}, 1, "guid-1")] }),
				old: undefined,
			},
			1 as never,
			entityA,
			false,
			true,
		);

		// Entity B should also get a full first replication (its own state is empty).
		const bFirst = serializer(
			{
				new: TestListComponent({ items: [makeItem({}, 1, "guid-1")] }),
				old: undefined,
			},
			1 as never,
			entityB,
			false,
			true,
		) as TestPayload;

		expect(bFirst.items).toHaveLength(1);

		// Entity A's unchanged second replication must be an empty delta.
		const aSecond = serializer(
			{
				new: TestListComponent({ items: [makeItem({}, 1, "guid-1")] }),
				old: TestListComponent({ items: [makeItem({}, 1, "guid-1")] }),
			},
			1 as never,
			entityA,
			false,
			true,
		) as TestPayload;

		expect(aSecond.items).toHaveLength(0);
	});

	it("should serialize items using provided CodecStateReader without accessing store", () => {
		expect.assertions(3);

		const reader = new InMemoryCodecStateReader({ "guid-1": 10, "guid-2": 11 });
		const serializer = createItemListSerializer<TestComponent, TestPayload>(undefined, reader);

		const first = serializer(
			{
				new: TestListComponent({ items: [makeItem({}, 1, "guid-1")] }),
				old: undefined,
			},
			1 as never,
			123 as never,
			false,
			true,
		) as TestPayload;

		expect(first.items).toHaveLength(1);
		expect(first.items[0]!.guid).toBe(10);

		const serializedItem = first.items[0] as { id: number };

		expect(serializedItem.id).toBe(SWORD_ID);
	});

	it("should thread CodecStateReader through extras hooks without accessing store", () => {
		expect.assertions(2);

		const reader = new InMemoryCodecStateReader({ "guid-9": 99 });
		const serializer = createItemListSerializer<
			TestComponent,
			TestPayload & { equipped?: number }
		>(
			(_record, _player, _entity, extraReader) => ({
				equipped: extraReader?.getItemGUIDMap()["guid-9"],
			}),
			reader,
		);

		const serialized = serializer(
			{
				new: TestListComponent({ items: [] }),
				old: undefined,
			},
			1 as never,
			77 as never,
			false,
			true,
		) as TestPayload & { equipped?: number };

		expect(serialized.equipped).toBe(99);

		const deserializer = createItemListDeserializer<
			TestPayload & { equipped?: number },
			TestComponent & { equipped?: string }
		>(
			"Inventory",
			(_data, _server, _client, extraReader) => ({
				equipped:
					extraReader?.getItemGUIDMap()["guid-9"] !== undefined ? "guid-9" : undefined,
			}),
			reader,
		);
		const result = deserializer(
			{ equipped: 99, items: [] },
			1 as never,
			undefined,
		) as TestComponent & { equipped?: string };

		expect(result.equipped).toBe("guid-9");
	});
});

describe("createItemListCodecRegistration", () => {
	it("should produce valid replication registrations compatible with registry.register", () => {
		expect.assertions(4);

		const registration = createItemListCodecRegistration<TestComponent, TestPayload>({
			component: Components.Inventory,
			componentKey: "Inventory",
			mode: "owner",
			serializeExtras: () => ({}),
		});

		expect(registration.component).toBeDefined();
		expect(registration.mode).toBe("owner");
		expect(typeIs(registration.serializer, "function")).toBe(true);
		expect(typeIs(registration.deserializer, "function")).toBe(true);
	});

	it("should clear only the matching viewer/entity snapshot when the entity cleanup callback runs", () => {
		expect.assertions(4);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1 });
		const registration = createItemListCodecRegistration<TestComponent, TestPayload>({
			component: Components.Inventory,
			componentKey: "Inventory",
			mode: "owner",
			reader,
		});
		const viewerA = 70 as never;
		const viewerB = 71 as never;
		const entityA = 600 as never;
		const entityB = 601 as never;
		const items = () => [makeItem({}, 1, "guid-1")];
		const seed = (viewer: AnyEntity, entity: AnyEntity) => {
			registration.serializer(
				{ new: TestListComponent({ items: items() }) },
				viewer,
				entity,
				false,
				true,
			);
		};
		const delta = (viewer: AnyEntity, entity: AnyEntity) =>
			registration.serializer(
				{
					new: TestListComponent({ items: items() }),
					old: TestListComponent({ items: items() }),
				},
				viewer,
				entity,
				false,
				true,
			) as TestPayload;

		seed(viewerA, entityA);
		seed(viewerA, entityB);
		seed(viewerB, entityA);

		expect(registration.cleanupEntity).toBeDefined();

		registration.cleanupEntity!(viewerA, entityA);

		expect(delta(viewerA, entityA).items.size()).toBe(1);
		expect(delta(viewerA, entityB).items.size()).toBe(0);
		expect(delta(viewerB, entityA).items.size()).toBe(0);
	});

	it("should clear all of a viewer's snapshots when the viewer cleanup callback runs", () => {
		expect.assertions(4);

		const reader = new InMemoryCodecStateReader({ "guid-1": 1 });
		const registration = createItemListCodecRegistration<TestComponent, TestPayload>({
			component: Components.Inventory,
			componentKey: "Inventory",
			mode: "owner",
			reader,
		});
		const viewerA = 72 as never;
		const viewerB = 73 as never;
		const entityA = 602 as never;
		const entityB = 603 as never;
		const items = () => [makeItem({}, 1, "guid-1")];
		const seed = (viewer: AnyEntity, entity: AnyEntity) => {
			registration.serializer(
				{ new: TestListComponent({ items: items() }) },
				viewer,
				entity,
				false,
				true,
			);
		};
		const delta = (viewer: AnyEntity, entity: AnyEntity) =>
			registration.serializer(
				{
					new: TestListComponent({ items: items() }),
					old: TestListComponent({ items: items() }),
				},
				viewer,
				entity,
				false,
				true,
			) as TestPayload;

		seed(viewerA, entityA);
		seed(viewerA, entityB);
		seed(viewerB, entityA);

		expect(registration.cleanupViewer).toBeDefined();

		registration.cleanupViewer!(viewerA);
		registration.cleanupViewer!(viewerA);
		registration.cleanupViewer!(999 as never);

		expect(delta(viewerA, entityA).items.size()).toBe(1);
		expect(delta(viewerA, entityB).items.size()).toBe(1);
		expect(delta(viewerB, entityA).items.size()).toBe(0);
	});
});

describe("inventory codec (slice 6)", () => {
	let world: World;

	beforeEach(() => {
		world = new World();
		store.world = world as never;
	});

	it("should replicate Inventory component with owner mode using the consolidated factory", () => {
		expect.assertions(3);

		const codec = registry.get("Inventory");

		expect(codec).toBeDefined();
		expect(codec!.mode).toBe("owner");

		// Serializer produces a full delta on first replication for an entity.
		const serialized = codec!.serializer!(
			{
				new: Components.Inventory({ items: [makeItem()] }),
				old: undefined,
			},
			1 as never,
			50 as never,
			false,
			true,
		) as TestPayload;

		expect(serialized.items).toHaveLength(1);
	});

	it("should merge existing world items when deserializing Inventory for an existing entity", () => {
		expect.assertions(2);

		const entityId = world.spawn(
			Components.Inventory({ items: [makeItem({ damage: 5 }, 1, "guid-1")] }),
		);
		const codec = registry.get("Inventory");

		expect(codec).toBeDefined();

		const result = codec!.deserializer!(
			{ items: [{ amount: 1, blobs: undefined, buf: undefined, guid: 1, id: SWORD_ID }] },
			99 as never,
			entityId as never,
		) as TestComponent;

		expect(result.items).toHaveLength(1);
	});
});

describe("hotbar codec (slice 7)", () => {
	beforeEach(() => {
		seedGUIDMap();
	});

	it("should correctly serialize and deserialize Hotbar equipped numeric ID alongside items", () => {
		expect.assertions(4);

		const codec = registry.get("Hotbar");

		expect(codec).toBeDefined();

		// Serializer: equipped changed from guid-1 (1) to guid-2 (2).
		const serialized = codec!.serializer!(
			{
				new: Components.Hotbar({
					equipped: "guid-2",
					items: [],
					order: [],
				}),
				old: Components.Hotbar({
					equipped: "guid-1",
					items: [],
					order: [],
				}),
			},
			1 as never,
			60 as never,
			false,
			true,
		) as HotbarResult;

		expect(serialized.equipped).toBe(2);

		// Deserializer: numeric 2 maps back to string guid-2.
		const deserialized = codec!.deserializer!(
			{ equipped: 2, items: [] },
			99 as never,
			undefined,
		) as HotbarComponentResult;

		expect(deserialized.equipped).toBe("guid-2");

		// Serializer with unchanged equipped omits the field.
		const unchanged = codec!.serializer!(
			{
				new: Components.Hotbar({
					equipped: "guid-1",
					items: [],
					order: [],
				}),
				old: Components.Hotbar({
					equipped: "guid-1",
					items: [],
					order: [],
				}),
			},
			1 as never,
			60 as never,
			false,
			true,
		) as HotbarResult;

		expect(unchanged.equipped).toBeUndefined();
	});
});

describe("items codec (slice 8)", () => {
	let world: World;

	beforeEach(() => {
		world = new World();
		store.world = world as never;
	});

	it("should replicate Items component with all mode and resolve model from Workspace.Items", () => {
		expect.assertions(3);

		const codec = registry.get("Items");

		expect(codec).toBeDefined();
		expect(codec!.mode).toBe("all");

		// Ensure a Workspace.Items folder with an attributed model exists.
		let itemsFolder = Workspace.FindFirstChild("Items") as Folder | undefined;
		if (!itemsFolder) {
			itemsFolder = new Instance("Folder");
			itemsFolder.Name = "Items";
			itemsFolder.Parent = Workspace;
		}

		const model = new Instance("Model");
		model.SetAttribute("serverEntityId", 42);
		model.Parent = itemsFolder;

		const deserialized = codec!.deserializer!(
			{ items: [] },
			42 as never,
			undefined,
		) as ItemsResult;

		expect(deserialized.model).toBe(model);
	});
});

interface HotbarResult {
	equipped?: u16;
	items: Array<ItemData>;
}
interface HotbarComponentResult {
	equipped: string;
	items: Array<Item>;
}
interface ItemsResult {
	items: Array<Item>;
	model: Model;
}
