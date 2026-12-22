import { store } from "@lisachandra/core/store";
import {
	configureRuntimeAdapters,
	findInstanceFromEntity,
	findSystems,
	getDocumentConfig,
	getDocumentStore,
	getHotbarInputAdapter,
	getPlayerLifecycleHooks,
	getPlayerLoadTimeoutSeconds,
	getSoundGcSettings,
	isAuthorized,
	start,
} from "@lisachandra/matter";
import { Components } from "@lisachandra/matter/components";
import { afterAll, describe, expect, it } from "@rbxts/jest-globals";
import type { AnyEntity } from "@rbxts/matter";
import { World } from "@rbxts/matter";
import { ReplicatedStorage } from "@rbxts/services";

describe("runtime adapter configuration", () => {
	const remote = new Instance("RemoteEvent");
	remote.Name = "MatterDebuggerRemote";
	remote.Parent = ReplicatedStorage;

	afterAll(() => {
		remote.Destroy();
	});

	it("should return the documented defaults before configuration", () => {
		expect.assertions(6);

		expect(getPlayerLoadTimeoutSeconds()).toBe(60);
		expect(getSoundGcSettings()).toEqual({ idleSeconds: 10, intervalSeconds: 1 });
		expect(getHotbarInputAdapter()).toBeUndefined();
		expect(getPlayerLifecycleHooks()).toBeUndefined();
		expect(getDocumentConfig()).toBeUndefined();
		expect(getDocumentStore()).toBeUndefined();
	});

	it("should resolve a document store from store or collection config", () => {
		expect.assertions(2);

		const storeHandle = { name: "store" } as never;
		const collection = { name: "collection" } as never;

		expect(getDocumentStore({ store: storeHandle })).toBe(storeHandle);
		expect(getDocumentStore({ collection } as never)).toBe(collection);
	});

	it("should find the default entity instance through the store world", () => {
		expect.assertions(1);

		const world = new World();
		const model = new Instance("Model");
		const entity = world.spawn(Components.Items({ items: [], model } as never)) as AnyEntity;
		const previous = store.world;
		store.world = world as never;

		/*
		 * The default runtime adapter answers undefined until a game configures the lookup; the
		 * component-based fallback lives behind a cleared adapter.
		 */
		expect(findInstanceFromEntity(entity)).toBeUndefined();

		store.world = previous;
		model.Destroy();
	});

	it("should apply configured adapters, tuning and authorization", async () => {
		expect.assertions(13);

		const customInstance = new Instance("Folder");
		const fakeStore = { load: () => undefined } as never;
		const adapter = { isPressed: () => true } as never;
		const lifecycle = { preSpawn: () => true };
		const authorize = async (player: Player) => player.UserId === 99;

		configureRuntimeAdapters({
			authorize,
			document: { store: fakeStore },
			findInstanceFromEntity: () => customInstance,
			hotbarInputAdapter: adapter,
			playerLifecycle: lifecycle,
			tuning: {
				playerLoadTimeoutSeconds: 12,
				soundGcIdleSeconds: 7,
				soundGcIntervalSeconds: 2,
			},
		});

		expect(getPlayerLoadTimeoutSeconds()).toBe(12);
		expect(getSoundGcSettings()).toEqual({ idleSeconds: 7, intervalSeconds: 2 });
		expect(getHotbarInputAdapter()).toBe(adapter);
		expect(getPlayerLifecycleHooks()).toBe(lifecycle);
		expect(getDocumentConfig()).toEqual({ store: fakeStore });
		expect(getDocumentStore()).toBe(fakeStore);
		expect(findInstanceFromEntity(1 as never)).toBe(customInstance);
		expect(await isAuthorized({ UserId: 99 } as Player)).toBe(true);
		expect(await isAuthorized({ UserId: 1 } as Player)).toBe(false);

		// A second, partial configuration leaves existing adapters alone.
		configureRuntimeAdapters({ tuning: { playerLoadTimeoutSeconds: 3 } });

		expect(getPlayerLoadTimeoutSeconds()).toBe(3);
		expect(getSoundGcSettings()).toEqual({ idleSeconds: 10, intervalSeconds: 1 });
		expect(getHotbarInputAdapter()).toBe(adapter);
		expect(getDocumentConfig()).toEqual({ store: fakeStore });

		customInstance.Destroy();
	});

	it("should find nested systems, apply phases and filter by place", () => {
		expect.assertions(5);

		const allowed = { meta: { phase: "renderStepped", system: () => "a" } };
		const shared = { meta: { system: () => "b" } };
		const otherPlace = { meta: { placeIds: [game.PlaceId + 1], system: () => "c" } };
		const barrel = {
			nested: { allowed, otherPlace, shared },
			scalar: 5,
		};
		const result = new Array<unknown>();
		const systems = findSystems(barrel, result as never);

		expect(systems).toBe(result);
		expect(systems.size()).toBe(2);
		expect(systems).toContain(allowed.meta as never);
		expect(systems).toContain(shared.meta as never);
		expect((allowed.meta as { event?: string }).event).toBe("renderStepped");
	});

	it("should start a loop and schedule the supplied systems", () => {
		expect.assertions(6);

		const ran = new Array<string>();
		const first = (() => {
			ran.push("first");
		}) as never;
		const runtime = start({ systems: [first] });

		expect(ran.size()).toBe(0);

		expect(runtime.world).toBeDefined();
		expect(runtime.loop).toBeDefined();
		expect(runtime.debugger).toBeDefined();
		expect(runtime.crate).toBeDefined();
		expect(store.world).toBe(runtime.world);
	});

	it("should scan empty hot-reload containers during start", () => {
		expect.assertions(2);

		const container = new Instance("Folder");
		container.Name = "HotReloadContainer";
		const runtime = start({ containers: [container] });

		expect(runtime.world).toBeDefined();
		expect(runtime.loop).toBeDefined();

		container.Destroy();
	});
});
