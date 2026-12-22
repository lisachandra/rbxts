import { createTestStore } from "@lisachandra/platform/document";
import { describe, expect, it } from "@rbxts/jest-globals";

describe("createTestStore", () => {
	it("should return an in-memory store, hook and virtual scheduler", () => {
		expect.assertions(4);

		const { hook, scheduler, store } = createTestStore<{ credits: number }>({
			name: "PlatformTestData",
			template: { credits: 0 },
		});

		expect(store).toBeDefined();
		expect(hook).toBeDefined();
		expect(scheduler).toBeDefined();
		expect(() => scheduler.step(0.1)).never.toThrow();
	});
});
