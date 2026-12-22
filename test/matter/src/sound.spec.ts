import { store } from "@lisachandra/core/store";
import { Components } from "@lisachandra/matter/components";
import { recycleAudioNode } from "@lisachandra/matter/utils/audioEmitter";
import {
	findFreeAudioNode,
	placeAudioAtPosition,
	placeAudioToModel,
	placeAudioToModelWithPlayback,
	placeModelAudioInWorld,
	spawnAudioNode,
} from "@lisachandra/matter/utils/sound";
import { describe, expect, it } from "@rbxts/jest-globals";
import { World } from "@rbxts/matter";
import { Players, Workspace } from "@rbxts/services";

describe("spawnAudioNode", () => {
	it("should spawn standalone audio entity using the deepened emitter module", () => {
		expect.assertions(3);

		const world = new World();
		const sound = new Instance("Sound");
		sound.SetAttribute("id", 7);
		const target = new Vector3(1, 2, 3);

		const { entityId, node } = spawnAudioNode(world, sound, 9, target);

		expect(typeIs(entityId, "number")).toBe(true);
		expect(node.Attachment.AudioPlayer.Asset).toBe(sound.SoundId);
		expect(node.Position).toBe(target);

		recycleAudioNode(node);
		world.despawn(entityId);
	});
});

describe("utils/sound wrappers", () => {
	it("should place audio on a model via placeAudioToModel", () => {
		expect.assertions(2);

		const sound = new Instance("Sound");
		sound.SoundId = "rbxassetid://12345";
		const model = new Instance("Model");
		const part = new Instance("Part");
		part.Parent = model;
		model.PrimaryPart = part;
		model.Parent = Workspace;

		const node = placeAudioToModel(sound, model, undefined);

		expect(node.Parent).toBe(model);
		expect(node.Attachment.AudioPlayer.Asset).toBe(sound.SoundId);

		recycleAudioNode(node);
		model.Destroy();
	});

	it("should place audio on a model via placeAudioToModelWithPlayback", () => {
		expect.assertions(2);

		const sound = new Instance("Sound");
		sound.SoundId = "rbxassetid://12345";
		sound.Volume = 0.5;
		const model = new Instance("Model");
		const part = new Instance("Part");
		part.Parent = model;
		model.PrimaryPart = part;
		model.Parent = Workspace;

		const node = placeAudioToModelWithPlayback(sound, model);

		expect(node.Parent).toBe(model);
		expect(node.Attachment.AudioPlayer.Volume).toBe(0.5);

		recycleAudioNode(node);
		model.Destroy();
	});

	it("should place audio at a world position via placeAudioAtPosition", () => {
		expect.assertions(2);

		const sound = new Instance("Sound");
		const position = new Vector3(3, 4, 5);

		const node = placeAudioAtPosition(sound, position);

		expect(node.Position).toBe(position);
		expect(node.Attachment.AudioPlayer.Asset).toBe(sound.SoundId);

		recycleAudioNode(node);
	});
});

describe("findFreeAudioNode", () => {
	it("should resolve free nodes and skip unavailable or busy emitters", () => {
		expect.assertions(4);

		const world = new World();
		const previousWorld = store.world;
		store.world = world as never;
		const player = Players.LocalPlayer;
		const previousCharacter = player.Character;
		const character = new Instance("Model");
		character.Parent = Workspace;
		player.Character = character;
		const nodePart = new Instance("Part");
		nodePart.Parent = character;

		const profileEntity = world.spawn(
			Components.Profile({ janitor: { Destroy: () => {} } as never, player }),
		) as never;
		const soundEntity = world.spawn(
			Components.Sound({ emitter: {} as never, id: 1, players: [] }),
			Components.Node({ type: 1, model: nodePart }),
		) as never;
		world.commitCommands();

		expect(findFreeAudioNode(world, profileEntity as never)).toBe(nodePart);
		expect(findFreeAudioNode(world, 999 as never)).toBeUndefined();

		world.insert(
			soundEntity as never,
			Components.Sound({
				emitter: {} as never,
				id: 1,
				players: [{ IsPlaying: true } as never],
			}),
		);
		world.commitCommands();

		expect(findFreeAudioNode(world, profileEntity as never)).toBeUndefined();

		world.insert(soundEntity as never, Components.Sound({ id: 1, players: [] }));
		world.commitCommands();

		expect(findFreeAudioNode(world, profileEntity as never)).toBeUndefined();

		world.despawn(profileEntity as never);
		world.despawn(soundEntity as never);
		world.commitCommands();
		store.world = previousWorld;
		player.Character = previousCharacter;
		character.Destroy();
	});
});

describe("placeModelAudioInWorld", () => {
	it("should attach sound and node components to an entity character", () => {
		expect.assertions(4);

		const world = new World();
		const previousWorld = store.world;
		store.world = world as never;
		const player = Players.LocalPlayer;
		const previousCharacter = player.Character;
		const character = new Instance("Model");
		const part = new Instance("Part");
		part.Parent = character;
		character.PrimaryPart = part;
		character.Parent = Workspace;
		player.Character = character;
		const sound = new Instance("Sound");
		sound.SetAttribute("id", 5);

		const profileEntity = world.spawn(
			Components.Profile({ janitor: { Destroy: () => {} } as never, player }),
		) as never;
		world.commitCommands();

		// Missing entity is a no-op.
		placeModelAudioInWorld(world, 404 as never, sound, 2);
		placeModelAudioInWorld(world, profileEntity as never, sound, 3);
		world.commitCommands();

		const soundComponent = world.get(profileEntity as never, Components.Sound);
		const nodeComponent = world.get(profileEntity as never, Components.Node);

		expect(soundComponent?.id).toBe(5);
		expect(nodeComponent?.type).toBe(3);
		expect(nodeComponent?.model).toBeDefined();
		expect(world.contains(profileEntity as never)).toBe(true);

		if (nodeComponent?.model !== undefined) {
			recycleAudioNode(nodeComponent.model as never);
		}

		world.despawn(profileEntity as never);
		world.commitCommands();
		store.world = previousWorld;
		player.Character = previousCharacter;
		character.Destroy();
		sound.Destroy();
	});
});
