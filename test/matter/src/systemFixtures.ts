import type { Character } from "@lisachandra/core/schemas";

export interface FakeEvent {
	fire: (...args: Array<unknown>) => void;
}

export interface FakeEventPair {
	event: {
		Connect: (self: unknown, callback: Callback) => { Disconnect: (self: unknown) => void };
		Once: (self: unknown, callback: Callback) => { Disconnect: (self: unknown) => void };
	};
	fire: (...args: Array<unknown>) => void;
}

/**
 * Creates a signal-like event whose Connect/Once methods accept colon calls.
 *
 * @returns The fake event and its fire helper.
 */
export function createFakeEvent(): FakeEventPair {
	type SimpleCallback = (...args: Array<unknown>) => void;
	const callbacks = new Array<SimpleCallback>();

	const event = {
		Connect: (_self: unknown, callback: Callback) => {
			const simpleCallback = callback as unknown as SimpleCallback;
			callbacks.push(simpleCallback);
			return {
				Disconnect: (_disconnectSelf: unknown) => {
					const index = callbacks.indexOf(simpleCallback);
					if (index !== -1) {
						callbacks.remove(index);
					}
				},
			};
		},
		Once: (_self: unknown, callback: Callback) => {
			let active = true;
			const simpleCallback = callback as unknown as SimpleCallback;
			const wrapper: SimpleCallback = (...args) => {
				if (!active) {
					return;
				}

				active = false;
				simpleCallback(...args);
			};

			callbacks.push(wrapper);
			return {
				Disconnect: (_disconnectSelf: unknown) => {
					active = false;
					const index = callbacks.indexOf(wrapper);
					if (index !== -1) {
						callbacks.remove(index);
					}
				},
			};
		},
	};

	return {
		event,
		fire: (...args) => {
			const snapshot = new Array<SimpleCallback>();
			for (const callback of callbacks) {
				snapshot.push(callback);
			}

			for (const callback of snapshot) {
				callback(...args);
			}
		},
	};
}

export interface FakeTool {
	attributes: Map<string, unknown>;
	FindFirstChild: (self: unknown, name: string) => unknown;
	GetAttribute: (self: unknown, name: string) => unknown;
	IsA: (self: unknown, className: string) => boolean;
	Parent: unknown;
	SetAttribute: (self: unknown, name: string, value: unknown) => void;
}

/**
 * Builds a lightweight Tool stand-in with attributes and a settable Parent.
 *
 * @param guid - Optional guid attribute value.
 * @param attach - Optional Attach child returned by FindFirstChild.
 * @returns The fake tool.
 */
export function createFakeTool(guid?: string, attach?: unknown): FakeTool {
	const attributes = new Map<string, unknown>();
	if (guid !== undefined) {
		attributes.set("guid", guid);
	}

	const tool: FakeTool = {
		attributes,
		FindFirstChild: (_self: unknown, name: string) => (name === "Attach" ? attach : undefined),
		GetAttribute: (_self: unknown, name: string) => attributes.get(name),
		IsA: (_self: unknown, className: string) => className === "Tool",
		Parent: undefined,
		SetAttribute: (_self: unknown, name: string, value: unknown) => {
			attributes.set(name, value);
		},
	};

	return tool;
}

export interface FakeRigOptions {
	entityId?: number;
	withHumanoid?: boolean;
}

export interface FakeRig {
	readonly attributes: Map<string, unknown>;
	readonly backpack: Backpack;
	readonly backpackChildren: Array<defined>;
	readonly character: Character;
	readonly characterAdded: FakeEventPair;
	readonly characterChildren: Array<defined>;
	readonly childAdded: FakeEventPair;
	readonly childRemoved: FakeEventPair;
	readonly humanoid: Humanoid;
	readonly kicks: Array<string>;
	readonly player: Player & { Backpack: Backpack };
	readonly playerChildren: Array<defined>;
	readonly rootPart: Part;
	readonly state: {
		characterTool: unknown;
		humanoidEnabled: boolean;
		microphone: unknown;
		playerTool: unknown;
	};
	readonly torso: Part;
}

