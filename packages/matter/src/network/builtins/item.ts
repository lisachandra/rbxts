import { required } from "@lisachandra/core/utils/type";
import Log from "@rbxts/log";
import { isEmpty } from "@rbxts/object-utils";
import type { Serializer, u16 } from "@rbxts/serio";
import { filter, flip } from "@rbxts/sift/Dictionary";

import type { Item } from "../../components";
import type { ValidItemPath } from "../../items";
import { privateDefinitions, serdes } from "../../items";
import { getItemIdFromNumericId, getNumericItemIdFromId } from "../../utils/item/lookup";
import { type CodecStateReader, defaultStateReader } from "../stateReader";

/**
 * Serialized item data sent over the network.
 *
 * @remarks
 *   When only a `guid` is present, the item has been removed. Otherwise, the full item payload is
 *   included with amount, numeric id, guid, and optional serialized blobs/buffer.
 */
export type ItemData =
	| { guid: u16 }
	| {
			amount: u16;
			blobs: unknown;
			buf?: buffer;
			guid: u16;
			id: u16;
	  };

/**
 * Resolves the SerDes for an item path, preferring the leaf and falling back to the nearest
 * ancestor that defines one. Halts via `Log.Fatal` when no node on the path or its ancestors
 * supplies one.
 */
function findItemSerdes<T>(itemId: ValidItemPath): Serializer<T> {
	let currentPath: N<{ [K: string]: unknown; serdes?: Serializer<T> }> = serdes as never;
	let dataSerdes: N<Serializer<T>>;

	for (const key of itemId) {
		if (currentPath === undefined) {
			break;
		}

		if (currentPath.serdes !== undefined) {
			dataSerdes = currentPath.serdes;
		}

		currentPath = currentPath[key] as N<{ [K: string]: unknown; serdes?: Serializer<T> }>;
	}

	if (currentPath?.serdes !== undefined) {
		dataSerdes = currentPath.serdes;
	}

	if (dataSerdes === undefined) {
		Log.Fatal(`Missing SerDes for item path (${itemId.join(".")})`);
	}

	return dataSerdes;
}

/**
 * Returns true when a private definition at `definitionPath` applies to an item at `itemPath`.
 * Paths are compared segment by segment from the root, so a definition matches its exact path and
 * descendant paths, but never an unrelated path that only shares a later segment.
 */
function matchesPrivatePath(definitionPath: ValidItemPath, itemPath: ValidItemPath): boolean {
	return (
		definitionPath.size() <= itemPath.size() &&
		definitionPath.every((segment, index) => itemPath[index] === segment)
	);
}

/**
 * Splits item data into data that may be replicated and server-only data. Every private definition
 * whose path is the item's path or an ancestor of it contributes its keys to the stripped set.
 */
function getReplicatedData(
	item: Item,
): [newData: Partial<Item["data"]>, unreplicatedData: Partial<Item["data"]>] {
	const newData = table.clone(item.data);
	const unreplicatedData = {};
	const unreplicatedKeys = new Set<string>();

	for (const [itemId, excludedKeys] of privateDefinitions) {
		if (!matchesPrivatePath(itemId, item.id)) {
			continue;
		}

		for (const key of excludedKeys) {
			unreplicatedKeys.add(key);
		}
	}

	for (const key of unreplicatedKeys) {
		unreplicatedData[key as never] = newData[key as never];
		delete newData[key as never];
	}

	return [newData, unreplicatedData];
}

function isItemReplicateSafe(
	item: Item,
	reader: CodecStateReader,
): [safe: false] | [safe: true, itemId: number, guidId: number] {
	const itemId = getNumericItemIdFromId(item.id);
	if (itemId === undefined) {
		Log.Fatal("Numeric itemId is nil for", item);
	}

	const guidId = reader.getItemGUIDMap()[item.guid];
	if (guidId === undefined) {
		Log.Fatal("GUIDId does not exist for item:", item);
	}

	return [true, itemId, guidId];
}

function shouldItemBeReplicated(
	item: Item,
	newData: Partial<Item["data"]>,
	lastReplicatedItems: Array<Item>,
):
	| [shouldBeReplicated: false]
	| [shouldBeReplicated: true, filteredNewData: Partial<Item["data"]>] {
	const oldReplicatedItem = lastReplicatedItems.find((value) => value.guid === item.guid);
	const filteredNewData = oldReplicatedItem
		? filter(newData, (value, key) => oldReplicatedItem.data[key] !== value)
		: newData;

	if (isEmpty(filteredNewData) && oldReplicatedItem && oldReplicatedItem.amount === item.amount) {
		return [false];
	}

	return [true, filteredNewData];
}

interface SerializedItemData {
	blobs: Array<defined>;
	buf: buffer;
}

const fullDataRequiredSerdes = new Set<unknown>();

/**
 * Encodes an item's changed data, falling back to its full replicated data when the item serdes
 * cannot encode the partial delta (for example when required serdes fields are omitted).
 */
function serializeItemData(
	dataSerdes: Serializer<unknown>,
	deltaData: Partial<Item["data"]>,
	fullData: Partial<Item["data"]>,
): N<SerializedItemData> {
	if (deltaData === fullData || fullDataRequiredSerdes.has(dataSerdes)) {
		return required(dataSerdes.serialize(fullData));
	}

	const [success, serialized] = pcall(() => dataSerdes.serialize(deltaData));
	if (success) {
		return required(serialized);
	}

	fullDataRequiredSerdes.add(dataSerdes);
	return required(dataSerdes.serialize(fullData));
}

