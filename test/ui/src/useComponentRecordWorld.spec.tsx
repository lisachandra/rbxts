import { store } from "@lisachandra/core";
import { type ChangeRecord, HookConnector } from "@lisachandra/matter";
import { describeEachReactMode } from "@lisachandra/test/react";
import { useComponentRecord } from "@lisachandra/ui/hooks/useComponentRecord";
import { afterEach, describe, expect, it } from "@rbxts/jest-globals";
import { type AnyEntity, component, World } from "@rbxts/matter";
import * as React from "@rbxts/react";

/*
 * The hook has two data paths: it seeds from a populated `store.world` when the entity already
 * exists, and otherwise waits for the runtime hook connector. The existing cases cover the absent
 * id; these cases add a real `World`, a spawned entity and the request callback so the seed,
 * subscribe and cleanup branches all run.
 */
const testComponent = component<{ value: number }>("ProbeComponent");

function requestCount(): number {
	let count = 0;
	for (const _ of pairs(HookConnector.componentRecordRequests)) {
		count += 1;
	}

	return count;
}

describe("useComponentRecord", () => {
	const originalWorld = store.world;

	afterEach(() => {
		store.world = originalWorld;
		table.clear(HookConnector.componentRecordRequests);
	});

	describeEachReactMode("useComponentRecord (%s)", ({ render }) => {
		it("should answer undefined when there is no client entity id", () => {
			expect.assertions(2);

			let record: unknown = "sentinel";

			function TestComponent() {
				record = useComponentRecord(undefined, testComponent);

				return <></>;
			}

			const { unmount } = render(<TestComponent />);
			unmount();

			expect(record).toBeUndefined();
			expect(requestCount()).toBe(0);
		});

		it("should not leave a request behind, across renders or remounts", () => {
			expect.assertions(2);

			const before = requestCount();

			function TestComponent() {
				useComponentRecord(undefined, testComponent);

				return <></>;
			}

			const { rerender, unmount } = render(<TestComponent />);
			rerender(<TestComponent />);
			unmount();

			expect(requestCount()).toBe(before);

			const second = render(<TestComponent />);
			second.unmount();

			expect(requestCount()).toBe(before);
		});

		it("should seed from the world, subscribe to the connector and clean up the request", () => {
			expect.assertions(6);

			const world = new World();
			store.world = world as never;
			const entityId = world.spawn(testComponent({ value: 42 })) as AnyEntity;

			let recordsSeen = 0;
			let subscribedRequestId: string | undefined;

			function TestComponent() {
				const record = useComponentRecord(entityId, testComponent);
				if (record !== undefined) {
					recordsSeen += 1;
				}

				return <></>;
			}

			const { rerender, unmount } = render(<TestComponent />);

			expect(requestCount()).toBe(1);

			for (const [id] of pairs(HookConnector.componentRecordRequests)) {
				subscribedRequestId = id;
			}

			expect(subscribedRequestId).toBeDefined();

			rerender(<TestComponent />);

			const request = HookConnector.componentRecordRequests[subscribedRequestId!]!;
			const replacement = testComponent({ value: 99 });
			request.callback({ new: replacement });

			rerender(<TestComponent />);

			expect(recordsSeen).toBeGreaterThan(0);
			expect(request.entityId).toBe(entityId);
			expect(request.component).toBe(testComponent);

			unmount();

			expect(HookConnector.componentRecordRequests[subscribedRequestId!]).toBeUndefined();

			world.despawn(entityId);
		});

		it("should subscribe even when the entity is not yet in the world", () => {
			expect.assertions(3);

			const world = new World();
			store.world = world as never;
			const entityId = 1000 as AnyEntity;
			const before = requestCount();

			function TestComponent() {
				useComponentRecord(entityId, testComponent);
				return <></>;
			}

			const { unmount } = render(<TestComponent />);

			expect(requestCount()).toBe(before + 1);
			expect(world.contains(entityId)).toBe(false);

			unmount();

			expect(requestCount()).toBe(before);
		});

		it("should clear the record when the observed entity has no component", () => {
			expect.assertions(5);

			const world = new World();
			store.world = world as never;
			const populated = world.spawn(testComponent({ value: 1 })) as AnyEntity;
			const bare = world.spawn() as AnyEntity;

			let latest: N<ChangeRecord<{ value: number }>>;
			let observed = populated;

			function TestComponent() {
				latest = useComponentRecord(observed, testComponent);
				return <></>;
			}

			const { rerender, unmount } = render(<TestComponent />);

			/*
			 * Settle the effect's seed update before reading the record; the first render still holds
			 * the empty initial state and an effect-scheduled update may need a frame to commit.
			 */
			rerender(<TestComponent />);

			expect(latest?.new?.value).toBe(1);

			observed = bare;
			rerender(<TestComponent />);
			rerender(<TestComponent />);

			expect(world.contains(bare)).toBe(true);
			expect(latest).toBeUndefined();
			expect(requestCount()).toBe(1);

			unmount();

			expect(requestCount()).toBe(0);

			world.despawn(populated);
			world.despawn(bare);
		});

		it("should clear the record when the observed entity is absent from the world", () => {
			expect.assertions(5);

			const world = new World();
			store.world = world as never;
			const populated = world.spawn(testComponent({ value: 2 })) as AnyEntity;
			const absent = 1000 as AnyEntity;

			let latest: N<ChangeRecord<{ value: number }>>;
			let observed = populated;

			function TestComponent() {
				latest = useComponentRecord(observed, testComponent);
				return <></>;
			}

			const { rerender, unmount } = render(<TestComponent />);

			rerender(<TestComponent />);

			expect(latest?.new?.value).toBe(2);

			observed = absent;
			rerender(<TestComponent />);
			rerender(<TestComponent />);

			expect(world.contains(absent)).toBe(false);
			expect(latest).toBeUndefined();
			expect(requestCount()).toBe(1);

			unmount();

			expect(requestCount()).toBe(0);

			world.despawn(populated);
		});

		it("should retain a removal record delivered by the connector", () => {
			expect.assertions(6);

			const world = new World();
			store.world = world as never;
			const entityId = world.spawn(testComponent({ value: 3 })) as AnyEntity;

			let latest: N<ChangeRecord<{ value: number }>>;

			function TestComponent() {
				latest = useComponentRecord(entityId, testComponent);
				return <></>;
			}

			const { rerender, unmount } = render(<TestComponent />);

			rerender(<TestComponent />);

			let requestId: string | undefined;
			for (const [id] of pairs(HookConnector.componentRecordRequests)) {
				requestId = id;
			}

			expect(requestId).toBeDefined();

			const removed = testComponent({ value: 3 });
			HookConnector.componentRecordRequests[requestId!]!.callback({ old: removed });
			rerender(<TestComponent />);

			expect(latest).toBeDefined();
			expect(latest!.old).toBe(removed);
			expect(latest!.new).toBeUndefined();
			expect(requestCount()).toBe(1);

			unmount();

			expect(requestCount()).toBe(0);

			world.despawn(entityId);
		});
	});
});
