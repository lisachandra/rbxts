import { useThrottle } from "@lisachandra/matter/hooks/useThrottle";
import { describe, expect, it } from "@rbxts/jest-globals";
import Signal from "@rbxts/lemon-signal";
import { Loop, World } from "@rbxts/matter";

/*
 * `useThrottle` relies on Matter's `useHookState` cleanup callback, which runs each frame while a
 * discriminator is not being called and returns `true` to retain the stored timer. The timer's
 * `expiry` is an absolute `os.clock()` timestamp, so the callback must compare against that
 * timestamp (`now < expiry`) rather than elapsed time: comparing elapsed time against the absolute
 * expiry kept storage alive until roughly `2 * clock + seconds` on long-running servers and ran
 * cleanup every frame in the meantime.
 *
 * These specs use the real clock and wait past the window. r-engine starts its virtual clock at
 * 10000, so the old predicate still retains well past `expiry` while the fixed predicate releases at
 * `expiry`. The harness is local to each spec, matching `useChange.spec.ts`.
 */

function harness() {
	const world = new World();
	const loop = new Loop(world);
	const event = new Signal();
	const connections = loop.begin({ default: event } as unknown as Record<
		string,
		RBXScriptSignal
	>);

	return {
		disconnect: () => {
			for (const [, connection] of pairs(connections)) {
				connection.Disconnect();
			}
		},
		fire: () => {
			event.Fire();
		},
		loop,
	};
}

const SECONDS = 0.05;
const MARGIN = 0.02;

/** Yields until `os.clock()` reaches `deadline`, optionally running a frame after each yield. */
async function waitUntil(deadline: number, onFrame?: () => void): Promise<void> {
	do {
		await Promise.delay(0.01);
		onFrame?.();
	} while (os.clock() < deadline);
}

describe("useThrottle", () => {
	it("should release state for a discriminator that stops being called once the throttle window expires", async () => {
		expect.assertions(2);

		const { disconnect, fire, loop } = harness();
		const results = new Array<boolean>();
		let active = true;

		loop.scheduleSystem(() => {
			if (!active) {
				return;
			}

			results.push(useThrottle(SECONDS, "abandoned"));
		});

		const startedAt = os.clock();
		fire();

		expect(results).toEqual([false]);

		// Stop calling the hook, but keep running frames so Matter's cleanup callback runs.
		active = false;
		await waitUntil(startedAt + SECONDS + MARGIN, fire);

		// The storage must be gone, so this is a fresh first call (`false`), not a throttled `true`.
		active = true;
		fire();
		disconnect();

		expect(results).toEqual([false, false]);
	});

	it("should answer false on the first call", () => {
		expect.assertions(1);

		const { disconnect, fire, loop } = harness();
		const results = new Array<boolean>();

		loop.scheduleSystem(() => {
			results.push(useThrottle(SECONDS, "first"));
		});

		fire();
		disconnect();

		expect(results).toEqual([false]);
	});

	it("should answer true once the interval has elapsed since the last true", async () => {
		expect.assertions(4);

		const { disconnect, fire, loop } = harness();
		const results = new Array<boolean>();
		let active = true;

		loop.scheduleSystem(() => {
			if (!active) {
				return;
			}

			results.push(useThrottle(SECONDS, "interval"));
		});

		const startedAt = os.clock();
		fire();

		expect(results).toEqual([false]);

		// Advance the clock without running the hook; with no frames, cleanup does not run either.
		active = false;
		await waitUntil(startedAt + SECONDS + MARGIN);

		active = true;
		const reopenedAt = os.clock();
		fire();

		expect(results).toEqual([false, true]);

		// Immediately after a true, the next call stays throttled.
		fire();

		expect(results).toEqual([false, true, false]);

		active = false;
		await waitUntil(reopenedAt + SECONDS + MARGIN);

		active = true;
		fire();
		disconnect();

		expect(results).toEqual([false, true, false, true]);
	});

	it("should retain state for a discriminator skipped while its throttle window is still open", async () => {
		expect.assertions(2);

		const { disconnect, fire, loop } = harness();
		const results = new Array<boolean>();
		let active = true;

		loop.scheduleSystem(() => {
			if (!active) {
				return;
			}

			results.push(useThrottle(SECONDS, "retained"));
		});

		const startedAt = os.clock();
		fire();

		expect(results).toEqual([false]);

		// A skipped frame inside the window runs cleanup; it must abort and keep the storage.
		active = false;
		fire();

		// Wait past the window without running frames so cleanup cannot run again.
		await waitUntil(startedAt + SECONDS + MARGIN);

		active = true;
		fire();
		disconnect();

		expect(results).toEqual([false, true]);
	});
});
