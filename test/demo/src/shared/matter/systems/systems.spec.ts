import { Components, registry } from "@lisachandra/matter";

import "shared/matter/components";
import { describe, expect, it } from "@rbxts/jest-globals";
import { World } from "@rbxts/matter";

import { gardenLifecycle, proximityPrompts } from "shared/matter/systems/barrel";

describe("shared matter systems", () => {
	it("should run placeholder systems and register demo codecs", () => {
		expect.assertions(16);

		const world = new World();
		gardenLifecycle.meta.system(world as never);
		proximityPrompts.meta.system(world as never);

		expect(Components.GardenPlot).toBeDefined();
		expect(Components.NotificationState).toBeDefined();
		expect(
			Components.GardenProgress({ harvested: 0, health: 0, restoredPlots: 0, totalPlots: 0 }),
		).toBeDefined();
		expect(Components.CarryState()).toBeDefined();

		const payload = { harvested: 1, health: 2, restoredPlots: 3, totalPlots: 4 };
		for (const key of ["GardenProgress", "CarryState", "PromptState", "NotificationState"]) {
			const codec = registry.get(key);

			expect(codec).toBeDefined();
			expect(
				codec!.serializer({ new: payload } as never, 1 as never, 1 as never, false, true),
			).toBe(payload);
			expect(codec!.deserializer(payload as never, 1 as never)).toBe(payload);
		}
	});
});
