import type { Character } from "@lisachandra/core/schemas";
import { store } from "@lisachandra/core/store";
import { Components } from "@lisachandra/matter/components";
import {
	applyImpulse,
	clearForces,
	collideJoints,
	computeForces,
	getModelMass,
	impulseBackwards,
	impulseBackwardsAsync,
	lockOrientation,
	pivotTo,
	ragdoll,
	ragdollConfig,
	setSpeed,
	setVelocity,
	unCollideJoints,
	unRagdoll,
	weldTo,
} from "@lisachandra/matter/utils/physics";
import { afterEach, beforeEach, describe, expect, it } from "@rbxts/jest-globals";
import type { AnyEntity } from "@rbxts/matter";
import { World } from "@rbxts/matter";

interface PhysicsFixture {
	character: Model;
	entity: AnyEntity;
	forces: Components["Forces"];
	humanoid: Humanoid;
	rootPart: Part;
	world: World;
}

function createFixture(): PhysicsFixture {
	const world = new World();
	const previous = store.world;
	store.world = world as never;

	const rootPart = new Instance("Part");
	rootPart.CFrame = new CFrame(1, 2, 3);
	rootPart.Position = new Vector3(1, 2, 3);

	const linearVelocity = {
		Enabled: false,
		ForceLimitsEnabled: true,
		MaxForce: 0,
		VectorVelocity: new Vector3(),
	} as unknown as LinearVelocity;
	const alignOrientation = {
		CFrame: new CFrame(),
		Enabled: false,
	} as unknown as AlignOrientation;

	const character = {
		FindFirstChild: () => undefined,
		FindFirstChildOfClass: (_self: unknown, className: string) =>
			className === "Humanoid" ? humanoid : undefined,
		FindFirstChildWhichIsA: () => undefined,
		GetChildren: () => [],
		GetDescendants: () => [rootPart],
		GetPivot: () => new CFrame(1, 2, 3),
		IsA: (_self: unknown) => false,
	} as unknown as Model;

	const humanoid = {
		AutoRotate: true,
		EquipTool: () => {},
		GetState: () => Enum.HumanoidStateType.Running,
		Parent: character,
		PlatformStand: false,
		RootPart: rootPart,
		UnequipTools: () => {},
		WalkSpeed: 16,
	} as unknown as Humanoid;

	const forces = Components.Forces({
		alignOrientation,
		forces: [],
		linearVelocity,
	});
	const entity = world.spawn(
		Components.Profile({
			janitor: {} as never,
			player: { Character: character } as never,
		}),
		forces,
	) as AnyEntity;

	world.commitCommands();
	void previous;

	return { character, entity, forces, humanoid, rootPart, world };
}

