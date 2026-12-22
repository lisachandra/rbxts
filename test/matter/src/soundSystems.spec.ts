import { configureRuntimeAdapters } from "@lisachandra/matter";
import { Components } from "@lisachandra/matter/components";
import {
	readSoundDebugCounters,
	resetSoundDebugStats,
} from "@lisachandra/matter/debug/soundDebugStats";
import { emitAudioNode } from "@lisachandra/matter/utils/audioEmitter";
import { afterEach, describe, expect, it } from "@rbxts/jest-globals";
import type { AnyEntity } from "@rbxts/matter";
import { Workspace } from "@rbxts/services";

import { createSystemHarness, createUi } from "./systemHarness";

describe("shared world and sound systems", () => {
	const closers = new Array<() => void>();

	afterEach(() => {
		for (const close of closers) {
			close();
		}

		closers.clear();
		configureRuntimeAdapters({
			tuning: {
				playerLoadTimeoutSeconds: 60,
				soundGcIdleSeconds: 10,
				soundGcIntervalSeconds: 1,
			},
		});
	});

	it("should destroy node models when their Node component is removed", () => {
		expect.assertions(3);

		resetSoundDebugStats();
		const harness = createSystemHarness({ systemKey: "sharedNodeManager" });
		closers.push(() => harness.close());

		const model = new Instance("Part");
		model.Parent = Workspace;
		const entity = harness.world.spawn(Components.Node({ type: 1, model })) as AnyEntity;
		harness.world.commitCommands();
		harness.fire();

		expect(model.Parent).toBe(Workspace);

		harness.world.remove(entity, Components.Node);
		harness.world.commitCommands();
		harness.fire();

		expect(model.Parent).toBeUndefined();
		expect(readSoundDebugCounters().nodeDestroys).toBeGreaterThan(0);

		harness.world.despawn(entity);
		model.Destroy();
	});

	it("should sweep idle sounds without despawning active players", () => {
		expect.assertions(4);

		configureRuntimeAdapters({
			tuning: { soundGcIdleSeconds: 0, soundGcIntervalSeconds: 0 },
		});
		const harness = createSystemHarness({ systemKey: "sharedSoundManager" });
		closers.push(() => harness.close());

		const idlePlayer = { IsPlaying: false };
		const activePlayer = { IsPlaying: true };
		const noEmitter = harness.world.spawn(Components.Sound({ id: 1 })) as AnyEntity;
		const noPlayers = harness.world.spawn(
			Components.Sound({ emitter: {} as never, id: 2 }),
		) as AnyEntity;
		const localEntity = harness.world.spawn(
			Components.Sound({ emitter: {} as never, id: 3, local: true }),
		) as AnyEntity;
		const active = harness.world.spawn(
			Components.Sound({
				emitter: {} as never,
				id: 5,
				players: [activePlayer as never],
			}),
		) as AnyEntity;
		harness.world.commitCommands();
		harness.fire();

		expect(harness.world.contains(noEmitter)).toBe(true);
		expect(harness.world.contains(noPlayers)).toBe(true);
		expect(harness.world.contains(localEntity)).toBe(true);

		const idleEntity = harness.world.spawn(
			Components.Sound({
				emitter: {} as never,
				id: 6,
				players: [idlePlayer as never],
			}),
		) as AnyEntity;
		harness.world.commitCommands();
		harness.fire();
		harness.fire();

		expect(harness.world.contains(idleEntity)).toBe(false);

		harness.world.despawn(noEmitter);
		harness.world.despawn(noPlayers);
		harness.world.despawn(localEntity);
		harness.world.despawn(active);
	});

	it("should resolve sound components and recycle removed emitters", () => {
		expect.assertions(5);

		resetSoundDebugStats();
		const harness = createSystemHarness({ systemKey: "clientSoundManager" });
		closers.push(() => harness.close());

		const sound = new Instance("Sound");
		const emitted = emitAudioNode({ sound, target: new Vector3() });
		const { node } = emitted;
		node.Parent = Workspace;

		const entity = harness.world.spawn(
			Components.Node({ type: 0, model: node }),
			Components.Sound({ id: 7 }),
		) as AnyEntity;
		harness.world.commitCommands();
		harness.fire();

		const assembled = harness.world.get(entity, Components.Sound)!;

		expect(assembled.emitter).toBe(emitted.emitter);
		expect(assembled.players).toEqual([emitted.player]);

		const localOnly = harness.world.spawn(
			Components.Node({ type: 0, model: node }),
			Components.Sound({ id: 8, local: true }),
		) as AnyEntity;
		const nodeOnly = harness.world.spawn(Components.Sound({ id: 9 })) as AnyEntity;
		harness.world.commitCommands();
		harness.fire();

		expect(harness.world.get(localOnly, Components.Sound)!.emitter).toBeUndefined();

		harness.world.remove(entity, Components.Sound);
		harness.world.commitCommands();
		harness.fire();

		expect(node.Parent).toBe(Workspace.Caches.Sound);
		expect(readSoundDebugCounters().nodeReturns).toBe(1);

		harness.world.despawn(localOnly);
		harness.world.despawn(nodeOnly);
		harness.world.despawn(entity);
		sound.Destroy();
	});

	it("should render local and spatial sound updates", () => {
		expect.assertions(3);

		resetSoundDebugStats();
		const camera = new Instance("Camera");
		const previousCamera = Workspace.CurrentCamera;
		Workspace.CurrentCamera = camera;

		const harness = createSystemHarness({ systemKey: "clientSoundRenderer" });
		closers.push(() => {
			harness.close();
			Workspace.CurrentCamera = previousCamera;
			camera.Destroy();
		});

		let played = 0;
		const player = {
			Play() {
				played += 1;
			},
		};

		const localEntity = harness.world.spawn(
			Components.Sound({ id: 1234567, local: true }),
		) as AnyEntity;
		const spatialEntity = harness.world.spawn(
			Components.Sound({ id: 5, players: [player as never] }),
		) as AnyEntity;
		harness.world.commitCommands();
		harness.fire();

		expect(harness.world.contains(localEntity)).toBe(false);
		expect(played).toBe(1);

		harness.world.despawn(spatialEntity);

		expect(harness.world.contains(localEntity)).toBe(false);
	});

	it("should render the audio debugger when toggled", () => {
		expect.assertions(2);

		const ui = createUi();
		const harness = createSystemHarness({ systemKey: "clientAudioDebugger", ui });
		closers.push(() => harness.close());

		ui.set(false, true);
		harness.fire();

		const entity = harness.world.spawn(
			Components.Sound({
				emitter: {} as never,
				id: 3,
				local: true,
				players: [{ IsPlaying: true } as never, { IsPlaying: false } as never],
			}),
		) as AnyEntity;
		harness.world.commitCommands();

		ui.set(false, false);
		harness.fire();

		expect(harness.world.contains(entity)).toBe(true);

		harness.world.despawn(entity);
		ui.set(false, true);
		harness.fire();

		expect(harness.world.contains(entity)).toBe(false);
	});
});
