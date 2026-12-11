import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import {
	EMPTY_FILTERS,
	REGISTER_COLUMNS,
	STATUS_FILTERS,
	STATUS_LABELS,
	cellLines,
	columnsFromParam,
	columnsParam,
	departmentOptions,
	filterRegister,
	filtersFromParams,
	filtersToParams,
	firstYearOptions,
	withoutAm,
	withoutEnrollment,
	type RegisterColumnId,
	type RegisterFilters,
	type RegisterRow,
} from "@lib/pupils/register";
import { useSearchParams } from "@solidjs/router";
import { For, Show, createMemo, createSignal, onMount } from "solid-js";
import { PanelCard, SearchClearButton, hintClass, primaryButtonClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";

/**
 * «Μητρώο σπουδαστών» (tab `mitroo` of «Έγγραφα Σχολής», every admin): the school's «Γενικό Μητρώο», one row per
 * Αριθμός Μητρώου from the Μαθητολόγιο (`PupilRegister.list`, lib/pupils/register.ts). The filters and the columns are
 * in the URL, and «Εκτύπωση» opens the print page with the same ones (`/admin/mitroo/print`, landscape A4). The ΑΜ opens
 * the pupil's card in a new tab. Pupils without ΑΜ are listed apart and never printed.
 */

const FILTER_PARAMS = ["q", "am_from", "am_to", "year_from", "year_to", "dept", "status"] as const;
/** Rows shown before «Εμφάνιση όλων» (the whole register is well over a thousand). */
const FIRST_ROWS = 300;

const field = "rounded-lg border border-line bg-surface-muted px-3 py-2 text-ink focus:outline-hidden focus:ring-2 focus:ring-accent-ink/40";
const label = "grid gap-1 text-sm font-semibold";

/** On screen the long cells wrap at a readable width (a long name must not stretch its whole column), the short ones never. */
const CELL_CLASS: Record<RegisterColumnId, string> = {
	am: "whitespace-nowrap sticky left-0 bg-surface group-hover:bg-surface-muted",
	last_name: "min-w-36",
	first_name: "min-w-32",
	father: "min-w-32",
	born: "whitespace-nowrap",
	address: "min-w-64",
	enrolled: "whitespace-nowrap",
	entry: "min-w-56",
	teacher: "min-w-56",
	studies: "min-w-80",
	phone: "whitespace-nowrap",
	email: "min-w-48 break-all",
	titles: "min-w-56",
	notes: "min-w-72",
};

const number = (n: number) => n.toLocaleString("el-GR");

export const registerPrintUrl = (filters: RegisterFilters, cols: string | null) => {
	const query = new URLSearchParams(filtersToParams(filters));
	if (cols !== null) query.set("cols", cols);
	const text = query.toString();
	return `/admin/mitroo/print${text ? `?${text}` : ""}`;
};

export default function RegisterTab() {
	const [params, setParams] = useSearchParams<Record<string, string>>();
	const filters = createMemo(() => filtersFromParams((name) => params[name]));
	const columns = createMemo(() => columnsFromParam(params.cols ?? null));
	const [rows, setRows] = createSignal<RegisterRow[] | null>(null);
	const [loading, setLoading] = createSignal(true);
	const [showAll, setShowAll] = createSignal(false);

	onMount(async () => {
		try {
			const res = await apiCall("PupilRegister.list");
			if ("data" in res) setRows(res.data.rows);
		} catch (error) {
			toast.error(error, { title: "Αποτυχία φόρτωσης του μητρώου" });
		} finally {
			setLoading(false);
		}
	});

	const update = (patch: Partial<RegisterFilters>) => {
		const values = filtersToParams({ ...filters(), ...patch });
		setParams(Object.fromEntries(FILTER_PARAMS.map((name) => [name, values[name]])), { replace: true });
		setShowAll(false);
	};
	const clear = () => update(EMPTY_FILTERS);
	const filtered = () => Object.keys(filtersToParams(filters())).length > 0;

	const toggleColumn = (id: RegisterColumnId, on: boolean) => {
		const picked = REGISTER_COLUMNS.filter((c) => (c.id === id ? on : columns().some((shown) => shown.id === c.id)));
		setParams({ cols: columnsParam(picked) ?? undefined }, { replace: true });
	};

	const matching = createMemo(() => (rows() ? filterRegister(rows()!, filters()) : []));
	const shown = createMemo(() => (showAll() ? matching() : matching().slice(0, FIRST_ROWS)));
	const orphans = createMemo(() => (rows() ? withoutAm(rows()!) : []));
	const unenrolled = createMemo(() => (rows() ? withoutEnrollment(rows()!) : []));
	const departments = createMemo(() => departmentOptions(rows() ?? []));
	const years = createMemo(() => [...firstYearOptions(rows() ?? [])].reverse());
	const amSpan = () => {
		const list = matching();
		return list.length ? `Α.Μ. ${list[0]!.am} έως ${list[list.length - 1]!.am}` : "";
	};

	const amInput = (name: "am_from" | "am_to", text: string) => {
		const n = Number(text);
		update({ [name]: text.trim() && Number.isInteger(n) && n > 0 ? n : null });
	};

	return (
		<PanelCard
			icon="book"
			title="Μητρώο σπουδαστών"
			description="Το Γενικό Μητρώο της Σχολής από το Μαθητολόγιο: ένας σπουδαστής ανά Αριθμό Μητρώου, με τη σειρά του αριθμού. Επιλέξτε ποιοι και ποιες στήλες θα τυπωθούν.">
			<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
				<label class={label}>
					Αναζήτηση
					<span class="flex items-center gap-1">
						<input
							type="search"
							class={`${field} min-w-0 flex-1`}
							placeholder="Α.Μ. ή ονοματεπώνυμο"
							value={filters().q}
							onInput={(e) => update({ q: e.currentTarget.value })}
						/>
						<Show when={filters().q}>
							<SearchClearButton onClick={() => update({ q: "" })} />
						</Show>
					</span>
				</label>
				<label class={label}>
					Κατάσταση
					<select
						class={`${field} w-full min-w-0`}
						value={filters().status}
						onChange={(e) => update({ status: e.currentTarget.value as RegisterFilters["status"] })}>
						<For each={STATUS_FILTERS}>{(s) => <option value={s.value}>{s.label}</option>}</For>
					</select>
				</label>
				<label class={label}>
					Τμήμα
					<select class={`${field} w-full min-w-0`} value={filters().department} onChange={(e) => update({ department: e.currentTarget.value })}>
						<option value="">Όλα τα τμήματα</option>
						<For each={departments().filter((d) => !d.nested)}>
							{(type) => {
								const nested = () => departments().filter((d) => d.nested && d.value.startsWith(`${type.value}:`));
								return (
									<Show when={nested().length > 0} fallback={<option value={type.value}>{type.label}</option>}>
										<optgroup label={type.label}>
											<option value={type.value}>Όλη η {type.label}</option>
											<For each={nested()}>{(d) => <option value={d.value}>{d.label}</option>}</For>
										</optgroup>
									</Show>
								);
							}}
						</For>
					</select>
				</label>
				<fieldset class="grid gap-1">
					<legend class="mb-1 text-sm font-semibold">Αριθμός Μητρώου</legend>
					<div class="flex items-center gap-2 text-sm">
						<input
							type="number"
							min="1"
							inputmode="numeric"
							aria-label="Αριθμός Μητρώου από"
							placeholder="από"
							class={`${field} w-0 min-w-0 flex-1`}
							value={filters().am_from ?? ""}
							onChange={(e) => amInput("am_from", e.currentTarget.value)}
						/>
						<span class="text-ink-muted">έως</span>
						<input
							type="number"
							min="1"
							inputmode="numeric"
							aria-label="Αριθμός Μητρώου έως"
							placeholder="έως"
							class={`${field} w-0 min-w-0 flex-1`}
							value={filters().am_to ?? ""}
							onChange={(e) => amInput("am_to", e.currentTarget.value)}
						/>
					</div>
				</fieldset>
				<fieldset class="grid gap-1 lg:col-span-2">
					<legend class="mb-1 text-sm font-semibold">Πρώτη εγγραφή (σχολικό έτος)</legend>
					<div class="flex flex-wrap items-center gap-2 text-sm">
						<select
							aria-label="Πρώτη εγγραφή από"
							class={field}
							value={filters().year_from}
							onChange={(e) => update({ year_from: e.currentTarget.value })}>
							<option value="">Από την αρχή</option>
							<For each={years()}>{(y) => <option value={y}>{y}</option>}</For>
						</select>
						<span class="text-ink-muted">έως</span>
						<select
							aria-label="Πρώτη εγγραφή έως"
							class={field}
							value={filters().year_to}
							onChange={(e) => update({ year_to: e.currentTarget.value })}>
							<option value="">Σήμερα</option>
							<For each={years()}>{(y) => <option value={y}>{y}</option>}</For>
						</select>
					</div>
				</fieldset>
			</div>
			<p class={hintClass}>
				Με επιλεγμένο τμήμα, η πρώτη εγγραφή είναι η πρώτη στο τμήμα αυτό. «Τελευταία τάξη»: το τελευταίο έτος του ήταν η τελευταία τάξη ενός τμήματος
				(το πτυχίο ή το δίπλωμα δεν καταγράφεται στο Μαθητολόγιο).
			</p>

			<fieldset class="grid gap-2">
				<legend class="mb-1 text-sm font-semibold">Στήλες</legend>
				<div class="flex flex-wrap gap-x-5 gap-y-2 text-sm">
					<For each={REGISTER_COLUMNS}>
						{(column) => (
							<label class="inline-flex items-center gap-2">
								<input
									type="checkbox"
									class="size-4 accent-brand"
									checked={column.fixed || columns().some((c) => c.id === column.id)}
									disabled={column.fixed}
									onChange={(e) => toggleColumn(column.id, e.currentTarget.checked)}
								/>
								{column.label}
							</label>
						)}
					</For>
				</div>
			</fieldset>

			<div class="flex flex-wrap items-center gap-3 rounded-xl bg-surface-muted px-4 py-3">
				<div class="grid">
					<strong>{loading() ? "Φόρτωση…" : `${number(matching().length)} ${matching().length === 1 ? "σπουδαστής" : "σπουδαστές"}`}</strong>
					<Show when={!loading()}>
						<span class={hintClass}>
							{amSpan() ? `${amSpan()}.` : "Κανένας σπουδαστής με αυτά τα φίλτρα."} Η εκτύπωση: οριζόντιο A4, η κεφαλίδα της Σχολής στην πρώτη
							σελίδα, αρίθμηση σελίδων.
						</span>
					</Show>
				</div>
				<div class="ml-auto flex flex-wrap gap-2">
					<Show when={filtered()}>
						<button type="button" class={secondaryButtonClass} onClick={clear}>
							<Icon name="close" />
							Καθαρισμός φίλτρων
						</button>
					</Show>
					<a
						class={primaryButtonClass}
						classList={{ "pointer-events-none opacity-60": loading() || matching().length === 0 }}
						aria-disabled={loading() || matching().length === 0}
						href={registerPrintUrl(filters(), columnsParam(columns()))}
						target="_blank"
						rel="noopener">
						<Icon name="printer" />
						Εκτύπωση
					</a>
				</div>
			</div>

			<Show when={rows()} fallback={<p class={hintClass}>{loading() ? "Φόρτωση του μητρώου…" : "Το μητρώο δεν φορτώθηκε."}</p>}>
				<Show when={matching().length > 0}>
					<div class="overflow-x-auto rounded-xl border border-line">
						<table class="w-full text-sm">
							<thead class="bg-surface-muted text-left text-xs font-bold tracking-wide text-ink-muted">
								<tr>
									<For each={columns()}>
										{(column) => (
											<th
												scope="col"
												class="px-3 py-2 align-bottom whitespace-nowrap"
												classList={{ "sticky left-0 bg-surface-muted": column.id === "am" }}>
												{column.label}
											</th>
										)}
									</For>
								</tr>
							</thead>
							<tbody class="divide-y divide-line">
								<For each={shown()}>
									{(row) => (
										<tr class="group align-top hover:bg-surface-muted">
											<For each={columns()}>
												{(column) => (
													<td class={`px-3 py-1.5 ${CELL_CLASS[column.id]}`}>
														<Show
															when={column.id === "am"}
															fallback={
																<>
																	<For each={cellLines(row, column.id)}>{(line) => <div>{line}</div>}</For>
																	{/* The notes say «Διέκοψε», «Τελευταία τάξη», …; who attends gets a mark of its own. */}
																	<Show when={column.id === "notes" && row.status === "active"}>
																		<span class="inline-block rounded-full bg-green-100 px-2 py-0.5 text-xs font-bold text-green-800 dark:bg-green-900/60 dark:text-green-100">
																			{STATUS_LABELS.active}
																		</span>
																	</Show>
																</>
															}>
															<a
																class="font-bold text-accent-ink underline-offset-2 hover:underline"
																href={`/admin/pupils?pupil=${row.id}`}
																target="_blank"
																rel="noopener"
																title="Η καρτέλα του μαθητή στο Μαθητολόγιο">
																{row.am}
															</a>
														</Show>
													</td>
												)}
											</For>
										</tr>
									)}
								</For>
							</tbody>
						</table>
					</div>
					<Show when={!showAll() && matching().length > FIRST_ROWS}>
						<button type="button" class={secondaryButtonClass} onClick={() => setShowAll(true)}>
							<Icon name="chevron-down" />
							Εμφάνιση όλων ({number(matching().length)})
						</button>
					</Show>
				</Show>

				<Show when={unenrolled().length > 0}>
					<section class="grid gap-2 rounded-xl border border-dashed border-line p-4" aria-labelledby="register-without-enrollment">
						<h3 id="register-without-enrollment" class="font-semibold">
							Χωρίς εγγραφή ({unenrolled().length})
						</h3>
						<p class={hintClass}>Έχουν Αριθμό Μητρώου αλλά καμία εγγραφή στο Μαθητολόγιο. Δεν μπαίνουν στη λίστα ούτε τυπώνονται.</p>
						<ul class="grid divide-y divide-line">
							<For each={unenrolled()}>
								{(row) => (
									<li class="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
										<span class="font-mono text-ink-muted">{row.am}</span>
										<span class="font-semibold">
											{row.last_name} {row.first_name}
										</span>
										<a class={`${secondaryButtonClass} ml-auto`} href={`/admin/pupils?pupil=${row.id}`} target="_blank" rel="noopener">
											<Icon name="external-link" />
											Καρτέλα
										</a>
									</li>
								)}
							</For>
						</ul>
					</section>
				</Show>

				<Show when={orphans().length > 0}>
					<section class="grid gap-2 rounded-xl border border-dashed border-line p-4" aria-labelledby="register-without-am">
						<h3 id="register-without-am" class="font-semibold">
							Χωρίς Αριθμό Μητρώου ({orphans().length})
						</h3>
						<p class={hintClass}>Δεν μπαίνουν στο μητρώο ούτε τυπώνονται. Παίρνουν Αριθμό Μητρώου με την επόμενη εγγραφή τους.</p>
						<ul class="grid divide-y divide-line">
							<For each={orphans()}>
								{(row) => (
									<li class="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
										<span class="font-mono text-ink-muted">{row.code || "-"}</span>
										<span class="font-semibold">
											{row.last_name} {row.first_name}
										</span>
										<span class={hintClass}>{row.first_year ? `πρώτη εγγραφή ${row.first_year}` : "χωρίς εγγραφή"}</span>
										<a class={`${secondaryButtonClass} ml-auto`} href={`/admin/pupils?pupil=${row.id}`} target="_blank" rel="noopener">
											<Icon name="external-link" />
											Καρτέλα
										</a>
									</li>
								)}
							</For>
						</ul>
					</section>
				</Show>
			</Show>
		</PanelCard>
	);
}
