import { Components } from "@lisachandra/matter";

import "shared/matter/components";
import { describe, expect, it } from "@rbxts/jest-globals";
import type { AnyEntity } from "@rbxts/matter";
import { World } from "@rbxts/matter";
import { Workspace } from "@rbxts/services";

import * as serverSystems from "server/systems/barrel";

function queryCount(world: World, component: unknown): number {
	let count = 0;
	for (const _ of world.query(component as never)) {
		count += 1;
	}

	return count;
}

function makeRig(position = new Vector3(0, 0, 0), withRoot = true) {
	const character = new Instance("Model");
	const root = new Instance("Part");
	root.Name = "HumanoidRootPart";
	root.Position = position;
	if (withRoot) {
		root.Parent = character;
	}

	const player = { Character: character } as unknown as Player;
	return { character, player, root };
}

function makePlot(
	world: World,
	stage: Components["GardenPlot"]["stage"],
	options: { decayAt?: number; lastTouchedAt?: number; marker?: string; position?: Vector3 } = {},
) {
	const part = new Instance("Part");
	part.Position = options.position ?? new Vector3(0, 0, 0);
	if (options.marker !== undefined) {
		part.SetAttribute("markerLabel", options.marker);
	}

	const entity = world.spawn(
		Components.GardenPlot({
			lastTouchedAt: options.lastTouchedAt ?? os.clock(),
			part,
			plotId: "plot",
			progress: 0,
			stage,
		}),
		Components.DecayState({ nextDecayAt: options.decayAt ?? os.clock() + 30 }),
	) as AnyEntity;
	return { entity, part };
}

describe("garden bootstrap system", () => {
	it("should seed the garden once and ignore later calls", () => {
		expect.assertions(15);

		const world = new World();
		serverSystems.gardenBootstrap.meta.system(world as never);
		world.commitCommands();

		const folder = Workspace.Maps.FindFirstChild("GardenScraps") as Folder;

		expect(folder).toBeDefined();
		expect(folder.GetChildren().size()).toBe(14);
		expect(queryCount(world, Components.GardenProgress)).toBe(1);
		expect(queryCount(world, Components.GardenPlot)).toBe(6);
		expect(queryCount(world, Components.ResourcePickup)).toBe(6);
		expect(queryCount(world, Components.WaterSource)).toBe(2);

		let plotCount = 0;
		let plotsDirty = true;
		let plotsInteractive = true;
		let plotsVisual = true;
		let decaysFuture = true;
		for (const [, plot, interactable, decay] of world.query(
			Components.GardenPlot,
			Components.Interactable,
			Components.DecayState,
		)) {
			plotCount += 1;
			plotsDirty &&= plot.stage === "Dirty";
			plotsInteractive &&= interactable.kind === "Plot";
			plotsVisual &&= plot.part.GetAttribute("gardenStage") === "Dirty";
			decaysFuture &&= decay.nextDecayAt > os.clock();
		}

		expect(plotCount).toBe(6);
		expect(plotsDirty).toBe(true);
		expect(plotsInteractive).toBe(true);
		expect(plotsVisual).toBe(true);
		expect(decaysFuture).toBe(true);

		let pickupCount = 0;
		let pickupKinds = true;
		let pickupPrompts = true;
		for (const [, pickup, interactable] of world.query(
			Components.ResourcePickup,
			Components.Interactable,
		)) {
			pickupCount += 1;
			pickupKinds &&= pickup.kind === "Scrap" || pickup.kind === "Seed";
			pickupPrompts &&=
				interactable.kind === "Pickup" && interactable.prompt.sub(1, 7) === "Collect";
		}

		expect(pickupCount).toBe(6);
		expect(pickupKinds).toBe(true);
		expect(pickupPrompts).toBe(true);

		const secondWorld = new World();
		serverSystems.gardenBootstrap.meta.system(secondWorld as never);
		secondWorld.commitCommands();

		expect(queryCount(secondWorld, Components.GardenPlot)).toBe(0);

		folder.Destroy();
	});
});

