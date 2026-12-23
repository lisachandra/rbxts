import Log from "@rbxts/log";
import type { JSX, ReactNode } from "@rbxts/react";
import React, { createElement, forwardRef, memo, useEffect, useState } from "@rbxts/react";
import { RunService } from "@rbxts/services";

import { ApiDump } from "./apiDump";

type Table = Record<number | string | symbol, unknown>;

/**
 * Represents a deferred fetch value that can be resolved later with additional properties.
 *
 * @typeParam T - The type of the value to resolve.
 */
// Type representing a fetch value and its associated properties
export interface FetchValue<T> {
	[fetchSymbol]: (value: T) => unknown;
	properties: Array<string>;
}

// Extended instance attributes to include fetch values
/**
 * Maps Roblox instance attributes to fetch values, allowing each attribute to be provided as a
 * deferred {@link FetchValue}.
 *
 * @remarks
 *   Each key that exists in `React.InstanceAttributes<T>` may be assigned either the original
 *   attribute type or a `FetchValue` that resolves to that type.
 * @typeParam T - The Roblox `Instance` subclass.
 */
export type ExtendedInstanceAttributes<T extends Instance> = {
	[P in keyof React.InstanceAttributes<T>]: FetchValue<any> | React.InstanceAttributes<T>[P];
};

// Extended instance props to include additional properties like key, ref, children, events, and tags
/**
 * Augments instance attributes with optional React and Roblox metadata (`key`, `ref`, `children`,
 * `Event`, `Change`, `Tag`).
 *
 * @typeParam T - The Roblox `Instance` subclass.
 */
export type ExtendedInstanceProps<T extends Instance> = ExtendedInstanceAttributes<T> & {
	Change?: React.InstanceChangeEvent<T>;
	Event?: React.InstanceEvent<T>;
	Tag?: string;

	children?: React.ReactNode;
	key?: React.Key;
	ref?: React.Ref<T>;
};

// Template props that include children and extended instance props
/**
 * Template properties that recursively map Roblox instance properties to nested template props when
 * the property type is an `Instance`.
 *
 * @remarks
 *   Children declared via the `childrenSymbol` key are also accepted and flattened into the
 *   template's render output.
 * @typeParam T - The Roblox `Instance` subclass.
 */
export type TemplateProps<T extends Instance> = ExtendedInstanceProps<T> & {
	[childrenSymbol]?: ExcludeMembers<
		{
			[K in keyof T]?: T[K] extends infer I
				? I extends Instance
					? TemplateProps<I>
					: never
				: never;
		},
		never
	>;
};

const fetchSymbol: unique symbol = table.freeze({}) as never;
const childrenSymbol = "templateChildren";

/* Merge two tables, optionally excluding values equal to 'none'. */
function merge<A, B, C>(into: A, from: B, none?: C): Exclude<UnionToIntersection<A & B>, C> {
	// Create a new table by merging 'from' into 'into'
	const newTable = { ...into } as Table;

	// pairs over the 'from' table and add its key-value pairs to the new table
	for (const [key, value] of pairs(from as object)) {
		const newValue = value === none ? undefined : value;
		newTable[key as string] = newValue;
	}

	return newTable as unknown as Exclude<UnionToIntersection<A & B>, C>;
}

/*
 * Property groups the engine keeps in sync: writing one member rewrites the others. A template
 * fetches every authored member, so a model-driven write to one member would be undone by the
 * authored value of its sibling whenever React applied the sibling last.
 */
const companionGroups: ReadonlyArray<ReadonlyArray<string>> = [
	["BackgroundColor3", "BackgroundColor"],
	["BorderColor3", "BorderColor"],
	["TextColor3", "TextColor"],
	["Image", "ImageContent"],
	["HoverImage", "HoverImageContent"],
	["PressedImage", "PressedImageContent"],
	["FontFace", "Font"],
	["TextureID", "TextureContent"],
	["MeshId", "MeshContent"],
	["Video", "VideoContent"],
];

const companionsOf = new Map<string, ReadonlyArray<string>>();
for (const group of companionGroups) {
	for (const member of group) {
		companionsOf.set(
			member,
			group.filter((other) => other !== member),
		);
	}
}

/**
 * Returns the authored defaults minus every companion of a property the consumer sets, so a
 * consumer write is never overwritten by the authored value of a property the engine mirrors.
 *
 * @param defaults - The template's fetched, authored properties.
 * @param props - The consumer's props for this render.
 * @returns `defaults` itself when nothing is shadowed, otherwise a pruned copy.
 */
