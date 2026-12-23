import ReactTemplate, {
	refreshTemplateDefault,
	withoutShadowedCompanions,
} from "@lisachandra/react-template";
import { describe, expect, it } from "@rbxts/jest-globals";

describe("reactTemplate", () => {
	it("should build a fetch descriptor with its property names, in the order given", () => {
		expect.assertions(4);

		const resolve = (value: number): number => value + 1;
		const fetch = ReactTemplate.fetch(resolve, "Visible", "Name");

		/*
		 * The descriptor's contract is what a template reads back: the names it should be resolved
		 * with, in order. Asserting the private `_fetch` symbol instead would restate the
		 * implementation — and this lane has no `@rbxts/react`, so it cannot render a template to
		 * observe the resolution end to end.
		 */
		expect(fetch.properties).toEqual(["Visible", "Name"]);

		// A descriptor with no property names asks for the property it is assigned to instead.
		expect(ReactTemplate.fetch(resolve).properties).toEqual([]);

		// Each call produces its own descriptor, so one fetch cannot overwrite another's names.
		const first = ReactTemplate.fetch(resolve, "A");
		const second = ReactTemplate.fetch(resolve, "B");

		expect(first.properties).toEqual(["A"]);
		expect(second.properties).toEqual(["B"]);
	});

	it("should not recognize a template it did not create", () => {
		expect.assertions(3);

		/*
		 * `is` answers from the registry of templates this module created, so a plain function, a
		 * table, and `undefined` are all "not a template". The registry is only populated in Studio,
		 * which is why this asserts the negative — it is the branch that must never throw.
		 */
		expect(ReactTemplate.is(undefined)).toBe(false);
		expect(ReactTemplate.is(() => undefined)).toBe(false);
		expect(ReactTemplate.is({})).toBe(false);
	});

	it("should drop an authored companion when the consumer writes the property it mirrors", () => {
		expect.assertions(4);

		const authoredColor = new Color3(0, 0, 0);
		const defaults = {
			BackgroundColor: "Really black",
			BackgroundColor3: authoredColor,
			Image: "rbxassetid://1",
			ImageContent: "placeholder",
			Visible: true,
		};

		/*
		 * The #855 clobbers: a model-driven `BackgroundColor3` or `Image` must not be undone by the
		 * authored `BackgroundColor` or `ImageContent` React would apply after it.
		 */
		const pruned = withoutShadowedCompanions(defaults, {
			BackgroundColor3: new Color3(1, 0, 0),
			Image: "rbxassetid://2",
		}) as Partial<typeof defaults>;

		expect(pruned.BackgroundColor).toBeUndefined();
		expect(pruned.ImageContent).toBeUndefined();
		// Only the shadowed companion goes; the rest of the authored tree stays.
		expect(pruned.Visible).toBe(true);
		// The template's shared defaults are never mutated across renders.
		expect(defaults.BackgroundColor).toBe("Really black");
	});

	it("should keep the authored defaults when no consumer write shadows a companion", () => {
		expect.assertions(1);

		const defaults = { BackgroundColor: "Really black", Visible: true };

		expect(withoutShadowedCompanions(defaults, { Visible: false })).toBe(defaults);
	});

	it("should expose the children key a template's props use for named child templates", () => {
		expect.assertions(1);

		expect(ReactTemplate.children).toBe("templateChildren");
	});

	it("should refresh a truthy default when the property changes to another truthy value", () => {
		expect.assertions(5);

		const defaults = {
			Size: new UDim2(1, 0, 1, 0),
			Text: "before",
			Visible: true,
		};

		expect(refreshTemplateDefault(defaults, "Text", "after")).toBe(true);
		expect(defaults.Text).toBe("after");

		const resized = new UDim2(0, 200, 1, 0);

		expect(refreshTemplateDefault(defaults, "Size", resized)).toBe(true);
		expect(defaults.Size).toBe(resized);
		expect(defaults.Visible).toBe(true);
	});

	it("should ignore properties the template did not fetch", () => {
		expect.assertions(5);

		const defaults = { Name: "Template", Visible: true };
		const parent = new Instance("Folder");

		expect(refreshTemplateDefault(defaults, "Parent", parent)).toBe(false);
		expect(refreshTemplateDefault(defaults, "ClassName", "Folder")).toBe(false);
		expect((defaults as Record<string, unknown>).Parent).toBeUndefined();
		expect((defaults as Record<string, unknown>).ClassName).toBeUndefined();
		expect(defaults).toEqual({ Name: "Template", Visible: true });

		parent.Destroy();
	});

	it("should update a truthy default when the property changes to a falsy value", () => {
		expect.assertions(6);

		const defaults = { Count: 1, Text: "on", Visible: true };

		expect(refreshTemplateDefault(defaults, "Visible", false)).toBe(true);
		expect(defaults.Visible).toBe(false);

		expect(refreshTemplateDefault(defaults, "Text", "")).toBe(true);
		expect(defaults.Text).toBe("");

		expect(refreshTemplateDefault(defaults, "Count", 0)).toBe(true);
		expect(defaults.Count).toBe(0);
	});

	it("should repeatedly update a falsy default across truthy and falsy values", () => {
		expect.assertions(10);

		const defaults = { Count: 0, Text: "", Visible: false };

		expect(refreshTemplateDefault(defaults, "Visible", true)).toBe(true);
		expect(defaults.Visible).toBe(true);

		expect(refreshTemplateDefault(defaults, "Visible", false)).toBe(true);
		expect(defaults.Visible).toBe(false);

		expect(refreshTemplateDefault(defaults, "Visible", true)).toBe(true);
		expect(defaults.Visible).toBe(true);

		expect(refreshTemplateDefault(defaults, "Count", 3)).toBe(true);
		expect(defaults.Count).toBe(3);

		expect(refreshTemplateDefault(defaults, "Text", "filled")).toBe(true);
		expect(defaults.Text).toBe("filled");
	});

	it("should leave the defaults untouched when the property value is unchanged", () => {
		expect.assertions(8);

		const color = new Color3(1, 0, 0);
		const defaults = { Color: color, Count: 0, Text: "same", Visible: false };

		expect(refreshTemplateDefault(defaults, "Text", "same")).toBe(false);
		expect(refreshTemplateDefault(defaults, "Visible", false)).toBe(false);
		expect(refreshTemplateDefault(defaults, "Count", 0)).toBe(false);
		expect(refreshTemplateDefault(defaults, "Color", new Color3(1, 0, 0))).toBe(false);

		expect(defaults.Text).toBe("same");
		expect(defaults.Visible).toBe(false);
		expect(defaults.Count).toBe(0);
		expect(defaults.Color).toBe(color);
	});
});
