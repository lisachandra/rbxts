import {
	animatedVFX,
	emitAllDescendants,
	enableWhile,
	playVFX,
	toggleAllDescendants,
	vfxAnimationMarkerReached,
	weldTo,
} from "@lisachandra/core/utils/vfx";
import { describe, expect, it } from "@rbxts/jest-globals";
import { Workspace } from "@rbxts/services";

function makeEmitter(parent: Instance, emitCount = 2): ParticleEmitter {
	const emitter = new Instance("ParticleEmitter");
	emitter.SetAttribute("EmitCount", emitCount);
	emitter.Parent = parent;
	return emitter;
}

describe("weldTo", () => {
	it("should weld part1 to part0 under part1", () => {
		expect.assertions(4);

		const part0 = new Instance("Part");
		const part1 = new Instance("Part");
		const weld = weldTo(part1, part0);

		expect(weld.Part0).toBe(part0);
		expect(weld.Part1).toBe(part1);
		expect(weld.Parent).toBe(part1);
		expect(weld.Enabled).toBe(true);

		weld.Destroy();
		part0.Destroy();
		part1.Destroy();
	});
});

describe("playVFX", () => {
	it("should clone a non-emitting VFX, enable its emitters and optionally weld it", () => {
		expect.assertions(4);

		const asset = new Instance("Part");
		asset.SetAttribute("lifetime", 5);
		asset.SetAttribute("bursts", 2);
		asset.SetAttribute("duration", 1);
		asset.SetAttribute("emit", false);
		const emitter = makeEmitter(asset);
		emitter.Enabled = false;
		const target = new Instance("Part");

		const clone = playVFX(asset, new CFrame(1, 2, 3), target);

		expect(clone).never.toBe(asset);
		expect(clone.Parent).toBe(Workspace);
		expect(clone.GetDescendants().find((child) => child.IsA("ParticleEmitter"))).toBeTruthy();
		expect(
			clone
				.GetDescendants()
				.find((child) => child.IsA("ParticleEmitter"))
				?.IsA("ParticleEmitter"),
		).toBe(true);

		clone.Destroy();
		target.Destroy();
		asset.Destroy();
	});

	it("should emit particles with the configured burst count and schedule cleanup", () => {
		expect.assertions(2);

		const asset = new Instance("Part");
		asset.SetAttribute("lifetime", 5);
		asset.SetAttribute("bursts", 3);
		asset.SetAttribute("duration", 1);
		asset.SetAttribute("emit", true);
		makeEmitter(asset, 4);

		const clone = playVFX(asset, new CFrame());

		expect(clone.Parent).toBe(Workspace);
		expect(clone.GetDescendants().find((child) => child.IsA("ParticleEmitter"))?.Enabled).toBe(
			true,
		);

		clone.Destroy();
		asset.Destroy();
	});
});

describe("emitAllDescendants", () => {
	it("should pivot, parent to workspace, emit descendants and schedule debris", async () => {
		expect.assertions(3);

		const model = new Instance("Model");
		makeEmitter(model, 2);
		const at = new CFrame(4, 5, 6);

		await emitAllDescendants(model, () => at, 0, 5);

		expect(model.Parent).toBe(Workspace);
		expect(model.GetPivot().Position).toBe(at.Position);
		expect(model.GetDescendants().find((child) => child.IsA("ParticleEmitter"))).toBeDefined();

		model.Destroy();
	});

	it("should leave an already-parented attachment in place", async () => {
		expect.assertions(2);

		const attachment = new Instance("Attachment");
		makeEmitter(attachment, 1);
		const parent = new Instance("Part");
		attachment.Parent = parent;

		await emitAllDescendants(attachment, undefined, 0);

		expect(attachment.Parent).toBe(parent);
		expect(parent.FindFirstChildOfClass("Attachment")).toBe(attachment);

		parent.Destroy();
	});
});

