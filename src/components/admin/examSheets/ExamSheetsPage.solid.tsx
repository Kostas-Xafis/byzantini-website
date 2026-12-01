import DateInput from "@components/input/DateInput.solid";
import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import { EXAM_KIND_LABELS, mergeSheet, type ExamKind, type SheetBatch, type SheetOverrides } from "@lib/examSheets/build";
import { currentSchoolYear, schoolYearOf } from "@lib/pupils/years";
import { parseDayMonthYear } from "@utilities/forms";
import type { APIResponse } from "@routes/index.client";
import { For, Show, createEffect, createMemo, createSignal, onMount } from "solid-js";
import { Badge, PanelCollapsible, cardClass, hintClass, primaryButtonClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import ExamSheetEditor, { type SheetEntry } from "./ExamSheetEditor.solid";
import { signerName } from "./ExamSheetPaper.solid";
import ExamSheetsSettings from "./ExamSheetsSettings.solid";

/**
 * «Δελτία Υποψηφίων» (every admin): the candidate sheets of the June Πτυχιακές / Διπλωματικές exams.
 *
 * Every pupil in the exam year's final class has a sheet, filled in from the register (lib/examSheets/build.ts),
 * one list per department (Βυζαντινή, each traditional instrument). Nobody is ticked at first: the secretariat ticks
 * the candidates (one by one or «Όλοι» per department), gives each department its protocol number and date, fixes what the register cannot know in
 * «Επεξεργασία», and prints (the print page opens in a new tab: «Εκτύπωση» → «Αποθήκευση ως PDF» or the printer).
 */

type ListData = APIResponse["ExamSheets.list"];

const field = "rounded-lg border border-line bg-surface-muted px-3 py-2 text-ink focus:outline-hidden focus:ring-2 focus:ring-accent-ink/40";

export const printUrl = (year: string, kind: ExamKind, keys: string[]) =>
	`/admin/exam-sheets/print?${new URLSearchParams({ year, kind, keys: keys.join(",") }).toString()}`;

const yearOptions = () => {
	const start = Number(currentSchoolYear().slice(0, 4));
	return [start, start - 1, start - 2].map(schoolYearOf);
};

export default function ExamSheetsPage() {
	const [year, setYear] = createSignal(currentSchoolYear());
	const [kind, setKind] = createSignal<ExamKind>("ptyxio");
	const [data, setData] = createSignal<ListData | null>(null);
	const [loading, setLoading] = createSignal(true);
	const [editing, setEditing] = createSignal<SheetEntry | null>(null);

	/**
	 * Every load gets a number; only the latest one may touch the page, so a slow answer for another year or kind
	 * never lands under the one now selected. A write that finishes after a newer load leaves the page alone too.
	 */
	let request = 0;
	const load = async () => {
		const id = ++request;
		setLoading(true);
		try {
			const res = await apiCall("ExamSheets.list", { UrlArgs: { year: year(), kind: kind() } });
			if (id === request && "data" in res) setData(res.data);
		} catch (error) {
			if (id === request) toast.error(error, { title: "Αποτυχία φόρτωσης των δελτίων" });
		} finally {
			if (id === request) setLoading(false);
		}
	};
	/** Another year or kind: the old list goes at once (a tick or a print must never use it under the new one). */
	const select = (next: { year?: string; kind?: ExamKind }) => {
		if (next.year) setYear(next.year);
		if (next.kind) setKind(next.kind);
		setData(null);
		void load();
	};
	onMount(() => void load());

	const groups = createMemo(() => {
		const sheets = data()?.sheets ?? [];
		const byDepartment = new Map<string, SheetEntry[]>();
		for (const sheet of sheets) byDepartment.set(sheet.department, [...(byDepartment.get(sheet.department) ?? []), sheet]);
		return [...byDepartment.entries()].map(([department, entries]) => ({ department, label: entries[0]!.department_label, entries }));
	});

	const merged = (entry: SheetEntry) => mergeSheet(entry.defaults, entry.overrides);
	const included = (entries: SheetEntry[]) => entries.filter((e) => merged(e).included);
	const batchOf = (department: string): SheetBatch => data()?.batches[department] ?? { protocol: "", date: "", exam_month: "" };
	const signer = (id: number | null) => data()?.signers.find((s) => s.id === id);

	const updateEntry = (key: string, overrides: SheetOverrides) =>
		setData((d) => (d ? { ...d, sheets: d.sheets.map((s) => (s.key === key ? { ...s, overrides } : s)) } : d));

	/** Ticks / unticks one candidate or a whole department (nobody sits the exam until ticked). */
	const setIncluded = async (entries: SheetEntry[], value: boolean) => {
		const changed = entries.filter((e) => merged(e).included !== value);
		if (changed.length === 0) return;
		const at = request;
		try {
			await apiCall("ExamSheets.setIncluded", {
				RequestObject: {
					school_year: year(),
					kind: kind(),
					sheets: changed.map((e) => ({ pupil_id: e.pupil_id, instrument_id: e.instrument_id })),
					included: value,
				},
			});
			if (at !== request) return;
			const keys = new Set(changed.map((e) => e.key));
			setData((d) =>
				d
					? {
							...d,
							sheets: d.sheets.map((s) => {
								if (!keys.has(s.key)) return s;
								const overrides = { ...s.overrides };
								if (value) overrides.included = true;
								else delete overrides.included;
								return { ...s, overrides };
							}),
						}
					: d,
			);
		} catch (error) {
			toast.error(error, { title: "Αποτυχία αποθήκευσης" });
		}
	};

	const saveBatch = async (department: string, batch: SheetBatch) => {
		const at = request;
		try {
			await apiCall("ExamSheets.saveBatch", { RequestObject: { school_year: year(), kind: kind(), department, ...batch } });
			if (at === request) setData((d) => (d ? { ...d, batches: { ...d.batches, [department]: batch } } : d));
			toast.success("Τα στοιχεία πρωτοκόλλου αποθηκεύτηκαν");
		} catch (error) {
			toast.error(error, { title: "Αποτυχία αποθήκευσης" });
		}
	};

	const openPrint = (entries: SheetEntry[]) => {
		const keys = included(entries).map((e) => e.key);
		if (keys.length === 0) return toast.warning("Δεν υπάρχει επιλεγμένο δελτίο για εκτύπωση");
		window.open(printUrl(year(), kind(), keys), "_blank", "noopener");
	};

	return (
		<div class="h-full min-h-0 w-full overflow-y-auto bg-page text-ink">
			<div class="mx-auto grid w-full max-w-5xl gap-5 px-4 py-6 sm:px-8 sm:py-10">
				<header class="grid gap-1">
					<h1 class="font-anaktoria text-4xl">Δελτία Υποψηφίων</h1>
					<p class="text-sm text-ink-muted sm:text-base">
						Τα δελτία των Πτυχιακών και Διπλωματικών εξετάσεων, συμπληρωμένα από το Μαθητολόγιο. Επιλέξτε όσους εξετάζονται (ένας ένας ή όλο το
						τμήμα), ελέγξτε τις σημειώσεις και τυπώστε.
					</p>
				</header>

				<div class={`${cardClass} flex flex-wrap items-end gap-4 p-4`}>
					<label class="grid gap-1 text-sm font-semibold">
						Σχολικό έτος
						<select class={field} value={year()} onChange={(e) => select({ year: e.currentTarget.value })}>
							<For each={yearOptions()}>{(y) => <option value={y}>{y}</option>}</For>
						</select>
					</label>
					<div class="grid gap-1 text-sm font-semibold">
						Εξετάσεις
						<div class="flex rounded-lg border border-line p-0.5" role="radiogroup" aria-label="Εξετάσεις">
							<For each={["ptyxio", "diploma"] as ExamKind[]}>
								{(k) => (
									<button
										type="button"
										role="radio"
										aria-checked={kind() === k}
										class="rounded-md px-3 py-1.5 font-bold transition-colors"
										classList={{ "bg-brand text-brand-ink": kind() === k, "text-ink-muted hover:text-ink": kind() !== k }}
										onClick={() => {
											if (kind() !== k) select({ kind: k });
										}}>
										{EXAM_KIND_LABELS[k].label}
									</button>
								)}
							</For>
						</div>
					</div>
					<button type="button" class={`${primaryButtonClass} ml-auto`} disabled={loading()} onClick={() => openPrint(data()?.sheets ?? [])}>
						<Icon name="printer" />
						Εκτύπωση όλων ({included(data()?.sheets ?? []).length})
					</button>
				</div>

				<Show when={data()} fallback={<p class={hintClass}>{loading() ? "Φόρτωση…" : "Τα δελτία δεν φορτώθηκαν."}</p>}>
					<Show
						when={groups().length > 0}
						fallback={
							<div class={`${cardClass} grid place-items-center gap-2 p-10 text-center`}>
								<Icon name="certificate" class="text-3xl text-accent-ink" />
								<p class={hintClass}>
									Κανείς μαθητής του {year()} δεν είναι στην τάξη των {EXAM_KIND_LABELS[kind()].label.toLowerCase()} εξετάσεων.
								</p>
							</div>
						}>
						<For each={groups()}>
							{(group) => (
								<section class={`${cardClass} grid gap-4 p-4 sm:p-5`} aria-label={group.label}>
									<div class="flex flex-wrap items-center gap-3">
										<DepartmentToggle
											label={group.label}
											count={included(group.entries).length}
											total={group.entries.length}
											onChange={(value) => void setIncluded(group.entries, value)}
										/>
										<span class="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-ink" aria-hidden="true">
											<Icon name={group.department === "byz" ? "church" : "music"} class="text-lg" />
										</span>
										<h2 class="font-anaktoria text-2xl leading-tight">{group.label}</h2>
										<Badge>
											{included(group.entries).length} / {group.entries.length} εξετάζονται
										</Badge>
										<button type="button" class={`${secondaryButtonClass} ml-auto`} onClick={() => openPrint(group.entries)}>
											<Icon name="printer" />
											Εκτύπωση τμήματος
										</button>
									</div>

									<BatchForm
										department={group.department}
										batch={batchOf(group.department)}
										onSave={(batch) => saveBatch(group.department, batch)}
									/>

									<ul class="grid divide-y divide-line">
										<For each={group.entries}>
											{(entry) => {
												const sheet = () => merged(entry);
												const teacher = () => signer(sheet().teacher_id);
												const edited = () => Object.keys(entry.overrides).some((k) => k !== "included");
												return (
													<li
														class="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5"
														classList={{ "opacity-55": !sheet().included }}>
														<input
															type="checkbox"
															class="size-4 accent-red-800"
															checked={sheet().included}
															aria-label={`Εξετάζεται: ${sheet().name}`}
															onChange={(e) => void setIncluded([entry], e.currentTarget.checked)}
														/>
														<div class="grid min-w-0 flex-1">
															<span class="font-bold wrap-anywhere">{sheet().name}</span>
															<span class={hintClass}>
																ΑΜ {sheet().am || "-"} · {sheet().rows.length} έτη · υπογράφει: {signerName(teacher()) || "-"}
																<Show when={teacher() && !teacher()!.signature}>
																	<span class="font-semibold text-amber-700 dark:text-amber-300"> (χωρίς υπογραφή)</span>
																</Show>
															</span>
														</div>
														<Show when={edited()}>
															<Badge tone="success">Επεξεργασμένο</Badge>
														</Show>
														<Show when={entry.warnings.length > 0}>
															<span
																class="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900 dark:bg-amber-900/50 dark:text-amber-100"
																title={entry.warnings.join("\n")}>
																<Icon name="warning" />
																{entry.warnings.length}
															</span>
														</Show>
														<button type="button" class={secondaryButtonClass} onClick={() => setEditing(entry)}>
															<Icon name="edit" />
															Επεξεργασία
														</button>
														<a
															class={secondaryButtonClass}
															href={printUrl(year(), kind(), [entry.key])}
															target="_blank"
															rel="noopener"
															aria-label={`Εκτύπωση: ${sheet().name}`}>
															<Icon name="printer" />
														</a>
													</li>
												);
											}}
										</For>
									</ul>
								</section>
							)}
						</For>
					</Show>
				</Show>

				<PanelCollapsible
					id="exam-sheets-settings"
					icon="feather"
					title="Διευθυντής και αποφάσεις"
					description="Ο Διευθυντής που υπογράφει τα δελτία και οι υπουργικές αποφάσεις των κατατακτηρίων.">
					<ExamSheetsSettings
						signers={data()?.signers ?? []}
						directorId={data()?.director_id ?? null}
						stamp={data()?.stamp ?? ""}
						onChanged={() => void load()}
					/>
				</PanelCollapsible>
			</div>

			<ExamSheetEditor
				entry={editing()}
				batch={editing() ? batchOf(editing()!.department) : { protocol: "", date: "", exam_month: "" }}
				kind={kind()}
				schoolYear={year()}
				signers={data()?.signers ?? []}
				directorId={data()?.director_id ?? null}
				stamp={data()?.stamp ?? ""}
				onClose={() => setEditing(null)}
				onSaved={updateEntry}
			/>
		</div>
	);
}

/** «Όλοι»: ticks or unticks the whole department; half-ticked when only some sit the exam. */
function DepartmentToggle(props: { label: string; count: number; total: number; onChange: (value: boolean) => void }) {
	const all = () => props.total > 0 && props.count === props.total;
	return (
		<label class="flex items-center gap-2 text-sm font-semibold" title={all() ? "Αφαίρεση όλων του τμήματος" : "Επιλογή όλων του τμήματος"}>
			<input
				type="checkbox"
				class="size-4 accent-red-800"
				checked={all()}
				ref={(el) => createEffect(() => (el.indeterminate = props.count > 0 && !all()))}
				aria-label={`Όλοι οι υποψήφιοι: ${props.label}`}
				onChange={(e) => props.onChange(e.currentTarget.checked)}
			/>
			Όλοι
		</label>
	);
}

/** `yyyy-mm-dd` ↔ local-midnight timestamp, for the shared ηη/μμ/εεεε date field. */
const isoToTime = (iso: string) => {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
	return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : 0;
};
const dateToIso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** Αριθμ. Πρωτ. / ημερομηνία / μήνας εξετάσεων of one department: the same on all its sheets. */
function BatchForm(props: { department: string; batch: SheetBatch; onSave: (batch: SheetBatch) => Promise<void> }) {
	const [busy, setBusy] = createSignal(false);
	return (
		<form
			class="flex flex-wrap items-end gap-3 rounded-xl bg-surface-muted p-3"
			onSubmit={async (e) => {
				e.preventDefault();
				const form = new FormData(e.currentTarget);
				const text = String(form.get("date") ?? "").trim();
				const day = text ? parseDayMonthYear(text) : null;
				if (text && !day) return toast.warning("Μη έγκυρη ημερομηνία. Συμπληρώστε ηη/μμ/εεεε.");
				setBusy(true);
				await props.onSave({
					protocol: String(form.get("protocol") ?? "").trim(),
					date: day ? dateToIso(day) : "",
					exam_month: String(form.get("exam_month") ?? "").trim(),
				});
				setBusy(false);
			}}>
			<label class="grid gap-1 text-sm font-semibold">
				Αριθμ. Πρωτ.
				<input name="protocol" class={`${field} w-28`} value={props.batch.protocol} />
			</label>
			<div class="grid gap-1 text-sm font-semibold">
				Ημερομηνία
				{/* The shared date field positions its calendar button against this box (and has its own 0.5rem margin). */}
				<div class="relative -m-2 w-60">
					<DateInput name="date" prefix={`batch-${props.department}`} value={isoToTime(props.batch.date)} />
				</div>
			</div>
			<label class="grid gap-1 text-sm font-semibold">
				Μήνας εξετάσεων
				<input name="exam_month" class={`${field} w-44`} value={props.batch.exam_month} />
			</label>
			<button type="submit" class={secondaryButtonClass} disabled={busy()}>
				<Icon name="check" />
				Αποθήκευση
			</button>
			<Show when={!props.batch.protocol || !props.batch.date}>
				<span class="text-sm font-semibold text-amber-700 dark:text-amber-300">Συμπληρώστε αριθμό πρωτοκόλλου και ημερομηνία</span>
			</Show>
		</form>
	);
}
