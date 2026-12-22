import { createReplicationTracker, shouldReplicateComponentChange } from "@lisachandra/matter";
import { Components } from "@lisachandra/matter/components";
import type { ChangeRecord, ComponentKey } from "@lisachandra/matter/components";
import { describe, expect, it } from "@rbxts/jest-globals";
import { type AnyComponent, type AnyEntity, World } from "@rbxts/matter";

const player = {} as Player;
const viewer = 10 as AnyEntity;
const otherViewer = 11 as AnyEntity;

function spawnScopedTarget(world: World, allowedViewer: AnyEntity): AnyEntity {
	const componentName: ComponentKey = "Inventory";
	return world.spawn(
		Components.Inventory({ items: [] }),
		Components.ReplicationScope([
			{
				components: [componentName],
				ids: [allowedViewer],
				mode: "include",
			},
		]),
	) as AnyEntity;
}

function removalRecord(world: World, entity: AnyEntity): ChangeRecord<AnyComponent> {
	return { old: world.get(entity, Components.Inventory)! } as ChangeRecord<AnyComponent>;
}

describe("replication scope gate", () => {
	it("should respect a live include scope", () => {
		expect.assertions(1);

		const world = new World();
		const target = spawnScopedTarget(world, otherViewer);
		const tracker = createReplicationTracker();

		expect(
			shouldReplicateComponentChange(world, tracker, player, viewer, target, "Inventory", {
				new: Components.Inventory({ items: [] }),
			} as ChangeRecord<AnyComponent>),
		).toBe(false);
	});

	it("should accept a despawned scoped entity's removal for a viewer that knew it", () => {
		expect.assertions(1);

		const world = new World();
		const target = spawnScopedTarget(world, viewer);
		const record = removalRecord(world, target);
		world.despawn(target);

		const tracker = createReplicationTracker();
		tracker.trackEntity(player, target);

		expect(
			shouldReplicateComponentChange(
				world,
				tracker,
				player,
				viewer,
				target,
				"Inventory",
				record,
			),
		).toBe(true);
	});

	it("should reject a despawned entity's removal for a viewer that never knew it", () => {
		expect.assertions(1);

		const world = new World();
		const target = spawnScopedTarget(world, viewer);
		const record = removalRecord(world, target);
		world.despawn(target);

		const tracker = createReplicationTracker();

		expect(
			shouldReplicateComponentChange(
				world,
				tracker,
				player,
				viewer,
				target,
				"Inventory",
				record,
			),
		).toBe(false);
	});
});
