import { getInstanceByTree } from "@lisachandra/core/utils/main";
import { describeEachReactMode } from "@lisachandra/test/react";
import { StoryViewport } from "@lisachandra/ui";
import { afterEach, describe, expect, it } from "@rbxts/jest-globals";
import * as React from "@rbxts/react";
import { Workspace } from "@rbxts/services";

/*
 * `StoryViewport` owns two things: it reports the hidden frame's absolute size through
 * `setViewport`, and on unmount it clears story scratch objects — `ObjectCache` folders anywhere in
 * Workspace, parts under `Workspace.Caches`, and children of the crate module. The test project
 * declares `Workspace.Caches` so the cleanup path has its real target.
 */

function crateModule(): Instance {
	const moduleInstance = getInstanceByTree(...$getModuleTree("@rbxts/crate"));
	assert(moduleInstance !== undefined, "the staged @rbxts/crate module must exist");
	return moduleInstance;
}

describe("storyViewport", () => {
	afterEach(() => {
		for (const child of Workspace.GetChildren()) {
			if (child.Name === "ObjectCache" || child.Name === "FixtureChild") {
				child.Destroy();
			}
		}
	});

	describeEachReactMode("StoryViewport (%s)", ({ render }) => {
		it("should render children and a hidden size-reporting frame", () => {
			expect.assertions(3);

			const { container, unmount } = render(
				<StoryViewport setViewport={() => {}}>
					<textlabel Text="child" />
				</StoryViewport>,
			);

			const frame = container.FindFirstChildOfClass("Frame");
			const label = container.FindFirstChildWhichIsA("TextLabel", true) as
				| TextLabel
				| undefined;

			expect(frame).toBeDefined();
			expect(frame!.Visible).toBe(false);
			expect(label?.Text).toBe("child");

			unmount();
		});

		it("should clean up object caches, cached parts and crate children on unmount", () => {
			expect.assertions(6);

			const objectCache = new Instance("Folder");
			objectCache.Name = "ObjectCache";
			objectCache.Parent = Workspace;

			const cachedPart = new Instance("Part");
			cachedPart.Parent = Workspace.Caches;

			const unrelated = new Instance("Folder");
			unrelated.Name = "Keep";
			unrelated.Parent = Workspace;

			const crate = crateModule();
			const crateChild = new Instance("Folder");
			crateChild.Name = "FixtureChild";
			crateChild.Parent = crate;

			const { unmount } = render(<StoryViewport setViewport={() => {}} />);

			expect(objectCache.Parent).toBe(Workspace);
			expect(cachedPart.Parent).toBe(Workspace.Caches);
			expect(crateChild.Parent).toBe(crate);

			unmount();

			expect(objectCache.Parent).toBeUndefined();
			expect(cachedPart.Parent).toBeUndefined();

			expect(crateChild.Parent).toBeUndefined();

			if (unrelated.Parent !== undefined) {
				unrelated.Destroy();
			}
		});

		it("should render a hidden frame when there are no children", () => {
			expect.assertions(2);

			const { container, unmount } = render(<StoryViewport setViewport={() => {}} />);
			const frame = container.FindFirstChildOfClass("Frame");

			expect(frame).toBeDefined();
			expect(frame!.Visible).toBe(false);

			unmount();
		});
	});
});
