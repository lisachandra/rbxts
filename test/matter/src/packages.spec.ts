import {
	createPackageRegistry,
	createPackageRuntime,
	definePackage,
	resolvePackageGraph,
} from "@lisachandra/matter/packages";
import type { MatterPackageDescriptor } from "@lisachandra/matter/packages";
import { describe, expect, it } from "@rbxts/jest-globals";

describe("definePackage and resolvePackageGraph", () => {
	it("should return the descriptor unchanged and resolve dependencies before dependents", () => {
		expect.assertions(5);

		const base = definePackage({ id: "base" });
		const app = definePackage({ dependencies: ["base"], id: "app" });

		expect(app.id).toBe("app");

		const packages = new Map<string, MatterPackageDescriptor>([
			["app", app],
			["base", base],
		]);
		const graph = resolvePackageGraph(packages, ["app", "base"]);

		expect(graph.order.map((pkg) => pkg.id)).toEqual(["base", "app"]);
		expect(graph.requested).toEqual(["app", "base"]);
		expect(graph.index.get("base")).toBe(base);

		expect(graph.index.size()).toBe(2);
	});

	it("should halt on a missing dependency and on a dependency cycle", () => {
		expect.assertions(2);

		const missing = new Map<string, MatterPackageDescriptor>([
			["app", { dependencies: ["nope"], id: "app" }],
		]);

		expect(() => resolvePackageGraph(missing, ["app"])).toThrow("Missing package dependency");

		const cyclic = new Map<string, MatterPackageDescriptor>([
			["a", { dependencies: ["b"], id: "a" }],
			["b", { dependencies: ["a"], id: "b" }],
		]);

		expect(() => resolvePackageGraph(cyclic, ["a"])).toThrow("Cyclic package dependency");
	});
});

describe("createPackageRegistry", () => {
	it("should register, query, discover and resolve packages", () => {
		expect.assertions(7);

		const registry = createPackageRegistry<string>();
		const a = definePackage({ id: "a" });
		const b = definePackage({ dependencies: ["a"], id: "b" });

		expect(registry.register(a)).toBe(registry);
		expect(registry.registerMany([b])).toBe(registry);
		expect(registry.has("a")).toBe(true);
		expect(registry.get("a")).toBe(a);
		expect(registry.entries().size()).toBe(2);
		expect(registry.discover((pkg) => pkg.id === "b")).toEqual([b]);

		const graph = registry.resolve(["b"]);

		expect(graph.order.map((pkg) => pkg.id)).toEqual(["a", "b"]);
	});

	it("should discover every package when no predicate is supplied", () => {
		expect.assertions(1);

		const registry = createPackageRegistry<string>();
		registry.registerMany([{ id: "x" }, { id: "y" }]);

		expect(registry.discover().size()).toBe(2);
	});

	it("should halt when registering a duplicate package id", () => {
		expect.assertions(1);

		const registry = createPackageRegistry<string>();
		registry.register({ id: "dup" });

		expect(() => registry.register({ id: "dup" })).toThrow("already registered");
	});
});

describe("createPackageRuntime", () => {
	it("should collect pipeline and replication registrations and install codecs", () => {
		expect.assertions(7);

		const pipelineSystem = (() => {}) as never;
		const templateSystem = (() => {}) as never;
		const codec = { component: "Sound" } as never;
		const pkg = definePackage({
			id: "pkg",
			pipeline: [
				{
					kind: "template",
					name: "runtime-template",
					systems: [{ key: "runtime-key", system: pipelineSystem }],
				},
			],
			replication: {
				codecs: [codec],
				templates: [
					{
						kind: "template",
						name: "runtime-extension",
						systems: [{ key: "replicated-key", system: templateSystem }],
					},
				],
			},
		});
		const runtime = createPackageRuntime({
			index: new Map([["pkg", pkg]]),
			order: [pkg],
			requested: ["pkg"],
		});

		expect(runtime.pipelineRegistrations.size()).toBe(2);
		expect(runtime.replicationComponents.size()).toBe(1);

		const registered = new Array<defined>();
		runtime.installCodecs({
			register(registration: unknown) {
				registered.push(registration as defined);
				return registration as never;
			},
		} as never);

		expect(registered.size()).toBe(1);
		expect(registered[0]).toBe(codec);

		const systems = runtime.buildSystems();

		expect(systems).toContain(pipelineSystem);
		expect(systems).toContain(templateSystem);

		const builder = runtime.installPipeline({
			build: () => [],
			override(_key: string, _system: never) {
				return this;
			},
			use() {
				return this;
			},
		} as never);

		expect(builder).toBeDefined();
	});

	it("should collect state slices and halt on duplicate state keys", () => {
		expect.assertions(4);

		const pkg = definePackage({
			id: "stateful",
			state: [
				{ create: () => 5, key: "counter" },
				{ create: () => "name", key: "label" },
			],
		});
		const runtime = createPackageRuntime({
			index: new Map([["stateful", pkg]]),
			order: [pkg],
			requested: ["stateful"],
		});

		expect(runtime.state.entries().size()).toBe(2);
		expect(runtime.state.collect({} as never)).toEqual({ counter: 5, label: "name" });

		const duplicate = definePackage({
			id: "duplicate",
			state: [
				{ create: () => 1, key: "same" },
				{ create: () => 2, key: "same" },
			],
		});
		const duplicateRuntime = createPackageRuntime({
			index: new Map([["duplicate", duplicate]]),
			order: [duplicate],
			requested: ["duplicate"],
		});

		expect(() => duplicateRuntime.state.collect({} as never)).toThrow(
			"Duplicate package state key",
		);
		expect(runtime.resolved.order.size()).toBe(1);
	});
});
