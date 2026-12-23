import type { ServerState } from "@lisachandra/core/store";
import { store } from "@lisachandra/core/store";
/*
 * This system synchronizes in-game items with corresponding tools in the
 * player's hotbar. It creates tools for newly added items and ensures proper
 * cleanup when items are removed. It also manages NPC hotbar's and their
 * associated tools.
 */
import type { Crate } from "@rbxts/crate";
import type { DebugWidgets, SystemStruct, World } from "@rbxts/matter";
import { equals } from "@rbxts/sift/Array";

import { Components, type Item } from "../../../components";
import { getItemTool } from "../../../utils/item/lookup";
import { meta as itemManager } from "./itemManager";

function getToolContainers(hotbar: Instance, profile: N<Components["Profile"]>): Array<Instance> {
	const containers = [hotbar];

	if (profile !== undefined) {
		const { player } = profile;

		if (player.Backpack !== undefined && !containers.includes(player.Backpack)) {
			containers.push(player.Backpack);
		}

		if (player.Character !== undefined) {
			containers.push(player.Character);
		}

		containers.push(player);
	}

	return containers;
}

function findMatchingTools(item: Item, containers: Array<Instance>): Array<Tool> {
	const tools = new Array<Tool>();
	const add = (tool: Tool): void => {
		if (!tools.includes(tool)) {
			tools.push(tool);
		}
	};

	if (item.tool !== undefined) {
		add(item.tool);
	}

	for (const container of containers) {
		for (const child of container.GetChildren()) {
			if (child.IsA("Tool") && child.GetAttribute<string>("guid") === item.guid) {
				add(child as Tool);
			}
		}
	}

	return tools;
}

function handleToolRemoval(
	itemsToRemove: Array<Item>,
	hotbar: Instance,
	profile: N<Components["Profile"]>,
): void {
	if (itemsToRemove.size() === 0) {
		return;
	}

	const containers = getToolContainers(hotbar, profile);

	for (const item of itemsToRemove) {
		for (const tool of findMatchingTools(item, containers)) {
			if (tool.Parent !== undefined) {
				tool.Parent = undefined;
			}
		}

		item.tool = undefined;
	}
}

function handleToolCreation(itemsToAdd: Array<Item>, hotbar: Instance): void {
	for (const item of itemsToAdd) {
		const tool = item.tool ?? getItemTool(item.id)!.Clone();

		tool.SetAttribute("guid", item.guid);
		tool.Parent = hotbar;
		item.tool = tool;
	}
}

/* Handles synchronization of tools in the hotbar with in-game items. */
function system(world: World): void {
	for (const [entityId, record] of world.queryChanged(Components.Hotbar)) {
		if (
			(record.old || !record.new) &&
			(!record.new || !record.old || equals(record.new.items, record.old.items))
		) {
			continue;
		}

		const itemsToRemove =
			record.old?.items.filter(
				(oldItem) => !record.new!.items.some((newItem) => oldItem.guid === newItem.guid),
			) ?? [];

		const itemsToAdd = record.old
			? record.new.items
					.filter(
						(newItem) =>
							!record.old!.items.some((oldItem) => oldItem.guid === newItem.guid),
					)
					.filter((item) => !itemsToRemove.includes(item))
			: record.new.items;

		const profile = world.get(entityId, Components.Profile);
		const hotbar = profile
			? profile.player.Backpack!
			: (store.hotbar.FindFirstChild(`${entityId}`) ?? new Instance("Folder"));

		handleToolRemoval(itemsToRemove, hotbar, profile);
		handleToolCreation(itemsToAdd, hotbar);
	}
}

export const meta = {
	after: [itemManager],
	phase: "preAnimation",
	system,
} satisfies SystemStruct<[world: World, crate: Crate<ServerState>, ui: DebugWidgets]>;
