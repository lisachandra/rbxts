import { store } from "@lisachandra/core/store";
import type { AnyEntity } from "@rbxts/matter";

import type { Item } from "../../components";
import type { ValidItemPath } from "../../items/definitions";
import type { ItemContainer, ItemHierarchyIds } from "../../items/types";
import { storedItemPointers } from "./legacyPointers";
import * as Lookup from "./lookup";
import * as State from "./state";

/** @deprecated Use `import { getCompleteItem } from "@lisachandra/matter/utils/item/lookup"`. */
export const { getCompleteItem } = Lookup;

/** @deprecated Use `import { getNumericItemIdFromId } from "@lisachandra/matter/utils/item/lookup"`. */
export const { getNumericItemIdFromId } = Lookup;

/** @deprecated Use `import { getItemIdFromNumericId } from "@lisachandra/matter/utils/item/lookup"`. */
export const { getItemIdFromNumericId } = Lookup;

/**
 * @deprecated Use `import { getItemDescriptionContainer } from
 *   "@lisachandra/matter/utils/item/lookup"`.
 */
export const { getItemDescriptionContainer } = Lookup;

/** @deprecated Use `import { getItemModelContainer } from "@lisachandra/matter/utils/item/lookup"`. */
export const { getItemModelContainer } = Lookup;

/** @deprecated Use `import { getItemToolContainer } from "@lisachandra/matter/utils/item/lookup"`. */
export const { getItemToolContainer } = Lookup;

/**
 * @deprecated Use `import { getItemToolAnimationContainer } from
 *   "@lisachandra/matter/utils/item/lookup"`.
 */
export const { getItemToolAnimationContainer } = Lookup;

/** @deprecated Use `import { getItemConfig } from "@lisachandra/matter/utils/item/lookup"`. */
export const { getItemConfig } = Lookup;

/** @deprecated Use `import { getItemToolAnimation } from "@lisachandra/matter/utils/item/lookup"`. */
export const { getItemToolAnimation } = Lookup;

/** @deprecated Use `import { getItemModel } from "@lisachandra/matter/utils/item/lookup"`. */
export const { getItemModel } = Lookup;

/** @deprecated Use `import { getItemTool } from "@lisachandra/matter/utils/item/lookup"`. */
export const { getItemTool } = Lookup;

/** @deprecated Use `import { createItem } from "@lisachandra/matter/utils/item/lookup"`. */
export const { createItem } = Lookup;

/** @deprecated Use `import { getItemDescription } from "@lisachandra/matter/utils/item/lookup"`. */
export const { getItemDescription } = Lookup;

/**
 * Reads an item from the legacy store-bound world.
 *
 * @deprecated Use `import { getItemFromId } from "@lisachandra/matter/utils/item/state"` passing
 *   `world`.
 */
export function getItemFromId<P extends ValidItemPath>(
	entityId: AnyEntity,
	location: "Hotbar" | "Inventory",
	id: P,
): N<Item<P>> {
	return State.getItemFromId(store.world, entityId, location, id);
}

/** @deprecated Use `import { getItemImage } from "@lisachandra/matter/utils/item/lookup"`. */
export const { getItemImage } = Lookup;

/** @deprecated Use `import { getItemName } from "@lisachandra/matter/utils/item/lookup"`. */
export const { getItemName } = Lookup;

/** @deprecated Use `import { isSameId } from "@lisachandra/matter/utils/item/lookup"`. */
export const { isSameId } = Lookup;

/**
 * Adds an item to a container in the legacy store-bound world.
 *
 * @deprecated Use `import { addItem } from "@lisachandra/matter/utils/item/state"` passing `world`.
 */
export function addItem<P extends ValidItemPath>(
	entityId: AnyEntity,
	location: "Hotbar" | "Inventory",
	itemToAdd: Item<P>,
): void {
	State.addItem(store.world, entityId, location, itemToAdd);
}

/**
 * Reads an item by GUID from the legacy store-bound world.
 *
 * @deprecated Use `import { getItemFromGUID } from "@lisachandra/matter/utils/item/state"` passing
 *   `world`.
 */
export function getItemFromGUID<P extends ValidItemPath>(guid: string): N<Item<P>> {
	return State.getItemFromGUID(store.world, guid, storedItemPointers());
}

/**
 * Reads an item by GUID, narrowed to a hierarchy id.
 *
 * @deprecated Use `import { getItemWithIdFromGUID } from "@lisachandra/matter/utils/item/state"`
 *   passing `world`.
 */
export function getItemWithIdFromGUID<P extends ValidItemPath, U extends N<boolean>>(
	guid: N<string>,
	id: P,
	items: Array<Item>,
	excludeParent?: U,
): N<Item<ItemHierarchyIds<P, U>>> {
	return State.getItemWithIdFromGUID(store.world, guid, id, items, excludeParent);
}

/**
 * Moves an item between containers in the legacy store-bound world.
 *
 * @deprecated Use `import { moveItem } from "@lisachandra/matter/utils/item/state"` passing
 *   `world`.
 */
export function moveItem(
	entityId: AnyEntity,
	guid: string,
	destination: "Hotbar" | "Inventory",
): void {
	State.moveItem(store.world, entityId, guid, destination, storedItemPointers());
}

/**
 * Removes an amount of an item from the legacy store-bound world.
 *
 * @deprecated Use `import { removeItem } from "@lisachandra/matter/utils/item/state"` passing
 *   `world`.
 */
export function removeItem(guid: string, amount?: number): N<Item> {
	return State.removeItem(store.world, guid, amount, storedItemPointers());
}

/**
 * Merges data into an item in the legacy store-bound world.
 *
 * @deprecated Use `import { setItemData } from "@lisachandra/matter/utils/item/state"` passing
 *   `world`.
 */
export function setItemData<T extends Item>(
	entityId: AnyEntity,
	component: ItemContainer,
	itemToSet: T,
	data: Partial<T["data"]>,
): Item<T["id"]> {
	return State.setItemData(store.world, entityId, component, itemToSet, data);
}

/**
 * Spawns an item into the legacy store-bound world.
 *
 * @deprecated Use `import { spawnItem } from "@lisachandra/matter/utils/item/state"` passing
 *   `world`.
 */
export function spawnItem<P extends ValidItemPath>(item: Item<P>, cf: CFrame): AnyEntity {
	return State.spawnItem(store.world, item, cf);
}

/** @deprecated Use `import { findNearestItem } from "@lisachandra/matter/utils/item/state"`. */
export const { findNearestItem } = State;

/** @deprecated Use `import { getEquippedItemWithId } from "@lisachandra/matter/utils/item/state"`. */
export const { getEquippedItemWithId } = State;