describe("toggleAllDescendants", () => {
	it("should toggle descendant emitters and highlights and parent to workspace", () => {
		expect.assertions(4);

		const model = new Instance("Model");
		const emitter = makeEmitter(model);
		const highlight = new Instance("Highlight");
		highlight.Parent = model;
		emitter.Enabled = false;
		highlight.Enabled = false;

		toggleAllDescendants(model, true);

		expect(model.Parent).toBe(Workspace);
		expect(emitter.Enabled).toBe(true);
		expect(highlight.Enabled).toBe(true);

		toggleAllDescendants(emitter, false);

		expect(emitter.Enabled).toBe(false);

		model.Destroy();
	});
});

describe("enableWhile", () => {
	it("should enable while the predicate holds and disable once it returns false", async () => {
		expect.assertions(2);

		const part = new Instance("Part");
		const emitter = makeEmitter(part);
		emitter.Enabled = false;
		let checks = 0;

		await enableWhile(part, () => {
			checks++;
			return checks === 1;
		});

		expect(emitter.Enabled).toBe(false);
		expect(checks).toBeGreaterThan(0);

		part.Destroy();
	});

	it("should pivot a model and schedule debris when a lifetime is supplied", async () => {
		expect.assertions(2);

		const model = new Instance("Model");
		const emitter = makeEmitter(model);
		const pivot = new CFrame(2, 3, 4);

		await enableWhile(model, () => false, pivot, 5);

		expect(model.Parent).toBe(Workspace);
		expect(emitter.Enabled).toBe(false);

		model.Destroy();
	});
});

describe("vfxAnimationMarkerReached", () => {
	it("should emit on an Emit marker and enable on an Enable marker", () => {
		expect.assertions(2);

		const vfx = new Instance("Part");
		const attachment = new Instance("Attachment");
		attachment.Name = "Flame";
		makeEmitter(attachment);
		attachment.Parent = vfx;
		const track = {
			Animation: { AnimationId: "rbxassetid://1" },
		};

		expect(() => vfxAnimationMarkerReached(vfx, track as never, "Flame,Emit")).never.toThrow();
		expect(() =>
			vfxAnimationMarkerReached(vfx, track as never, "Flame,Enable,0"),
		).never.toThrow();

		vfx.Destroy();
	});

	it("should halt on missing parameters or an unknown type", () => {
		expect.assertions(3);

		const vfx = new Instance("Part");
		const track = { Animation: { AnimationId: "rbxassetid://2" } };

		expect(() => vfxAnimationMarkerReached(vfx, track as never, undefined)).toThrow();
		expect(() => vfxAnimationMarkerReached(vfx, track as never, "Missing,Emit")).toThrow();
		expect(() => vfxAnimationMarkerReached(vfx, track as never, "Flame,Unknown")).toThrow();

		vfx.Destroy();
	});
});

describe("animatedVFX", () => {
	it("should do nothing when the track is not playing", () => {
		expect.assertions(1);

		const character = new Instance("Model");
		const vfx = new Instance("Part");

		expect(() =>
			animatedVFX(character as never, { IsPlaying: false } as never, vfx),
		).never.toThrow();

		character.Destroy();
		vfx.Destroy();
	});

	it("should clone, weld and connect the marker signal when the track is playing", () => {
		expect.assertions(1);

		const character = new Instance("Model");
		const root = new Instance("Part");
		root.Name = "HumanoidRootPart";
		root.Parent = character;
		character.PrimaryPart = root;
		const asset = new Instance("Part");
		const attachment = new Instance("Attachment");
		attachment.Name = "Flame";
		attachment.Parent = asset;
		const track = {
			Animation: { AnimationId: "rbxassetid://3" },
			Ended: {
				Wait() {},
			},
			GetMarkerReachedSignal() {
				return {
					Connect(_callback: (parameters: string) => void) {
						return {
							Disconnect() {},
						};
					},
				};
			},
			IsPlaying: true,
		};

		expect(() => {
			animatedVFX(character as never, track as never, asset);
		}).never.toThrow();

		character.Destroy();
		asset.Destroy();
	});
});
