import type { ServerState } from "@lisachandra/core/store";
import { catcher, getHumanoid } from "@lisachandra/core/utils/main";
/*
 * This system manages item interactions, including moving items between
 * inventories, dropping them, and picking them up. It validates player actions
 * to ensure items are handled within allowable ranges and conditions. It
 * synchronizes item data across players and the game state.
 */
import type { Crate } from "@rbxts/crate";
import Log from "@rbxts/log";
import type { AnyEntity, DebugWidgets, SystemStruct, World } from "@rbxts/matter";
import { equals as dictionaryEquals, filter, flip } from "@rbxts/sift/Dictionary";

import { Components, isComponent } from "../../../components";
import { useMessage } from "../../../hooks";
import { Message, messaging } from "../../../network";
import { deriveItemGUIDMap } from "../../../utils/item/guidMap";
import { getItemTool } from "../../../utils/item/lookup";
import { getHeldItem, validateDropRequest } from "../../../utils/item/mutation";
import { foldItemPointers } from "../../../utils/item/pointers";
import { moveItem, removeItem, spawnItem } from "../../../utils/item/state";
import { encodeItemPointer } from "../../../utils/itemPointer";

const loadTimeout = 30;
const maxItems = 65535;

/** Maximum distance (studs) a player can be from an item to pick it up. */
const ITEM_PICKUP_RANGE = 15;

function validateItemPickup(
	world: World,
	humanoid: Humanoid,
	itemEntityId: AnyEntity,
	pickupRange: number,
): boolean {
	const { model } = world.get(itemEntityId, Components.Items) ?? { model: undefined };
	if (!model) {
		return false;
	}

	return humanoid.RootPart!.Position.sub(model.GetPivot().Position).Magnitude <= pickupRange;
}

type HotbarEquipResult =
	| { readonly status: "rejected" }
	| { readonly status: "unchanged" }
	| { readonly itemPointers: ServerState["itemPointers"]; readonly status: "moved" };

function handleHotbarEquip(
	world: World,
	entityId: AnyEntity,
	itemPointers: ServerState["itemPointers"],
	guid: string,
	destination: boolean,
): HotbarEquipResult {
	const hotbar = world.get(entityId, Components.Hotbar);
	if (hotbar === undefined) {
		Log.Debug(
			`[itemManager] rejected MoveItem for guid ${guid}: the player entity has no Hotbar`,
		);
		return { status: "rejected" };
	}

	if (hotbar.equipped !== guid) {
		return { status: "unchanged" };
	}

	for (const hotbarItem of hotbar.items) {
		if (!hotbarItem.tool || hotbarItem.guid === guid) {
			continue;
		}

		const moved = moveItemTo(
			world,
			entityId,
			undefined,
			itemPointers,
			hotbarItem.guid,
			destination,
		);
		if (moved === undefined) {
			return { status: "unchanged" };
		}

		return { itemPointers: moved, status: "moved" };
	}

	return { status: "unchanged" };
}

/* Moves an item between a player's inventory and hotbar, validating the action. */
function moveItemTo(
	world: World,
	entityId: AnyEntity,
	humanoid: N<Humanoid>,
	itemPointers: ServerState["itemPointers"],
	guid: string,
	destination: boolean,
): N<ServerState["itemPointers"]> {
	const held = getHeldItem(world, itemPointers, guid);
	if (held === undefined) {
		/*
		 * A live pointer is not evidence the item exists. Asserting here used to dereference
		 * `undefined`, which threw out of `system()` and discarded every other player's queued
		 * packet for the frame.
		 */
		Log.Warn(`[itemManager] rejected MoveItem for guid ${guid}: the owner no longer holds it`);
		return;
	}

	const { container: location, entityId: pointerEntityId, item } = held;
	const arrival = destination ? "Inventory" : "Hotbar";

	const destinationContainer =
		arrival === "Inventory"
			? world.get(entityId, Components.Inventory)
			: world.get(entityId, Components.Hotbar);
	if (destinationContainer === undefined) {
		Log.Debug(
			`[itemManager] rejected MoveItem for guid ${guid}: the player entity has no ${arrival}`,
		);
		return;
	}

	if (arrival === location || (arrival === "Hotbar" && !getItemTool(item.id))) {
		return;
	}

	if (arrival === "Inventory") {
		const equip = handleHotbarEquip(world, entityId, itemPointers, guid, destination);
		if (equip.status === "rejected") {
			return;
		}

		if (equip.status === "moved") {
			return equip.itemPointers;
		}
	}

	if (
		humanoid &&
		pointerEntityId !== entityId &&
		!validateItemPickup(world, humanoid, pointerEntityId, ITEM_PICKUP_RANGE)
	) {
		return;
	}

	moveItem(world, entityId, guid, arrival, itemPointers);
	return { ...itemPointers, [guid]: encodeItemPointer(entityId, arrival) };
}

