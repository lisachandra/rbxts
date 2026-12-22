import { iterativeLerpColorArray } from "@lisachandra/core/utils/color";
import { describe, expect, it } from "@rbxts/jest-globals";

describe("iterativeLerpColorArray", () => {
	it("should return the first color for a single-element list", () => {
		expect.assertions(1);

		const red = new Color3(1, 0, 0);

		expect(iterativeLerpColorArray([red], 0.5)).toBe(red);
	});

	it("should interpolate across multiple colors with the same alpha", () => {
		expect.assertions(3);

		const colors = [new Color3(1, 0, 0), new Color3(0, 0, 1)];
		const result = iterativeLerpColorArray(colors, 0.5);

		expect(typeOf(result)).toBe("Color3");
		expect(result.R).toBeCloseTo(0.5);
		expect(result.B).toBeCloseTo(0.5);
	});

	it("should clamp the interpolation factor to the 0..1 range", () => {
		expect.assertions(2);

		const colors = [new Color3(1, 0, 0), new Color3(0, 0, 1)];

		expect(iterativeLerpColorArray(colors, -1)).toBe(colors[0]);
		expect(iterativeLerpColorArray(colors, 2)).toBe(colors[1]);
	});

	it("should default to black for an empty list", () => {
		expect.assertions(1);

		expect(iterativeLerpColorArray([], 0.5)).toBe(new Color3(0, 0, 0));
	});
});
