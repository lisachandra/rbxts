import type { Character } from "@lisachandra/core/schemas";
import type { ServerState } from "@lisachandra/core/store";
/*
 * This system handles the synchronization of player and NPC hotbar's with their
 * equipped tools. It ensures the correct tool is equipped and manages tool
 * interactions, such as adding and removing tools. It provides seamless
 * integration of hotbar updates during gameplay.
 */
import type { Crate } from "@rbxts/crate";
import Log from "@rbxts/log";
import type { AnyEntity, Component, DebugWidgets, SystemStruct, World } from "@rbxts/matter";
import { None, useEvent } from "@rbxts/matter";

import { Components } from "../../../components";
import { getEntityHumanoid } from "../../../utils/entity";
import { getItemFromGUID } from "../../../utils/item/state";
import { meta as toolManager } from "./toolManager";

function handleToolEquip(
	world: World,
	entityId: AnyEntity,
	character: Character,
	tool: Tool,
	itemPointers: ServerState["itemPointers"],
): void {
	const guid = tool.GetAttribute<string>("guid");
	if (!typeIs(guid, "string") || guid === "") {
		Log.Debug("[hotbarManager] ignored tool without a guid attribute");
		return;
	}

	const hotbar = world.get(entityId, Components.Hotbar);
	if (hotbar === undefined || !hotbar.items.some((hotbarItem) => hotbarItem.guid === guid)) {
		Log.Debug(`[hotbarManager] ignored tool for guid ${guid}: item is not in the hotbar`);
		return;
	}

	const item = getItemFromGUID(world, guid, itemPointers);
	if (item === undefined) {
		Log.Debug(`[hotbarManager] ignored tool for guid ${guid}: item is not live`);
		return;
	}

	task.spawn(() => {
		const toolGrip = character.Torso.WaitForChild("ToolGrip", 1);
		if (
			toolGrip === undefined ||
			!toolGrip.IsA("Motor6D") ||
			character.FindFirstChildWhichIsA("Tool") !== tool
		) {
			return;
		}

		toolGrip.Part1 = tool.FindFirstChild<BasePart>("Attach");
	});

	world.insert(entityId, hotbar.patch({ equipped: item.guid }));
}

function handleToolUnequip(world: World, entityId: AnyEntity, tool: Instance): void {
	if (!tool.IsA("Tool")) {
		return;
	}

	const hotbar = world.get(entityId, Components.Hotbar);
	const removedToolGUID = tool.GetAttribute<string>("guid");

	if (hotbar && removedToolGUID !== undefined && hotbar.equipped === removedToolGUID) {
		world.insert(entityId, hotbar.patch({ equipped: None }));
	}
}

function didHotbarInitialize(
	world: World,
	entityId: AnyEntity,
	hotbar: Component<Components["Hotbar"]>,
): void {
	if (hotbar.equipped === undefined) {
		world.insert(entityId, hotbar.patch({ equipped: hotbar.items[0]?.guid }));
	}
}

/*
 * Synchronizes the hotbar's equipped item with in-game tools and updates state
 * accordingly.
 */
function system(world: World, crate: Crate<ServerState>): void {
	for (const [entityId, hotbar] of world.query(Components.Hotbar)) {
		didHotbarInitialize(world, entityId, hotbar);

		const humanoid = getEntityHumanoid(entityId);
		if (!humanoid) {
			continue;
		}

		for (const [_, tool] of useEvent(humanoid.Parent, "ChildAdded")) {
			if (!tool.IsA("Tool")) {
				continue;
			}

			handleToolEquip(world, entityId, humanoid.Parent, tool, crate.getState("itemPointers"));
			break;
		}

		for (const [_, tool] of useEvent(humanoid.Parent, "ChildRemoved")) {
			handleToolUnequip(world, entityId, tool);
		}
	}
}

export const meta = {
	after: [toolManager],
	phase: "preAnimation",
	system,
} satisfies SystemStruct<[world: World, crate: Crate<ServerState>, ui: DebugWidgets]>;
