import Dialog, { DialogCloseButton } from "@components/other/Dialog.solid";
import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import {
	DEGREE_KIND_LABELS,
	degreeGaps,
	diffDegree,
	mergeDegree,
	regenderDegree,
	subjectGrade,
	type Degree,
	type DegreeOverrides,
} from "@lib/documents/degrees";
import type { APIResponse } from "@routes/index.client";
import { For, Index, Show, createEffect, createSignal, on } from "solid-js";
import DocumentActions from "../documents/DocumentActions.solid";
import { papersIn } from "../documents/documentPdf.client";
import type { SheetDocument } from "../documents/PrintShell.solid";
import { hintClass, primaryButtonClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import { PaperPreview, TextArea, TextField, fieldClass, labelClass } from "../voithimata/CertificateEditor.solid";
import type { Signer } from "../documents/paperKit.solid";
import DegreePaper, { type DegreeOptions } from "./DegreePaper.solid";

/**
 * «Επεξεργασία τίτλου»: every field of one title, filled in from its Πρακτικό, the pupil's δελτίο and the register, with
 * the A4 page beside it as it will print. «Αποθήκευση» stores the number and only what differs from the computed title
 * (and the birth place, which the pupil's other titles reuse); «Επαναφορά» drops the edits but keeps the number and
 * the birth place.
 */

export type DegreeEntry = APIResponse["Degrees.list"]["degrees"][number];

/** The PDF's name of one title and the pupil it can be emailed to (the editor and the print page). */
export const degreeDocument = (entry: DegreeEntry, schoolYear: string): SheetDocument => ({
	title: `${DEGREE_KIND_LABELS[entry.kind]} ${entry.department_label}, ${mergeDegree(entry.defaults, entry.overrides).name}`,
	email: {
		kind: "degree",
		pupil_id: entry.pupil_id,
		class_id: entry.class_id,
		instrument_id: entry.instrument_id,
		school_year: schoolYear,
		exam_kind: entry.kind,
	},
});

type Props = {
	entry: DegreeEntry | null;
	schoolYear: string;
	nextNumber: number | null;
	signers: Signer[];
	stamp: string;
	options: DegreeOptions;
	onClose: () => void;
	onSaved: (key: string, number: number | null, overrides: DegreeOverrides) => void;
};

const TITLE_ID = "degree-editor-title";
const iconButton =
	"grid size-9 shrink-0 place-items-center rounded-lg border border-line text-ink-muted hover:text-accent-ink hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent-ink";

const parseNumber = (text: string): number | null | undefined => {
	const value = text.trim();
	if (!value) return null;
	const n = Number(value);
	return Number.isInteger(n) && n > 0 ? n : undefined;
};

export default function DegreeEditor(props: Props) {
	const [draft, setDraft] = createSignal<Degree | null>(null);
	const [number, setNumber] = createSignal("");
	const [busy, setBusy] = createSignal(false);
	let preview: HTMLDivElement | undefined;

	createEffect(
		on(
			() => props.entry,
			(entry) => {
				setDraft(entry ? mergeDegree(entry.defaults, entry.overrides) : null);
				setNumber(entry?.number ? String(entry.number) : "");
			},
		),
	);

	const set = <K extends keyof Degree>(key: K, value: Degree[K]) => setDraft((d) => (d ? { ...d, [key]: value } : d));
	const dirty = () => {
		const entry = props.entry;
		const d = draft();
		if (!entry || !d) return false;
		return JSON.stringify(diffDegree(entry.defaults, d)) !== JSON.stringify(entry.overrides) || parseNumber(number()) !== entry.number;
	};
	/** The preview differs from the stored title (`dirty` also counts a birth place the register gave, not stored yet). */
	const changed = () => {
		const entry = props.entry;
		const d = draft();
		return !!entry && !!d && (JSON.stringify(d) !== JSON.stringify(mergeDegree(entry.defaults, entry.overrides)) || parseNumber(number()) !== entry.number);
	};
	const gaps = () => (draft() ? degreeGaps(draft()!, parseNumber(number()) ?? null) : []);

	const close = () => {
		if (dirty() && !window.confirm("Οι αλλαγές δεν έχουν αποθηκευτεί. Κλείσιμο χωρίς αποθήκευση;")) return;
		props.onClose();
	};

	const persist = async (overrides: DegreeOverrides, message: string) => {
		const entry = props.entry;
		const n = parseNumber(number());
		if (!entry) return;
		if (n === undefined) return toast.warning("Ο αριθμός τίτλου πρέπει να είναι θετικός ακέραιος");
		setBusy(true);
		try {
			await apiCall("Degrees.save", {
				RequestObject: {
					school_year: props.schoolYear,
					kind: entry.kind,
					pupil_id: entry.pupil_id,
					instrument_id: entry.instrument_id,
					number: n,
					overrides,
				},
			});
			props.onSaved(entry.key, n, overrides);
			toast.success(message);
			props.onClose();
		} catch (error) {
			toast.error(error, { title: "Αποτυχία αποθήκευσης" });
		} finally {
			setBusy(false);
		}
	};
	const save = () => {
		const entry = props.entry;
		const d = draft();
		if (entry && d) void persist(diffDegree(entry.defaults, d), "Ο τίτλος αποθηκεύτηκε");
	};
	const reset = () => {
		const d = draft();
		if (!d || !window.confirm("Να χαθούν οι αλλαγές και ο τίτλος να πάρει ξανά τα στοιχεία του πρακτικού, του δελτίου και του Μαθητολογίου;")) return;
		// The birth place is not in the register: it stays.
		void persist(d.birth_place.trim() ? { birth_place: d.birth_place } : {}, "Ο τίτλος επανήλθε στα στοιχεία του πρακτικού και του δελτίου");
	};

	const setGrade = (key: "parts" | "grades", i: number, field: "subject" | "grade", value: string) =>
		set(
			key,
			draft()![key].map((g, j) => (j === i ? { ...g, [field]: value } : g)),
		);

	return (
		<Dialog
			open={!!props.entry}
			onClose={close}
			labelledBy={TITLE_ID}
			closeOnBackdrop={false}
			backdropClass="modal fixed z-5000 inset-0 grid h-full w-full bg-black/35 p-4 backdrop-blur-[3px] dark:bg-black/60"
			class="relative flex max-h-[94vh] w-[min(1400px,97vw)] flex-col place-self-center overflow-hidden rounded-2xl bg-surface text-ink shadow-2xl shadow-black/25 ring-1 ring-black/5 focus-visible:outline-hidden max-sm:max-h-[90dvh]">
			<Show when={draft() && props.entry}>
				<header class="flex items-center gap-3 border-b border-line px-6 py-4 max-sm:px-4">
					<Icon name="star" class="text-2xl text-accent-ink" />
					<div class="grid min-w-0 flex-1">
						<h2 id={TITLE_ID} class="truncate font-anaktoria text-2xl">
							{props.entry!.defaults.name}
						</h2>
						<p class={hintClass}>
							{DEGREE_KIND_LABELS[props.entry!.kind]} · {props.entry!.department_label}
						</p>
					</div>
					<DialogCloseButton class="size-9 shrink-0 text-lg" onClick={close} />
				</header>

				<div class="grid min-h-0 flex-1 gap-6 overflow-y-auto px-6 py-5 max-sm:px-4 xl:grid-cols-[minmax(0,1fr)_auto]">
					<form
						class="grid content-start gap-4"
						onSubmit={(e) => {
							e.preventDefault();
							save();
						}}>
						<Show when={props.entry!.warnings.length + gaps().length > 0}>
							<div class="grid gap-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
								<p class="font-bold">Ελέγξτε πριν την εκτύπωση:</p>
								<ul class="list-disc pl-5">
									<For each={[...gaps(), ...props.entry!.warnings]}>{(w) => <li>{w}</li>}</For>
								</ul>
							</div>
						</Show>
						<p class={hintClass}>
							Το όνομα, ο πατέρας, η ημερομηνία γέννησης, οι βαθμοί των μαθημάτων και ο Ειδικός Καθηγητής έρχονται από το «Δελτίο Υποψηφίου». Ο
							βαθμός, η επιτροπή, η απόφαση και ο εκπρόσωπος από το «Πρακτικό απολυτηρίων». Διορθώστε τα καλύτερα εκεί: ό,τι αλλάξει εδώ ισχύει
							μόνο για τον τίτλο.
						</p>

						<div class="grid gap-3 sm:grid-cols-2">
							<label class={labelClass}>
								Αριθμός τίτλου
								<input class={fieldClass} inputmode="numeric" value={number()} onInput={(e) => setNumber(e.currentTarget.value)} />
								<Show when={props.nextNumber}>
									<span class={`${hintClass} font-normal`}>Επόμενος ελεύθερος: {props.nextNumber}</span>
								</Show>
							</label>
							<label class={labelClass}>
								Φύλο
								<select
									class={fieldClass}
									value={draft()!.gender}
									onChange={(e) => {
										const gender = e.currentTarget.value === "F" ? "F" : "M";
										setDraft((d) => (d ? { ...d, gender, narrative: regenderDegree(d.narrative, gender) } : d));
									}}>
									<option value="M">Άνδρας («Ὁ», «ἄξιος»)</option>
									<option value="F">Γυναίκα («Ἡ», «ἀξία»)</option>
								</select>
							</label>
							<TextField label="Ονοματεπώνυμο" value={draft()!.name} onInput={(v) => set("name", v)} polytonic />
							<TextField
								label="Όνομα πατρός (γενική)"
								value={draft()!.father}
								onInput={(v) => set("father", v)}
								polytonic
								hint="Τυπώνεται «τοῦ …»: γράψτε το στη γενική."
							/>
							<TextField
								label="Τόπος γέννησης"
								value={draft()!.birth_place}
								onInput={(v) => set("birth_place", v)}
								polytonic
								hint="Τυπώνεται «ἐγεννήθη εἰς …»: π.χ. «Ἀθήνας», «Ἀμαρούσιον Ἀττικῆς». Έρχεται από το Μαθητολόγιο στην αιτιατική: ελέγξτε τον. Οι επόμενοι τίτλοι του μαθητή τον παίρνουν από εδώ."
							/>
							<TextField
								label="Γέννηση (μετά τον τόπο)"
								value={draft()!.birth_when}
								onInput={(v) => set("birth_when", v)}
								hint="«τὸ ἔτος 1990» ή «τὴν 13-05-1990»."
							/>
						</div>

						<TextArea label="Κείμενο (κάτω από το όνομα)" value={draft()!.narrative} onInput={(v) => set("narrative", v)} rows={9} />

						<div class="grid gap-3 sm:grid-cols-2">
							<label class={labelClass}>
								Τίτλος
								<textarea class={fieldClass} rows={2} value={draft()!.title} onInput={(e) => set("title", e.currentTarget.value)} />
								<span class={`${hintClass} font-normal`}>Μια νέα γραμμή εδώ αλλάζει γραμμή και στον τίτλο.</span>
							</label>
							<TextField label="Βαθμός («ΜΕ ΤΟΝ ΒΑΘΜΟ …»)" value={draft()!.grade} onInput={(v) => set("grade", v)} />
						</div>

						<Show when={props.entry!.class_id === 0}>
							<fieldset class="grid gap-2">
								<legend class="text-sm font-semibold">Μέρη της εξέτασης</legend>
								<p class={hintClass}>
									Παίρνουν τον βαθμό του πρακτικού. Όταν το «Πρακτικό» και το «Θεωρητικό» πήραν διαφορετικό βαθμό, γράψτε εδώ τον βαθμό του
									καθενός: το μέρος που δεν αλλάξατε ακολουθεί τον βαθμό του πρακτικού.
								</p>
								<Index each={draft()!.parts}>
									{(part, i) => (
										<div class="flex gap-2">
											<input
												class={fieldClass}
												aria-label="Μέρος"
												value={part().subject}
												onInput={(e) => setGrade("parts", i, "subject", e.currentTarget.value)}
											/>
											<input
												class={`${fieldClass} max-w-48`}
												aria-label={`Βαθμός: ${part().subject}`}
												value={part().grade}
												onInput={(e) => setGrade("parts", i, "grade", e.currentTarget.value)}
											/>
										</div>
									)}
								</Index>
							</fieldset>
							<TextField label="Πριν τα μαθήματα" value={draft()!.grades_intro} onInput={(v) => set("grades_intro", v)} />
						</Show>

						<fieldset class="grid gap-2">
							<legend class="text-sm font-semibold">Μαθήματα και βαθμοί</legend>
							<Index each={draft()!.grades}>
								{(grade, i) => (
									<div class="flex gap-2">
										<input
											class={fieldClass}
											aria-label="Μάθημα"
											value={grade().subject}
											onInput={(e) => setGrade("grades", i, "subject", e.currentTarget.value)}
										/>
										<input
											class={`${fieldClass} max-w-48`}
											aria-label={`Βαθμός: ${grade().subject}`}
											value={grade().grade}
											onInput={(e) => setGrade("grades", i, "grade", e.currentTarget.value)}
										/>
										<button
											type="button"
											class={iconButton}
											aria-label={`Αφαίρεση: ${grade().subject}`}
											title="Αφαίρεση μαθήματος"
											onClick={() =>
												set(
													"grades",
													draft()!.grades.filter((_, j) => j !== i),
												)
											}>
											<Icon name="trash" />
										</button>
									</div>
								)}
							</Index>
							<div class="flex flex-wrap gap-2">
								<button
									type="button"
									class={secondaryButtonClass}
									onClick={() => set("grades", [...draft()!.grades, { subject: "", grade: draft()!.grade }])}>
									<Icon name="plus" />
									Μάθημα
								</button>
								<button
									type="button"
									class={secondaryButtonClass}
									disabled={!draft()!.grade.trim()}
									onClick={() => {
										const word = subjectGrade(props.entry!.class_id, draft()!.grade);
										set(
											"grades",
											draft()!.grades.map((g) => ({ ...g, grade: word })),
										);
									}}>
									Όλα με τον βαθμό του τίτλου
								</button>
							</div>
						</fieldset>

						<fieldset class="grid gap-3">
							<legend class="text-sm font-semibold">Η εξεταστική επιτροπή (υπογράφουν)</legend>
							<div class="grid gap-3 sm:grid-cols-2">
								<TextField
									label="Ο Διευθυντής και Πρόεδρος"
									value={draft()!.president.name}
									onInput={(v) => set("president", { ...draft()!.president, name: v })}
									polytonic
								/>
								<TextField
									label="Ειδικός Καθηγητής"
									value={draft()!.teacher.name}
									onInput={(v) => set("teacher", { ...draft()!.teacher, name: v })}
									polytonic
								/>
							</div>
							<TextField label="Τίτλος του Ειδικού Καθηγητή" value={draft()!.teacher_label} onInput={(v) => set("teacher_label", v)} />
							<div class="grid gap-2">
								<span class="text-sm font-semibold">Τα μέλη</span>
								<Index each={draft()!.members}>
									{(member, i) => (
										<div class="flex gap-2">
											<input
												class={fieldClass}
												aria-label={`Μέλος ${i + 1}`}
												value={member().name}
												onInput={(e) =>
													set(
														"members",
														draft()!.members.map((m, j) => (j === i ? { ...m, name: e.currentTarget.value } : m)),
													)
												}
											/>
											<button
												type="button"
												class={iconButton}
												aria-label={`Αφαίρεση: ${member().name}`}
												title="Αφαίρεση μέλους"
												onClick={() =>
													set(
														"members",
														draft()!.members.filter((_, j) => j !== i),
													)
												}>
												<Icon name="trash" />
											</button>
										</div>
									)}
								</Index>
								<button
									type="button"
									class={`${secondaryButtonClass} w-fit`}
									onClick={() => set("members", [...draft()!.members, { name: "", teacher_id: null }])}>
									<Icon name="plus" />
									Μέλος
								</button>
							</div>
						</fieldset>
						<p class={hintClass}>Με **διπλούς αστερίσκους** γύρω από λέξεις του κειμένου, αυτές τυπώνονται με έντονα γράμματα.</p>
					</form>

					<div class="grid content-start gap-2">
						<PaperPreview scale={0.62} watch={() => JSON.stringify([draft(), number()])} ref={(el) => (preview = el)}>
							<DegreePaper
								degree={draft()!}
								number={parseNumber(number()) ?? null}
								classId={props.entry!.class_id}
								options={props.options}
								signers={props.signers}
								stamp={props.stamp}
							/>
						</PaperPreview>
					</div>
				</div>

				<footer class="flex flex-wrap items-center justify-end gap-3 border-t border-line px-6 py-4 max-sm:px-4">
					<Show when={Object.keys(props.entry!.overrides).some((k) => k !== "birth_place")}>
						<button type="button" class={`${secondaryButtonClass} mr-auto`} disabled={busy()} onClick={reset}>
							<Icon name="undo" />
							Επαναφορά από πρακτικό και δελτίο
						</button>
					</Show>
					<button type="button" class={secondaryButtonClass} disabled={busy()} onClick={close}>
						Κλείσιμο
					</button>
					<DocumentActions
						papers={() => papersIn(preview)}
						title={degreeDocument(props.entry!, props.schoolYear).title}
						email={degreeDocument(props.entry!, props.schoolYear).email}
						emailBlocked={changed() ? "Αποθηκεύστε πρώτα τις αλλαγές" : undefined}
						disabled={busy()}
					/>
					<button type="button" class={primaryButtonClass} disabled={busy() || !dirty()} onClick={save}>
						<Icon name="check" />
						Αποθήκευση
					</button>
				</footer>
			</Show>
		</Dialog>
	);
}