describe("physics utilities", () => {
	let fixture: PhysicsFixture;
	let previousWorld: World;

	beforeEach(() => {
		previousWorld = store.world;
		fixture = createFixture();
	});

	afterEach(() => {
		store.world = previousWorld;
	});

	it("should set and clear linear velocity through the forces component", () => {
		expect.assertions(7);

		setVelocity(fixture.entity, new Vector3(1, 2, 3));

		let forces = fixture.world.get(fixture.entity, Components.Forces)!;

		expect(forces.linearVelocity.ForceLimitsEnabled).toBe(false);
		expect(forces.linearVelocity.VectorVelocity).toEqual(new Vector3(1, 2, 3));
		expect(forces.linearVelocity.Enabled).toBe(true);

		setVelocity(fixture.entity);

		forces = fixture.world.get(fixture.entity, Components.Forces)!;

		expect(forces.linearVelocity.ForceLimitsEnabled).toBe(true);
		expect(forces.linearVelocity.Enabled).toBe(false);

		const missing = fixture.world.spawn() as AnyEntity;
		const [ok] = pcall(() => setVelocity(missing));

		expect(ok).toBe(false);
		expect(fixture.forces.linearVelocity.VectorVelocity).toEqual(new Vector3(1, 2, 3));
	});

	it("should lock orientation and apply impulses", () => {
		expect.assertions(5);

		lockOrientation(fixture.entity, true, true);

		expect(fixture.humanoid.AutoRotate).toBe(false);

		let forces = fixture.world.get(fixture.entity, Components.Forces)!;

		expect(forces.alignOrientation.Enabled).toBe(true);

		lockOrientation(fixture.entity, false);

		expect(fixture.humanoid.AutoRotate).toBe(true);

		applyImpulse(fixture.entity, {
			decayTime: 1,
			direction: new Vector3(1, 0, 0),
			magnitude: 10,
			maxTorque: 500,
		});

		forces = fixture.world.get(fixture.entity, Components.Forces)!;

		expect(forces.forces.size()).toBe(1);
		expect(forces.linearVelocity.MaxForce).toBe(500);
	});

	it("should clear forces and stop base parts", () => {
		expect.assertions(4);

		fixture.world.insert(
			fixture.entity,
			Components.Forces({
				alignOrientation: fixture.forces.alignOrientation,
				forces: [
					{
						force: {
							decayTime: 1,
							direction: new Vector3(),
							magnitude: 5,
							maxTorque: 10,
						},
						time: 0,
					},
				],
				linearVelocity: fixture.forces.linearVelocity,
			}),
		);
		fixture.rootPart.AssemblyLinearVelocity = new Vector3(4, 5, 6);

		clearForces(fixture.entity);
		fixture.world.commitCommands();

		const forces = fixture.world.get(fixture.entity, Components.Forces)!;

		expect(forces.forces.size()).toBe(0);
		expect(forces.linearVelocity.Enabled).toBe(false);
		expect(fixture.rootPart.AssemblyLinearVelocity).toEqual(new Vector3());

		const noHumanoid = fixture.world.spawn(
			Components.Forces({
				alignOrientation: fixture.forces.alignOrientation,
				forces: [],
				linearVelocity: fixture.forces.linearVelocity,
			}),
		) as AnyEntity;

		expect(() => clearForces(noHumanoid)).never.toThrow();
	});

	it("should compute decaying forces and update linear velocity", () => {
		expect.assertions(6);

		const missing = fixture.world.spawn() as AnyEntity;

		expect(() => computeForces(missing)).never.toThrow();

		fixture.world.insert(
			fixture.entity,
			Components.Forces({
				alignOrientation: fixture.forces.alignOrientation,
				forces: [],
				linearVelocity: fixture.forces.linearVelocity,
			}),
		);
		fixture.world.commitCommands();
		fixture.forces.linearVelocity.ForceLimitsEnabled = true;

		computeForces(fixture.entity);
		fixture.world.commitCommands();

		expect(fixture.forces.linearVelocity.Enabled).toBe(false);

		const now = os.clock();
		fixture.world.insert(
			fixture.entity,
			Components.Forces({
				alignOrientation: fixture.forces.alignOrientation,
				forces: [
					{
						force: {
							decayTime: 10,
							direction: new Vector3(1, 0, 0),
							magnitude: 100,
							maxTorque: 0,
						},
						time: now,
					},
					{
						force: {
							decayTime: 1,
							direction: new Vector3(1, 0, 0),
							magnitude: 10,
							maxTorque: 0,
						},
						time: now - 5,
					},
				],
				linearVelocity: fixture.forces.linearVelocity,
			}),
		);
		fixture.world.commitCommands();
		computeForces(fixture.entity);
		fixture.world.commitCommands();

		const updated = fixture.world.get(fixture.entity, Components.Forces)!;

		expect(updated.forces.size()).toBe(1);
		expect(fixture.forces.linearVelocity.Enabled).toBe(true);
		expect(fixture.forces.linearVelocity.VectorVelocity.X).toBeGreaterThan(0);

		computeForces(fixture.entity, 500);

		expect(fixture.forces.linearVelocity.Enabled).toBe(false);
	});

	it("should compute a model's mass", () => {
		expect.assertions(1);

		const basePart = {
			AssemblyMass: 12,
			IsA: (_self: unknown, className: string) => className === "BasePart",
		};
		const other = { AssemblyMass: 99, IsA: (_self: unknown) => false };
		const model = {
			GetDescendants: () => [basePart, other, { ...basePart }],
		} as unknown as Model;

		expect(getModelMass(model)).toBe(24);
	});

	it("should weld parts and apply backwards impulses", async () => {
		expect.assertions(6);

		const part0 = new Instance("Part");
		const part1 = new Instance("Part");
		const weld = weldTo(part1, part0);

		expect(weld.Parent).toBe(part1);
		expect(weld.Part0).toBe(part0);
		expect(weld.Part1).toBe(part1);
		expect(weld.Enabled).toBe(true);

		const impulsePart = new Instance("Part");
		impulsePart.CFrame = new CFrame(0, 0, 0);
		const vector = impulseBackwards(impulsePart, 20, 0.5);

		expect(vector.VectorVelocity.Magnitude).toBeGreaterThan(0);

		await impulseBackwardsAsync(impulsePart, 5, 0, 0);

		expect(impulsePart.FindFirstChildOfClass("Attachment")).toBeDefined();

		weld.Destroy();
		part0.Destroy();
		part1.Destroy();
		impulsePart.Destroy();
	});

	it("should ragdoll and unragdoll a character's joints", () => {
		expect.assertions(8);

		const torso = new Instance("Part");
		const limb = new Instance("Part");
		const container = new Instance("Model");
		const motor = new Instance("Motor6D");
		motor.Name = "Left Hip";
		motor.Part0 = torso;
		motor.Part1 = limb;
		motor.Parent = container;

		const character = {
			FindFirstChildOfClass: (_self: unknown, className: string) =>
				className === "Humanoid" ? fakeHumanoid : undefined,
			GetDescendants: () => [motor],
			Torso: torso,
		} as unknown as Character;
		const fakeHumanoid = {
			AutoRotate: true,
			ChangeState: () => {},
			PlatformStand: false,
			RootPart: torso,
		} as unknown as Humanoid;

		ragdoll(character);

		expect(motor.Enabled).toBe(false);
		expect(fakeHumanoid.PlatformStand).toBe(true);
		expect(fakeHumanoid.AutoRotate).toBe(false);
		expect(torso.CanCollide).toBe(true);
		expect(container.FindFirstChildOfClass("BallSocketConstraint")).toBeDefined();

		unRagdoll(character);

		expect(motor.Enabled).toBe(true);
		expect(fakeHumanoid.PlatformStand).toBe(false);
		expect(container.FindFirstChildOfClass("BallSocketConstraint")).toBeUndefined();
	});

	it("should collide and uncollide torso motor pairs", () => {
		expect.assertions(6);

		const torso = new Instance("Part");
		const limb = new Instance("Part");
		const motor = new Instance("Motor6D");
		motor.Name = "Right Hip";
		motor.Part0 = torso;
		motor.Part1 = limb;

		const character = {
			FindFirstChildOfClass: (_self: unknown, className: string) =>
				className === "Humanoid" ? fakeHumanoid : undefined,
			GetDescendants: () => [motor],
			Torso: torso,
		} as unknown as Character;
		const fakeHumanoid = {
			AutoRotate: true,
			PlatformStand: false,
			RootPart: torso,
		} as unknown as Humanoid;

		collideJoints(character);

		expect(fakeHumanoid.PlatformStand).toBe(true);
		expect(fakeHumanoid.AutoRotate).toBe(false);
		expect(torso.CanCollide).toBe(true);

		unCollideJoints(character);

		expect(fakeHumanoid.PlatformStand).toBe(false);
		expect(fakeHumanoid.AutoRotate).toBe(true);
		expect(limb.CanCollide).toBe(false);

		torso.Destroy();
		limb.Destroy();
	});

	it("should expose the ragdoll configuration", () => {
		expect.assertions(3);

		expect(ragdollConfig.recovery_time).toBe(0.7);
		expect(ragdollConfig["Left Hip"].Constraint).toBe("BallSocketConstraint");
		expect(ragdollConfig["Right Hip"].Properties.TwistLimitsEnabled).toBe(true);
	});

	it("should no-op speed and pivot calls for entities without a humanoid", async () => {
		expect.assertions(2);

		const missing = fixture.world.spawn() as AnyEntity;
		await setSpeed(missing, 10, new TweenInfo(0));
		await pivotTo(missing, new CFrame(), new TweenInfo(0));

		expect(fixture.world.contains(missing)).toBe(true);
		expect(fixture.world.get(missing, Components.Profile)).toBeUndefined();
	});
});
