import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import { DEGREE_KIND_LABELS, degreeGaps, mergeDegree, type DegreeOverrides } from "@lib/documents/degrees";
import { currentSchoolYear, schoolDateParts, schoolYearOf } from "@lib/pupils/years";
import type { APIResponse } from "@routes/index.client";
import { For, Show, createEffect, createMemo, createSignal, onMount } from "solid-js";
import { Badge, PanelCard, cardClass, hintClass, primaryButtonClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import DegreeEditor, { type DegreeEntry } from "./DegreeEditor.solid";
import { DEFAULT_DEGREE_OPTIONS, type DegreeOptions } from "./DegreePaper.solid";
import { degreesPrintUrl } from "./DegreesPrint.solid";

/**
 * «Πτυχία και Διπλώματα» tab of «Έγγραφα Σχολής» (every admin): the titles of a school year's June exams.
 *
 * Every candidate of the year's «Πρακτικά απολυτηρίων» has a title, one list per Πρακτικό (exam day and department),
 * filled in from that Πρακτικό, the pupil's «Δελτίο Υποψηφίου» and the register (lib/documents/degrees.ts). Nothing is
 * ticked at first: the secretariat ticks titles, numbers them from the next free «Ἀρ. τίτλου», fixes what is missing
 * (the birth place, which the register does not have) in «Επεξεργασία», and prints them (a new tab) or downloads them
 * as one Word file. The «Βεβαίωση πτυχίου» of a title is in its own tab.
 */

type ListData = APIResponse["Degrees.list"];

const field = "rounded-lg border border-line bg-surface-muted px-3 py-2 text-ink focus:outline-hidden focus:ring-2 focus:ring-accent-ink/40";
// v2: the frame became the default (blank paper); a choice saved before that is not carried over.
const OPTIONS_KEY = "degree-print-options-v2";

/** The exams are in June: until then (and from July, when the school year turns) the last ones are the previous year's. */
export const defaultExamYear = () => {
	const current = currentSchoolYear();
	return schoolDateParts().month === 6 ? current : schoolYearOf(Number(current.slice(0, 4)) - 1);
};

export const examYearOptions = () => {
	const start = Number(currentSchoolYear().slice(0, 4));
	return [start, start - 1, start - 2, start - 3].map(schoolYearOf);
};

/** A tab of «Έγγραφα Σχολής» (the page imports this tab: its own helper would make a cycle). */
export const documentsTabUrl = (tab: string, params: Record<string, string> = {}) => `/admin/documents?${new URLSearchParams({ tab, ...params }).toString()}`;

const formatDay = (iso: string) => (iso ? iso.split("-").reverse().join("/") : "");

function loadOptions(): DegreeOptions {
	try {
		return { ...DEFAULT_DEGREE_OPTIONS, ...(JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? "{}") as Partial<DegreeOptions>) };
	} catch {
		return DEFAULT_DEGREE_OPTIONS;
	}
}

const OPTION_LABELS: { key: keyof DegreeOptions; label: string; hint: string }[] = [
	{ key: "letterhead", label: "Επικεφαλίδα και έμβλημα", hint: "Χωρίς αυτά, μόνο αν το χαρτί τα έχει ήδη τυπωμένα" },
	{ key: "frame", label: "Πλαίσιο", hint: "Διπλή γραμμή γύρω από τη σελίδα, για λευκό χαρτί" },
	{
		key: "signatures",
		label: "Υπογραφές και σφραγίδα από τα αρχεία",
		hint: "Τυπώνονται οι σαρωμένες υπογραφές της επιτροπής και η σφραγίδα. Χωρίς αυτό υπογράφονται και σφραγίζονται με το χέρι",
	},
];

