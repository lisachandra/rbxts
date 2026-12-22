import { store } from "@lisachandra/core/store";
import { messaging } from "@lisachandra/matter";
import { builtinPackage } from "@lisachandra/matter/systems";
import Signal from "@rbxts/lemon-signal";
import type { DebugWidgets, SystemStruct } from "@rbxts/matter";
import { Loop, World } from "@rbxts/matter";

export type EmitterSide = "client" | "server";

export interface RecordedEmit {
	readonly args: Array<unknown>;
	readonly side: "client" | "server" | "client-all";
}

export interface MessagingHarness {
	close(): void;
	dispatch(side: EmitterSide, message: number, ...args: Array<unknown>): void;
	readonly emitted: Array<RecordedEmit>;
}

/**
 * Replaces the shared Tether emitters with in-memory fakes so systems can emit and receive messages
 * deterministically in the offline emulator.
 *
 * @returns The fake messaging harness.
 */
export function installMessaging(): MessagingHarness {
	const mutable = messaging as unknown as {
		client: unknown;
		server: unknown;
	};
	const previousClient = mutable.client;
	const previousServer = mutable.server;

	const listeners = new Map<string, Set<Callback>>();
	const emitted = new Array<RecordedEmit>();

	const makeEmitter = (side: EmitterSide): object => {
		const addListener = (_self: unknown, message: number, listener: Callback) => {
			const key = `${side}:${message}`;
			const bucket = listeners.get(key) ?? new Set<Callback>();
			bucket.add(listener);
			listeners.set(key, bucket);

			return () => {
				bucket.delete(listener);
			};
		};

		return {
			emit: (_self: unknown, ...args: Array<unknown>) => {
				emitted.push({ args, side });
			},
			emitAll: (_self: unknown, ...args: Array<unknown>) => {
				emitted.push({ args, side: "client-all" });
			},
			on: addListener,
		};
	};

	const client = makeEmitter("client");
	const server = makeEmitter("server");
	mutable.client = client;
	mutable.server = server;

	return {
		close() {
			mutable.client = previousClient;
			mutable.server = previousServer;
			listeners.clear();
		},
		dispatch(side, message, ...args) {
			const bucket = listeners.get(`${side}:${message}`);
			if (bucket === undefined) {
				return;
			}

			for (const listener of bucket) {
				listener(...args);
			}
		},
		emitted,
	};
}

export interface CrateHarness {
	readonly crate: never;
	readonly state: Record<string, unknown>;
}

/**
 * Builds a minimal crate with synchronous updates and a promise-shaped return.
 *
 * @param initialState - Initial state fields.
 * @returns The fake crate and its mutable state table.
 */
export function createCrate(initialState: Record<string, unknown> = {}): CrateHarness {
	const state: Record<string, unknown> = {
		entityIdMap: {},
		itemGUIDMap: {},
		itemPointers: {},
		...initialState,
	};

	const crate = {
		getState: (_self: unknown, key?: string) => {
			return key === undefined ? state : state[key];
		},
		update: (_self: unknown, updates: Record<string, unknown>) => {
			for (const [key, next] of pairs(updates)) {
				state[key] = typeIs(next, "function") ? next(state[key]) : next;
			}

			return {
				catch() {
					return this;
				},
			};
		},
	};

	return { crate: crate as never, state };
}

export interface UiHarness {
	checked: boolean;
	clicked: boolean;
	set(checked: boolean, clicked?: boolean): void;
	readonly ui: DebugWidgets;
}

/**
 * Builds a debug widget fake whose checkbox state can be changed between frames.
 *
 * @returns The widget fake and its controls.
 */
export function createUi(): UiHarness {
	const result: UiHarness = {
		checked: false,
		clicked: false,
		set(nextChecked: boolean, nextClicked = false) {
			result.checked = nextChecked;
			result.clicked = nextClicked;
		},
		ui: undefined as never,
	};

	const ui = {
		checkbox: (_label: string, options?: { checked?: boolean }) => {
			const value = options?.checked ?? result.checked;
			return {
				checked: (_self: unknown) => value,
				clicked: (_self: unknown) => result.clicked,
			};
		},
	};
	(result as unknown as { ui: DebugWidgets }).ui = ui as never;

	return result;
}

const systemsByKey = new Map<string, SystemStruct<Array<unknown>>>();

for (const registration of builtinPackage.pipeline ?? []) {
	for (const entry of registration.systems) {
		systemsByKey.set(entry.key, entry.system as SystemStruct<Array<unknown>>);
	}
}

/**
 * Resolves one of the builtin system metadata tables from the package descriptor.
 *
 * @param key - Builtin system key.
 * @returns The system metadata table.
 */
export function getBuiltinSystem(key: string): SystemStruct<Array<unknown>> {
	const system = systemsByKey.get(key);
	if (system === undefined) {
		throw `Unknown builtin system: ${key}`;
	}

	return system;
}

export interface SystemHarnessOptions {
	readonly clientCrate?: CrateHarness;
	readonly crate?: CrateHarness;
	readonly systemKey?: string;
	readonly ui?: UiHarness;
	readonly world?: World;
}

export interface SystemHarness {
	close(): void;
	readonly crate: CrateHarness;
	readonly errors: Array<defined>;
	fire(): void;
	readonly messaging: MessagingHarness;
	readonly ui: UiHarness;
	readonly world: World;
}

/**
 * Schedules one builtin system in a fresh Loop and exposes the clock tick as `fire`.
 *
 * @param options - Harness overrides and builtin system key.
 * @returns The running system harness.
 */
export function createSystemHarness(options: SystemHarnessOptions): SystemHarness {
	const world = options.world ?? new World();
	const crate = options.crate ?? createCrate();
	const ui = options.ui ?? createUi();
	const messagingHarness = installMessaging();
	const previousClient = store.client;
	const previousWorld = store.world;
	(store as unknown as { world: World }).world = world;
	if (options.clientCrate !== undefined) {
		store.client = options.clientCrate.crate as never;
	}

	const system = getBuiltinSystem(options.systemKey ?? "");
	const errors = new Array<defined>();
	const loop = new Loop(world, crate.crate, ui.ui);
	loop.setWorlds({ world });
	const tick = (): void => {
		const [ok, err] = pcall(() => system.system(world, crate.crate as never, ui.ui as never));
		if (!ok) {
			errors.push(err as defined);
		}
	};

	loop.scheduleSystem(tick);
	const event = new Signal();
	const connections = loop.begin({ default: event } as unknown as Record<
		string,
		RBXScriptSignal
	>);

	return {
		close() {
			for (const [, connection] of pairs(connections)) {
				connection.Disconnect();
			}

			loop.evictSystem(tick);
			messagingHarness.close();
			store.world = previousWorld;
			store.client = previousClient;
		},
		crate,
		errors,
		fire() {
			event.Fire();
		},
		messaging: messagingHarness,
		ui,
		world,
	};
}
