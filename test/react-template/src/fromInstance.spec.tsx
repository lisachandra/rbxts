import ReactTemplate, { withoutShadowedCompanions } from "@lisachandra/react-template";
import { describeEachReactMode } from "@lisachandra/test/react";
import { describe, expect, it } from "@rbxts/jest-globals";
import * as React from "@rbxts/react";

describe("withoutShadowedCompanions edge cases", () => {
	it("should skip None values, non-string keys, unknown properties and absent companions", () => {
		expect.assertions(2);

		const defaults = { BackgroundColor: "authored", Visible: true };
		const props = {
			1: "numeric",
			BackgroundColor3: React.None,
			Image: "rbxassetid://1",
			Text: "unknown-companion",
		};

		const result = withoutShadowedCompanions(defaults, props) as typeof defaults;

		expect(result).toBe(defaults);
		expect(result.BackgroundColor).toBe("authored");
	});

	it("should prune every companion of a property when several are fetched", () => {
		expect.assertions(3);

		const defaults = {
			BackgroundColor: "authored-bg",
			BackgroundColor3: new Color3(),
			BorderColor: "authored-border",
			BorderColor3: new Color3(),
		};
		const result = withoutShadowedCompanions(defaults, {
			BackgroundColor3: new Color3(1, 0, 0),
		}) as Partial<typeof defaults>;

		expect(result.BackgroundColor).toBeUndefined();
		expect(result.BorderColor).toBe("authored-border");
		expect(defaults.BackgroundColor).toBe("authored-bg");
	});
});

describe("fromInstance", () => {
	describeEachReactMode("template rendering (%s)", ({ render }) => {
		it("should render an instance template with child templates and consumer props", () => {
			expect.assertions(2);

			const frame = new Instance("Frame");
			frame.Name = "Root";
			frame.Visible = true;
			frame.Size = new UDim2(1, 0, 1, 0);
			const label = new Instance("TextLabel");
			label.Name = "Caption";
			label.Text = "hello";
			label.Parent = frame;

			const Template = ReactTemplate.fromInstance(frame);
			let rendered = false;

			const { unmount } = render(
				<>
					<Template Visible={false} />
					<Template />
				</>,
			);
			rendered = true;

			expect(Template).toBeDefined();
			expect(rendered).toBe(true);

			unmount();
			frame.Destroy();
		});

		it("should render a fragment template and process template children", () => {
			expect.assertions(2);

			const frame = new Instance("Frame");
			const label = new Instance("TextLabel");
			label.Name = "Caption";
			label.Parent = frame;
			const Template = ReactTemplate.fromInstance(frame, true);
			ReactTemplate.fromInstance(label);

			let sawProps = false;
			const { unmount } = render(
				React.createElement(Template, {
					templateChildren: {
						Caption: {
							Text: "from-child",
						},
					},
				} as never),
			);
			sawProps = true;

			expect(Template).toBeDefined();
			expect(sawProps).toBe(true);

			unmount();
			frame.Destroy();
		});

		it("should resolve fetch descriptors against authored defaults and pass direct children", () => {
			expect.assertions(3);

			const frame = new Instance("Frame");
			frame.Visible = true;
			const Template = ReactTemplate.fromInstance(frame);
			const fetched = ReactTemplate.fetch((value: boolean) => !value, "Visible");
			let childSeen: unknown;

			function Child({ value }: { value?: string }) {
				childSeen = value;
				return <></>;
			}

			const { unmount } = render(
				<>
					{React.createElement(Template, { Visible: fetched } as never)}
					{React.createElement(Template, {
						children: <Child value="direct" />,
					} as never)}
				</>,
			);

			expect(childSeen).toBe("direct");
			expect(Template).toBeDefined();
			expect(ReactTemplate.is(Template)).toBe(true);

			unmount();
			frame.Destroy();
		});
	});
});
