import "./setup";

import {
	getAnimationFromId,
	getSoundFromId,
	getSoundGroupFromId,
} from "@lisachandra/core/utils/asset";
import { describe, expect, it } from "@rbxts/jest-globals";

describe("asset lookup", () => {
	it("should find the fixtures indexed at module load", () => {
		expect.assertions(3);

		expect(getSoundFromId(11)?.Name).toBe("FixtureSound");
		expect(getSoundGroupFromId(22)?.Name).toBe("FixtureSoundGroup");
		expect(getAnimationFromId(33)?.Name).toBe("FixtureAnimation");
	});

	it("should answer undefined for unknown ids", () => {
		expect.assertions(3);

		expect(getSoundFromId(123456789)).toBeUndefined();
		expect(getSoundGroupFromId(123456789)).toBeUndefined();
		expect(getAnimationFromId(123456789)).toBeUndefined();
	});
});
