import { store } from "@lisachandra/core/store";
import {
	Components,
	configureEntityLookup,
	configureStreamableEntityLookup,
	createReplicationCodecRegistry,
	defaultStateReader,
	getEntityComponentByName,
	getEntityHumanoidComponent,
	getEntityHumanoidComponents,
	getEntityInstanceComponent,
	getEntityInstanceComponents,
	getEntityLookupComponent,
	getEntityStreamableComponent,
	getStreamableComponents,
	HookConnector,
	InMemoryCodecStateReader,
} from "@lisachandra/matter";
import {
	configureSoundDebugGc,
	markSoundDebugGc,
	readSoundDebugCounters,
	readSoundDebugGc,
	recordDespawned,
	recordNodeDestroyed,
	recordNodeReturned,
	recordPlay,
	resetSoundDebugStats,
} from "@lisachandra/matter/debug/soundDebugStats";
import { defineItems } from "@lisachandra/matter/items";
import type { ItemDefinitionConfig } from "@lisachandra/matter/items";
import {
	applyPlayback,
	emitAudioNode,
	getNodeFromEmitter,
	rearrangeAudio,
	recycleAudioNode,
} from "@lisachandra/matter/utils/audioEmitter";
import {
	findClientEntityIdFromMap,
	findServerEntityIdFromMap,
	getComponentObject,
	getComponentPosition,
	getEntityHumanoid,
	getEntityObject,
	getEntityPosition,
	isAlive,
	ownsEntity,
} from "@lisachandra/matter/utils/entity";
import { describe, expect, it } from "@rbxts/jest-globals";
import type { AnyEntity } from "@rbxts/matter";
import { World } from "@rbxts/matter";
import { Players } from "@rbxts/services";

function makeHumanoid(): Humanoid {
	const rootPart = new Instance("Part");
	return {
		GetState() {
			return Enum.HumanoidStateType.Running;
		},
		RootPart: rootPart,
	} as unknown as Humanoid;
}

function makeCharacter(): { character: PVInstance; humanoid: Humanoid } {
	const humanoid = makeHumanoid();
	const character = {
		FindFirstChildOfClass(className: string) {
			return className === "Humanoid" ? humanoid : undefined;
		},
		GetPivot() {
			return new CFrame(1, 2, 3);
		},
		IsA() {
			return false;
		},
	};
	return { character: character as unknown as PVInstance, humanoid };
}

describe("entity utilities", () => {
	it("should resolve component objects, positions and world entity accessors", () => {
		expect.assertions(11);

		const world = new World();
		const previous = store.world;
		store.world = world as never;

		const { character, humanoid } = makeCharacter();
		const model = new Instance("Model");
		const part = new Instance("Part");
		part.Parent = model;
		model.PrimaryPart = part;

		const profile = Components.Profile({
			janitor: {} as never,
			player: { Character: character } as never,
		});
		const items = Components.Items({ items: [], model });
		const moved = Components.Items({ items: [], model, moved: true });

		const entity = world.spawn(profile) as AnyEntity;
		const itemEntity = world.spawn(items) as AnyEntity;

		expect(getComponentObject(profile)).toBe(character);
		expect(getComponentObject(items)).toBe(model);
		expect(getComponentObject(moved)).toBeUndefined();
		expect(getComponentObject({ model: part } as never)).toBe(part);
		expect(getComponentPosition(items)?.X).toBeCloseTo(0);
		expect(getEntityObject(entity)).toBe(character);
		expect(getEntityPosition(entity)).toEqual(new Vector3(1, 2, 3));
		expect(getEntityObject(999 as AnyEntity)).toBeUndefined();
		expect(getEntityHumanoid(entity)).toBe(humanoid);
		expect(isAlive(world, entity)).toBe(true);
		expect(isAlive(world, 999 as AnyEntity)).toBe(false);

		world.despawn(entity);
		world.despawn(itemEntity);
		model.Destroy();
		store.world = previous;
	});

	it("should map server and client ids and determine ownership", () => {
		expect.assertions(4);

		const map = { 1: 2 } as never;

		expect(findClientEntityIdFromMap(1 as AnyEntity, map)).toBe(2);
		expect(findServerEntityIdFromMap(2 as AnyEntity, map)).toBe(1);
		expect(findServerEntityIdFromMap(999 as AnyEntity, map)).toBeUndefined();

		const world = new World();
		const previous = store.world;
		store.world = world as never;
		const entity = world.spawn(
			Components.Profile({
				janitor: {} as never,
				player: Players.LocalPlayer as never,
			}),
		) as AnyEntity;

		expect(ownsEntity(entity)).toBe(true);

		world.despawn(entity);
		store.world = previous;
	});
});

describe("entity lookup configuration", () => {
	it("should resolve configured instance, humanoid and streamable components", () => {
		expect.assertions(9);

		const world = new World();
		const node = Components.Node({ type: 1, model: new Instance("Part") });
		const profile = Components.Profile({ janitor: {} as never, player: {} as never });
		const entity = world.spawn(node, profile) as AnyEntity;

		configureEntityLookup({
			humanoidComponents: ["Profile"],
			instanceComponents: ["Node"],
		});

		expect(getEntityInstanceComponents()).toEqual(["Node"]);
		expect(getEntityHumanoidComponents()).toEqual(["Profile"]);
		expect(getEntityLookupComponent("Node")).toBe(Components.Node);
		expect(getEntityComponentByName(world, entity, "Node")).toEqual(node);
		expect(getEntityInstanceComponent(world, entity)).toEqual(node);
		expect(getEntityHumanoidComponent(world, entity)).toEqual(profile);

		configureStreamableEntityLookup({ components: ["Node"] });

		expect(getStreamableComponents()).toEqual(["Node"]);
		expect(getEntityStreamableComponent(world, entity)).toEqual(node);

		configureEntityLookup({
			humanoidComponents: ["Profile"],
			instanceComponents: ["Profile", "Items", "Node"],
		});
		configureStreamableEntityLookup({ components: ["Items"] });

		expect(getEntityStreamableComponent(world, entity)).toBeUndefined();
	});
});

