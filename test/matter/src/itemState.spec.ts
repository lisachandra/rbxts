import { store } from "@lisachandra/core/store";
import { Components } from "@lisachandra/matter/components";
import { defineItems } from "@lisachandra/matter/items";
import type { ValidItemPath } from "@lisachandra/matter/items";
import { createItem } from "@lisachandra/matter/utils/item/lookup";
import {
	addItem,
	findNearestItem,
	getEquippedItemWithId,
	getItemFromGUID,
	getItemWithIdFromGUID,
	setItemData,
} from "@lisachandra/matter/utils/item/state";
import { beforeEach, describe, expect, it } from "@rbxts/jest-globals";
import { type AnyEntity, World } from "@rbxts/matter";

const potionPath = ["Consumable", "Potion"] as unknown as ValidItemPath;
const rockPath = ["Consumable", "Rock"] as unknown as ValidItemPath;

function positionedModel(position: Vector3): Model {
	const model = new Instance("Model");
	const part = new Instance("Part");
	part.Size = new Vector3(1, 1, 1);
	part.Parent = model;
	model.PrimaryPart = part;
	model.PivotTo(new CFrame(position));
	return model;
}

function potion(guid: string) {
	return { amount: 1, data: { healAmount: 25 }, guid, id: potionPath };
}

function rock(guid: string) {
	return { amount: 1, data: {}, guid, id: rockPath };
}

