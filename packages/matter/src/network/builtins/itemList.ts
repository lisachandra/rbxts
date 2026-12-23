import type { AnyEntity, Component } from "@rbxts/matter";

import type { ChangeRecord, Item } from "../../components";
import { type ComponentKey, Components } from "../../components";
import type {
	ClientDeserializerFn,
	ReplicationCodecRegistration,
	ReplicationMode,
	ServerSerializerFn,
} from "../registry";
import { type CodecStateReader, defaultStateReader } from "../stateReader";
import { itemsDeserializer, itemsSerializer } from "./item";
import type { ItemData } from "./item";

export type { ItemData } from "./item";

/**
 * Builds a client-side deserializer for an item-list component (e.g. {@link Components.Inventory},
 * {@link Components.Hotbar}, or {@link Components.Items}).
 *
 * @remarks
 *   Deserialization preserves existing client items whose GUIDs were not re-sent, merges the
 *   incoming item data, and strips items present in the server's `removedGUIDs` set. When the
 *   client entity does not yet exist in the world, the incoming items are deserialized on their
 *   own.
 * @typeParam TPayload - The network payload shape; must include an `items` array of
 *   {@link ItemData}.
 * @typeParam TComponent - The component shape; must include an `items` array of {@link Item}.
 * @param componentKey - The key of the item-list component to read existing items from.
 * @param extractExtras - Optional hook for decoding additional payload fields into the component.
 * @returns A {@link ClientDeserializerFn} for the component.
 */
export function createItemListDeserializer<
	TPayload extends { items: Array<ItemData> },
	TComponent extends { items: Array<Item> },
>(
	componentKey: ComponentKey,
	extractExtras?: (
		data: TPayload,
		serverEntityId: AnyEntity,
		clientEntityId?: AnyEntity,
		reader?: CodecStateReader,
	) => Partial<Omit<TComponent, "items">>,
	reader?: CodecStateReader,
): ClientDeserializerFn<TComponent, TPayload> {
	return (data, serverEntityId, clientEntityId) => {
		const stateReader = reader ?? defaultStateReader;
		const oldComponent =
			clientEntityId !== undefined
				? stateReader.getComponent(clientEntityId, componentKey)
				: undefined;
		const oldItems = (oldComponent as unknown as undefined | { items: Array<Item> })?.items;

		const [newItems, removedGUIDs] = itemsDeserializer(data.items, oldItems, stateReader);
		if (oldItems) {
			for (const oldItem of oldItems) {
				const newItem = newItems.find((item) => item.guid === oldItem.guid);
				if (!newItem) {
					newItems.push(oldItem);
				}
			}
		}

		const mergedItems = newItems.filter((item) => !removedGUIDs.includes(item.guid));
		const extras = extractExtras
			? extractExtras(data, serverEntityId, clientEntityId, stateReader)
			: {};
		return {
			...extras,
			items: mergedItems,
		} as never;
	};
}

/**
 * Merges the items serialized during this call into the prior snapshot, retaining unchanged
 * siblings and dropping items no longer present in `current`.
 *
 * @param previous - The items previously replicated to this viewer.
 * @param current - The component's current item list.
 * @param updated - Items serialized in the current call.
 * @returns The next complete snapshot of items this viewer has received.
 */
function mergeSnapshot(
	previous: Array<Item>,
	current: Array<Item>,
	updated: Array<Item>,
): Array<Item> {
	const merged = new Array<Item>();

	for (const item of current) {
		const snapshotItem =
			updated.find((candidate) => candidate.guid === item.guid) ??
			previous.find((candidate) => candidate.guid === item.guid);
		if (snapshotItem !== undefined) {
			merged.push(snapshotItem);
		}
	}

	return merged;
}

interface ItemListSnapshots {
	deleteEntity(playerEntityId: AnyEntity, componentEntityId: AnyEntity): void;
	disposeViewer(playerEntityId: AnyEntity): void;
	get(playerEntityId: AnyEntity, componentEntityId: AnyEntity): Array<Item>;
	set(playerEntityId: AnyEntity, componentEntityId: AnyEntity, items: Array<Item>): void;
}

function createItemListSnapshots(): ItemListSnapshots {
	const snapshotsByViewer = new Map<AnyEntity, Map<AnyEntity, Array<Item>>>();

	return {
		deleteEntity(playerEntityId, componentEntityId) {
			const perViewer = snapshotsByViewer.get(playerEntityId);
			if (perViewer === undefined) {
				return;
			}

			perViewer.delete(componentEntityId);
			if (perViewer.size() === 0) {
				snapshotsByViewer.delete(playerEntityId);
			}
		},
		disposeViewer(playerEntityId) {
			snapshotsByViewer.delete(playerEntityId);
		},
		get(playerEntityId, componentEntityId) {
			return snapshotsByViewer.get(playerEntityId)?.get(componentEntityId) ?? [];
		},
		set(playerEntityId, componentEntityId, items) {
			let perViewer = snapshotsByViewer.get(playerEntityId);
			if (perViewer === undefined) {
				perViewer = new Map<AnyEntity, Array<Item>>();
				snapshotsByViewer.set(playerEntityId, perViewer);
			}

			perViewer.set(componentEntityId, items);
		},
	};
}

function createItemListSerializerWithSnapshots<
	TComponent extends { items: Array<Item> },
	TPayload extends { items: Array<ItemData> },