function serializeSingleItem(
	item: Item,
	lastReplicatedItems: Array<Item>,
	reader?: CodecStateReader,
): N<ItemData> {
	const [replicateSafe, numericId, guidId] = isItemReplicateSafe(
		item,
		reader ?? defaultStateReader,
	);
	if (!replicateSafe) {
		return;
	}

	const [newData] = getReplicatedData(item);
	const [shouldBeReplicated, filteredNewData] = shouldItemBeReplicated(
		item,
		newData,
		lastReplicatedItems,
	);
	if (!shouldBeReplicated) {
		return;
	}

	let serializedNewData: N<SerializedItemData>;
	if (!isEmpty(filteredNewData)) {
		const dataSerdes = findItemSerdes(item.id);
		serializedNewData = serializeItemData(dataSerdes, filteredNewData, newData);
	}

	return {
		amount: item.amount,
		blobs: serializedNewData?.blobs,
		buf: serializedNewData?.buf,
		guid: guidId,
		id: numericId,
	};
}

/**
 * Serializes item data for network replication. This function compares new and old item states to
 * generate a concise update packet, minimizing bandwidth usage. It handles data serialization using
 * Squash and manages unreplicated properties. It also updates the server's replicated item list.
 *
 * @remarks
 *   Halts via `Log.Fatal` when an item has non-empty replicated data to encode and neither its path
 *   nor any ancestor defines a `serdes`. Private keys from definitions matching the item's path or
 *   any ancestor path are stripped before encoding; definitions matching unrelated paths are
 *   ignored. Item deltas encode only changed fields when the item `serdes` accepts the partial
 *   table; when declared required fields are absent, the item falls back to its full replicated
 *   data. Deserialization merges decoded fields over existing client item data, so either encoding
 *   preserves unchanged fields.
 * @param items - An object containing arrays of new and optionally old items.
 * @param lastReplicatedItems - The last set of items that were replicated to the client.
 * @returns A tuple containing the serialized item data for the network packet and an updated list
 *   of replicated items.
 */
export function itemsSerializer(
	items: { new: Array<Item>; old?: Array<Item> },
	lastReplicatedItems: Array<Item>,
	reader?: CodecStateReader,
): [serializedItems: Array<ItemData>, newReplicatedItems: Array<Item>] {
	const serializedItems: Array<ItemData> = [];
	const newReplicatedItems: Array<Item> = [];

	for (const item of items.new) {
		const serializedItem = serializeSingleItem(item, lastReplicatedItems, reader);
		if (serializedItem) {
			const [newData, unreplicatedData] = getReplicatedData(item);
			serializedItems.push(serializedItem);
			newReplicatedItems.push({
				...item,
				data: { ...newData, ...unreplicatedData },
			});
		}
	}

	if (items.old) {
		for (const item of items.old) {
			const itemRemoved = !items.new.some((newItem) => newItem.guid === item.guid);
			if (!itemRemoved) {
				continue;
			}

			serializedItems.push({
				guid: (reader ?? defaultStateReader).getItemGUIDMap()[item.guid]!,
			});
		}
	}

	return [serializedItems, newReplicatedItems];
}

function deserializeItemData(item: ItemData, itemId: ValidItemPath): N<Item["data"]> {
	if (!("buf" in item)) {
		return;
	}

	const dataSerdes = findItemSerdes(itemId);
	return dataSerdes.deserialize({
		blobs: item.blobs as Array<defined>,
		buf: item.buf,
	}) as Item["data"];
}

/**
 * Deserializes item data received from the server, updating existing items and removing deleted
 * ones.
 *
 * @remarks
 *   Halts via `Log.Fatal` when an incoming payload carries a `buf` for an item path that has no
 *   `serdes` on the path or any ancestor.
 * @param items - An array of item data received from the server.
 * @param oldItems - An optional array of existing item components for comparison and updates.
 * @returns A tuple containing the new array of item components and an array of GUIDs of removed
 *   items.
 */
export function itemsDeserializer(
	items: Array<ItemData>,
	oldItems?: Array<Item>,
	reader?: CodecStateReader,
): [newItems: Array<Item>, removedItems: Array<string>] {
	const newItems: Array<Item> = [];
	const removedItems: Array<string> = [];
	const flippedGUIDMap = flip((reader ?? defaultStateReader).getItemGUIDMap()) as Record<
		number,
		string
	>;

	for (const item of items) {
		const itemGUID = flippedGUIDMap[item.guid];
		if (itemGUID === undefined) {
			continue;
		}

		if (!("id" in item)) {
			removedItems.push(itemGUID);
			continue;
		}

		const itemId = getItemIdFromNumericId(item.id);
		assert(itemId !== undefined, `Replicated ID for Item is nil; ${item}`);

		const oldItem = (oldItems?.find((itemOld) => itemGUID === itemOld.guid) ?? {
			data: {},
		}) as Item;

		const deserializedItemData = deserializeItemData(item, itemId) ?? {};

		const data = {
			...oldItem.data,
			...deserializedItemData,
		};

		if (!("client" in data)) {
			data["client" as never] = {} as never;
		}

		newItems.push({
			amount: item.amount,
			data,
			guid: itemGUID,
			id: itemId,
			tool: oldItem.tool!,
		});
	}

	return [newItems, removedItems];
}
