import { History, Router, useRouteMatch, useRouter } from "@lisachandra/react-router";
import { describeEachReactMode } from "@lisachandra/test/react";
import { describe, expect, it } from "@rbxts/jest-globals";
import * as React from "@rbxts/react";

describe("history", () => {
	it("should default to a single root entry and clamp navigation", () => {
		expect.assertions(4);

		const history = new History();
		const changes = new Array<[string, object]>();
		history.onChanged.Connect((path, state) => {
			changes.push([path, state]);
		});

		expect(history.location.path).toBe("/");

		history.go(-1);

		expect(history.location.path).toBe("/");

		history.go(1);

		expect(history.location.path).toBe("/");
		expect(changes).toHaveLength(2);
	});

	it("should navigate between entries and fire the changed signal", () => {
		expect.assertions(6);

		const history = new History(["/a", "/b", "/c"], 2);
		const changes = new Array<string>();
		history.onChanged.Connect((path) => {
			changes.push(path);
		});

		expect(history.location.path).toBe("/b");

		history.goBack();

		expect(history.location.path).toBe("/a");

		history.goToEnd();

		expect(history.location.path).toBe("/c");

		history.goForward();

		expect(history.location.path).toBe("/c");

		history.goToStart();

		expect(history.location.path).toBe("/a");
		expect(changes).toEqual(["/a", "/c", "/c", "/a"]);
	});

	it("should push after discarding forward history and replace the last entry", () => {
		expect.assertions(6);

		const history = new History(["/a", "/b", "/c"], 2);
		const paths = new Array<string>();
		history.onChanged.Connect((path) => {
			paths.push(path);
		});

		history.goBack();
		history.push("/d", { from: "push" });

		expect(history.location.path).toBe("/d");
		expect(history.location.state).toEqual({ from: "push" });

		history.goBack();

		expect(history.location.path).toBe("/a");

		history.goForward();

		expect(history.location.path).toBe("/d");

		history.replace("/e");

		expect(history.location.path).toBe("/e");
		expect(paths).toEqual(["/a", "/d", "/a", "/d", "/e"]);
	});

	it("should skip future-entry removal when nothing is ahead and keep default state", () => {
		expect.assertions(3);

		const history = new History(["/a"], 1);
		history.push("/b");

		expect(history.location.path).toBe("/b");
		expect(history.location.state).toEqual({});

		history.push("/c", { value: 1 });
		history.replace("/d", { value: 2 });

		expect(history.location.state).toEqual({ value: 2 });
	});

	it("should clamp an out-of-range initial index to the valid bounds", () => {
		expect.assertions(4);

		expect(new History(["/a", "/b"], 0).location.path).toBe("/a");
		expect(new History(["/a", "/b"], -5).location.path).toBe("/a");
		expect(new History(["/a", "/b"], 3).location.path).toBe("/b");
		expect(new History(["/a", "/b"], 99).location.path).toBe("/b");
	});

	it("should normalize empty initial entries to a root entry", () => {
		expect.assertions(6);

		const defaulted = new History([]);

		expect(defaulted.location.path).toBe("/");
		expect(defaulted.location.state).toEqual({});

		const indexed = new History([], 99);

		expect(indexed.location.path).toBe("/");

		defaulted.push("/next");

		expect(defaulted.location.path).toBe("/next");

		defaulted.goBack();

		expect(defaulted.location.path).toBe("/");
		expect(defaulted.location.state).toEqual({});
	});

	it("should replace the active middle entry without discarding forward entries", () => {
		expect.assertions(8);

		const history = new History(["/a", "/b", "/c"], 2);
		const changes = new Array<[string, object]>();
		history.onChanged.Connect((path, state) => {
			changes.push([path, state]);
		});

		const state = { tab: "audio" };
		history.replace("/x", state);

		expect(history.location.path).toBe("/x");
		expect(history.location.state).toBe(state);
		expect(changes).toEqual([["/x", state]]);

		history.goBack();

		expect(history.location.path).toBe("/a");

		history.goForward();

		expect(history.location.path).toBe("/x");
		expect(history.location.state).toBe(state);

		history.goForward();

		expect(history.location.path).toBe("/c");
		expect(history.location.state).toEqual({});
	});

	it("should replace the active last entry without changing length or index", () => {
		expect.assertions(5);

		const history = new History(["/a", "/b"], 2);
		const state = { tab: "profile" };
		history.replace("/x", state);

		expect(history.location.path).toBe("/x");
		expect(history.location.state).toBe(state);

		history.goBack();

		expect(history.location.path).toBe("/a");

		history.goForward();

		expect(history.location.path).toBe("/x");
		expect(history.location.state).toBe(state);
	});

	it("should start at the last entry by default and navigate back", () => {
		expect.assertions(4);

		const history = new History(["/", "/players"]);
		const changes = new Array<string>();
		history.onChanged.Connect((path) => {
			changes.push(path);
		});

		expect(history.location.path).toBe("/players");

		history.goBack();

		expect(history.location.path).toBe("/");

		history.goForward();

		expect(history.location.path).toBe("/players");
		expect(changes).toEqual(["/", "/players"]);
	});

	it("should clamp go offsets to the history bounds", () => {
		expect.assertions(5);

		const history = new History(["/a", "/b", "/c"]);
		const changes = new Array<string>();
		history.onChanged.Connect((path) => {
			changes.push(path);
		});

		history.go(-99);

		expect(history.location.path).toBe("/a");

		history.go(-1);

		expect(history.location.path).toBe("/a");

		history.go(99);

		expect(history.location.path).toBe("/c");

		history.goForward();

		expect(history.location.path).toBe("/c");
		expect(changes).toEqual(["/a", "/a", "/c", "/c"]);
	});

	it("should keep a dense history after truncating forward entries", () => {
		expect.assertions(8);

		const history = new History(["/a", "/b", "/c", "/d"], 2);
		const changes = new Array<string>();
		history.onChanged.Connect((path) => {
			changes.push(path);
		});

		history.push("/e", { from: "push" });

		expect(history.location.path).toBe("/e");
		expect(history.location.state).toEqual({ from: "push" });

		history.goForward();

		expect(history.location.path).toBe("/e");

		history.goBack();

		expect(history.location.path).toBe("/b");

		history.goBack();

		expect(history.location.path).toBe("/a");

		history.goToEnd();

		expect(history.location.path).toBe("/e");

		history.goForward();

		expect(history.location.path).toBe("/e");
		expect(changes).toEqual(["/e", "/e", "/b", "/a", "/e", "/e"]);
	});
});

