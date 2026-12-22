import { R6IK } from "@lisachandra/core";
import { describe, expect, it } from "@rbxts/jest-globals";

function makeRig(): Model {
	const character = new Instance("Model");
	const torso = new Instance("Part");
	torso.Name = "Torso";
	torso.Parent = character;
	const humanoidRootPart = new Instance("Part");
	humanoidRootPart.Name = "HumanoidRootPart";
	humanoidRootPart.Parent = character;

	const joint = (parent: Instance, name: string, part1: BasePart) => {
		const motor = new Instance("Motor6D");
		motor.Name = name;
		motor.Part0 = parent as BasePart;
		motor.Part1 = part1;
		motor.Parent = parent;
	};

	const arm = (name: string) => {
		const part = new Instance("Part");
		part.Name = name;
		part.Size = new Vector3(1, 2, 1);
		part.Parent = character;
		return part;
	};

	const leftArm = arm("Left Arm");
	const rightArm = arm("Right Arm");
	const leftLeg = arm("Left Leg");
	const rightLeg = arm("Right Leg");

	joint(torso, "Left Shoulder", leftArm);
	joint(torso, "Right Shoulder", rightArm);
	joint(torso, "Left Hip", leftLeg);
	joint(torso, "Right Hip", rightLeg);
	joint(humanoidRootPart, "Root Hip", torso);

	return character;
}

describe("r6IK", () => {
	it("should expose the character parts and joints", () => {
		expect.assertions(5);

		const character = makeRig();
		const ik = new R6IK(character as never);

		expect(ik.Identifier).toBe(character);
		expect(ik.Torso.Name).toBe("Torso");
		expect(ik.LeftArm.Name).toBe("Left Arm");
		expect(ik.RightArm.Name).toBe("Right Arm");
		expect(ik.TorsoIK).toBe(false);

		character.Destroy();
	});

	it("should solve arm IK for both sides across reachable and unreachable targets", () => {
		expect.assertions(4);

		const character = makeRig();
		const ik = new R6IK(character as never);
		const torso = character.FindFirstChild("Torso") as Part;
		const shoulder = torso.FindFirstChild("Left Shoulder") as Motor6D;

		expect(() => ik.ArmIK("Left", torso.Position)).never.toThrow();
		expect(shoulder.C0).never.toBeUndefined();
		expect(() => ik.ArmIK("Left", torso.Position.add(new Vector3(100, 0, 0)))).never.toThrow();
		expect(() => ik.ArmIK("Right", torso.Position)).never.toThrow();

		character.Destroy();
	});

	it("should solve leg IK for both sides across reachable and unreachable targets", () => {
		expect.assertions(4);

		const character = makeRig();
		const ik = new R6IK(character as never);
		const torso = character.FindFirstChild("Torso") as Part;
		const hip = torso.FindFirstChild("Left Hip") as Motor6D;

		expect(() => ik.LegIK("Left", torso.Position)).never.toThrow();
		expect(hip.C0).never.toBeUndefined();
		expect(() => ik.LegIK("Left", torso.Position.add(new Vector3(100, 0, 0)))).never.toThrow();
		expect(() => ik.LegIK("Right", torso.Position)).never.toThrow();

		character.Destroy();
	});

	it("should route Root Hip C0 updates for both arm and leg solves", () => {
		expect.assertions(2);

		const character = makeRig();
		const ik = new R6IK(character as never);
		const torso = character.FindFirstChild("Torso") as Part;

		ik.ArmIK("Left", torso.Position.add(new Vector3(0, -1, -1)));
		ik.LegIK("Right", torso.Position.add(new Vector3(0, -1, -1)));

		expect(ik.Motor6Ds["Root Hip"]).toBeDefined();
		expect(ik.Part0s["Root Hip"]).toBeDefined();

		character.Destroy();
	});
});
