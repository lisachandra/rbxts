import {
	applyHumanoidDescription,
	configureDocumentAccessor,
	lazyConnect,
	lazyDisconnect,
	loadAnimation,
	loadFlag,
	tween,
	waitForFirst,
} from "@lisachandra/core/utils/main";
import { describe, expect, it } from "@rbxts/jest-globals";

describe("main runtime helpers", () => {
	it("should accept a document accessor configuration", () => {
		expect.assertions(1);

		expect(() => configureDocumentAccessor(() => ({ document: undefined }))).never.toThrow();
	});

	it("should halt on an event or connection without a supported method", () => {
		expect.assertions(2);

		expect(() => lazyConnect({} as never, () => {})).toThrow();
		expect(() => lazyDisconnect({} as never)).toThrow();
	});

	it("should load a flag and answer false when the environment rejects it", async () => {
		expect.assertions(1);

		expect(await loadFlag("rbxts-test-flag")).toBe(false);
	});

	it("should race several promises and resolve the first", async () => {
		expect.assertions(1);

		expect(await waitForFirst(Promise.resolve<defined>("first"))).toBe("first");
	});

	it("should cache animation tracks per controller and clear them on destroy", async () => {
		expect.assertions(5);

		let destroyCallback: undefined | (() => void);
		const animation = {
			GetAttribute() {
				return undefined;
			},
			SetAttribute() {},
		};
		const track = { Animation: animation, Priority: { Name: "Core" } };
		const controller = {
			Animator: {
				LoadAnimation() {
					return track;
				},
			},
			Destroying: {
				Connect(callback: () => void) {
					destroyCallback = callback;
					return { Disconnect() {} };
				},
			},
			GetFullName() {
				return "Controller";
			},
		};

		const first = await loadAnimation(controller as never, animation as never);
		const second = await loadAnimation(controller as never, animation as never);

		expect(first.cached).toBe(false);
		expect(first.track).toBe(track);
		expect(second.cached).toBe(true);
		expect(second.track).toBe(track);
		expect(() => destroyCallback?.()).never.toThrow();
	});

	it("should tick a tween callback and resolve once elapsed time passes", async () => {
		expect.assertions(2);

		const listeners = new Array<() => void>();
		const event = {
			Connect(callback: () => void) {
				listeners.push(callback);
				return { Disconnect() {} };
			},
		};
		let calls = 0;
		tween(event, new TweenInfo(10), () => {
			calls++;
		});

		for (const listener of listeners) {
			listener();
		}

		expect(calls).toBe(1);

		const finishingListeners = new Array<() => void>();
		const finishingEvent = {
			Connect(callback: () => void) {
				finishingListeners.push(callback);
				return { Disconnect() {} };
			},
		};
		const finishing = tween(finishingEvent, new TweenInfo(0), () => {});
		await Promise.delay(0.01);
		for (const listener of finishingListeners) {
			listener();
		}

		await finishing;

		expect(calls).toBe(1);
	});

	it("should apply a description to a humanoid and its clothing", () => {
		expect.assertions(4);

		const rootPart = { Transparency: 0 };
		const pants = { PantsTemplate: "" };
		const shirt = { ShirtTemplate: "" };
		const humanoid = {
			ApplyDescriptionReset() {},
			Parent: {
				FindFirstChildOfClass(className: string) {
					return className === "Pants" ? pants : shirt;
				},
			},
			RootPart: rootPart,
		};

		applyHumanoidDescription(humanoid as never, { Pants: 123, Shirt: 456 } as never);

		expect(rootPart.Transparency).toBe(1);
		expect(pants.PantsTemplate).toBe("rbxassetid://123");
		expect(shirt.ShirtTemplate).toBe("rbxassetid://456");
		expect(humanoid.RootPart).toBe(rootPart);
	});
});