export default function DegreesTab() {
	const [year, setYear] = createSignal(defaultExamYear());
	const [data, setData] = createSignal<ListData | null>(null);
	const [loading, setLoading] = createSignal(true);
	const [selected, setSelected] = createSignal<ReadonlySet<string>>(new Set());
	const [editing, setEditing] = createSignal<DegreeEntry | null>(null);
	const [options, setOptions] = createSignal<DegreeOptions>(loadOptions());
	const [start, setStart] = createSignal("");
	const [busy, setBusy] = createSignal(false);

	createEffect(() => {
		try {
			localStorage.setItem(OPTIONS_KEY, JSON.stringify(options()));
		} catch {
			// Not remembered: the defaults next time.
		}
	});

	// Only the latest load may touch the page (a slow answer for another year never lands under the one selected).
	let request = 0;
	const load = async () => {
		const id = ++request;
		setLoading(true);
		try {
			const res = await apiCall("Degrees.list", { UrlArgs: { year: year() } });
			if (id !== request || !("data" in res)) return;
			setData(res.data);
			setStart(res.data.next_number ? String(res.data.next_number) : "");
		} catch (error) {
			if (id === request) toast.error(error, { title: "Αποτυχία φόρτωσης των τίτλων" });
		} finally {
			if (id === request) setLoading(false);
		}
	};
	onMount(() => void load());
	const selectYear = (next: string) => {
		setYear(next);
		setData(null);
		setSelected(new Set<string>());
		void load();
	};

	const merged = (entry: DegreeEntry) => mergeDegree(entry.defaults, entry.overrides);
	const groups = createMemo(() =>
		(data()?.minutes ?? [])
			.map((m) => ({ ...m, entries: (data()?.degrees ?? []).filter((d) => d.minutes_id === m.id) }))
			.filter((g) => g.entries.length > 0),
	);
	/** The ticked titles, in the list's order (the order they are numbered and printed in). */
	const chosen = () => (data()?.degrees ?? []).filter((d) => selected().has(d.key));

	const toggle = (entries: DegreeEntry[], value: boolean) =>
		setSelected((current) => {
			const next = new Set(current);
			for (const e of entries) value ? next.add(e.key) : next.delete(e.key);
			return next;
		});

	const updateEntry = (key: string, number: number | null, overrides: DegreeOverrides) =>
		setData((d) => (d ? { ...d, degrees: d.degrees.map((e) => (e.key === key ? { ...e, number, overrides } : e)) } : d));

	const needChoice = () => {
		if (chosen().length > 0) return false;
		toast.warning("Επιλέξτε πρώτα τους τίτλους (το κουτάκι αριστερά από κάθε όνομα ή «Όλοι»)");
		return true;
	};

	const number = async (clear = false) => {
		if (needChoice()) return;
		const first = Number(start());
		if (!clear && !(Number.isInteger(first) && first > 0)) return toast.warning("Γράψτε τον αριθμό από τον οποίο ξεκινά η αρίθμηση");
		const titles = chosen();
		const numbered = titles.filter((t) => t.number !== null).length;
		const question = clear
			? `Να αφαιρεθούν οι αριθμοί ${titles.length === 1 ? "του τίτλου" : `${titles.length} τίτλων`};`
			: `Αρίθμηση ${titles.length === 1 ? "του τίτλου" : `${titles.length} τίτλων`} από ${first} έως ${first + titles.length - 1}, με τη σειρά της λίστας;` +
				(numbered > 0 ? ` ${numbered === 1 ? "Ένας έχει" : `${numbered} έχουν`} ήδη αριθμό και θα πάρουν νέο.` : "");
		if (!window.confirm(question)) return;
		setBusy(true);
		try {
			const res = await apiCall("Degrees.number", {
				RequestObject: {
					school_year: year(),
					start: clear ? null : first,
					titles: titles.map((t) => ({ kind: t.kind, pupil_id: t.pupil_id, instrument_id: t.instrument_id })),
				},
			});
			toast.success("message" in res ? res.message : "Οι τίτλοι αριθμήθηκαν");
			await load();
		} catch (error) {
			toast.error(error, { title: "Αποτυχία αρίθμησης" });
		} finally {
			setBusy(false);
		}
	};

	const print = (entries: DegreeEntry[]) => {
		if (entries.length === 0) return void needChoice();
		window.open(
			degreesPrintUrl(
				year(),
				entries.map((e) => e.key),
				options(),
			),
			"_blank",
			"noopener",
		);
	};

	const word = async () => {
		if (needChoice()) return;
		setBusy(true);
		try {
			const { downloadDegreesWord } = await import("./degreeWord");
			await downloadDegreesWord(
				chosen().map((e) => ({ degree: merged(e), number: e.number, classId: e.class_id })),
				options(),
				`Πτυχία και Διπλώματα ${year()}.docx`,
			);
		} catch (error) {
			toast.error(error, { title: "Αποτυχία δημιουργίας του αρχείου Word" });
		} finally {
			setBusy(false);
		}
	};

	return (
		<>
			<div class="grid gap-5">
				<PanelCard
					icon="star"
					title="Πτυχία και Διπλώματα"
					description="Οι τίτλοι σπουδών των απολυτηρίων εξετάσεων, συμπληρωμένοι από το «Πρακτικό απολυτηρίων» και το «Δελτίο Υποψηφίου» κάθε μαθητή. Επιλέξτε τίτλους, δώστε τους αριθμό και τυπώστε τους ή κατεβάστε τους σε Word.">
					<div class="flex flex-wrap items-end gap-4">
						<label class="grid gap-1 text-sm font-semibold">
							Σχολικό έτος εξετάσεων
							<select class={field} value={year()} onChange={(e) => selectYear(e.currentTarget.value)}>
								<For each={examYearOptions()}>{(y) => <option value={y}>{y}</option>}</For>
							</select>
						</label>
						<fieldset class="grid gap-1">
							<legend class="text-sm font-semibold">Στη σελίδα</legend>
							<div class="flex flex-wrap gap-x-4 gap-y-1">
								<For each={OPTION_LABELS}>
									{(o) => (
										<label class="flex items-center gap-2 text-sm" title={o.hint}>
											<input
												type="checkbox"
												class="size-4 accent-red-800"
												checked={options()[o.key]}
												onChange={(e) => setOptions((current) => ({ ...current, [o.key]: e.currentTarget.checked }))}
											/>
											{o.label}
										</label>
									)}
								</For>
							</div>
						</fieldset>
					</div>
					<p class={hintClass}>
						{options().signatures
							? "Οι τίτλοι τυπώνονται με τις υπογραφές της επιτροπής (από τους «Καθηγητές») και τη σφραγίδα (από το «Υπογραφές και αποφάσεις»)."
							: "Οι τίτλοι υπογράφονται και σφραγίζονται με το χέρι. Για να τυπωθούν οι υπογραφές και η σφραγίδα από τα αρχεία, επιλέξτε «Υπογραφές και σφραγίδα από τα αρχεία»."}
					</p>

					<div class="flex flex-wrap items-end gap-3 rounded-xl bg-surface-muted p-3">
						<span class="self-center text-sm font-bold">
							{chosen().length === 0
								? "Κανένας επιλεγμένος τίτλος"
								: chosen().length === 1
									? "1 επιλεγμένος τίτλος"
									: `${chosen().length} επιλεγμένοι τίτλοι`}
						</span>
						<label class="grid gap-1 text-sm font-semibold">
							Αρίθμηση από
							<input class={`${field} w-28`} inputmode="numeric" value={start()} onInput={(e) => setStart(e.currentTarget.value)} />
						</label>
						<button type="button" class={secondaryButtonClass} disabled={busy() || loading()} onClick={() => void number()}>
							<Icon name="sort-numeric" />
							Αρίθμηση επιλεγμένων
						</button>
						<button type="button" class={secondaryButtonClass} disabled={busy() || loading()} onClick={() => void number(true)}>
							Αφαίρεση αριθμών
						</button>
						<span class="ml-auto flex flex-wrap gap-2">
							<button type="button" class={secondaryButtonClass} disabled={busy() || loading()} onClick={() => void word()}>
								<Icon name="file-text" />
								Word
							</button>
							<button type="button" class={primaryButtonClass} disabled={loading()} onClick={() => print(chosen())}>
								<Icon name="printer" />
								Εκτύπωση
							</button>
						</span>
					</div>
					<Show when={data()}>
						<p class={hintClass}>
							{data()!.next_number
								? `Επόμενος ελεύθερος αριθμός τίτλου: ${data()!.next_number}.`
								: "Δεν έχει δοθεί ακόμη αριθμός τίτλου εδώ: γράψτε τον επόμενο αριθμό του βιβλίου τίτλων στο «Αρίθμηση από»."}
						</p>
					</Show>
				</PanelCard>

				<Show when={data()} fallback={<p class={hintClass}>{loading() ? "Φόρτωση…" : "Οι τίτλοι δεν φορτώθηκαν."}</p>}>
					<Show when={data()!.unlinked > 0}>
						<p class="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
							{data()!.unlinked === 1 ? "Ένας υποψήφιος" : `${data()!.unlinked} υποψήφιοι`} των πρακτικών δεν{" "}
							{data()!.unlinked === 1 ? "είναι συνδεδεμένος" : "είναι συνδεδεμένοι"} με μαθητή του Μαθητολογίου (γράφτηκαν με το χέρι) και δεν
							έχουν τίτλο εδώ.
						</p>
					</Show>
					<Show
						when={groups().length > 0}
						fallback={
							<div class={`${cardClass} grid place-items-center gap-2 p-10 text-center`}>
								<Icon name="star" class="text-3xl text-accent-ink" />
								<p class={hintClass}>
									Δεν υπάρχουν τίτλοι του {year()}. Οι τίτλοι προκύπτουν από τους υποψηφίους του{" "}
									<a class="font-semibold text-accent-ink underline" href={documentsTabUrl("praktiko-apolytirion")}>
										«Πρακτικού απολυτηρίων»
									</a>
									.
								</p>
							</div>
						}>
						<For each={groups()}>
							{(group) => {
								const count = () => group.entries.filter((e) => selected().has(e.key)).length;
								return (
									<section class={`${cardClass} grid gap-3 p-4 sm:p-5`} aria-label={group.department_label}>
										<div class="flex flex-wrap items-center gap-3">
											<label class="flex items-center gap-2 text-sm font-semibold">
												<input
													type="checkbox"
													class="size-4 accent-red-800"
													checked={count() === group.entries.length}
													ref={(el) => createEffect(() => (el.indeterminate = count() > 0 && count() < group.entries.length))}
													aria-label={`Όλοι οι τίτλοι: ${group.department_label}`}
													onChange={(e) => toggle(group.entries, e.currentTarget.checked)}
												/>
												Όλοι
											</label>
											<span class="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-ink" aria-hidden="true">
												<Icon name={group.department === "byz" ? "church" : "music"} class="text-lg" />
											</span>
											<h2 class="font-anaktoria text-2xl leading-tight">{group.department_label}</h2>
											<Badge>
												{group.exam_date ? `Εξετάσεις ${formatDay(group.exam_date)} · ` : ""}
												{group.entries.length} {group.entries.length === 1 ? "τίτλος" : "τίτλοι"}
											</Badge>
										</div>
										<ul class="grid divide-y divide-line">
											<For each={group.entries}>
												{(entry) => {
													const degree = () => merged(entry);
													const notes = () => [...degreeGaps(degree(), entry.number), ...entry.warnings];
													const edited = () => Object.keys(entry.overrides).some((k) => k !== "birth_place");
													return (
														<li class="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
															<input
																type="checkbox"
																class="size-4 accent-red-800"
																checked={selected().has(entry.key)}
																aria-label={`Επιλογή: ${degree().name}`}
																onChange={(e) => toggle([entry], e.currentTarget.checked)}
															/>
															<span
																class="w-20 shrink-0 text-sm font-bold tabular-nums"
																classList={{ "text-ink-muted": entry.number === null }}
																title="Αριθμός τίτλου">
																{entry.number === null ? "χωρίς αρ." : `Αρ. ${entry.number}`}
															</span>
															<div class="grid min-w-0 flex-1">
																<span class="font-bold wrap-anywhere">{degree().name}</span>
																<span class={hintClass}>
																	{DEGREE_KIND_LABELS[entry.kind]} · βαθμός {degree().grade || "-"}
																	{degree().birth_place ? ` · ${degree().birth_place}` : ""}
																</span>
															</div>
															<Show when={edited()}>
																<Badge tone="success">Επεξεργασμένο</Badge>
															</Show>
															<Show when={notes().length > 0}>
																<span
																	class="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900 dark:bg-amber-900/50 dark:text-amber-100"
																	title={notes().join("\n")}>
																	<Icon name="warning" />
																	{notes().length}
																</span>
															</Show>
															<button type="button" class={secondaryButtonClass} onClick={() => setEditing(entry)}>
																<Icon name="edit" />
																Επεξεργασία
															</button>
															<a
																class={secondaryButtonClass}
																href={documentsTabUrl("ptyxiou", { year: year(), title: entry.key })}
																title="Βεβαίωση πτυχίου"
																aria-label={`Βεβαίωση πτυχίου: ${degree().name}`}>
																<Icon name="file-text" />
															</a>
															<button
																type="button"
																class={secondaryButtonClass}
																onClick={() => print([entry])}
																aria-label={`Εκτύπωση: ${degree().name}`}
																title="Εκτύπωση">
																<Icon name="printer" />
															</button>
														</li>
													);
												}}
											</For>
										</ul>
									</section>
								);
							}}
						</For>
					</Show>
				</Show>
			</div>

			<DegreeEditor
				entry={editing()}
				schoolYear={year()}
				nextNumber={data()?.next_number ?? null}
				signers={data()?.signers ?? []}
				stamp={data()?.stamp ?? ""}
				options={options()}
				onClose={() => setEditing(null)}
				onSaved={updateEntry}
			/>
		</>
	);
}
