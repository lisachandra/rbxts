import { store } from "@lisachandra/core";
import { Components, HookConnector } from "@lisachandra/matter";
import { describeEachReactMode } from "@lisachandra/test/react";
import type { PxWithMethods } from "@lisachandra/ui";
import { AppContext } from "@lisachandra/ui";

import "shared/matter/components";
import { afterEach, describe, expect, it } from "@rbxts/jest-globals";
import type { AnyEntity } from "@rbxts/matter";
import { World } from "@rbxts/matter";
import * as React from "@rbxts/react";
import { createBinding } from "@rbxts/react";
import { Players, Workspace } from "@rbxts/services";

import { App } from "client/ui/app";
import { useGardenProgressEntityId, useLocalClientEntityId } from "client/ui/hooks/useDemoEntities";

function resetPlayerAttributes(): void {
	Players.LocalPlayer.SetAttribute("clientEntityId", undefined as never);
}

function findNotificationCallback(): undefined | ((record: { new?: unknown }) => void) {
	for (const [, request] of pairs(HookConnector.componentRecordRequests)) {
		if (request.component === (Components.NotificationState as never)) {
			return request.callback as never;
		}
	}

	return undefined;
}

function createGardenFolder(): { folder: Folder; part: Part } {
	const existing = Workspace.Maps.FindFirstChild("GardenScraps");
	if (existing !== undefined) {
		existing.Destroy();
	}

	const folder = new Instance("Folder");
	folder.Name = "GardenScraps";
	folder.Parent = Workspace.Maps;
	const part = new Instance("Part");
	part.Name = "SeedPickup";
	part.Position = new Vector3(0, 5, -10);
	part.SetAttribute("markerLabel", "Seed pickup");
	part.Parent = folder;
	const nested = new Instance("Folder");
	nested.Name = "Nested";
	nested.Parent = folder;
	const unlabeled = new Instance("Part");
	unlabeled.Name = "Unlabeled";
	unlabeled.Parent = folder;
	return { folder, part };
}

describe("demo client UI", () => {
	const originalWorld = store.world;

	afterEach(() => {
		store.world = originalWorld;
		resetPlayerAttributes();
		for (const [id] of pairs(HookConnector.componentRecordRequests)) {
			delete HookConnector.componentRecordRequests[id];
		}

		Workspace.Maps.FindFirstChild("GardenScraps")?.Destroy();
	});

	describeEachReactMode("App (%s)", ({ render }) => {
		it("should render the empty HUD state", async () => {
			expect.assertions(3);

			store.world = new World() as never;
			resetPlayerAttributes();
			const result = render(<App />);

			expect(result.getByText("Garden Health")).toBeDefined();
			expect(result.getByText("Carrying")).toBeDefined();

			await Promise.delay(0.3);

			expect(result.getByText("0%")).toBeDefined();

			result.unmount();
		});

		it("should render progress, carried resources, prompts, notifications, and markers", async () => {
			expect.assertions(9);

			const world = new World();
			store.world = world as never;
			const clientEntity = world.spawn(
				Components.CarryState({ amount: 2, kind: "Seed" }),
				Components.PromptState({ text: "Plant seeds" }),
				Components.NotificationState({ latest: "Hello", revision: 1 }),
			) as AnyEntity;
			world.spawn(
				Components.GardenProgress({
					harvested: 2,
					health: 50,
					restoredPlots: 1,
					totalPlots: 6,
				}),
			);
			world.commitCommands();
			Players.LocalPlayer.SetAttribute("clientEntityId", clientEntity);
			const fixtures = createGardenFolder();

			const result = render(<App />);

			expect(result.getByText("50%")).toBeDefined();
			expect(result.getByText("Restored Plots: 1/6")).toBeDefined();
			expect(result.getByText("Harvested: 2")).toBeDefined();
			expect(result.getByText("Seed x2")).toBeDefined();
			expect(result.getByText("Nearby Task: Plant seeds")).toBeDefined();

			await Promise.delay(0.3);

			expect(result.getByText("Hello")).toBeDefined();
			expect(result.getByText("Seed pickup")).toBeDefined();

			const callback = findNotificationCallback();

			expect(callback).toBeDefined();

			for (let revision = 2; revision <= 8; revision++) {
				callback!({
					new: Components.NotificationState({
						latest: `Notice ${revision}`,
						revision,
					}),
				});
				result.rerender(<App />);
			}

			expect(result.getByText("Notice 4")).toBeDefined();

			result.unmount();
			fixtures.part.Destroy();
			fixtures.folder.Destroy();
		});
	});

	describeEachReactMode("demo entity hooks (%s)", ({ render }) => {
		it("should track the local client entity and garden progress entity", async () => {
			expect.assertions(4);

			const world = new World();
			store.world = world as never;
			const progressEntity = world.spawn(
				Components.GardenProgress({
					harvested: 0,
					health: 0,
					restoredPlots: 0,
					totalPlots: 1,
				}),
			) as AnyEntity;
			world.commitCommands();
			Players.LocalPlayer.SetAttribute("clientEntityId", 77);

			let seenClient: AnyEntity | undefined;
			let seenProgress: AnyEntity | undefined;
			function Probe() {
				seenClient = useLocalClientEntityId();
				seenProgress = useGardenProgressEntityId();
				return <></>;
			}

			const [screen] = createBinding(new Vector2());
			const [viewport] = createBinding(new Vector2(1920, 1080));
			const px = ((value: number) => value) as PxWithMethods;
			const result = render(
				<AppContext.Provider value={{ px, screen, viewport }}>
					<Probe />
				</AppContext.Provider>,
			);

			expect(seenClient).toBe(77 as never);
			expect(seenProgress).toBe(progressEntity);

			world.despawn(progressEntity);
			world.commitCommands();
			await Promise.delay(0.1);
			result.rerender(
				<AppContext.Provider value={{ px, screen, viewport }}>
					<Probe />
				</AppContext.Provider>,
			);

			expect(seenProgress).toBeUndefined();

			Players.LocalPlayer.SetAttribute("clientEntityId", 88);
			await Promise.delay(0.05);
			result.rerender(
				<AppContext.Provider value={{ px, screen, viewport }}>
					<Probe />
				</AppContext.Provider>,
			);

			expect(seenClient).toBe(88 as never);

			result.unmount();
		});
	});
});