describe("garden tick systems", () => {
	it("should regress neglected plots and skip protected stages", () => {
		expect.assertions(10);

		const world = new World();
		const now = os.clock();
		const watered = makePlot(world, "Watered", { decayAt: now - 5 });
		const planted = makePlot(world, "Planted", { decayAt: now - 5 });
		const cleared = makePlot(world, "Cleared", { decayAt: now - 5 });
		const dirty = makePlot(world, "Dirty", { decayAt: now - 5 });
		const grown = makePlot(world, "Grown", { decayAt: now - 5 });
		const fresh = makePlot(world, "Watered", { decayAt: now + 10 });
		world.commitCommands();

		serverSystems.decaySystem.meta.system(world as never);
		world.commitCommands();

		expect(world.get(watered.entity, Components.GardenPlot)?.stage).toBe("Planted");
		expect(watered.part.GetAttribute("gardenStage")).toBe("Planted");
		expect(world.get(planted.entity, Components.GardenPlot)?.stage).toBe("Cleared");
		expect(world.get(cleared.entity, Components.GardenPlot)?.stage).toBe("Dirty");
		expect(world.get(dirty.entity, Components.GardenPlot)?.stage).toBe("Dirty");
		expect(world.get(grown.entity, Components.GardenPlot)?.stage).toBe("Grown");
		expect(world.get(fresh.entity, Components.GardenPlot)?.stage).toBe("Watered");
		expect(world.get(watered.entity, Components.DecayState)!.nextDecayAt).toBeGreaterThan(now);
		expect(world.get(planted.entity, Components.DecayState)!.nextDecayAt).toBeGreaterThan(now);
		expect(world.get(cleared.entity, Components.DecayState)!.nextDecayAt).toBeGreaterThan(now);

		for (const { part } of [watered, planted, cleared, dirty, grown, fresh]) {
			part.Destroy();
		}
	});

	it("should grow watered plots once their growth time elapses", () => {
		expect.assertions(7);

		const world = new World();
		const now = os.clock();
		const old = makePlot(world, "Watered", { lastTouchedAt: now - 100 });
		const recent = makePlot(world, "Watered", { lastTouchedAt: now });
		const dry = makePlot(world, "Planted", { lastTouchedAt: now - 100 });
		world.commitCommands();

		serverSystems.growthSystem.meta.system(world as never);
		world.commitCommands();

		expect(world.get(old.entity, Components.GardenPlot)?.stage).toBe("Grown");
		expect(world.get(old.entity, Components.GardenPlot)?.progress).toBe(2);
		expect(old.part.GetAttribute("gardenStage")).toBe("Grown");
		expect(world.get(recent.entity, Components.GardenPlot)?.stage).toBe("Watered");
		expect(world.get(dry.entity, Components.GardenPlot)?.stage).toBe("Planted");
		expect(world.get(old.entity, Components.DecayState)!.nextDecayAt).toBeGreaterThan(now);
		expect(world.get(old.entity, Components.DecayState)!.nextDecayAt).toBeGreaterThan(
			world.get(recent.entity, Components.DecayState)!.nextDecayAt,
		);

		for (const { part } of [old, recent, dry]) {
			part.Destroy();
		}
	});

	it("should compute garden health and restored plots", () => {
		expect.assertions(8);

		const world = new World();
		const plots = [
			makePlot(world, "Dirty"),
			makePlot(world, "Cleared"),
			makePlot(world, "Grown"),
			makePlot(world, "Planted"),
		];
		const progressEntity = world.spawn(
			Components.GardenProgress({ harvested: 0, health: 0, restoredPlots: 0, totalPlots: 0 }),
		) as AnyEntity;
		world.commitCommands();
		serverSystems.progressSystem.meta.system(world as never);
		world.commitCommands();

		const progress = world.get(progressEntity, Components.GardenProgress)!;

		expect(progress.totalPlots).toBe(4);
		expect(progress.restoredPlots).toBe(3);
		expect(progress.health).toBe(75);

		const emptyWorld = new World();
		const emptyProgressEntity = emptyWorld.spawn(
			Components.GardenProgress({
				harvested: 1,
				health: 90,
				restoredPlots: 1,
				totalPlots: 1,
			}),
		) as AnyEntity;
		emptyWorld.commitCommands();
		serverSystems.progressSystem.meta.system(emptyWorld as never);
		emptyWorld.commitCommands();
		const emptyProgress = emptyWorld.get(emptyProgressEntity, Components.GardenProgress)!;

		expect(emptyProgress.totalPlots).toBe(0);
		expect(emptyProgress.restoredPlots).toBe(0);
		expect(emptyProgress.health).toBe(0);
		expect(emptyProgress.harvested).toBe(1);
		expect(world.get(progressEntity, Components.GardenProgress)).toBeDefined();

		for (const { part } of plots) {
			part.Destroy();
		}
	});

	it("should respawn pickups and let players collect the nearest resource", () => {
		expect.assertions(12);

		const world = new World();
		const rig = makeRig(new Vector3(0, 0, 0));
		const profile = world.spawn(
			Components.Profile({ janitor: {} as never, player: rig.player }),
		) as AnyEntity;
		const noRootRig = makeRig(new Vector3(0, 0, 0), false);
		world.spawn(Components.Profile({ janitor: {} as never, player: noRootRig.player }));

		const respawnPart = new Instance("Part");
		respawnPart.Position = new Vector3(50, 0, 0);
		const respawnEntity = world.spawn(
			Components.ResourcePickup({
				amount: 0,
				kind: "Seed",
				part: respawnPart,
				respawnAt: os.clock() - 1,
			}),
		) as AnyEntity;
		const waitingPart = new Instance("Part");
		waitingPart.Position = new Vector3(50, 0, 0);
		const waitingEntity = world.spawn(
			Components.ResourcePickup({
				amount: 0,
				kind: "Seed",
				part: waitingPart,
				respawnAt: os.clock() + 100,
			}),
		) as AnyEntity;
		const farPart = new Instance("Part");
		farPart.Position = new Vector3(100, 0, 0);
		world.spawn(Components.ResourcePickup({ amount: 1, kind: "Scrap", part: farPart }));

		const seedPart = new Instance("Part");
		seedPart.Position = new Vector3(2, 0, 0);
		const seedEntity = world.spawn(
			Components.ResourcePickup({ amount: 1, kind: "Seed", part: seedPart }),
		) as AnyEntity;
		const scrapPart = new Instance("Part");
		scrapPart.Position = new Vector3(1, 0, 0);
		const scrapEntity = world.spawn(
			Components.ResourcePickup({ amount: 1, kind: "Scrap", part: scrapPart }),
		) as AnyEntity;
		const emptyPart = new Instance("Part");
		emptyPart.Position = new Vector3(0, 0, 0);
		world.spawn(Components.ResourcePickup({ amount: 0, kind: "Harvest", part: emptyPart }));
		world.commitCommands();

		serverSystems.pickupSystem.meta.system(world as never);
		world.commitCommands();

		expect(world.get(respawnEntity, Components.ResourcePickup)?.amount).toBe(1);
		expect(world.get(respawnEntity, Components.ResourcePickup)?.respawnAt).toBeUndefined();
		expect(respawnPart.Transparency).toBe(0);
		expect(world.get(waitingEntity, Components.ResourcePickup)?.amount).toBe(0);
		expect(world.get(scrapEntity, Components.ResourcePickup)?.amount).toBe(0);
		expect(world.get(seedEntity, Components.ResourcePickup)?.amount).toBe(1);
		expect(world.get(scrapEntity, Components.ResourcePickup)?.respawnAt).toBeGreaterThan(
			os.clock(),
		);
		expect(world.get(profile, Components.CarryState)?.kind).toBe("Scrap");
		expect(world.get(profile, Components.CarryState)?.amount).toBe(1);
		expect(world.get(profile, Components.NotificationState)?.latest).toBe("Picked up Scrap");
		expect(scrapPart.Transparency).toBe(1);
		expect(world.get(profile, Components.CarryState)?.amount).toBe(1);

		for (const part of [respawnPart, waitingPart, farPart, seedPart, scrapPart, emptyPart]) {
			part.Destroy();
		}

		rig.character.Destroy();
		noRootRig.character.Destroy();
	});

	it("should skip pickup collection when the player already carries a resource", () => {
		expect.assertions(3);

		const world = new World();
		const rig = makeRig(new Vector3(0, 0, 0));
		const profile = world.spawn(
			Components.Profile({ janitor: {} as never, player: rig.player }),
			Components.CarryState({ amount: 1, kind: "Water" }),
		) as AnyEntity;
		const part = new Instance("Part");
		part.Position = new Vector3(1, 0, 0);
		const pickup = world.spawn(
			Components.ResourcePickup({ amount: 1, kind: "Seed", part }),
		) as AnyEntity;
		world.commitCommands();

		serverSystems.pickupSystem.meta.system(world as never);
		world.commitCommands();

		expect(world.get(pickup, Components.ResourcePickup)?.amount).toBe(1);
		expect(world.get(profile, Components.CarryState)?.kind).toBe("Water");
		expect(world.get(profile, Components.NotificationState)).toBeUndefined();

		part.Destroy();
		rig.character.Destroy();
	});

	it("should collect water and advance or harvest nearby plots", () => {
		expect.assertions(12);

		const world = new World();
		const rig = makeRig(new Vector3(0, 0, 0));
		const profile = world.spawn(
			Components.Profile({ janitor: {} as never, player: rig.player }),
		) as AnyEntity;
		const progressEntity = world.spawn(
			Components.GardenProgress({ harvested: 0, health: 0, restoredPlots: 0, totalPlots: 1 }),
		) as AnyEntity;
		const waterPart = new Instance("Part");
		waterPart.Position = new Vector3(5, 0, 0);
		world.spawn(Components.WaterSource({ part: waterPart, uses: 9999 }));
		const grown = makePlot(world, "Grown", {
			marker: "Harvest ready",
			position: new Vector3(1, 0, 0),
		});
		world.commitCommands();

		serverSystems.plotInteractionSystem.meta.system(world as never);
		world.commitCommands();

		expect(world.get(profile, Components.CarryState)?.kind).toBe("Water");
		expect(world.get(profile, Components.CarryState)?.amount).toBe(1);
		expect(world.get(profile, Components.NotificationState)?.latest).toBe("Harvest collected");
		expect(world.get(profile, Components.PromptState)?.text).toBe("Harvest ready");
		expect(world.get(grown.entity, Components.GardenPlot)?.stage).toBe("Dirty");
		expect(world.get(grown.entity, Components.GardenPlot)?.progress).toBe(0);
		expect(world.get(progressEntity, Components.GardenProgress)?.harvested).toBe(1);
		expect(grown.part.GetAttribute("gardenStage")).toBe("Dirty");

		const secondWorld = new World();
		const secondRig = makeRig(new Vector3(0, 0, 0));
		const secondProfile = secondWorld.spawn(
			Components.Profile({ janitor: {} as never, player: secondRig.player }),
			Components.CarryState({ amount: 1, kind: "Scrap" }),
		) as AnyEntity;
		const dirty = makePlot(secondWorld, "Dirty", {
			marker: "Needs scrap",
			position: new Vector3(1, 0, 0),
		});
		secondWorld.commitCommands();
		serverSystems.plotInteractionSystem.meta.system(secondWorld as never);
		secondWorld.commitCommands();

		expect(secondWorld.get(dirty.entity, Components.GardenPlot)?.stage).toBe("Cleared");
		expect(secondWorld.get(secondProfile, Components.CarryState)?.amount).toBe(0);
		expect(secondWorld.get(secondProfile, Components.NotificationState)?.latest).toBe(
			"Scrap used on plot",
		);
		expect(secondWorld.get(secondProfile, Components.PromptState)?.text).toBe("Needs scrap");

		waterPart.Destroy();
		grown.part.Destroy();
		rig.character.Destroy();
		dirty.part.Destroy();
		secondRig.character.Destroy();
	});

	it("should set water progress and ignore invalid plot interactions", () => {
		expect.assertions(8);

		const world = new World();
		const rig = makeRig(new Vector3(0, 0, 0));
		const profile = world.spawn(
			Components.Profile({ janitor: {} as never, player: rig.player }),
			Components.CarryState({ amount: 1, kind: "Water" }),
		) as AnyEntity;
		const planted = makePlot(world, "Planted", {
			marker: "Needs water",
			position: new Vector3(1, 0, 0),
		});
		world.commitCommands();

		serverSystems.plotInteractionSystem.meta.system(world as never);
		world.commitCommands();

		expect(world.get(planted.entity, Components.GardenPlot)?.stage).toBe("Watered");
		expect(world.get(planted.entity, Components.GardenPlot)?.progress).toBe(1);
		expect(world.get(profile, Components.CarryState)?.amount).toBe(0);
		expect(world.get(profile, Components.NotificationState)?.latest).toBe("Water used on plot");

		const secondWorld = new World();
		const secondRig = makeRig(new Vector3(0, 0, 0));
		const secondProfile = secondWorld.spawn(
			Components.Profile({ janitor: {} as never, player: secondRig.player }),
			Components.CarryState({ amount: 1, kind: "Seed" }),
		) as AnyEntity;
		const distant = makePlot(secondWorld, "Dirty", {
			marker: "Needs scrap",
			position: new Vector3(50, 0, 0),
		});
		const invalid = makePlot(secondWorld, "Dirty", {
			marker: "Needs scrap",
			position: new Vector3(1, 0, 0),
		});
		secondWorld.commitCommands();
		serverSystems.plotInteractionSystem.meta.system(secondWorld as never);
		secondWorld.commitCommands();

		expect(secondWorld.get(distant.entity, Components.GardenPlot)?.stage).toBe("Dirty");
		expect(secondWorld.get(invalid.entity, Components.GardenPlot)?.stage).toBe("Dirty");
		expect(secondWorld.get(secondProfile, Components.CarryState)?.amount).toBe(1);
		expect(secondWorld.get(secondProfile, Components.PromptState)?.text).toBe("Needs scrap");

		planted.part.Destroy();
		rig.character.Destroy();
		distant.part.Destroy();
		invalid.part.Destroy();
		secondRig.character.Destroy();
	});

	it("should still harvest grown plots without a progress entity", () => {
		expect.assertions(2);

		const world = new World();
		const rig = makeRig(new Vector3(0, 0, 0));
		const profile = world.spawn(
			Components.Profile({ janitor: {} as never, player: rig.player }),
		) as AnyEntity;
		const grown = makePlot(world, "Grown", { marker: "Harvest ready" });
		world.commitCommands();

		serverSystems.plotInteractionSystem.meta.system(world as never);
		world.commitCommands();

		expect(world.get(grown.entity, Components.GardenPlot)?.stage).toBe("Dirty");
		expect(world.get(profile, Components.PromptState)?.text).toBe("Harvest ready");

		grown.part.Destroy();
		rig.character.Destroy();
	});
});
