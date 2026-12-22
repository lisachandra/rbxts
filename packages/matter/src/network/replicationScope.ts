import type { AnyComponent, AnyEntity, World } from "@rbxts/matter";

import type { ChangeRecord, ComponentKey } from "../components";
import { Components } from "../components";
import type { ReplicationTracker } from "./replicationTracker";

/**
 * Decides whether a component entity's replication scope admits a viewer.
 *
 * @remarks
 *   A despawned component entity no longer has a readable scope: its change record may still be
 *   delivered earlier in the same frame, so the scope check passes and the tracker's known-entity
 *   gate decides whether a removal is safe to send.
 * @param world - The Matter world.
 * @param viewerEntityId - The viewer's entity id.
 * @param componentEntityId - The entity that owns the component or its removal record.
 * @param componentName - The replicated component being checked.
 * @returns Whether the viewer is within the component's replication scope.
 */
export function componentIsWithinScope(
	world: World,
	viewerEntityId: AnyEntity,
	componentEntityId: AnyEntity,
	componentName: ComponentKey,
): boolean {
	if (!world.contains(componentEntityId)) {
		return true;
	}

	const scope = world.get(componentEntityId, Components.ReplicationScope);
	if (!scope) {
		return true;
	}

	const entry = scope.find((value) => value.components.includes(componentName));
	if (!entry) {
		return true;
	}

	const idsIncludeEntity = entry.ids.includes(viewerEntityId);
	return entry.mode === "include" ? idsIncludeEntity : !idsIncludeEntity;
}

/**
 * Decides whether a component change record should be replicated to one viewer.
 *
 * @remarks
 *   This combines scope admission with the removal safety gate: a viewer that never knew an entity
 *   must not receive its removal because the client cannot apply a removal for an unknown entity.
 *   Initialized-player and owner-mode checks stay in the replication manager.
 * @param world - The Matter world.
 * @param tracker - The server replication tracker.
 * @param player - The viewer's player.
 * @param viewerEntityId - The viewer's entity id.
 * @param targetEntityId - The entity whose component changed.
 * @param componentName - The replicated component that changed.
 * @param record - The component change record.
 * @returns Whether the viewer should receive this change record.
 */
export function shouldReplicateComponentChange(
	world: World,
	tracker: ReplicationTracker,
	player: Player,
	viewerEntityId: AnyEntity,
	targetEntityId: AnyEntity,
	componentName: ComponentKey,
	record: ChangeRecord<AnyComponent>,
): boolean {
	if (!componentIsWithinScope(world, viewerEntityId, targetEntityId, componentName)) {
		return false;
	}

	return record.new !== undefined || tracker.knowsEntity(player, targetEntityId);
}