export function withoutShadowedCompanions<T extends object>(defaults: T, props: object): T {
	let pruned: Table | undefined;
	for (const [key, value] of pairs(props as Table)) {
		if (value === React.None || !typeIs(key, "string")) {
			continue;
		}

		const companions = companionsOf.get(key);
		if (companions === undefined) {
			continue;
		}

		for (const companion of companions) {
			if ((defaults as Table)[companion] === undefined) {
				continue;
			}

			pruned ??= { ...(defaults as Table) };
			pruned[companion] = undefined;
		}
	}

	return (pruned ?? defaults) as T;
}

/**
 * Applies an instance property change to a template's fetched defaults.
 *
 * A property is captured when it is present (non-`nil`) in `defaults`; captured defaults are
 * replaced only when `value` differs from the stored default, regardless of truthiness, and
 * properties the template did not fetch are ignored.
 *
 * @param defaults - The template's fetched, authored properties.
 * @param property - The name of the property reported by `Changed`.
 * @param value - The property's new value.
 * @returns `true` when the stored default changed; otherwise `false` without mutating
 * `defaults`.
 */
export function refreshTemplateDefault<T extends object>(
	defaults: T,
	property: string,
	value: unknown,
): boolean {
	const values = defaults as Table;
	const current = values[property];

	if (current === undefined || current === value) {
		return false;
	}

	values[property] = value;
	return true;
}

function is<T>(_typed: unknown): _typed is T {
	return true;
}

/*
 * Recursively fetches properties from an instance based on its class hierarchy
 * in the API dump.
 */
function fetchProperties<T extends Instance>(
	container: TemplateProps<T>,
	className: T["ClassName"],
	instance: T,
): TemplateProps<T> {
	for (const apiClass of ApiDump.Classes) {
		if (apiClass.Name !== className) {
			continue;
		}

		for (const apiProperty of apiClass.Members) {
			// Set the key if the property is "Name"
			if (apiProperty === "Name" || apiProperty === "Parent") {
				if (apiProperty === "Name") {
					(container as unknown as Record<string, unknown>).Name = instance.Name;
				}

				continue;
			}

			/*
			 * `GuiObject.Transparency` is the deprecated whole-control alias: it reads back the
			 * authored `BackgroundTransparency`, but writing it writes the background *and* the
			 * text transparency. Fetching it would replay a transparent button's authored
			 * background onto its label and erase the label whenever React applies the alias
			 * after `TextTransparency`. The real members are fetched, so the alias is dropped.
			 */
			if (apiProperty === "Transparency" && instance.IsA("GuiObject")) {
				continue;
			}

			container[apiProperty as never] = instance[apiProperty as never];
		}
	}

	return container;
}

function processChild(
	key: string,
	child: Table | typeof React.None,
	defaultChildren: Record<string, React.FunctionComponent<TemplateProps<Instance>>>,
): Table | ReactNode | typeof React.None {
	return child === React.None || "$$typeof" in child
		? child
		: createElement(defaultChildren[key]!, child as never);
}

function processChildrenProps<T extends Instance>(
	props: TemplateProps<T>,
	propertyChildren: Record<string, Table>,
	defaultChildren: Record<string, React.FunctionComponent<TemplateProps<Instance>>>,
): TemplateProps<T> {
	delete props[childrenSymbol];

	for (const [key, child] of pairs(propertyChildren)) {
		propertyChildren[key] = processChild(
			key,
			typeIs(child, "table") ? child : {},
			defaultChildren,
		) as never;
	}

	// Handle direct children
	if (typeIs(props.children, "table")) {
		if ("$$typeof" in props.children) {
			propertyChildren[`${math.random()}`] = props.children;
		} else {
			for (const [key, child] of props.children as never as Map<string, unknown>) {
				propertyChildren[key] = processChild(
					key,
					(typeIs(child, "table") ? child : {}) as Table,
					defaultChildren,
				) as never;
			}
		}
	}

	return props;
}

function processFetchProps<T extends Instance>(
	props: TemplateProps<T>,
	defaultProps: TemplateProps<T>,
): TemplateProps<T> {
	// Compute fetch properties
	for (const [key, property] of pairs(props)) {
		if (
			!typeIs(property, "table") ||
			!(fetchSymbol in property) ||
			!is<FetchValue<T>>(property)
		) {
			continue;
		}

		const properties: Array<defined> = [];

		if (!property.properties.isEmpty()) {
			for (const propertyKey of property.properties as Array<keyof TemplateProps<T>>) {
				properties.push(defaultProps[propertyKey] as never);
			}
		} else {
			properties[0] = defaultProps[key as never];
		}

		props[key as never] = (property[fetchSymbol] as (...value: Array<unknown>) => unknown)(
			...properties,
		) as never;
	}

	return props;
}

