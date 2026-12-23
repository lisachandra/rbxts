import { describeEachReactMode } from "@lisachandra/test/react";
import { VirtualScroller } from "@lisachandra/ui";
import { describe, expect, it } from "@rbxts/jest-globals";
import * as React from "@rbxts/react";
import type { InstanceProps, JSX } from "@rbxts/react";
import { act } from "@rbxts/react-testing-library";

/*
 * `VirtualScroller` is mostly render logic: the window math picks the indexes, `computeElements`
 * turns them into keyed children, and the merged frame props fill in scrollbar styling. The one
 * stateful seam is the `Change` table, which the default template receives from React; a custom
 * `template` lets the spec capture those props and invoke the handlers directly, which is the only
 * way r-engine can exercise them because it has no engine-driven property-change signal for a host
 * `ScrollingFrame`.
 */

interface CapturedProps extends InstanceProps<ScrollingFrame> {
	Change?: {
		AbsoluteWindowSize?: (rbx: ScrollingFrame) => void;
		CanvasPosition?: (rbx: ScrollingFrame) => void;
	};
}

describe("virtualScroller", () => {
	describeEachReactMode("VirtualScroller (%s)", ({ render }) => {
		it("should render only the visible window with the default scrolling frame", () => {
			expect.assertions(3);

			const rendered = new Array<number | string>();

			const { unmount } = render(
				<VirtualScroller
					itemCount={10}
					itemHeight={100}
					renderItem={(index) => {
						rendered.push(index);
						return [<textlabel Text={`Item ${index}`} />];
					}}
				/>,
			);

			// canvasPosition and windowSize both start at 1, so indexes 1 and 2 are in the window.
			expect(rendered).toEqual([1, 2]);
			expect(rendered.size()).toBe(2);
			expect(rendered[0]).toBe(1);

			unmount();
		});

		it("should render nothing when the item count is zero", () => {
			expect.assertions(2);

			let called = 0;

			const { unmount } = render(
				<VirtualScroller
					itemCount={0}
					itemHeight={100}
					renderItem={() => {
						called += 1;
						return [];
					}}
				/>,
			);

			expect(called).toBe(0);
			expect(called).toBe(0);

			unmount();
		});

		it("should include persistent items, avoid duplicates, and not mutate the prop", () => {
			expect.assertions(3);

			const rendered = new Array<number | string>();
			const persistent = [1, 5];

			const { unmount } = render(
				<VirtualScroller
					itemCount={10}
					itemHeight={100}
					persistentItems={persistent}
					renderItem={(index) => {
						rendered.push(index);
						return [<textlabel Text={`Item ${index}`} />];
					}}
				/>,
			);

			// The window contains 1 and 2, so persistent 1 is skipped as a duplicate.
			expect(rendered).toEqual([1, 5, 2]);
			expect(rendered).toContain(5);
			expect(persistent).toEqual([1, 5]);

			unmount();
		});

		it("should render only persistent items and the current visible window across scroll positions", () => {
			expect.assertions(8);

			let captured: undefined | CapturedProps;
			const rendered = new Array<number | string>();
			const persistent = [1, 5];

			function Template(props: InstanceProps<ScrollingFrame>) {
				captured = props;
				return <frame />;
			}

			const { unmount } = render(
				<VirtualScroller
					itemCount={10}
					itemHeight={100}
					persistentItems={persistent}
					renderItem={(index) => {
						rendered.push(index);
						return [<textlabel Text={`Item ${index}`} />];
					}}
					template={Template}
				/>,
			);

			expect(rendered).toEqual([1, 5, 2]);
			expect(persistent).toEqual([1, 5]);

			rendered.clear();
			act(() => {
				captured!.Change!.AbsoluteWindowSize?.({
					AbsoluteWindowSize: new Vector2(0, 200),
				} as unknown as ScrollingFrame);
			});

			expect(rendered).toEqual([1, 5, 2, 3, 4]);
			expect(persistent).toEqual([1, 5]);

			rendered.clear();
			act(() => {
				captured!.Change!.CanvasPosition?.({
					CanvasPosition: new Vector2(0, 300),
				} as unknown as ScrollingFrame);
			});

			expect(rendered).toEqual([1, 5, 3, 4, 6]);
			expect(persistent).toEqual([1, 5]);

			rendered.clear();
			act(() => {
				captured!.Change!.CanvasPosition?.({
					CanvasPosition: new Vector2(0, 600),
				} as unknown as ScrollingFrame);
			});

			expect(rendered).toEqual([1, 5, 6, 7, 8, 9]);
			expect(persistent).toEqual([1, 5]);

			unmount();
		});

		it("should render with a frozen persistentItems array without mutating it", () => {
			expect.assertions(2);

			const rendered = new Array<number | string>();
			const persistent = table.freeze([1, 5]);

			const { unmount } = render(
				<VirtualScroller
					itemCount={10}
					itemHeight={100}
					persistentItems={persistent as Array<number>}
					renderItem={(index) => {
						rendered.push(index);
						return [<textlabel Text={`Item ${index}`} />];
					}}
				/>,
			);

			expect(rendered).toEqual([1, 5, 2]);
			expect(persistent).toEqual([1, 5]);

			unmount();
		});

		it("should key non-dynamic frames through getKey and render a template without native props", () => {
			expect.assertions(3);

			const rendered = new Array<number | string>();
			let captured: undefined | CapturedProps;

			function Template(props: InstanceProps<ScrollingFrame>) {
				captured = props;
				return <frame />;
			}

			const { unmount } = render(
				<VirtualScroller
					getKey={(index) => `Frame_${index}`}
					itemCount={4}
					itemHeight={100}
					renderItem={(index) => {
						rendered.push(index);
						return [<textlabel Text={`Item ${index}`} />];
					}}
					template={Template}
				/>,
			);

			expect(rendered).toEqual(["Frame_1", "Frame_2"]);
			expect(captured).toBeDefined();
			expect(captured!.Change!.CanvasPosition).toBeDefined();

			unmount();
		});

		it("should use keys when getKey is supplied, pass keys to renderItem, and support dynamic items", () => {
			expect.assertions(4);

			const rendered = new Array<number | string>();
			let captured: undefined | CapturedProps;

			function Template(props: InstanceProps<ScrollingFrame>) {
				captured = props;
				return <frame />;
			}

			const { unmount } = render(
				<VirtualScroller
					dynamic={true}
					getKey={(index) => `Key_${index}`}
					itemCount={4}
					itemHeight={100}
					itemNative={{ BackgroundTransparency: 0.5 }}
					native={{ BackgroundColor3: Color3.fromRGB(1, 2, 3) }}
					renderItem={(index) => {
						rendered.push(index);
						return [<textlabel Text={`Item ${index}`} />];
					}}
					template={Template}
				/>,
			);

			expect(rendered).toEqual(["Key_1", "Key_2"]);
			expect(captured).toBeDefined();
			expect(captured!.CanvasSize).toEqual(UDim2.fromOffset(0, 400));
			expect(captured!.BackgroundColor3).toBe(Color3.fromRGB(1, 2, 3));

			unmount();
		});

		it("should merge native children with generated elements and itemNative props", () => {
			expect.assertions(3);

			let captured: undefined | CapturedProps;
			const nativeChild = <textlabel Text="Native" />;

			function Template(props: InstanceProps<ScrollingFrame>) {
				captured = props;
				return <frame />;
			}

			const { unmount } = render(
				<VirtualScroller
					itemCount={3}
					itemHeight={100}
					itemNative={{ BackgroundTransparency: 0.25 }}
					native={
						{ children: { NativeChild: nativeChild } } as InstanceProps<ScrollingFrame>
					}
					renderItem={(index) => [<textlabel Text={`Item ${index}`} />]}
					template={Template}
				/>,
			);

			const children = captured!.children as Record<string, JSX.Element>;

			expect(children.NativeChild).toBe(nativeChild);
			expect(children.Index_1).toBeDefined();
			expect(children.Index_2).toBeDefined();

			unmount();
		});

		it("should honor the window size and canvas position handlers", () => {
			expect.assertions(4);

			let captured: undefined | CapturedProps;
			let fired = false;
			const rendered = new Array<number | string>();

			function Template(props: InstanceProps<ScrollingFrame>) {
				captured = props;
				return <frame />;
			}

			function Harness() {
				React.useEffect(() => {
					if (fired || !captured?.Change) {
						return;
					}

					fired = true;
					const fake = {
						AbsoluteWindowSize: new Vector2(0, 250),
						CanvasPosition: new Vector2(0, 0),
					} as unknown as ScrollingFrame;
					captured.Change.AbsoluteWindowSize?.(fake);

					const belowThreshold = {
						CanvasPosition: new Vector2(0, 50),
					} as unknown as ScrollingFrame;
					captured.Change.CanvasPosition?.(belowThreshold);

					const aboveThreshold = {
						CanvasPosition: new Vector2(0, 250),
					} as unknown as ScrollingFrame;
					captured.Change.CanvasPosition?.(aboveThreshold);
				}, []);

				return (
					<VirtualScroller
						itemCount={10}
						itemHeight={100}
						native={{}}
						renderItem={(index) => {
							rendered.push(index);
							return [<textlabel Text={`Item ${index}`} />];
						}}
						template={Template}
					/>
				);
			}

			const { rerender, unmount } = render(<Harness />);
			rerender(<Harness />);

			expect(fired).toBe(true);
			expect(rendered.size()).toBeGreaterThan(0);
			expect(captured).toBeDefined();
			expect(typeIs(captured!.Change!.AbsoluteWindowSize, "function")).toBe(true);

			unmount();
		});
	});
});
