import Log from "@rbxts/log";
import type { AnyEntity, World } from "@rbxts/matter";
import { HttpService, Workspace } from "@rbxts/services";
import { removeValue } from "@rbxts/sift/Array";

import type { Item } from "../../components";
import { Components } from "../../components";
import type { ValidItemPath } from "../../items/definitions";
import type { ItemContainer, ItemHierarchyIds } from "../../items/types";
import { storedItemPointers } from "./legacyPointers";
import { getItemModel, isSameId } from "./lookup";
import { getHeldItem, isValidItemAmount } from "./mutation";
import type { ItemPointers } from "./pointers";

/**
 * Adds an item to either the hotbar or inventory. If an item with the same ID exists, it increments
 * the amount.
 *
 * @template P
 * @param world - The Matter world instance.
 * @param entityId - The ID of the entity in the world.
 * @param location - The location to add the item to ("Hotbar" or "Inventory").
 * @param itemToAdd - The item to add.
 */
export function addItem<P extends ValidItemPath>(
	world: World,
	entityId: AnyEntity,
	location: "Hotbar" | "Inventory",
	itemToAdd: Item<P>,
): void {
	const component = world.get(entityId, Components[location])! as ItemContainer;

	for (const item of component.items) {
		if (!isSameId(item.id, itemToAdd.id)) {
			continue;
		}

		world.insert(
			entityId,
			component.patch({
				items: [
					...component.items.map((existingItem) => {
						return existingItem.id === item.id
							? {
									...existingItem,
									amount: existingItem.amount + itemToAdd.amount,
								}
							: existingItem;
					}),
				],
			}),
		);

		return;
	}

	world.insert(
		entityId,
		component.patch({
			items: [...component.items, itemToAdd],
		}),
	);
}

/**
 * Retrieves an item by its GUID.
 *
 * @template P
 * @param world - The Matter world instance.
 * @param guid - The GUID of the item.
 * @param itemPointers - The owning GUID-to-pointer map; omitted only by legacy callers.
 * @returns The matching item, or undefined when the pointer is missing or malformed, its entity or
 *   claimed container is gone, or that container lacks the requested GUID.
 */
export function getItemFromGUID<P extends ValidItemPath>(
	world: World,
	guid: string,
	itemPointers?: ItemPointers,
): N<Item<P>> {
	const pointers = itemPointers ?? storedItemPointers();
	return getHeldItem(world, pointers, guid)?.item as N<Item<P>>;
}

/**
 * Retrieves an item by its ID path from a specific location (hotbar or inventory).
 *
 * @template P
 * @param world - The Matter world instance.
 * @param entityId - The ID of the entity in the world.
 * @param location - The location ("Hotbar" or "Inventory").
 * @param id - The item's ID path.
 * @returns The item if found, undefined otherwise.
 */
export function getItemFromId<P extends ValidItemPath>(
	world: World,
	entityId: AnyEntity,
	location: "Hotbar" | "Inventory",
	id: P,
): N<Item<P>> {
	const component = world.get(entityId, Components[location]) as ItemContainer;

	/*
	 * Compare by explicit index against a concretely-typed `Item`: reading `item.id[index]` directly
	 * inside the generic signature makes rbxtsc emit a 0-based table read, which never matches.
	 */
	return component.items.find((item) => {
		const itemId: ReadonlyArray<string> = item.id;
		return id.every((key, index) => itemId[index] === key);
	}) as Item<P>;
}

/**
 * Retrieves an item by its GUID and ID path from an array of items.
 *
 * @template P, U
 * @param _world - The Matter world instance.
 * @param guid - The GUID of the item.
 * @param id - The ID path of the item.
 * @param items - The array of items to search.
 * @param _excludeParent - If true, excludes the parent ID from the type returned (has no effect on
 *   runtime).
 * @returns The matching item, or undefined if not found.
 */
export function getItemWithIdFromGUID<P extends ValidItemPath, U extends N<boolean>>(
	_world: World,
	guid: N<string>,
	id: P,
	items: Array<Item>,
	_excludeParent?: U,
): N<Item<ItemHierarchyIds<P, U>>> {
	if (guid === undefined || id[0] === undefined) {
		return undefined;
	}

	return items.find((item): item is Item<ItemHierarchyIds<P, U>> => {
		return item.guid === guid && id.every((key, index) => item.id[index] === key);
	});
}
/**
 * Moves an item between an entity's inventory and hotbar, or from a ground entity's `Items`
 * component. A ground pickup removes only the requested item and keeps sibling ground items alive;
 * picking up the last ground item marks the source moved and despawns it after the delay.
 *
 * @remarks
 *   An unresolved pointer (missing, stale, wrong container, or absent GUID) makes this a no-op. A
 *   pointer owned by another entity's Hotbar or Inventory is also left untouched; only same-entity
 *   container transfers and ground pickups are supported.
 * @param world - The Matter world instance.
 * @param entityId - The ID of the entity in the world.
 * @param guid - The GUID of the item to move.
 * @param destination - The destination container ("Hotbar" or "Inventory").
 * @param itemPointers - The owning GUID-to-pointer map; omitted only by legacy callers.
 */