>(
	buildExtras:
		| undefined
		| ((
				record: ChangeRecord<TComponent>,
				playerEntityId: AnyEntity,
				componentEntityId: AnyEntity,
				reader?: CodecStateReader,
		  ) => Partial<Omit<TPayload, "items">>),
	reader: undefined | CodecStateReader,
	snapshots: ItemListSnapshots,
): ServerSerializerFn<TComponent, TPayload> {
	return (record, playerEntityId, componentEntityId) => {
		if (record.new === undefined) {
			snapshots.deleteEntity(playerEntityId, componentEntityId);
			return undefined;
		}

		if (record.old === undefined) {
			snapshots.deleteEntity(playerEntityId, componentEntityId);
		}

		const previousSnapshot = snapshots.get(playerEntityId, componentEntityId);
		const [items, updatedItems] = itemsSerializer(
			{ new: record.new.items, old: record.old?.items },
			previousSnapshot,
			reader,
		);
		snapshots.set(
			playerEntityId,
			componentEntityId,
			mergeSnapshot(previousSnapshot, record.new.items, updatedItems),
		);

		const stateReader = reader ?? defaultStateReader;
		const extras = buildExtras
			? buildExtras(record, playerEntityId, componentEntityId, stateReader)
			: {};
		return {
			...extras,
			items,
		} as never;
	};
}

/**
 * Builds a server-side serializer for an item-list component.
 *
 * @remarks
 *   The serializer retains the complete previous replicated item snapshot for each viewer and
 *   component entity, so deltas are computed against what that viewer actually received. The first
 *   replication for a viewer/entity pair sends the full item list; subsequent replications send
 *   only the changes and retain unchanged items in the snapshot. Component removal returns
 *   `undefined` and clears that viewer/entity snapshot, and a record with no prior component value
 *   resets the snapshot so reused entity IDs start from a full payload. Registrations built by
 *   {@link createItemListCodecRegistration} also clear snapshots through their lifecycle cleanup
 *   callbacks when a viewer forgets an entity or is disposed.
 * @typeParam TComponent - The component shape; must include an `items` array of {@link Item}.
 * @typeParam TPayload - The network payload shape; must include an `items` array of
 *   {@link ItemData}.
 * @param buildExtras - Optional hook for encoding additional component fields into the payload.
 * @returns A {@link ServerSerializerFn} for the component.
 */
export function createItemListSerializer<
	TComponent extends { items: Array<Item> },
	TPayload extends { items: Array<ItemData> },
>(
	buildExtras?: (
		record: ChangeRecord<TComponent>,
		playerEntityId: AnyEntity,
		componentEntityId: AnyEntity,
		reader?: CodecStateReader,
	) => Partial<Omit<TPayload, "items">>,
	reader?: CodecStateReader,
): ServerSerializerFn<TComponent, TPayload> {
	return createItemListSerializerWithSnapshots<TComponent, TPayload>(
		buildExtras,
		reader,
		createItemListSnapshots(),
	);
}

/**
 * Options for building a full {@link ReplicationCodecRegistration} for an item-list component.
 *
 * @typeParam TComponent - The component shape; must include an `items` array of {@link Item}.
 * @typeParam TPayload - The network payload shape; must include an `items` array of
 *   {@link ItemData}.
 */
export interface ItemListCodecOptions<
	TComponent extends { items: Array<Item> },
	TPayload extends { items: Array<ItemData> },
> {
	/** Component constructor used to register the codec. */
	component: () => Component<TComponent>;
	/** Key of the item-list component used to read existing items during deserialization. */
	componentKey: ComponentKey;
	/** Optional hook for decoding additional payload fields into the component. */
	deserializeExtras?: (
		data: TPayload,
		serverEntityId: AnyEntity,
		clientEntityId?: AnyEntity,
		reader?: CodecStateReader,
	) => Partial<Omit<TComponent, "items">>;
	/** Which clients receive replication data: `"owner"` or `"all"`. */
	mode: ReplicationMode;
	/** Optional state reader seam for tests; defaults to the production store-backed reader. */
	reader?: CodecStateReader;
	/** Optional hook for encoding additional component fields into the payload. */
	serializeExtras?: (
		record: ChangeRecord<TComponent>,
		playerEntityId: AnyEntity,
		componentEntityId: AnyEntity,
		reader?: CodecStateReader,
	) => Partial<Omit<TPayload, "items">>;
}

/**
 * Produces a complete {@link ReplicationCodecRegistration} for an item-list component, wiring
 * together the unified serializer, deserializer, and replication mode.
 *
 * @remarks
 *   This is not itself a Flamework macro; callers should pass the returned registration directly to
 *   `registry.register<C, P>(...)` at module top level so Flamework generates the payload guards
 *   and Serio metadata. The returned cleanup callbacks delete the serializer's per-viewer/entity
 *   snapshots when the replication manager forgets an entity or disposes a viewer.
 * @typeParam TComponent - The component shape; must include an `items` array of {@link Item}.
 * @typeParam TPayload - The network payload shape; must include an `items` array of
 *   {@link ItemData}.
 * @param options - The component key, constructor, mode, and optional extras hooks.
 * @returns A complete registration to hand to `registry.register`.
 */
export function createItemListCodecRegistration<
	TComponent extends { items: Array<Item> },
	TPayload extends { items: Array<ItemData> },
>(
	options: ItemListCodecOptions<TComponent, TPayload>,
): ReplicationCodecRegistration<TComponent, TPayload> {
	const snapshots = createItemListSnapshots();

	return {
		cleanupEntity: (playerEntityId, componentEntityId) => {
			snapshots.deleteEntity(playerEntityId, componentEntityId);
		},
		cleanupViewer: (playerEntityId) => {
			snapshots.disposeViewer(playerEntityId);
		},
		component: options.component,
		deserializer: createItemListDeserializer<TPayload, TComponent>(
			options.componentKey,
			options.deserializeExtras,
			options.reader,
		),
		mode: options.mode,
		serializer: createItemListSerializerWithSnapshots<TComponent, TPayload>(
			options.serializeExtras,
			options.reader,
			snapshots,
		),
	};
}
