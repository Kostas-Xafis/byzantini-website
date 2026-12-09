import type { CustomEvents } from "@_types/custom-events";
import type { AnyRecord, DOMElement } from "@_types/global";
import type { PartialBy } from "@_types/helpers";
import type { FileProxy } from "@lib/fileHandling.client";
import type { IconName } from "@lib/icons";
import { AnimTimeline } from "@utilities/dom";
import { Index, Show, createSignal, createUniqueId, onMount, type JSX } from "solid-js";
import { Dynamic } from "solid-js/web";
import Tooltip, { type TooltipProps } from "../Tooltip.solid";
import DateInput from "./DateInput.solid";
import FileInput, { type FileInputProps } from "./FileInput.solid";
import MultiFileInput, { type MultiFileInputProps } from "./MultiFileInput.solid";
import Icon from "@components/other/Icon.solid";

export class InputFields<T extends Record<string, Partial<Props>>> {
	#inputs: T = {} as T;

	constructor(input: T) {
		this.#inputs = input;
	}

	private static disable(input: Props) {
		input.disabled = true;
	}

	omit(keys: (keyof T)[]): this {
		for (const key of keys) {
			this.#inputs[key].disabled = true;
		}
		return this;
	}

	pick(keys: (keyof T)[]) {
		for (const key in this.#inputs) {
			if (!keys.includes(key)) InputFields.disable(this.#inputs[key] as Props);
		}
		return this;
	}

	fill(obj: Record<keyof T, InputProps["value"]>): this;
	fill(obj: (field: T[keyof T], key: keyof T) => void): this;
	fill(obj: Record<keyof T, InputProps["value"]> | ((field: T[keyof T], key: keyof T) => void)) {
		if (obj instanceof Function) {
			for (const key in this.#inputs) obj(this.#inputs[key], key);
		} else {
			for (const key in obj) if (key in this.#inputs) this.#inputs[key].value = obj[key];
		}
		return this;
	}

	empty() {
		for (const key in this.#inputs) this.#inputs[key] = {} as any;
		return this;
	}

	getInputs() {
		return this.#inputs;
	}

	setInputs(inputs: T) {
		this.#inputs = inputs;
		return this;
	}

	static Pick<T>(inputs: { [key in keyof T]: Props }, ...keys: (keyof T)[]) {
		for (const key in inputs) {
			if (!keys.includes(key)) this.disable(inputs[key]);
		}
		return inputs;
	}

	static Omit<T>(inputs: { [key in keyof T]: Props }, ...keys: (keyof T)[]) {
		for (const key of keys) {
			this.disable(inputs[key]);
		}
		return inputs;
	}

	static Fill<T extends {}>(inputs: { [key in keyof T]: Props }, obj: T) {
		for (const key in obj) {
			if (key in inputs) inputs[key].value = obj[key] as string;
		}
		return inputs;
	}

	static Empty<T>(inputs: { [key in keyof T]: Partial<Props> }) {
		for (const key in inputs) inputs[key] = {};
		return inputs;
	}
}

type InputProps = {
	type:
		| null
		| "checkbox"
		/** Renders `render()` across the whole form row — for composite fields the generic inputs cannot express. */
		| "custom"
		| "date"
		| "email"
		| "file"
		| "hidden"
		| "select"
		| "multifile"
		| "multiselect"
		| "number"
		| "password"
		| "radio"
		| "tel"
		| "text"
		| "textarea"
		| "time"
		| "url";
	name: string;
	label: string;
	prefix: string;
	placeholder?: string | number;
	value?: string[] | string | number | FileInputProps["value"] | MultiFileInputProps["value"];
	required?: boolean;
	icon?: IconName;
	disabled?: boolean;
	blurDisabled?: boolean;
	/** Browser autofill hint for text-like inputs (e.g. "family-name", "postal-code", "off"). */
	autocomplete?: string;
	/** On-screen keyboard for text-like inputs (e.g. "numeric" for ΑΜ/ΑΜΚΑ). */
	inputMode?: "numeric" | "tel" | "email" | "text";
	selectList?: string[];
	valueList?: (string | number)[];
	valueLiteral?: boolean;
	multiselectList?: {
		value: number;
		label: string;
		selected: boolean | undefined;
	}[];
	multiselectOnce?: boolean;
	minmax?: [number, number];
	onchange?: (e: Event) => void;
	tooltip?: TooltipProps;
	listeners?: boolean;
	show?: boolean;
	isExtended?: boolean;
	fileExtension?: string;
	metadata?: AnyRecord;
	filePreview?: (file: FileProxy<AnyRecord>) => Promise<DOMElement>;
	/** Content of a `type: "custom"` input; it renders (and names) its own form controls. */
	render?: () => JSX.Element;
	/** The heading of the group this field belongs to in a modal form (`Modal` groups consecutive fields by it). */
	section?: string;
};

export type Props = PartialBy<InputProps, "prefix">;

export default function Input(props: InputProps) {
	const {
		type,
		name,
		label,
		placeholder,
		value,
		required,
		icon,
		disabled,
		blurDisabled = true,
		autocomplete,
		inputMode,
		selectList,
		valueList,
		valueLiteral = false,
		multiselectList,
		multiselectOnce,
		minmax,
		onchange,
		tooltip,
		listeners = false,
		show = true,
		isExtended,
	} = props;
	if (type === null || type === "hidden") return <></>;
	if (type === "custom") return <>{props.render?.()}</>;

	let [isShown, setIsShown] = createSignal(show);
	// The tooltip describes its control for screen readers (it is only displayed while the field has focus).
	const tooltipId = tooltip ? `tooltip-${createUniqueId()}` : undefined;

	// The field's own wrapper: lookups stay inside it, so two forms (or a form and a modal) with the same field
	// names never reach each other's controls — and it works before the router inserts the page into the document.
	let wrapperEl!: HTMLElement;

	if (listeners) {
		onMount(() => {
			const selector = wrapperEl.querySelector(`[name='${name}']`);
			if (!selector) return;
			selector.addEventListener("enable_input", ((e: CustomEvents["enable_input"]) => {
				if (isShown() === e.detail) return;
				const sParent = wrapperEl;
				const action = e.detail ? "fadeIn" : "fadeOut";
				const atl = new AnimTimeline();
				atl.step(() => {
					if (action === "fadeIn") {
						setIsShown(e.detail);
					}
					sParent.style.setProperty("--fade-duration", "500ms");
					void sParent.offsetWidth;
					sParent.classList.add(action);
				})
					.step({
						time: 500,
						anim: () => {
							if (action === "fadeOut") {
								setIsShown(e.detail);
							}
							sParent.classList.remove(action);
						},
					})
					.start();
			}) as any);
		});
	}

	const getInputSpecific = (type: InputProps["type"]) => {
		const isExt = isExtended || false;
		switch (type) {
			case "textarea":
				return " col-span-full max-w-full !h-[300px] max-h-[300px]";
			case "multifile":
				return " col-span-full max-w-full! max-h-none";
			case "file":
				return ` ${isExt ? "col-span-full" : ""} max-h-none`;
			default:
				return "";
		}
	};

	// Fields made of several buttons (file pickers, multiselect) must not sit inside a <label>: a click anywhere in a
	// label is forwarded to its first button — the file's «Αφαίρεση», the first option of a multiselect.
	const wrapper = type === "file" || type === "multifile" || type === "multiselect" ? "div" : "label";

	return (
		// The label wraps its control, which is what links them — an explicit `for` without a matching id would break it.
		<Dynamic
			component={wrapper}
			ref={(el: HTMLElement) => (wrapperEl = el)}
			role={wrapper === "div" ? "group" : undefined}
			aria-label={wrapper === "div" ? label : undefined}
			class={
				"group/tooltip relative h-min max-h-50 max-w-[30ch] max-sm:max-w-[27.5ch] w-full grid grid-rows-[1fr] text-xl rounded-md font-didact" +
				getInputSpecific(type) +
				(disabled && blurDisabled ? " blur-[1px]" : "") +
				(isShown() ? "" : " hidden")
			}>
			{/*--------------------------------GENERIC INPUT--------------------------------------- */}
			<Show when={type !== "date" && type !== "file" && type !== "multiselect" && type !== "multifile" && type !== "select" && type !== "textarea"}>
				<Show when={icon}>
					<Icon
						name={icon!}
						class="absolute text-lg text-gray-500 dark:text-gray-300 top-1/2 -translate-y-1/2 left-6 z-20 drop-shadow-[-1px_1px_1px_rgba(0,0,0,0.2)]"
					/>
				</Show>
				<input
					class="peer m-2 px-12 max-sm:pr-2 py-3 text-xl font-didact w-[calc(100%-1rem)] bg-surface text-red-950 dark:text-red-50 shadow-md shadow-gray-400 dark:shadow-gray-700 rounded-md focus:shadow-gray-500 dark:focus:shadow-gray-700 focus:shadow-lg outline-hidden! z-10"
					type={type}
					name={name}
					aria-required={required ? "true" : undefined}
					aria-describedby={tooltipId}
					autocomplete={autocomplete}
					inputmode={inputMode}
					placeholder={(placeholder as string) || ""}
					value={value === 0 ? "0" : (value as any) || ""}
					readOnly={disabled || false}
					min={minmax?.[0] || ""}
					max={minmax?.[1] || ""}
					onfocus={(e: FocusEvent) => required && (e.currentTarget as HTMLElement).removeAttribute("required")}
					onblur={(e: FocusEvent) =>
						required && (e.currentTarget as HTMLInputElement).value === "" && (e.currentTarget as HTMLElement).setAttribute("required", "")
					}
					onchange={onchange}
				/>
			</Show>
			<Show when={type === "date"}>
				<DateInput {...(props as InputProps & { value?: number })} variant="form" />
			</Show>
			{/*---------------------------------SELECT INPUT--------------------------------------- */}
			<Show when={type === "select"}>
				<Show when={icon}>
					<Icon
						name={icon!}
						class="absolute text-lg text-gray-500 dark:text-gray-300 top-1/2 -translate-y-1/2 left-6 z-20 drop-shadow-[-1px_1px_1px_rgba(0,0,0,0.2)]"
					/>
				</Show>
				<select
					class="peer m-2 px-12 max-sm:pr-2 py-3 text-xl font-didact w-[calc(100%-1rem)] bg-surface text-red-950 dark:text-red-50 shadow-md shadow-gray-400 dark:shadow-gray-700 rounded-md focus:shadow-gray-500 dark:focus:shadow-gray-700 focus:shadow-lg focus-visible:outline-hidden z-10"
					name={name}
					aria-required={required ? "true" : undefined}
					aria-describedby={tooltipId}
					onblur={(e: FocusEvent) => required && (e.currentTarget as HTMLElement).removeAttribute("required")}
					onfocus={(e: FocusEvent) => required && (e.currentTarget as HTMLElement).setAttribute("required", "")}
					onchange={onchange}
					disabled={disabled || false}>
					<option value="undefined"></option>
					<Index each={selectList}>
						{(selectItem, index) => (
							<option
								selected={valueLiteral ? selectItem() === value : valueList ? valueList[index] === value : index === value}
								value={valueLiteral ? selectItem() : valueList ? valueList[index] : index}>
								{selectItem()}
							</option>
						)}
					</Index>
				</select>
			</Show>
			{/*-------------------------------MULTISELECT INPUT------------------------------------ */}
			<Show when={type === "multiselect"}>
				<Show when={icon}>
					<Icon name={icon!} class="absolute text-lg text-gray-500 top-1/2 -translate-y-1/2 left-6 z-20 drop-shadow-[-1px_1px_1px_rgba(0,0,0,0.2)]" />
				</Show>
				<div class="m-2 pl-8 py-3 text-xl font-didact bg-surface text-red-950 dark:text-red-50 shadow-md shadow-gray-400 dark:shadow-gray-700 rounded-md focus:shadow-gray-500 dark:focus:shadow-gray-700 focus:shadow-lg overflow-x-hidden z-10">
					<Index each={multiselectList}>
						{(selectItem) =>
							selectItem().value !== null || selectItem().value !== undefined ? (
								<button
									data-specifier={name}
									data-selected={selectItem().selected}
									data-value={selectItem().value}
									class="group/multiselect ml-4 relative grid grid-cols-[20px_1fr] items-center justify-center"
									onClick={(e: MouseEvent) => {
										const button = e.currentTarget as HTMLButtonElement;
										if (multiselectOnce) {
											// Only this field's own options — never a same-named multiselect elsewhere on the page.
											button.parentElement?.querySelectorAll("button[data-selected='true']").forEach((other) => {
												other.setAttribute("data-selected", "false");
											});
										}
										// With `multiselectOnce` the clicked option was just cleared too, so it always ends up selected.
										button.setAttribute("data-selected", button.getAttribute("data-selected") === "true" ? "false" : "true");
									}}
									type="button">
									<Icon
										name="checkbox"
										class="absolute top-[calc(50%-10px)] left-0 text-gray-500 dark:text-gray-300 group-[:is([data-selected='true'])]/multiselect:hidden"
									/>
									<Icon
										name="checkbox-checked"
										class="absolute top-[calc(50%-10px)] left-0 text-gray-500 dark:text-gray-300 group-[:is([data-selected='false'])]/multiselect:hidden"
									/>
									<p class="p-2 font-didact text-start" style={{ "grid-column": "2 / 3" }}>
										{selectItem().label}
									</p>
								</button>
							) : (
								<></>
							)
						}
					</Index>
				</div>
			</Show>
			{/*----------------------------------FILE INPUT---------------------------------------- */}
			<Show when={type === "file"}>
				<FileInput {...(props as any)} />
			</Show>
			{/*--------------------------------MULTIFILE INPUT---------------------------------------- */}
			<Show when={type === "multifile"}>
				<MultiFileInput {...(props as any)} />
			</Show>
			{/*--------------------------------TEXTAREA INPUT---------------------------------------- */}
			<Show when={type === "textarea"}>
				<Show when={icon}>
					<Icon
						name={icon!}
						class="absolute text-lg text-gray-500 dark:text-gray-300 top-1/2 -translate-y-1/2 left-6 z-20 drop-shadow-[-1px_1px_1px_rgba(0,0,0,0.2)]"
					/>
				</Show>
				<textarea
					class="peer m-2 px-12 max-sm:pr-2 py-3 text-xl font-didact w-[calc(100%-1rem)] bg-surface text-red-950 dark:text-red-50 shadow-md shadow-gray-400 dark:shadow-gray-700 rounded-md focus:shadow-gray-500 dark:focus:shadow-gray-700 focus:shadow-lg focus-visible:outline-hidden z-10"
					name={name}
					aria-required={required ? "true" : undefined}
					aria-describedby={tooltipId}
					placeholder={(placeholder as string) || ""}
					value={value === 0 ? "0" : (value as any) || ""}
					readOnly={disabled || false}
					onfocus={(e: FocusEvent) => required && (e.currentTarget as HTMLElement).removeAttribute("required")}
					onblur={(e: FocusEvent) =>
						required && (e.currentTarget as HTMLInputElement).value === "" && (e.currentTarget as HTMLElement).setAttribute("required", "")
					}
				/>
			</Show>
			<p
				class={
					"absolute w-min bg-surface text-red-950 dark:text-red-50 rounded-t-md left-2 whitespace-nowrap top-[-1.5ch] px-[0.5ch] peer-[:not(:focus-within):invalid]:text-red-400 z-10" +
					(required ? " pl-[1.1rem] peer-[:not(:focus-within):invalid]:border-red-400" : "")
				}>
				{label}
				{required ? <Icon name="asterisk" class="absolute bg-transparent left-[0.5ch] top-1 text-xs" /> : <></>}
			</p>
			<div class="absolute inset-0 w-full h-full rounded-md border-2 border-gray-800 dark:border-gray-500 peer-[:not(:focus-within):invalid]:border-red-400"></div>
			{tooltip ? <Tooltip {...tooltip} id={tooltipId} /> : <></>}
		</Dynamic>
	);
}
