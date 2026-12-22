import { describe, expect, it } from "@rbxts/jest-globals";

import {
	advancePlotStage,
	computeGardenCompletion,
	computeGardenHealth,
	isRestoredPlot,
	regressPlotStage,
} from "shared/game/helpers";
import { plotStages, promptKinds, resourceKinds } from "shared/game/types";

describe("garden helpers", () => {
	it("should progress a plot in the correct order", () => {
		expect.assertions(3);
		expect(advancePlotStage("Dirty", "Scrap")).toBe("Cleared");
		expect(advancePlotStage("Cleared", "Seed")).toBe("Planted");
		expect(advancePlotStage("Planted", "Water")).toBe("Watered");
	});

	it("should not allow invalid transitions", () => {
		expect.assertions(2);
		expect(advancePlotStage("Dirty", "Seed")).toBe("Dirty");
		expect(advancePlotStage("Cleared", "Water")).toBe("Cleared");
	});

	it("should regress neglected plots", () => {
		expect.assertions(2);
		expect(regressPlotStage("Watered")).toBe("Planted");
		expect(regressPlotStage("Planted")).toBe("Cleared");
	});

	it("should compute completion from restored plots", () => {
		expect.assertions(1);
		expect(computeGardenCompletion(3, 6)).toBe(0.5);
	});
});

describe("garden helper edge cases", () => {
	it("should keep rejected advances unchanged and handle remaining regressions", () => {
		expect.assertions(6);
		expect(advancePlotStage("Watered", "Water")).toBe("Watered");
		expect(advancePlotStage("Planted", "Seed")).toBe("Planted");
		expect(regressPlotStage("Cleared")).toBe("Dirty");
		expect(regressPlotStage("Dirty")).toBe("Dirty");
		expect(regressPlotStage("Grown")).toBe("Grown");
		expect(isRestoredPlot("Planted")).toBe(true);
	});

	it("should handle empty gardens and expose vocabularies", () => {
		expect.assertions(7);
		expect(isRestoredPlot("Dirty")).toBe(false);
		expect(computeGardenCompletion(0, 0)).toBe(0);
		expect(computeGardenCompletion(2, 4)).toBe(0.5);
		expect(computeGardenHealth(3, 6)).toBe(0.5);
		expect(plotStages.size()).toBe(5);
		expect(resourceKinds.size()).toBe(4);
		expect(promptKinds.size()).toBe(4);
	});
});