describe("item state helpers", () => {
	let world: World;

	beforeEach(() => {
		defineItems({
			Consumable: {
				children: {
					Potion: {
						defaultData: { healAmount: 25 },
					},
					Rock: {
						defaultData: {},
					},
				},
			},
		});

		world = new World();
		(store as never as { world: World }).world = world;
	});

	it("should add an item to a player inventory and merge duplicate stacks", () => {
		expect.assertions(2);

		const entity = world.spawn(Components.Inventory({ items: [] })) as AnyEntity;

		const first = {
			amount: 1,
			data: { healAmount: 25 },
			guid: "guid-a",
			id: potionPath,
		};
		addItem(world, entity, "Inventory", first);

		expect(world.get(entity, Components.Inventory)!.items).toEqual([first]);

		const second = {
			amount: 2,
			data: { healAmount: 50 },
			guid: "guid-b",
			id: potionPath,
		};
		addItem(world, entity, "Inventory", second);

		// Same id stacks: keep first item, bump its amount by the second's amount.
		expect(world.get(entity, Components.Inventory)!.items[0]!.amount).toBe(3);
	});

	it("should update item data through world state", () => {
		expect.assertions(2);

		const entity = world.spawn(Components.Inventory({ items: [] })) as AnyEntity;
		const item = { ...createItem(potionPath, { healAmount: 25 }), guid: "guid-set" };
		addItem(world, entity, "Inventory", item);

		const component = world.get(entity, Components.Inventory)!;
		const updated = setItemData(world, entity, component, item, { healAmount: 99 });

		expect((updated.data as { healAmount: number }).healAmount).toBe(99);
		expect(
			(world.get(entity, Components.Inventory)!.items[0]!.data as { healAmount: number })
				.healAmount,
		).toBe(99);
	});

	it("should return undefined for unknown guids and empty worlds", () => {
		expect.assertions(2);

		expect(getItemFromGUID(world, "missing-guid")).toBeUndefined();
		expect(findNearestItem(world, potionPath, undefined as unknown as Model)).toBeUndefined();
	});

	it("should find a matching item by guid and id path and resolve the equipped item", () => {
		expect.assertions(3);

		const potionA = { amount: 1, data: { healAmount: 25 }, guid: "guid-a", id: potionPath };
		const potionB = { amount: 1, data: { healAmount: 25 }, guid: "guid-b", id: potionPath };

		const byGuid = getItemWithIdFromGUID(world, "guid-b", potionPath, [potionA, potionB]);

		expect(byGuid?.guid).toBe("guid-b");

		const notFound = getItemWithIdFromGUID(world, "guid-c", potionPath, [potionA, potionB]);

		expect(notFound).toBeUndefined();

		const entity = world.spawn(
			Components.Hotbar({ equipped: "guid-b", items: [potionA, potionB], order: ["guid-b"] }),
		) as AnyEntity;
		const equipped = getEquippedItemWithId(world, entity, potionPath);

		expect(equipped?.guid).toBe("guid-b");
	});

	describe("findNearestItem", () => {
		it("should find a ground entity when the matching item is not first", () => {
			expect.assertions(3);

			const gameObject = positionedModel(new Vector3(0, 0, 0));
			const groundModel = positionedModel(new Vector3(10, 0, 0));
			const ground = world.spawn(
				Components.Items({
					items: [potion("g-potion"), rock("g-rock")],
					model: groundModel,
				}),
			) as AnyEntity;

			const result = findNearestItem(world, rockPath, gameObject);

			expect(result?.entityId).toBe(ground);
			expect(result?.magnitude).toBe(10);
			expect(result?.position).toEqual(new Vector3(10, 0, 0));
		});

		it("should skip ground entities whose items do not match the target", () => {
			expect.assertions(1);

			const gameObject = positionedModel(new Vector3(0, 0, 0));
			world.spawn(
				Components.Items({
					items: [potion("g-single")],
					model: positionedModel(new Vector3(5, 0, 0)),
				}),
			);
			world.spawn(
				Components.Items({
					items: [potion("g-pair-a"), potion("g-pair-b")],
					model: positionedModel(new Vector3(6, 0, 0)),
				}),
			);

			expect(findNearestItem(world, rockPath, gameObject)).toBeUndefined();
		});

		it("should skip a moved ground entity even when a later item matches", () => {
			expect.assertions(1);

			const gameObject = positionedModel(new Vector3(0, 0, 0));
			world.spawn(
				Components.Items({
					items: [potion("g-potion"), rock("g-rock")],
					model: positionedModel(new Vector3(5, 0, 0)),
					moved: true,
				}),
			);

			expect(findNearestItem(world, rockPath, gameObject)).toBeUndefined();
		});

		it("should skip ground entities already in knownPoints and return the nearest remaining match", () => {
			expect.assertions(3);

			const gameObject = positionedModel(new Vector3(0, 0, 0));
			const knownModel = positionedModel(new Vector3(5, 0, 0));
			const known = world.spawn(
				Components.Items({ items: [rock("g-known")], model: knownModel }),
			) as AnyEntity;
			const farModel = positionedModel(new Vector3(20, 0, 0));
			const far = world.spawn(
				Components.Items({ items: [rock("g-far")], model: farModel }),
			) as AnyEntity;
			const knownPoints = { [known]: knownModel.GetPivot().Position } as Record<
				AnyEntity,
				Vector3
			>;

			const result = findNearestItem(world, rockPath, gameObject, knownPoints);

			expect(result?.entityId).toBe(far);
			expect(result?.magnitude).toBe(20);
			expect(result?.position).toEqual(new Vector3(20, 0, 0));
		});

		it("should choose the nearest matching ground entity", () => {
			expect.assertions(3);

			const gameObject = positionedModel(new Vector3(0, 0, 0));
			const near = world.spawn(
				Components.Items({
					items: [rock("g-near")],
					model: positionedModel(new Vector3(5, 0, 0)),
				}),
			) as AnyEntity;
			world.spawn(
				Components.Items({
					items: [rock("g-far")],
					model: positionedModel(new Vector3(20, 0, 0)),
				}),
			);

			const result = findNearestItem(world, rockPath, gameObject);

			expect(result?.entityId).toBe(near);
			expect(result?.magnitude).toBe(5);
			expect(result?.position).toEqual(new Vector3(5, 0, 0));
		});
	});
});
