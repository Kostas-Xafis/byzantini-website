import Icon from "@components/other/Icon.solid";
import { normalizeKey } from "@lib/pupils/normalize";
import { For, Show, createMemo, createSignal, createUniqueId, onCleanup, onMount } from "solid-js";

/** Above this many options the list gets a search box and shows what is picked first. */
const LONG_LIST = 12;

const rowClass = "flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-sm text-ink hover:bg-surface-muted has-checked:bg-accent-soft";

/**
 * Picks several of a list: a button showing what is picked opens a list of checkboxes. Nothing picked means «all»
 * (the first line of the list, which clears the picks).
 */
export default function MultiSelect<T extends string | number>(props: {
	label: string;
	/** What an empty pick means, e.g. «Όλα τα έτη». */
	all: string;
	options: { value: T; name: string }[];
	value: T[];
	onChange: (value: T[]) => void;
}) {
	const id = createUniqueId();
	const [open, setOpen] = createSignal(false);
	const [query, setQuery] = createSignal("");
	/** What was picked when the list opened: it goes on top, and stays put while the admin ticks. */
	const [first, setFirst] = createSignal<T[]>([]);
	let root!: HTMLDivElement;
	let trigger!: HTMLButtonElement;

	const names = createMemo(() => new Map(props.options.map((option) => [option.value, option.name])));
	const nameOf = (value: T) => names().get(value) ?? `#${value}`;
	const long = () => props.options.length > LONG_LIST;

	// The picks in the list's order; one that is no longer on the list still shows, so that it can be unticked.
	const values = createMemo(() => [...props.options.map((option) => option.value), ...props.value.filter((value) => !names().has(value))]);
	const picked = () =>
		values()
			.filter((value) => props.value.includes(value))
			.map(nameOf);
	const summary = () => {
		const chosen = picked();
		if (!chosen.length) return props.all;
		return chosen.length > 2 ? `${chosen.length} επιλογές: ${chosen.join(", ")}` : chosen.join(", ");
	};
	const listed = createMemo(() => {
		const words = normalizeKey(query()).split(" ").filter(Boolean);
		const found = values().filter((value) => words.every((word) => normalizeKey(nameOf(value)).includes(word)));
		return long() ? [...found.filter((value) => first().includes(value)), ...found.filter((value) => !first().includes(value))] : found;
	});

	const toggle = () => {
		if (!open()) {
			setFirst(() => props.value);
			setQuery("");
		}
		setOpen(!open());
	};

	onMount(() => {
		const outside = (e: PointerEvent) => {
			if (!root.contains(e.target as Node)) setOpen(false);
		};
		document.addEventListener("pointerdown", outside);
		onCleanup(() => document.removeEventListener("pointerdown", outside));
	});

	return (
		<div
			ref={root}
			class="grid w-full max-w-sm min-w-0 gap-2"
			onKeyDown={(e) => {
				if (e.key !== "Escape" || !open()) return;
				e.stopPropagation();
				setOpen(false);
				trigger.focus();
			}}
			onFocusOut={(e) => {
				if (e.relatedTarget && !root.contains(e.relatedTarget as Node)) setOpen(false);
			}}>
			<span id={`${id}-label`} class="text-sm font-bold">
				{props.label}
			</span>
			<div class="relative min-w-0">
				<button
					ref={trigger}
					type="button"
					class="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-left text-ink focus-visible:outline-2 focus-visible:outline-accent-ink"
					aria-expanded={open()}
					aria-controls={open() ? `${id}-list` : undefined}
					aria-labelledby={`${id}-label ${id}-summary`}
					title={picked().join(", ") || undefined}
					onClick={toggle}>
					<span id={`${id}-summary`} class="min-w-0 flex-1 truncate">
						{summary()}
					</span>
					<Icon name="chevron-down" class={`shrink-0 text-ink-muted ${open() ? "rotate-180" : ""}`} />
				</button>
				<Show when={open()}>
					<div
						id={`${id}-list`}
						role="group"
						aria-labelledby={`${id}-label`}
						class="absolute inset-x-0 top-full z-20 mt-1 grid gap-1 rounded-lg border border-line bg-surface p-1 shadow-lg shadow-shade">
						<Show when={long()}>
							<input
								type="search"
								class="w-full rounded-md border border-line bg-surface-muted px-3 py-1.5 text-sm text-ink focus:outline-hidden focus:ring-2 focus:ring-accent-ink/40"
								placeholder="Αναζήτηση…"
								aria-label={`Αναζήτηση: ${props.label}`}
								autocomplete="off"
								value={query()}
								onInput={(e) => setQuery(e.currentTarget.value)}
							/>
						</Show>
						<div class="max-h-64 overflow-y-auto overscroll-contain">
							<Show when={!query()}>
								<label class={`${rowClass} font-semibold`}>
									<input
										type="checkbox"
										class="mt-0.5 size-4 shrink-0 accent-brand"
										checked={!props.value.length}
										onChange={(e) => {
											// Unticking «all» picks nothing: it stays ticked until something else is.
											e.currentTarget.checked = true;
											if (props.value.length) props.onChange([]);
										}}
									/>
									{props.all}
								</label>
							</Show>
							<For each={listed()} fallback={<p class="px-2 py-1.5 text-sm text-ink-muted">Δεν βρέθηκε.</p>}>
								{(value) => (
									<label class={rowClass}>
										<input
											type="checkbox"
											class="mt-0.5 size-4 shrink-0 accent-brand"
											checked={props.value.includes(value)}
											onChange={() =>
												props.onChange(props.value.includes(value) ? props.value.filter((v) => v !== value) : [...props.value, value])
											}
										/>
										{nameOf(value)}
									</label>
								)}
							</For>
						</div>
					</div>
				</Show>
			</div>
		</div>
	);
}