function processProps<T extends Instance>(
	props: TemplateProps<T>,
	defaultProps: TemplateProps<T>,
	propertyChildren: Record<string, Table>,
	children: Record<string, React.ReactNode>,
): TemplateProps<T> {
	props.children = merge(children, propertyChildren, React.None);
	return merge(withoutShadowedCompanions(defaultProps, props), props, React.None) as never;
}

function watchForPropertyChanges<T extends Instance>(
	instance: T,
	defaultProps: TemplateProps<T>,
): void {
	const [_, render] = useState({});

	useEffect(() => {
		// Set up change listener for instance properties
		const connection = (instance as ChangedSignal & typeof instance).Changed.Connect(
			(property: string | keyof WritableInstanceProperties<T>) => {
				pcall(() => {
					const value = instance[property as keyof WritableInstanceProperties<T>];

					if (!refreshTemplateDefault(defaultProps, property as string, value)) {
						return;
					}

					Log.Debug(
						`${instance.GetFullName().sub("ReplicatedStorage.UI.".size())}.${property as string} = ${value}`,
					);

					render({});
				});
			},
		);

		return () => {
			connection.Disconnect();
		};
	}, []);
}

/** ReactTemplate object for creating and managing React components from Roblox instances. */
const ReactTemplate = {
	/** Unique symbol used to identify fetch-value tables produced by {@link ReactTemplate.fetch}. */
	_fetch: fetchSymbol,
	/**
	 * Internal registry of template display names. Populated in Studio to aid debugging and
	 * recognition of generated components.
	 */
	_templates: [] as Array<string>,

	/**
	 * Property key (`"templateChildren"`) for declaring named child templates inside a template's
	 * props.
	 */
	children: childrenSymbol,

	/**
	 * Creates a fetch value object.
	 *
	 * @param resolve - The resolve function.
	 * @param propertyNames - The properties to fetch.
	 * @returns - The fetch value object.
	 */
	fetch: <T>(resolve: (value: T) => unknown, ...propertyNames: Array<string>): FetchValue<T> => {
		return {
			[fetchSymbol]: resolve,
			properties: propertyNames,
		};
	},

	/**
	 * Creates a React component from an instance.
	 *
	 * @param instance - The instance to create the component from.
	 * @param fragment - Whether to create a fragment component.
	 * @returns - The React component.
	 */
	fromInstance: <T extends Instance>(
		instance: T,
		fragment = false,
	): React.FunctionComponent<TemplateProps<T>> => {
		const defaultProps = fetchProperties({} as TemplateProps<T>, instance.ClassName, instance);
		const defaultChildren: Record<
			string,
			React.FunctionComponent<TemplateProps<Instance>>
		> = {};

		const instanceChildren = instance.GetChildren();
		const children: Record<string, React.ReactNode> = {};

		for (const child of instanceChildren) {
			defaultChildren[child.Name] = ReactTemplate.fromInstance(child);
		}

		for (const [key, element] of pairs(defaultChildren)) {
			children[key] = createElement(element);
		}

		function TemplateElement(
			props: TemplateProps<T>,
			ref?: React.ForwardedRef<T>,
		): JSX.Element {
			const propertyChildren = (fragment ? props : (props[childrenSymbol] ?? {})) as Record<
				string,
				Table
			>;

			let newProps = props;
			newProps = processChildrenProps(newProps, propertyChildren, defaultChildren);

			// Render as fragment or as Roblox instance
			if (fragment ?? false) {
				const fragments = merge(
					children,
					propertyChildren,
					React.None,
				) as unknown as Array<React.ReactNode>;
				return createElement(React.Fragment, undefined, ...fragments);
			}

			newProps = processFetchProps(newProps, defaultProps);
			newProps = processProps(newProps, defaultProps, propertyChildren, children);

			if (RunService.IsStudio()) {
				watchForPropertyChanges(instance, defaultProps);
			}

			return createElement(instance.ClassName, {
				...newProps,
				ref,
			});
		}

		const template = memo(forwardRef(TemplateElement));
		if (RunService.IsStudio()) {
			ReactTemplate._templates.push(`${template}`);
		}

		return template as unknown as React.FunctionComponent<TemplateProps<T>>;
	},

	/**
	 * Checks if a template is a React function component.
	 *
	 * @param template - The template to check.
	 * @returns - True if the template is a React function component, false
	 * otherwise.
	 */
	is: (template: unknown): template is React.FunctionComponent<TemplateProps<Instance>> => {
		return ReactTemplate._templates.includes(`${template}`);
	},
};

export default ReactTemplate;
