import type { AnySystem } from "@lisachandra/matter";
import { bootstrap, resolveBoundary } from "@lisachandra/platform";
import { describe, expect, it } from "@rbxts/jest-globals";
import { ReplicatedStorage } from "@rbxts/services";

function leaf(name: string): { meta: { system: () => string } } {
	return { meta: { system: () => name } };
}

function system(): AnySystem {
	return (() => {}) as unknown as AnySystem;
}

describe("resolveBoundary sources", () => {
	it("should include pre-resolved systems and extension systems", () => {
		expect.assertions(3);

		const preResolved = system();
		const extension = system();
		const boundary = resolveBoundary({
			extensions: {
				modules: [{ nested: { child: leaf("ext") } }],
				systems: [extension],
			},
			systems: [preResolved],
		});

		expect(boundary.systems).toContain(preResolved);
		expect(boundary.systems).toContain(extension);
		expect(boundary.systems.size()).toBe(3);
	});

	it("should collect shared and role modules in production", () => {
		expect.assertions(4);

		const shared = leaf("shared");
		const role = leaf("client");
		const server = leaf("server");
		const boundary = resolveBoundary({
			modules: { client: { role }, server: { server }, shared: { shared } },
		});

		expect(boundary.mode).toBe("production");
		expect(boundary.systems).toContain(shared.meta as never);
		expect(boundary.systems).toContain(role.meta as never);
		expect(boundary.systems).never.toContain(server.meta as never);
	});

	it("should collect shared and role modules into the development verdict", () => {
		expect.assertions(3);

		const shared = leaf("shared");
		const role = leaf("client");
		const boundary = resolveBoundary({
			hotReload: { containers: [new Instance("Folder")] },
			mode: "development",
			modules: { client: { role }, shared: { shared } },
		});

		expect(boundary.systems.size()).toBe(0);
		expect(boundary.filterSystems!).toContain(shared.meta as never);
		expect(boundary.filterSystems!).toContain(role.meta as never);
	});

	it("should merge extension and hot-reload containers according to mode", () => {
		expect.assertions(4);

		const hotReload = new Instance("Folder");
		const extension = new Instance("Folder");
		const prod = resolveBoundary({
			extensions: { containers: [extension] },
			hotReload: { containers: [hotReload] },
			mode: "production",
		});

		expect(prod.containers.size()).toBe(1);
		expect(prod.containers[0]).toBe(extension);

		const dev = resolveBoundary({
			extensions: { containers: [extension] },
			hotReload: { containers: [hotReload] },
			mode: "development",
		});

		expect(dev.containers.size()).toBe(2);
		expect(dev.containers).toContain(hotReload);
	});

	it("should resolve package descriptors into systems", () => {
		expect.assertions(2);

		const boundary = resolveBoundary({ packages: [{ id: "empty" }] });

		expect(boundary.systems.size()).toBe(0);
		expect(boundary.mode).toBe("production");
	});
});

describe("bootstrap", () => {
	it("should create the Matter runtime from the resolved boundary", () => {
		expect.assertions(5);

		/*
		 * The client Debugger waits for its remote during construction; supply the same event the
		 * server would create so bootstrap can run without a running game server.
		 */
		const remote = new Instance("RemoteEvent");
		remote.Name = "MatterDebuggerRemote";
		remote.Parent = ReplicatedStorage;

		const first = system();
		const result = bootstrap({ systems: [first] });

		expect(result.boundary.systems).toContain(first);
		expect(result.world).toBeDefined();
		expect(result.loop).toBeDefined();
		expect(result.crate).toBeDefined();
		expect(result.debugger).toBeDefined();

		remote.Destroy();
	});
});