export function moveItem(
	world: World,
	entityId: AnyEntity,
	guid: string,
	destination: "Hotbar" | "Inventory",
	itemPointers?: ItemPointers,
): void {
	const pointers = itemPointers ?? storedItemPointers();
	const held = getHeldItem(world, pointers, guid);
	if (held === undefined) {
		return;
	}

	const { item } = held;
	const entityIdForGuid = held.entityId;
	/*
	 * No array cast: `World.get` answers a `LuaTuple`, and casting it to a tuple type makes roblox-ts
	 * index the first return value instead of destructuring the multiple returns. That compiled to
	 * `local inventory = component[1]` and every path then dereferenced a nil inventory (#77).
	 */
	const [inventory, hotbar] = world.get(entityId, Components.Inventory, Components.Hotbar);

	if (entityIdForGuid !== entityId) {
		if (held.container !== undefined) {
			return;
		}

		const items = world.get(entityIdForGuid, Components.Items);
		const itemContainer = destination === "Inventory" ? inventory : hotbar;

		// A stale pointer is a normal race; the ground entity left before the pickup arrived.
		if (!items) {
			return;
		}

		assert(itemContainer, `Cannot move item into a ${destination} the entity does not have`);

		const remainingItems = items.items.filter((candidate) => candidate.guid !== guid);
		world.insert(entityId, itemContainer.patch({ items: [...itemContainer.items, item] }));

		if (remainingItems.size() === 0) {
			// Mark as moved and despawn the emptied ground entity afterwards.
			world.insert(entityIdForGuid, items.patch({ moved: true }));

			// Use task.delay instead of task.defer so it can be mocked in tests
			task.delay(0, () => {
				world.despawn(entityIdForGuid);
			});
		} else {
			world.insert(entityIdForGuid, items.patch({ items: remainingItems }));
		}

		return;
	}

	// Handle intra-entity transfer (between hotbar and inventory).
	assert(inventory, "Cannot move an item from an entity without an Inventory");
	assert(hotbar, "Cannot move an item from an entity without a Hotbar");

	world.insert(
		entityId,
		inventory.patch({
			items:
				destination === "Inventory"
					? [...inventory.items, item]
					: removeValue(inventory.items, item),
		}),
		hotbar.patch({
			items:
				destination === "Hotbar"
					? [...hotbar.items, item]
					: removeValue(hotbar.items, item),
		}),
	);
}
/**
 * Removes an item by GUID, optionally specifying the amount to remove.
 *
 * @remarks
 *   A provided amount must satisfy `isValidItemAmount` (at least 1; `NaN` fails the check). Invalid
 *   amounts return `undefined` before pointer lookup or any world/GUID mutation. An omitted amount
 *   removes the full stack; legal amounts above the stack are clamped to it. A whole-stack removal
 *   detaches the removed item's Tool (`Parent = undefined`), while a partial split leaves the
 *   remaining stack's Tool attached and clears the Tool reference on the split copy.
 * @param world - The Matter world instance.
 * @param guid - The GUID of the item to remove.
 * @param amount - The amount to remove (defaults to the item's full amount).
 * @param itemPointers - The owning GUID-to-pointer map; omitted only by legacy callers.
 * @returns The removed item object, or undefined when the amount is invalid or the item is not
 *   found.
 */
export function removeItem(
	world: World,
	guid: string,
	amount?: number,
	itemPointers?: ItemPointers,
): N<Item> {
	if (amount !== undefined && !isValidItemAmount(amount)) {
		return undefined;
	}

	const pointers = itemPointers ?? storedItemPointers();
	const held = getHeldItem(world, pointers, guid);
	if (held === undefined) {
		return undefined;
	}

	const targetItem = held.item;
	const component = (
		held.container !== undefined
			? world.get(held.entityId, Components[held.container])
			: world.get(held.entityId, Components.Items)
	) as ItemContainer;
	const amountToRemove =
		amount !== undefined ? math.min(amount, targetItem.amount) : targetItem.amount;
	const wholeStack = amountToRemove === targetItem.amount;
	const isOnlyGroundItem = held.container === undefined && component.items.size() === 1;

	let removedItem: N<Item>;

	if (isOnlyGroundItem && wholeStack) {
		world.despawn(held.entityId);
		removedItem = targetItem;
	} else {
		const newItems = wholeStack
			? component.items.filter((item) => item.guid !== guid)
			: component.items.map((item) =>
					item.guid === guid ? { ...item, amount: item.amount - amountToRemove } : item,
				);

		removedItem = wholeStack
			? targetItem
			: {
					...targetItem,
					amount: amountToRemove,
					guid: HttpService.GenerateGUID(false),
				};

		world.insert(
			held.entityId,
			component.patch({
				items: newItems,
			}),
		);
	}

	if (wholeStack) {
		if (removedItem?.tool) {
			removedItem.tool.Parent = undefined;
		}
	} else if (removedItem) {
		/*
		 * The remaining stack keeps its attached Tool; the split copy must not share that reference
		 * or detach the live Tool.
		 */
		removedItem.tool = undefined;
	}

	return removedItem;
}

