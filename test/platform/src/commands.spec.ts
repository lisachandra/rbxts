import { store } from "@lisachandra/core/store";
import { Components } from "@lisachandra/matter";
import { KickCommand, SetCommand, TeleportCommand } from "@lisachandra/platform/centurion/commands";
import { afterEach, describe, expect, it } from "@rbxts/jest-globals";
import type { AnyEntity } from "@rbxts/matter";
import { World } from "@rbxts/matter";

const context = {} as never;

function fakeRig(options: { sit?: boolean } = {}) {
	const rootPart = { CFrame: new CFrame() };
	const humanoid = {
		GetState: () => Enum.HumanoidStateType.Running,
		Jump: false,
		RootPart: rootPart,
		Sit: options.sit ?? false,
	};
	const character = {
		FindFirstChildOfClass(className: string) {
			return className === "Humanoid" ? humanoid : undefined;
		},
	};
	const player = {
		Character: character,
		IsA(className: string) {
			return className === "Player";
		},
		Name: "Fixture",
	} as unknown as Player;

	return { humanoid, player, rootPart };
}

describe("kickCommand", () => {
	it("should kick every supplied player", () => {
		expect.assertions(2);

		const kicks = new Array<string>();
		const players = [
			{
				Kick(reason: string) {
					kicks.push(`a:${reason}`);
				},
			},
			{
				Kick(reason: string) {
					kicks.push(`b:${reason}`);
				},
			},
		] as unknown as Array<Player>;

		new KickCommand().kick(context, players);

		expect(kicks.size()).toBe(2);
		expect(kicks[0]).toBe("a:Kicked by admin.");
	});
});

describe("teleportCommand", () => {
	it("should move players to the target CFrame and stand sitting players up", () => {
		expect.assertions(4);

		const target = fakeRig();
		const destination = new CFrame(10, 20, 30);
		target.rootPart.CFrame = destination;
		const sitting = fakeRig({ sit: true });
		const standing = fakeRig({ sit: false });

		new TeleportCommand().teleport(context, [sitting.player, standing.player], target.player);

		expect(sitting.humanoid.Jump).toBe(true);
		expect(sitting.rootPart.CFrame).toBe(destination);
		expect(standing.humanoid.Jump).toBe(false);
		expect(standing.rootPart.CFrame).toBe(destination);
	});

	it("should do nothing when the target has no humanoid", () => {
		expect.assertions(1);

		const from = fakeRig();
		const target = { Character: undefined, IsA: () => true } as unknown as Player;
		const before = from.rootPart.CFrame;

		new TeleportCommand().teleport(context, [from.player], target);

		expect(from.rootPart.CFrame).toBe(before);
	});
});

describe("setCommand", () => {
	const originalWorld = store.world;
	let world: World | undefined;

	afterEach(() => {
		store.world = originalWorld;
		store.shared.update({ itemPointers: () => ({}) });
		world = undefined;
	});

	it("should ignore unknown items and update string and numeric properties", () => {
		expect.assertions(5);

		world = new World();
		store.world = world as never;
		const data = { count: 1, label: "old" };
		const item = {
			amount: 1,
			data,
			guid: "test-guid",
			id: ["Weapon", "Sword"],
		} as never;
		const entity = world.spawn(Components.Inventory({ items: [item] })) as AnyEntity;
		store.shared.update({
			itemPointers: () => ({ "test-guid": `${entity}_Inventory` }),
		});

		const command = new SetCommand();
		command.set(context, "missing-guid", "count:2");
		command.set(context, "test-guid", "label:new value,count:42,unknown:9,count:not-a-number");

		expect(data.label).toBe("newvalue");
		expect(data.count).toBe(42);
		expect(data.count === 1).toBe(false);
		expect(entity).toBeDefined();
		expect(store.shared.getState("itemPointers")["test-guid"]).toBe(`${entity}_Inventory`);
	});
});
