import { distance } from "@lisachandra/core/utils/cframe";
import { describe, expect, it } from "@rbxts/jest-globals";

describe("cframe distance", () => {
	it("should return the positional distance when it is smaller than the angular distance", () => {
		expect.assertions(1);

		const a = new CFrame(0, 0, 0);
		const b = new CFrame(0.1, 0, 0).mul(CFrame.Angles(1, 0, 0));

		expect(distance(a, b)).toBeCloseTo(0.1);
	});

	it("should return the angular distance when it is smaller than the positional distance", () => {
		expect.assertions(1);

		const a = new CFrame(0, 0, 0);
		const b = new CFrame(100, 0, 0).mul(CFrame.Angles(0.5, 0, 0));

		expect(distance(a, b)).toBeCloseTo(0.5, 2);
	});

	it("should answer zero for identical frames", () => {
		expect.assertions(1);

		expect(distance(new CFrame(1, 2, 3), new CFrame(1, 2, 3))).toBe(0);
	});
});
