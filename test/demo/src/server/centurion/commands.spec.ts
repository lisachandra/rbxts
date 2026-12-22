import { store } from "@lisachandra/core/store";
import { Components } from "@lisachandra/matter";

import "shared/matter/components";
import { describe, expect, it } from "@rbxts/jest-globals";
import type { AnyEntity } from "@rbxts/matter";
import { World } from "@rbxts/matter";
import { Workspace } from "@rbxts/services";

import {
	GardenFillWaterCommand,
	GardenGrowCommand,
	GardenProgressCommand,
	GardenResetCommand,
} from "server/centurion/commands/garden";
import "server/centurion";

function plot(world: World, stage: Components["GardenPlot"]["stage"]) {
	const part = new Instance("Part");
	part.Parent = Workspace;
	const entity = world.spawn(
		Components.GardenPlot({
			lastTouchedAt: 0,
			part,
			plotId: "plot",
			progress: 1,
			stage,
		}),
		Components.DecayState({ nextDecayAt: 0 }),
	) as AnyEntity;
	return { entity, part };
}

describe("garden admin commands", () => {
	it("should reset and grow plots through the registered command classes", () => {
		expect.assertions(9);

		const world = new World();
		const previousWorld = store.world;
		store.world = world as never;
		const resetPlot = plot(world, "Watered");
		const growPlot = plot(world, "Watered");
		const dryPlot = plot(world, "Dirty");
		world.commitCommands();

		new GardenResetCommand().gardenreset({} as never);
		world.commitCommands();

		expect(world.get(resetPlot.entity, Components.GardenPlot)?.stage).toBe("Dirty");
		expect(world.get(resetPlot.entity, Components.GardenPlot)?.progress).toBe(0);
		expect(resetPlot.part.GetAttribute("gardenStage")).toBe("Dirty");
		expect(world.get(resetPlot.entity, Components.DecayState)!.nextDecayAt).toBeGreaterThan(0);

		world.insert(
			growPlot.entity,
			Components.GardenPlot({
				lastTouchedAt: 0,
				part: growPlot.part,
				plotId: "plot",
				progress: 1,
				stage: "Watered",
			}),
		);
		world.commitCommands();
		new GardenGrowCommand().gardengrow({} as never);
		world.commitCommands();

		expect(world.get(growPlot.entity, Components.GardenPlot)?.stage).toBe("Grown");
		expect(world.get(growPlot.entity, Components.GardenPlot)?.progress).toBe(2);
		expect(growPlot.part.GetAttribute("gardenStage")).toBe("Grown");
		expect(world.get(dryPlot.entity, Components.GardenPlot)?.stage).toBe("Dirty");
		expect(world.get(resetPlot.entity, Components.GardenPlot)?.stage).toBe("Dirty");

		resetPlot.part.Destroy();
		growPlot.part.Destroy();
		dryPlot.part.Destroy();
		store.world = previousWorld;
	});

	it("should fill water for the executor and print progress", () => {
		expect.assertions(6);

		const world = new World();
		const previousWorld = store.world;
		store.world = world as never;
		const entity = world.spawn() as AnyEntity;
		const missingEntity = world.spawn() as AnyEntity;
		const progressEntity = world.spawn(
			Components.GardenProgress({
				harvested: 2,
				health: 50,
				restoredPlots: 3,
				totalPlots: 6,
			}),
		) as AnyEntity;
		world.commitCommands();

		const executor = {
			GetAttribute: (_self: unknown, name: string) =>
				name === "serverEntityId" ? entity : undefined,
		} as unknown as Player;
		new GardenFillWaterCommand().gardenfillwater({ executor } as never);
		world.commitCommands();

		expect(world.get(entity, Components.CarryState)?.kind).toBe("Water");
		expect(world.get(entity, Components.CarryState)?.amount).toBe(1);
		expect(world.get(entity, Components.NotificationState)?.latest).toBe("Admin granted water");

		const noEntityExecutor = {
			GetAttribute: (_self: unknown) => undefined,
		} as unknown as Player;
		new GardenFillWaterCommand().gardenfillwater({ executor: noEntityExecutor } as never);
		world.commitCommands();

		expect(world.get(missingEntity, Components.CarryState)).toBeUndefined();

		new GardenProgressCommand().gardenprogress({} as never);

		expect(world.get(progressEntity, Components.GardenProgress)?.health).toBe(50);

		const emptyWorld = new World();
		store.world = emptyWorld as never;
		new GardenProgressCommand().gardenprogress({} as never);

		expect(emptyWorld.contains(progressEntity)).toBe(false);

		store.world = previousWorld;
	});
});