/*
 * Drops an item from the player's inventory or hotbar into the world. Keys the spawned pointer by
 * the dropped item's GUID: a whole-stack drop reuses the requested GUID and overwrites its source
 * pointer, while a split drop mints a fresh GUID for the removed portion and leaves the original
 * GUID pointing at the remaining stack.
 */
function dropItem(
	world: World,
	entityId: AnyEntity,
	humanoid: Humanoid,
	itemPointers: ServerState["itemPointers"],
	guid: string,
	amount: number,
): N<ServerState["itemPointers"]> {
	const rejection = validateDropRequest(world, itemPointers, entityId, guid, amount);
	if (rejection !== undefined) {
		Log.Warn(`[itemManager] rejected DropItem for guid ${guid}: ${rejection}`);
		return;
	}

	const item = removeItem(world, guid, amount, itemPointers);
	if (item === undefined) {
		return;
	}

	const cf = humanoid.RootPart!.CFrame.mul(new CFrame(0, 0, -1));

	const spawnedEntityId = spawnItem(world, item, cf);
	return { ...itemPointers, [item.guid]: encodeItemPointer(spawnedEntityId) };
}

function handlePlayerToolEquip(profile: Components["Profile"], equippedTool: N<Tool>): void {
	// Equip the tool to the player if found.
	if (equippedTool !== undefined) {
		equippedTool.Parent = profile.player;
	}

	// Move all tools from the backpack to the player.
	for (const tool of profile.player.Backpack!.GetChildren()) {
		if (tool.IsA("Tool")) {
			tool.Parent = profile.player;
		}
	}

	// Move all tools to the backpack and equip previous tool when the character is added again.
	profile.player.CharacterAdded.Once((playerCharacter) => {
		for (const tool of profile.player.GetChildren()) {
			if (tool.IsA("Tool")) {
				tool.Parent = profile.player.Backpack;
			}
		}

		const humanoid = playerCharacter.WaitForChild<Humanoid>("Humanoid", loadTimeout);
		if (humanoid !== undefined && equippedTool) {
			humanoid.EquipTool(equippedTool);
		}
	});
}

function handlePlayerToolSync(world: World): void {
	for (const [_, profile] of world.query(Components.Profile)) {
		const character = profile.player.Character;
		if (
			!getHumanoid(profile.player) &&
			character !== undefined &&
			!profile.player.FindFirstChildWhichIsA("Tool")
		) {
			const equippedTool = character.FindFirstChildWhichIsA("Tool");
			handlePlayerToolEquip(profile, equippedTool);
		}
	}
}

function resyncItems(state: ServerState, player: Player, guid: string): void {
	if (state.itemGUIDMap[guid] === undefined) {
		messaging.client.emit(player, Message.ResyncItem, guid);
	}
}

interface ItemRequest {
	readonly entityId: AnyEntity;
	readonly guid: string;
}

function resolveItemRequest(
	world: World,
	player: Player,
	flippedItemGUIDMap: Record<string, string>,
	numericGuid: number,
): N<ItemRequest> {
	const entityId = player.GetAttribute<AnyEntity>("serverEntityId");
	if (entityId === undefined || !world.contains(entityId)) {
		Log.Debug("[itemManager] rejected item packet: player entity is unavailable");
		return undefined;
	}

	const guid: N<string> = flippedItemGUIDMap[numericGuid];
	if (guid === undefined) {
		Log.Debug(`[itemManager] rejected item packet: unknown item guid ${numericGuid}`);
		return undefined;
	}

	return { entityId, guid };
}

