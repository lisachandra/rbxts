import { Components } from "@lisachandra/matter";
import { describe, expect, it } from "@rbxts/jest-globals";
import { World } from "@rbxts/matter";

import * as clientSystems from "client/systems/barrel";

describe("client placeholder systems", () => {
	it("should run presentation and prompt systems", () => {
		expect.assertions(3);

		const world = new World();
		clientSystems.gardenPresentation.meta.system(world as never);
		clientSystems.promptSystem.meta.system(world as never);

		expect(Components.GardenPlot).toBeDefined();
		expect(world.contains(1 as never)).toBe(false);
		expect(world.query(Components.GardenPlot)).toBeDefined();
	});
});
