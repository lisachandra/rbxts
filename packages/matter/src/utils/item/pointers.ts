import type { AnyEntity } from "@rbxts/matter";
import { equals } from "@rbxts/sift/Array";

import type { ChangeRecord, Components, Item } from "../../components";
import { isComponent } from "../../components";
import { encodeItemPointer } from "../itemPointer";

/** The GUID-to-pointer map folded by the item systems. */
export type ItemPointers = Record<string, string>;

/** The components whose item lists own entries in {@link ItemPointers}. */
export type ItemComponentName = "Items" | "Hotbar" | "Inventory";

/** The item-related component payloads carried by a Matter change record. */
export type ItemComponent = Components["Items"] | Components["Hotbar"] | Components["Inventory"];

/**
 * Removes the pointers for a removed item component.
 *
 * @remarks
 *   A ground entity whose items were moved keeps its pointers because the receiving component
 *   re-points them. Both built-in item systems reach this rule through {@link foldItemPointers} with
 *   `preserveRemovedPointers = false`; when an owner pointer is supplied, entries that still name
 *   that removed component are pruned while entries already re-pointed at another container are
 *   left alone, keeping cleanup order-safe. The legacy two-argument wrapper has no entity identity,
 *   so it removes pointers for every item the component previously listed.
 * @param record - The component change record.
 * @param itemPointers - The GUID-to-pointer map to clean.
 * @param ownerPointer - The encoded pointer of the removed component, when known.
 * @returns The cleaned map; the input is not mutated.
 */
export function cleanRemovedComponentPointers(
	record: ChangeRecord<ItemComponent>,
	itemPointers: ItemPointers,
	ownerPointer?: string,
): ItemPointers {
	const previous = record.old;

	if (previous === undefined) {
		return itemPointers;
	}

	if (isComponent(previous, "Items") && previous.moved === true) {
		return itemPointers;
	}

	if (ownerPointer !== undefined) {
		return removePointersForComponent(itemPointers, ownerPointer);
	}

	return removeItemPointers(itemPointers, previous.items);
}

/**
 * Folds one item-component change record into the item pointer map.
 *
 * @remarks
 *   This is the single pure owner of the change-to-pointer rule. It never reads the store or
 *   touches a `World`: the caller supplies the map, entity, component name, and the explicit
 *   removal policy. New items are pointed at this component; removed items lose their pointer only
 *   while it still names this component, so a move processed in either component-change order
 *   settles on the destination pointer.
 * @param itemPointers - The GUID-to-pointer map before this record.
 * @param entityId - The entity that owns the changed component.
 * @param componentName - The component whose change record is being folded.
 * @param record - The component change record from Matter.
 * @param preserveRemovedPointers - When false (both built-in item systems), removal records prune
 *   pointers that still name the removed component while leaving pointers already re-pointed at
 *   another container intact; the client can use the same rule despite replicated `Items` payloads
 *   omitting `moved` because the pointer-equality guard is order-safe. When true, removal records
 *   leave the map untouched (an explicit opt-out for callers that want cleanup deferred).
 * @returns The folded map; the input is not mutated.
 */
export function foldItemPointers(
	itemPointers: ItemPointers,
	entityId: AnyEntity,
	componentName: ItemComponentName,
	record: ChangeRecord<ItemComponent>,
	preserveRemovedPointers: boolean,
): ItemPointers {
	const previous = record.old;
	const nextComponent = record.new;

	if (previous === undefined) {
		if (nextComponent === undefined) {
			return itemPointers;
		}

		return assignItemPointers(itemPointers, entityId, componentName, nextComponent.items);
	}

	if (nextComponent === undefined) {
		if (preserveRemovedPointers) {
			return itemPointers;
		}

		return cleanRemovedComponentPointers(
			record,
			itemPointers,
			encodeItemPointer(entityId, componentName),
		);
	}

	if (equals(nextComponent.items, previous.items)) {
		return itemPointers;
	}

	const pointer = encodeItemPointer(entityId, componentName);
	const newGuids: Record<string, true> = {};
	for (const item of nextComponent.items) {
		newGuids[item.guid] = true;
	}

	let updated = itemPointers;
	for (const oldItem of previous.items) {
		if (newGuids[oldItem.guid] === undefined && updated[oldItem.guid] === pointer) {
			updated = removeItemPointer(updated, oldItem.guid);
		}
	}

	return assignItemPointers(updated, entityId, componentName, nextComponent.items);
}

function assignItemPointers(
	itemPointers: ItemPointers,
	entityId: AnyEntity,
	componentName: ItemComponentName,
	items: Array<Item>,
): ItemPointers {
	const pointer = encodeItemPointer(entityId, componentName);
	let updated = itemPointers;

	for (const item of items) {
		if (updated[item.guid] !== pointer) {
			updated = { ...updated, [item.guid]: pointer };
		}
	}

	return updated;
}

function removeItemPointer(itemPointers: ItemPointers, guid: string): ItemPointers {
	if (itemPointers[guid] === undefined) {
		return itemPointers;
	}

	const updated: ItemPointers = {};
	for (const [key, pointer] of pairs(itemPointers)) {
		if (key !== guid) {
			updated[key] = pointer;
		}
	}

	return updated;
}

function removeItemPointers(itemPointers: ItemPointers, items: Array<Item>): ItemPointers {
	const removedGuids: Record<string, true> = {};
	for (const item of items) {
		removedGuids[item.guid] = true;
	}

	let changed = false;
	const updated: ItemPointers = {};
	for (const [guid, pointer] of pairs(itemPointers)) {
		if (removedGuids[guid] !== undefined) {
			changed = true;
			continue;
		}

		updated[guid] = pointer;
	}

	return changed ? updated : itemPointers;
}

function removePointersForComponent(
	itemPointers: ItemPointers,
	componentPointer: string,
): ItemPointers {
	let changed = false;
	const updated: ItemPointers = {};
	for (const [guid, pointer] of pairs(itemPointers)) {
		if (pointer === componentPointer) {
			changed = true;
			continue;
		}

		updated[guid] = pointer;
	}

	return changed ? updated : itemPointers;
}
