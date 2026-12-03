import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import type { APIResponse } from "@routes/index.client";
import { For, Show, createSignal, createUniqueId, onCleanup } from "solid-js";
import { SearchClearButton, hintClass } from "../Panel.solid";
import { toast } from "../toast";
import { fieldClass } from "./CertificateEditor.solid";

/**
 * «Μαθητής»: finds a pupil by ΑΜ or name, as the Μαθητολόγιο's search box does by default (`Pupils.search`,
 * field `am_name`), and hands the chosen pupil's id to the tab.
 */

type Row = APIResponse["Pupils.search"]["rows"][number];

export default function PupilPicker(props: { onPick: (id: number) => void; label?: string }) {
	const [query, setQuery] = createSignal("");
	const [rows, setRows] = createSignal<Row[]>([]);
	const [searched, setSearched] = createSignal(false);
	const listId = createUniqueId();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let request = 0;
	onCleanup(() => clearTimeout(timer));

	const search = (text: string) => {
		clearTimeout(timer);
		setQuery(text);
		if (!text.trim()) {
			setRows([]);
			setSearched(false);
			return;
		}
		timer = setTimeout(async () => {
			const id = ++request;
			try {
				const res = await apiCall("Pupils.search", { RequestObject: { query: text.trim(), pageSize: 8 } });
				if (id === request && "data" in res) {
					setRows(res.data.rows);
					setSearched(true);
				}
			} catch (error) {
				if (id === request) toast.error(error, { title: "Αποτυχία αναζήτησης" });
			}
		}, 250);
	};

	const pick = (row: Row) => {
		setQuery("");
		setRows([]);
		setSearched(false);
		props.onPick(row.id);
	};

	let input!: HTMLInputElement;

	return (
		<div class="grid gap-2">
			<label class="grid gap-1 text-sm font-semibold">
				{props.label ?? "Μαθητής"}
				<span class="relative">
					<Icon name="search" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted" />
					<input
						ref={input}
						type="search"
						class={`${fieldClass} pr-11 pl-9`}
						placeholder="Αριθμός Μητρώου ή ονοματεπώνυμο"
						value={query()}
						aria-controls={listId}
						onInput={(e) => search(e.currentTarget.value)}
						onKeyDown={(e) => {
							if (e.key === "Enter" && rows()[0]) {
								e.preventDefault();
								pick(rows()[0]!);
							}
							if (e.key === "Escape" && query()) {
								e.preventDefault();
								search("");
							}
						}}
					/>
					<Show when={query()}>
						<SearchClearButton
							class="absolute top-1/2 right-2 -translate-y-1/2"
							onClick={() => {
								search("");
								input.focus();
							}}
						/>
					</Show>
				</span>
			</label>
			<Show when={searched() && rows().length === 0}>
				<p class={hintClass}>Δεν βρέθηκε μαθητής.</p>
			</Show>
			<Show when={rows().length > 0}>
				<ul id={listId} class="grid divide-y divide-line overflow-hidden rounded-lg border border-line">
					<For each={rows()}>
						{(row) => (
							<li>
								<button
									type="button"
									class="flex w-full flex-wrap items-baseline gap-x-3 px-3 py-2 text-left hover:bg-accent-soft"
									onClick={() => pick(row)}>
									<span class="w-14 shrink-0 font-semibold tabular-nums text-ink-muted">{row.am ?? (row.orphan_code || "-")}</span>
									<span class="font-semibold">
										{row.last_name} {row.first_name}
									</span>
									<Show when={row.fathers_name}>
										<span class={hintClass}>του {row.fathers_name}</span>
									</Show>
									<span class={`${hintClass} ml-auto`}>{row.last_registration_year}</span>
								</button>
							</li>
						)}
					</For>
				</ul>
			</Show>
		</div>
	);
}
