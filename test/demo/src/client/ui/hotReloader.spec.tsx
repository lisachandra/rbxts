import { store } from "@lisachandra/core";
import { afterEach, describe, expect, it } from "@rbxts/jest-globals";
import { World } from "@rbxts/matter";
import { ReplicatedStorage } from "@rbxts/services";

import { appData, loadApp, unloadApp } from "client/ui/hotReloader";

function uiChildren(): Array<Instance> {
	const children = new Array<Instance>();
	for (const child of ReplicatedStorage.TS.client.ui.GetChildren()) {
		children.push(child);
	}

	return children;
}

describe("app hot reloader", () => {
	const originalWorld = store.world;

	afterEach(() => {
		store.world = originalWorld;
		appData.appFirstRun = true;
	});

	it("should ignore non-app modules on the first run", () => {
		expect.assertions(2);

		appData.appFirstRun = true;
		const module = new Instance("ModuleScript");
		module.Name = "variant";
		module.Parent = ReplicatedStorage.TS.client.ui;
		const before = uiChildren().size();

		loadApp(module);

		expect(uiChildren().size()).toBe(before);
		expect(appData.appRoot).toBeDefined();

		module.Destroy();
	});

	it("should render the app and replace the root when unloading", () => {
		expect.assertions(2);

		appData.appFirstRun = false;
		store.world = new World() as never;
		const previousRoot = appData.appRoot;

		loadApp(ReplicatedStorage.TS.client.ui.app);
		unloadApp();

		expect(appData.appRoot === previousRoot).toBe(false);
		expect(appData.appFirstRun).toBe(false);
	});

	it("should clone changed app modules during hot reload", () => {
		expect.assertions(2);

		appData.appFirstRun = false;
		store.world = new World() as never;
		const existing = uiChildren();
		const variant = ReplicatedStorage.TS.client.ui.app.Clone();
		variant.Name = "variant";
		variant.Parent = ReplicatedStorage.TS.client.ui;

		loadApp(variant);
		const afterLoad = uiChildren();
		unloadApp();

		let cloneCount = 0;
		for (const child of afterLoad) {
			if (existing.includes(child)) {
				continue;
			}

			cloneCount += 1;
			child.Destroy();
		}

		expect(cloneCount).toBe(2);
		expect(appData.appFirstRun).toBe(false);
	});
});
