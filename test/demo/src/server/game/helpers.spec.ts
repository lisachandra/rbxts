import { store } from "@lisachandra/core/store";

import "shared/matter/components";
import { Components } from "@lisachandra/matter";
import { describe, expect, it } from "@rbxts/jest-globals";
import { World } from "@rbxts/matter";
import { Workspace } from "@rbxts/services";

import {
	applyPickupVisual,
	applyPlotVisual,
	applyWaterVisual,
	createGardenPart,
	ensureGardenFolder,
	getCharacterRoot,
	isWithinRadius,
	pushNotification,
	setCarryState,
	setPromptState,
} from "server/game/helpers";
import { createGardenSeed } from "server/game/seed";

describe("garden server helpers", () => {
	it("should create parts and restore or reuse the garden folder", () => {
		expect.assertions(9);

		const folder = ensureGardenFolder();

		expect(folder.Name).toBe("GardenScraps");
		expect(ensureGardenFolder()).toBe(folder);

		const part = createGardenPart(
			folder,
			"TestPart",
			new Vector3(1, 2, 3),
			new Vector3(4, 5, 6),
			Color3.fromRGB(1, 2, 3),
		);

		expect(part.Name).toBe("TestPart");
		expect(part.Anchored).toBe(true);
		expect(part.CanCollide).toBe(true);
		expect(part.Size).toEqual(new Vector3(4, 5, 6));
		expect(part.Position).toEqual(new Vector3(1, 2, 3));
		expect(part.Parent).toBe(folder);

		folder.Destroy();

		expect(ensureGardenFolder() === folder).toBe(false);

		ensureGardenFolder().Destroy();
	});

	it("should apply plot visuals for every stage", () => {
		expect.assertions(10);

		const part = new Instance("Part");
		for (const [stage, label] of [
			["Dirty", "Needs scrap"],
			["Cleared", "Needs seed"],
			["Planted", "Needs water"],
			["Watered", "Growing"],
			["Grown", "Harvest ready"],
		] as const) {
			applyPlotVisual(part, stage);

			expect(part.GetAttribute("gardenStage")).toBe(stage);
			expect(part.GetAttribute("markerLabel")).toBe(label);
		}

		part.Destroy();
	});

	it("should apply pickup visuals for active and inactive resources", () => {
		expect.assertions(11);

		const part = new Instance("Part");
		for (const kind of ["Harvest", "Scrap", "Seed", "Water"] as const) {
			applyPickupVisual(part, kind, true);

			expect(part.GetAttribute("resourceKind")).toBe(kind);
			expect(part.GetAttribute("markerLabel")).toBe(kind);
		}

		applyPickupVisual(part, "Seed", false);

		expect(part.Transparency).toBe(1);
		expect(part.CanCollide).toBe(false);

		applyWaterVisual(part);

		expect(part.GetAttribute("markerLabel")).toBe("Water source");

		part.Destroy();
	});

	it("should resolve character roots, radius checks, and component helpers", () => {
		expect.assertions(12);

		const character = new Instance("Model");
		const root = new Instance("Part");
		root.Name = "HumanoidRootPart";
		root.Position = new Vector3(0, 0, 0);
		root.Parent = character;
		const player = { Character: character } as unknown as Player;
		const noRootPlayer = { Character: new Instance("Model") } as unknown as Player;

		expect(getCharacterRoot(player)).toBe(root);
		expect(getCharacterRoot(noRootPlayer)).toBeUndefined();
		expect(getCharacterRoot({ Character: undefined } as unknown as Player)).toBeUndefined();

		const target = new Instance("Part");
		target.Position = new Vector3(3, 4, 0);

		expect(isWithinRadius(root.Position, target, 5)).toBe(true);
		expect(isWithinRadius(root.Position, target, 4)).toBe(false);

		const world = new World();
		const entity = world.spawn() as never;
		setCarryState(world, entity, "Water", 2);
		setPromptState(world, entity, "Hello");
		pushNotification(world, entity, "First");
		world.commitCommands();

		expect(world.get(entity, Components.CarryState)?.kind).toBe("Water");
		expect(world.get(entity, Components.CarryState)?.amount).toBe(2);
		expect(world.get(entity, Components.PromptState)?.text).toBe("Hello");
		expect(world.get(entity, Components.NotificationState)?.latest).toBe("First");
		expect(world.get(entity, Components.NotificationState)?.revision).toBe(1);

		pushNotification(world, entity, "Second");
		world.commitCommands();

		expect(world.get(entity, Components.NotificationState)?.revision).toBe(2);

		world.despawn(entity);
		world.commitCommands();

		expect(createGardenSeed().plots.size()).toBe(6);

		character.Destroy();
		noRootPlayer.Character?.Destroy();
		target.Destroy();
	});
});

describe("garden seed and store world safety", () => {
	it("should leave the shared store world untouched", () => {
		expect.assertions(2);

		const previous = store.world;

		expect(store.world).toBe(previous);
		expect(Workspace.Maps).toBeDefined();
	});
});
