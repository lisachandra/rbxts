import { CenturionUserType, registerCenturionType } from "@lisachandra/platform/centurion/type";
import { makeEnumType, makeListableType } from "@lisachandra/platform/centurion/utility";
import type { SingleArgumentType, TransformResult as TransformResultType } from "@rbxts/centurion";
import { TransformResult } from "@rbxts/centurion";
import { describe, expect, it } from "@rbxts/jest-globals";

const executor = {} as Player;

function singleType<T>(
	name: string,
	transform: (text: string) => TransformResultType.Object<T>,
	suggest?: (text: string) => Array<string>,
): SingleArgumentType<T> {
	return {
		expensive: false,
		kind: "single",
		name,
		suggestions: suggest ? (text) => suggest(text) : undefined,
		transform: (text) => transform(text),
	};
}

describe("makeListableType", () => {
	it("should transform every element and propagate the first failure", () => {
		expect.assertions(3);

		const base = singleType<string>("word", (text) =>
			text === "bad"
				? TransformResult.err(`invalid ${text}`)
				: TransformResult.ok(`${text}!`),
		);
		const list = makeListableType("words", base);

		expect(list.transform(["a", "b"], executor)).toEqual(TransformResult.ok(["a!", "b!"]));
		expect(list.transform(["a", "bad"], executor)).toEqual(TransformResult.err("invalid bad"));
		expect(list.transform([], executor)).toEqual(TransformResult.ok([]));
	});

	it("should return unique suggestions in order from a single input token", () => {
		expect.assertions(1);

		const list = makeListableType(
			"unique",
			singleType<string>(
				"word",
				(text) => TransformResult.ok(text),
				() => ["Fire", "Ice"],
			),
		);

		expect(list.suggestions!(["ember"], executor)).toEqual(["Fire", "Ice"]);
	});

	it("should collapse duplicate suggestions from one input token to the first occurrence", () => {
		expect.assertions(1);

		const list = makeListableType(
			"duplicates",
			singleType<string>(
				"word",
				(text) => TransformResult.ok(text),
				() => ["Fire", "Fire", "Ice", "Fire"],
			),
		);

		expect(list.suggestions!(["ember"], executor)).toEqual(["Fire", "Ice"]);
	});

	it("should concatenate suggestions across input tokens and keep the first occurrence of duplicates", () => {
		expect.assertions(1);

		const list = makeListableType(
			"combined",
			singleType<string>(
				"word",
				(text) => TransformResult.ok(text),
				(text) => (text === "a" ? ["Fire", "Ice"] : ["Ice", "Water"]),
			),
		);

		expect(list.suggestions!(["a", "b"], executor)).toEqual(["Fire", "Ice", "Water"]);
	});

	it("should return no suggestions when the wrapped type has no suggester", () => {
		expect.assertions(1);

		const list = makeListableType(
			"plain",
			singleType<string>("word", (text) => TransformResult.ok(text)),
		);

		expect(list.suggestions!(["a", "b"], executor)).toEqual([]);
	});

	it("should combine and deduplicate suggestions, and answer empty without a source suggester", () => {
		expect.assertions(2);

		const withSuggestions = makeListableType(
			"suggested",
			singleType<string>(
				"word",
				(text) => TransformResult.ok(text),
				(text) => (text === "a" ? ["x"] : ["x"]),
			),
		);
		const withoutSuggestions = makeListableType(
			"plain",
			singleType<string>("word", (text) => TransformResult.ok(text)),
		);

		expect(withSuggestions.suggestions!(["a", "b"], executor)).toEqual(["x"]);
		expect(withoutSuggestions.suggestions!(["a"], executor)).toEqual([]);
	});
});

describe("makeEnumType", () => {
	it("should accept members, reject non-members and suggest the enum values", () => {
		expect.assertions(3);

		const team = makeEnumType("team", ["Red", "Blue"]);

		expect(team.transform("Red", executor)).toEqual(TransformResult.ok("Red"));
		expect(team.transform("Green", executor)).toEqual(
			TransformResult.err("Invalid team: Green"),
		);
		expect(team.suggestions!("", executor)).toEqual(["Red", "Blue"]);
	});
});

describe("registerCenturionType", () => {
	it("should register a type name on the runtime registry", () => {
		expect.assertions(1);

		registerCenturionType("Temporary", "temporary");

		expect(CenturionUserType.Temporary).toBe("temporary");
	});
});