/**
 * Sets data for a specific item within an entity's item component.
 *
 * @template T
 * @param world - The Matter world instance.
 * @param entityId - The ID of the entity in the world.
 * @param component - The item component.
 * @param itemToSet - The item to modify.
 * @param data - The new data to set on the item.
 * @returns The updated item.
 */
export function setItemData<T extends Item>(
	world: World,
	entityId: AnyEntity,
	component: ItemContainer,
	itemToSet: T,
	data: Partial<T["data"]>,
): Item<T["id"]> {
	const newItem = {
		...itemToSet,
		data: { ...itemToSet.data, ...data },
	};

	const index = component.items.findIndex((item) => item.guid === itemToSet.guid);
	const newItems = [...component.items];
	newItems[index] = newItem;

	world.insert(
		entityId,
		component.patch({
			items: newItems,
		}),
	);

	return newItem;
}
/**
 * Spawns an item into the workspace.
 *
 * @template P
 * @param world - The Matter world instance.
 * @param item - The item to spawn.
 * @param cf - The CFrame to spawn the item at.
 * @returns The entity ID of the spawned item.
 */
export function spawnItem<P extends ValidItemPath>(
	world: World,
	item: Item<P>,
	cf: CFrame,
): AnyEntity {
	const model = getItemModel(item.id)?.Clone();

	if (!model) {
		Log.Fatal("spawnItem(): Model not found");
	}

	const entityId = world.spawn(
		Components.Items({
			items: [item],
			model,
		}),
		Components.Stream({
			container: Workspace.Items,
			value: "out",
		}),
	);

	model.PivotTo(cf);
	model.SetAttribute("serverEntityId", entityId);

	model.Name = item.guid;
	model.Parent = Workspace.Items;

	return entityId;
}
/**
 * Finds the nearest item matching a target item ID within the world.
 *
 * Iterates through all entities with an `Items` component, checks every item on each entity, and
 * returns the closest entity holding an item that matches the target item ID, excluding entities
 * that have been moved or are already known.
 *
 * @param world - The Matter world instance to query.
 * @param targetItemId - The item ID path to search for.
 * @param gameObject - The model to measure distance from.
 * @param knownPoints - Optional map of entity IDs to positions that should be excluded from the
 *   search.
 * @returns The nearest matching entity's entity ID, magnitude (distance), and position, or
 *   `undefined` if none found.
 */
export function findNearestItem(
	world: World,
	targetItemId: ReadonlyArray<string>,
	gameObject: Model,
	knownPoints?: Record<AnyEntity, Vector3>,
):
	| undefined
	| {
			entityId: AnyEntity;
			magnitude: number;
			position: Vector3;
	  } {
	let nearestItem:
		| undefined
		| {
				entityId: AnyEntity;
				magnitude: number;
				position: Vector3;
		  };

	for (const [entityId, { items, model, moved }] of world.query(Components.Items)) {
		if (
			moved === true ||
			(knownPoints !== undefined && entityId in knownPoints) ||
			!items.some((item) => targetItemId.every((key, index) => item.id[index] === key))
		) {
			continue;
		}

		const position = model.GetPivot().Position;
		const magnitude = gameObject.GetPivot().Position.sub(position).Magnitude;

		if (!nearestItem || magnitude < nearestItem.magnitude) {
			nearestItem = { entityId, magnitude, position };
		}
	}

	return nearestItem;
}

/**
 * Retrieves the equipped item from an entity's hotbar that matches a specific item ID.
 *
 * @param world - The Matter world instance.
 * @param entityId - The ID of the entity to query.
 * @param id - The item ID path to match against the equipped item.
 * @returns The matching equipped `Item`, or `undefined` if no item is equipped or no match is
 *   found.
 */
export function getEquippedItemWithId(
	world: World,
	entityId: AnyEntity,
	id: ReadonlyArray<string>,
): Item | undefined {
	const hotbar = world.contains(entityId) ? world.get(entityId, Components.Hotbar) : undefined;

	const equippedGuid = hotbar?.equipped;
	if (!equippedGuid) {
		return undefined;
	}

	return hotbar.items.find(
		(item: Item) =>
			item.guid === equippedGuid && id.every((key, index) => item.id[index] === key),
	);
}