describe("router components", () => {
	describeEachReactMode("router (%s)", ({ render }) => {
		it("should provide the router context and route match to descendants", () => {
			expect.assertions(4);

			const history = new History(["/users/42"], 1);
			let seenPath = "";
			let seenId: string | undefined;
			let sawRouter = false;

			function Probe() {
				const router = useRouter();
				const match = useRouteMatch({ path: "/users/:id" });

				seenPath = router.location.path;
				seenId = match?.id;
				sawRouter = router.history === history;

				return <></>;
			}

			const { rerender, unmount } = render(
				<Router history={history}>
					<Probe />
				</Router>,
			);

			expect(seenPath).toBe("/users/42");
			expect(seenId).toBe("42");
			expect(sawRouter).toBe(true);

			history.push("/users/7");
			rerender(
				<Router history={history}>
					<Probe />
				</Router>,
			);

			expect(seenPath).toBe("/users/7");

			unmount();
		});

		it("should create a default history when none is provided and leave unmatched routes undefined", () => {
			expect.assertions(2);

			let seenPath = "";
			let seenMatch: unknown = "sentinel";

			function Probe() {
				const router = useRouter();
				seenPath = router.location.path;
				seenMatch = useRouteMatch({ path: "/missing/:id" });

				return <></>;
			}

			const { unmount } = render(
				<Router>
					<Probe />
				</Router>,
			);

			expect(seenPath).toBe("/");
			expect(seenMatch).toBeUndefined();

			unmount();
		});
	});
});