/**
 * Builds a fake player/character/humanoid rig usable with the Matter character utilities.
 *
 * @param options - Optional entity attribute and humanoid availability.
 * @returns The rig and mutable control state.
 */
export function createFakeRig(options: FakeRigOptions = {}): FakeRig {
	const attributes = new Map<string, unknown>();
	if (options.entityId !== undefined) {
		attributes.set("serverEntityId", options.entityId);
	}

	const characterAdded = createFakeEvent();
	const childAdded = createFakeEvent();
	const childRemoved = createFakeEvent();
	const kicks = new Array<string>();
	const characterChildren = new Array<defined>();
	const playerChildren = new Array<defined>();
	const backpackChildren = new Array<defined>();

	const rootPart = new Instance("Part");
	rootPart.CFrame = new CFrame();
	rootPart.Position = new Vector3();

	const torso = new Instance("Part");
	const state = {
		characterTool: undefined as unknown,
		humanoidEnabled: options.withHumanoid ?? true,
		microphone: undefined as unknown,
		playerTool: undefined as unknown,
	};

	const humanoid = {
		AutoRotate: true,
		EquipTool: (_self: unknown, tool: unknown) => {
			rig.state.characterTool = tool;
		},
		GetState: () => Enum.HumanoidStateType.Running,
		Parent: undefined as unknown,
		PlatformStand: false,
		RootPart: rootPart,
		UnequipTools: () => {
			rig.state.characterTool = undefined;
		},
		WalkSpeed: 16,
	} as unknown as Humanoid;

	const character = {
		ChildAdded: childAdded.event,
		ChildRemoved: childRemoved.event,
		FindFirstChild: (_self: unknown, _name: string) => undefined,
		FindFirstChildOfClass: (_self: unknown, className: string) =>
			state.humanoidEnabled && className === "Humanoid" ? humanoid : undefined,
		FindFirstChildWhichIsA: (_self: unknown, className: string) =>
			className === "Tool" ? state.characterTool : undefined,
		GetChildren: () => characterChildren,
		GetDescendants: () => [rootPart],
		GetPivot: () => new CFrame(),
		IsA: (_self: unknown, _className: string) => false,
		Parent: undefined as unknown,
		Torso: torso,
		WaitForChild: (_self: unknown, name: string, _timeout?: number) =>
			name === "Humanoid" ? humanoid : undefined,
	} as unknown as Character;
	(humanoid as never as { Parent: unknown }).Parent = character;

	const backpack = {
		GetChildren: () => backpackChildren,
		Parent: undefined as unknown,
	} as unknown as Backpack;

	const player = {
		Backpack: backpack,
		Character: character,
		CharacterAdded: characterAdded.event,
		FindFirstChildOfClass: (_self: unknown, _className: string) => undefined,
		FindFirstChildWhichIsA: (_self: unknown, className: string) => {
			if (className === "Tool") {
				return state.playerTool;
			}

			if (className === "AudioDeviceInput") {
				return state.microphone;
			}

			if (className === "Backpack") {
				return backpack;
			}

			return undefined;
		},
		GetAttribute: (_self: unknown, name: string) => attributes.get(name),
		GetChildren: () => playerChildren,
		IsA: (_self: unknown, className: string) => className === "Player",
		Kick: (_self: unknown, reason: string) => {
			kicks.push(reason);
		},
		SetAttribute: (_self: unknown, name: string, value: unknown) => {
			attributes.set(name, value);
		},
	} as unknown as Player & { Backpack: Backpack };

	const rig: FakeRig = {
		attributes,
		backpack,
		backpackChildren,
		character,
		characterAdded,
		characterChildren,
		childAdded,
		childRemoved,
		humanoid,
		kicks,
		player,
		playerChildren,
		rootPart,
		state,
		torso,
	};

	return rig;
}
