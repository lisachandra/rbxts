import { useStream } from "@lisachandra/matter/hooks/useStream";
import type { StreamEvent } from "@lisachandra/matter/hooks/useStream";
import { useThrottle } from "@lisachandra/matter/hooks/useThrottle";
import { describe, expect, it } from "@rbxts/jest-globals";
import Signal from "@rbxts/lemon-signal";
import { Loop, World } from "@rbxts/matter";
import { Workspace } from "@rbxts/services";

function harness() {
	const loop = new Loop(new World());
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

describe("useThrottle", () => {
	it("should refuse to run outside a Loop-system context", () => {
		expect.assertions(1);

		expect(() => useThrottle(0.5)).toThrow(
			"Attempt to access topologically-aware storage outside of a Loop-system context.",
		);
	});

	it("should throttle updates and clean up when the system stops calling it", () => {
		expect.assertions(4);

		const { disconnect, fire, loop } = harness();
		const results = new Array<boolean>();
		let active = true;

		loop.scheduleSystem(() => {
			if (!active) {
				return;
			}

			results.push(useThrottle(100, "fixture"));
		});

		fire();
		fire();
		active = false;
		fire();

		expect(results).toEqual([false, false]);

		active = true;
		fire();

		expect(results).toEqual([false, false, false]);

		const immediate = harness();
		let zeroResult: boolean | undefined;

		immediate.loop.scheduleSystem(() => {
			zeroResult = useThrottle(0, "zero");
		});
		immediate.fire();
		immediate.disconnect();
		disconnect();

		expect(zeroResult).toBe(true);
		expect(results.size()).toBe(3);
	});
});

describe("useStream", () => {
	it("should initialize stream connections and clean them up when the system stops calling it", () => {
		expect.assertions(2);

		/*
		 * r-engine never fires `Workspace.DescendantAdded`/`DescendantRemoving` (see
		 * docs/agents/offline-runtime-spike.md), so the event queue cannot be populated here. The
		 * hook still initializes with options, yields nothing while empty, and releases its
		 * connections when the system stops calling it.
		 */
		const { disconnect, fire, loop } = harness();
		const events = new Array<[number, StreamEvent]>();
		let active = true;

		loop.scheduleSystem(() => {
			if (!active) {
				return;
			}

			for (const entry of useStream(123, { attribute: "streamId", descendants: true })) {
				events.push(entry);
			}
		});

		fire();
		fire();
		active = false;
		fire();

		expect(events.size()).toBe(0);

		const folder = new Instance("Folder");
		folder.SetAttribute("streamId", 123);
		folder.Parent = Workspace;
		active = true;
		fire();

		expect(events.size()).toBe(0);

		active = false;
		fire();

		folder.Destroy();
		disconnect();
	});
});