describe("hookConnector requests", () => {
	it("should store and identify requests", () => {
		expect.assertions(2);

		const id = HookConnector.addRequest("probe", [1], () => {}, "fixed-id");

		expect(id).toBe("fixed-id");
		expect(HookConnector.requests["fixed-id"]?.parameters).toEqual([1]);

		delete HookConnector.requests["fixed-id"];
	});
});

describe("codec state readers", () => {
	it("should read the client guid map and components through the store world", () => {
		expect.assertions(3);

		const world = new World();
		const previous = store.world;
		store.world = world as never;
		const entity = world.spawn(Components.Inventory({ items: [] })) as AnyEntity;

		expect(defaultStateReader.getItemGUIDMap()).toBeDefined();
		expect(defaultStateReader.getComponent(entity, "Inventory")).toBeDefined();

		store.world = undefined as never;

		expect(defaultStateReader.getComponent(entity, "Inventory")).toBeUndefined();

		world.despawn(entity);
		store.world = previous;
	});

	it("should read components from the in-memory reader", () => {
		expect.assertions(2);

		const reader = new InMemoryCodecStateReader({ guid: 1 });
		const component = Components.Inventory({ items: [] });
		reader.setComponent(1 as AnyEntity, "Inventory", component);

		expect(reader.getItemGUIDMap()).toEqual({ guid: 1 });
		expect(reader.getComponent(1 as AnyEntity, "Inventory")).toBe(component);
	});

	it("should expose an empty registry and find codecs by id", () => {
		expect.assertions(3);

		const registry = createReplicationCodecRegistry();

		expect(registry.entries().size()).toBe(0);
		expect(registry.get("missing")).toBeUndefined();
		expect(registry.getById(0)).toBeUndefined();
	});
});

describe("sound debug stats", () => {
	it("should record, configure, read and reset counters and gc stats", () => {
		expect.assertions(9);

		resetSoundDebugStats();
		recordPlay(1, true);
		recordPlay(2, false);
		recordNodeReturned();
		recordNodeDestroyed();
		recordDespawned();
		configureSoundDebugGc(2, 8);
		markSoundDebugGc(123);

		const counters = readSoundDebugCounters();
		const gc = readSoundDebugGc();

		expect(counters.plays).toBe(2);
		expect(counters.localPlays).toBe(1);
		expect(counters.spatialPlays).toBe(1);
		expect(counters.nodeReturns).toBe(1);
		expect(counters.nodeDestroys).toBe(1);
		expect(counters.despawns).toBe(1);
		expect(gc).toEqual({ idleSeconds: 8, interval: 2, lastSweepAt: 123 });

		resetSoundDebugStats();

		expect(readSoundDebugCounters().plays).toBe(0);
		expect(readSoundDebugGc()).toEqual({ idleSeconds: 10, interval: 1, lastSweepAt: 0 });
	});
});

describe("audio emitter utilities", () => {
	it("should rearrange wires and apply playback profiles", () => {
		expect.assertions(6);

		rearrangeAudio([]);
		rearrangeAudio([new Instance("AudioEmitter")]);

		const source = new Instance("AudioEmitter");
		const target = new Instance("AudioEmitter");
		const stale = new Instance("Wire");
		stale.Parent = source;
		rearrangeAudio([source, target]);

		expect(stale.Parent).toBeUndefined();

		const wire = source.FindFirstChildOfClass("Wire");

		expect(wire).toBeDefined();
		expect((wire as Wire).SourceInstance).toBe(source);

		const player = new Instance("AudioPlayer");
		const profile = new Instance("Sound");
		profile.Looped = true;
		profile.Volume = 0.25;
		applyPlayback(player, profile);

		expect(player.Looping).toBe(true);
		expect(player.Volume).toBe(0.25);

		applyPlayback(player, { Volume: 0.75 } as never);

		expect(player.Volume).toBe(0.75);

		source.Destroy();
		target.Destroy();
		player.Destroy();
		profile.Destroy();
	});

	it("should apply playback through emitAudioNode and reject orphan emitters", () => {
		expect.assertions(3);

		const sound = new Instance("Sound");
		sound.Volume = 0.5;
		const emitted = emitAudioNode({
			playback: { Volume: 0.75 } as never,
			sound,
			target: new Vector3(1, 2, 3),
		});

		expect(emitted.player.Volume).toBe(0.75);
		expect(getNodeFromEmitter(new Instance("AudioEmitter"))).toBeUndefined();

		const orphan = new Instance("AudioEmitter");

		expect(getNodeFromEmitter(orphan)).toBeUndefined();

		recycleAudioNode(emitted.node);
		sound.Destroy();
		orphan.Destroy();
	});
});

describe("defineItems edge handling", () => {
	it("should accept sparse definitions and private keys", () => {
		expect.assertions(1);

		const config = {
			1: {},
			EmptyCategory: {},
			SparseCategory: {
				children: {
					Leaf: {
						defaultData: { value: 1 },
						description: "leaf",
						image: "rbxassetid://1",
						privateKeys: ["value"],
					},
					NoSerdes: {},
				},
			},
		} as unknown as Record<string, ItemDefinitionConfig>;

		expect(() => defineItems(config)).never.toThrow();
	});
});
