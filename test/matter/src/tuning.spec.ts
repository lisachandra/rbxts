import {
	configureRuntimeAdapters,
	getPlayerLoadTimeoutSeconds,
	getSoundGcSettings,
} from "@lisachandra/matter";
import { describe, expect, it } from "@rbxts/jest-globals";

describe("matter tuning", () => {
	it("should use package defaults until the consumer overrides them", () => {
		expect.assertions(4);

		expect(getPlayerLoadTimeoutSeconds()).toBe(60);
		expect(getSoundGcSettings()).toEqual({ idleSeconds: 10, intervalSeconds: 1 });

		configureRuntimeAdapters({
			tuning: {
				playerLoadTimeoutSeconds: 15,
				soundGcIdleSeconds: 4,
				soundGcIntervalSeconds: 0.5,
			},
		});

		expect(getPlayerLoadTimeoutSeconds()).toBe(15);
		expect(getSoundGcSettings()).toEqual({ idleSeconds: 4, intervalSeconds: 0.5 });
	});
});