function handleMoveItemPacket(
	world: World,
	newItemPointers: ServerState["itemPointers"],
	player: Player,
	flippedItemGUIDMap: Record<string, string>,
	data: { destination: boolean; guid: number },
): N<ServerState["itemPointers"]> {
	const humanoid = getHumanoid(player);
	if (!humanoid) {
		return newItemPointers;
	}

	const request = resolveItemRequest(world, player, flippedItemGUIDMap, data.guid);
	if (request === undefined) {
		return newItemPointers;
	}

	return (
		moveItemTo(
			world,
			request.entityId,
			humanoid,
			newItemPointers,
			request.guid,
			data.destination,
		) ?? newItemPointers
	);
}

function handleDropItemPacket(
	world: World,
	newItemPointers: ServerState["itemPointers"],
	player: Player,
	flippedItemGUIDMap: Record<string, string>,
	data: { amount: number; guid: number },
): N<ServerState["itemPointers"]> {
	const humanoid = getHumanoid(player);
	if (!humanoid) {
		return newItemPointers;
	}

	const request = resolveItemRequest(world, player, flippedItemGUIDMap, data.guid);
	if (request === undefined) {
		return newItemPointers;
	}

	return (
		dropItem(world, request.entityId, humanoid, newItemPointers, request.guid, data.amount) ??
		newItemPointers
	);
}

function updateItemPointers(
	world: World,
	newItemPointers: ServerState["itemPointers"],
): ServerState["itemPointers"] {
	let updatedItemPointers = newItemPointers;
	for (const name of ["Inventory", "Hotbar", "Items"] as const) {
		for (const [entityId, record] of world.queryChanged(Components[name])) {
			if (
				record.old !== undefined &&
				record.new === undefined &&
				isComponent(record.old, "Items")
			) {
				record.old.model.Destroy();
			}

			updatedItemPointers = foldItemPointers(
				updatedItemPointers,
				entityId,
				name,
				record,
				false,
			);
		}
	}

	return updatedItemPointers;
}

/*
 * Handles item interactions (moving, dropping, spawning) and synchronizes with
 * the game state.
 */
function system(world: World, crate: Crate<ServerState>): void {
	handlePlayerToolSync(world);

	const state = crate.getState();
	const flippedItemGUIDMap = flip(state.itemGUIDMap);
	let newItemPointers = state.itemPointers;

	for (const [_, player, guid] of useMessage(messaging.server, Message.ResyncItem)) {
		resyncItems(state, player, guid);
	}

	for (const [_, player, data] of useMessage(messaging.server, Message.MoveItemTo)) {
		newItemPointers =
			handleMoveItemPacket(world, newItemPointers, player, flippedItemGUIDMap, data) ??
			newItemPointers;

		/*
		 * Matter defers world writes until after the system returns. Flush each packet's mutations so
		 * the next item packet in this pass resolves and reads the state this handler produced.
		 */
		world.commitCommands();
	}

	for (const [_, player, data] of useMessage(messaging.server, Message.DropItem)) {
		newItemPointers =
			handleDropItemPacket(world, newItemPointers, player, flippedItemGUIDMap, data) ??
			newItemPointers;

		world.commitCommands();
	}

	newItemPointers = updateItemPointers(world, newItemPointers);

	if (dictionaryEquals(newItemPointers, state.itemPointers)) {
		return;
	}

	const newItemGUIDMap = deriveItemGUIDMap(state.itemGUIDMap, newItemPointers, maxItems);
	if (newItemGUIDMap === undefined) {
		Log.Fatal("[itemManager] item GUID space exhausted; cannot allocate an id for a new item");
	}

	crate.update({ itemPointers: () => newItemPointers }).catch(catcher());

	if (dictionaryEquals(newItemGUIDMap, state.itemGUIDMap)) {
		return;
	}

	crate.update({ itemGUIDMap: () => newItemGUIDMap }).catch(catcher());

	const newGUIDs = filter(newItemGUIDMap, (_, guid) => !(guid in state.itemGUIDMap)) as Record<
		string,
		number
	>;

	messaging.client.emitAll(Message.ItemGUIDMap, newGUIDs);
}

export const meta = {
	phase: "preAnimation",
	system,
} satisfies SystemStruct<[world: World, crate: Crate<ServerState>, ui: DebugWidgets]>;
