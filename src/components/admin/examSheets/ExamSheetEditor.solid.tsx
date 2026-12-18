import Icon from "@components/other/Icon.solid";
import Dialog, { DialogCloseButton } from "@components/other/Dialog.solid";
import { apiCall } from "@hooks/apiCall";
import { diffSheet, mergeSheet, type ExamKind, type Sheet, type SheetBatch, type SheetOverrides } from "@lib/examSheets/build";
import { toPolytonic } from "@lib/examSheets/polytonic";
import { DEFAULT_GRADE } from "@lib/examSheets/text";
import type { APIResponse } from "@routes/index.client";
import { For, Index, Show, createEffect, createSignal, on, onCleanup } from "solid-js";
import DocumentActions from "../documents/DocumentActions.solid";
import { papersIn } from "../documents/documentPdf.client";
import { hintClass, primaryButtonClass, secondaryButtonClass } from "../Panel.solid";
import type { SheetDocument } from "../documents/PrintShell.solid";
import { toast } from "../toast";
import ExamSheetPaper, { signerName, type Signer } from "./ExamSheetPaper.solid";

/**
 * «Επεξεργασία δελτίου»: every field of one sheet, pre-filled from the register, with the A4 page beside it as it will
 * print. «Αποθήκευση» stores only what differs from the register; «Επαναφορά» drops the edits but
 * keeps the candidate ticked (or not).
 */

export type SheetEntry = APIResponse["ExamSheets.list"]["sheets"][number];

/** The PDF's name of one sheet and the candidate it can be emailed to (the editor and the print page). */
export const sheetDocument = (entry: SheetEntry, kind: ExamKind, schoolYear: string): SheetDocument => ({
	title: `Δελτίο Υποψηφίου ${schoolYear}, ${mergeSheet(entry.defaults, entry.overrides).name}`,
	email: {
		kind: "exam_sheet",
		pupil_id: entry.pupil_id,
		class_id: entry.class_id,
		instrument_id: entry.instrument_id,
		school_year: schoolYear,
		exam_kind: kind,
	},
});

type Props = {
	entry: SheetEntry | null;
	batch: SheetBatch;
	kind: ExamKind;
	schoolYear: string;
	signers: Signer[];
	directorId: number | null;
	stamp: string;
	onClose: () => void;
	onSaved: (key: string, overrides: SheetOverrides) => void;
};

const TITLE_ID = "exam-sheet-editor-title";
const field = "w-full rounded-lg border border-line bg-surface-muted px-3 py-2 text-ink focus:outline-hidden focus:ring-2 focus:ring-accent-ink/40";
const labelClass = "grid gap-1 text-sm font-semibold";
const iconButton =
	"grid size-9 shrink-0 place-items-center rounded-lg border border-line text-ink-muted hover:text-accent-ink hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent-ink";
const PREVIEW_SCALE = 0.62;
const UNSAVED = "Αποθηκεύστε πρώτα τις αλλαγές";

/** "περατώσας" ↔ "περατώσασα" in the narrative when the gender changes (the only gendered word of the texts). */
function regender(narrative: string, gender: "M" | "F") {
	return gender === "F" ? narrative.replace(/([Ππ])ερατώσας(?!α)/g, "$1ερατώσασα") : narrative.replace(/([Ππ])ερατώσασα/g, "$1ερατώσας");
}

export default function ExamSheetEditor(props: Props) {
	const [draft, setDraft] = createSignal<Sheet | null>(null);
	const [busy, setBusy] = createSignal(false);
	const [overflows, setOverflows] = createSignal(false);
	let preview!: HTMLDivElement;

	createEffect(
		on(
			() => props.entry,
			(entry) => setDraft(entry ? mergeSheet(entry.defaults, entry.overrides) : null),
		),
	);

	const set = <K extends keyof Sheet>(key: K, value: Sheet[K]) => setDraft((d) => (d ? { ...d, [key]: value } : d));
	const dirty = () => {
		const entry = props.entry;
		const d = draft();
		return !!entry && !!d && JSON.stringify(diffSheet(entry.defaults, d)) !== JSON.stringify(entry.overrides);
	};

	// Does the page still fit on one A4? The paper hides what does not; tell the secretariat.
	createEffect(
		on(draft, () => {
			// After the paper's own fit (ExamSheetPaper shrinks the text first): two frames later.
			let frame = requestAnimationFrame(() => {
				frame = requestAnimationFrame(() => {
					const paper = preview?.querySelector<HTMLElement>(".exam-sheet");
					setOverflows(!!paper && paper.scrollHeight > paper.clientHeight + 1);
				});
			});
			onCleanup(() => cancelAnimationFrame(frame));
		}),
	);

	const close = () => {
		if (dirty() && !window.confirm("Οι αλλαγές δεν έχουν αποθηκευτεί. Κλείσιμο χωρίς αποθήκευση;")) return;
		props.onClose();
	};

	/** Sends `overrides`; `stored` is what the sheet's overrides are afterwards. */
	const persist = async (overrides: SheetOverrides, stored: SheetOverrides, message: string) => {
		const entry = props.entry;
		if (!entry) return;
		setBusy(true);
		try {
			await apiCall("ExamSheets.save", {
				RequestObject: { school_year: props.schoolYear, kind: props.kind, pupil_id: entry.pupil_id, instrument_id: entry.instrument_id, overrides },
			});
			props.onSaved(entry.key, stored);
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
		if (!entry || !d) return;
		const diff = diffSheet(entry.defaults, d);
		// Always with `included`: without it the server keeps the stored one.
		void persist({ ...diff, included: d.included }, diff, "Το δελτίο αποθηκεύτηκε");
	};
	const reset = () => {
		const entry = props.entry;
		if (!entry || !window.confirm("Να χαθούν οι αλλαγές και το δελτίο να πάρει ξανά τα στοιχεία του Μαθητολογίου;")) return;
		// Whether the candidate sits the exam is not an edit: the server keeps it, and so does the list.
		void persist({}, entry.overrides.included ? { included: true } : {}, "Το δελτίο επανήλθε στα στοιχεία του Μαθητολογίου");
	};

	const PolytonicButton = (p: { value: string; onApply: (v: string) => void }) => (
		<button
			type="button"
			class={iconButton}
			title="Μετατροπή σε πολυτονικό"
			aria-label="Μετατροπή σε πολυτονικό"
			onClick={() => p.onApply(toPolytonic(p.value))}>
			<span class="font-bold" aria-hidden="true">
				ἀ
			</span>
		</button>
	);

	const sortedSigners = () => [...props.signers].sort((a, b) => Number(a.former) - Number(b.former) || a.fullname.localeCompare(b.fullname, "el"));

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
					<Icon name="certificate" class="text-2xl text-accent-ink" />
					<div class="grid min-w-0 flex-1">
						<h2 id={TITLE_ID} class="truncate font-anaktoria text-2xl">
							{props.entry!.defaults.name}
						</h2>
						<p class={hintClass}>{props.entry!.department_label}</p>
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
						<Show when={props.entry!.warnings.length > 0}>
							<div class="grid gap-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
								<p class="font-bold">Ελέγξτε πριν την εκτύπωση:</p>
								<ul class="list-disc pl-5">
									<For each={props.entry!.warnings}>{(w) => <li>{w}</li>}</For>
								</ul>
							</div>
						</Show>

						<div class="grid gap-3 sm:grid-cols-2">
							<label class={labelClass}>
								Ονοματεπώνυμο
								<span class="flex gap-2">
									<input class={field} value={draft()!.name} onInput={(e) => set("name", e.currentTarget.value)} />
									<PolytonicButton value={draft()!.name} onApply={(v) => set("name", v)} />
								</span>
							</label>
							<label class={labelClass}>
								Όνομα πατρός
								<span class="flex gap-2">
									<input class={field} value={draft()!.father} onInput={(e) => set("father", e.currentTarget.value)} />
									<PolytonicButton value={draft()!.father} onApply={(v) => set("father", v)} />
								</span>
							</label>
							<label class={labelClass}>
								Ημερομηνία γέννησης (ηη-μμ-εεεε)
								<input class={field} value={draft()!.birth_date} onInput={(e) => set("birth_date", e.currentTarget.value)} />
							</label>
							<label class={labelClass}>
								Φύλο υποψηφίου
								<select
									class={field}
									value={draft()!.gender}
									onChange={(e) => {
										const gender = e.currentTarget.value === "F" ? "F" : "M";
										setDraft((d) => (d ? { ...d, gender, narrative: regender(d.narrative, gender) } : d));
									}}>
									<option value="M">Άνδρας («περατώσας»)</option>
									<option value="F">Γυναίκα («περατώσασα»)</option>
								</select>
							</label>
							<label class={labelClass}>
								Αριθμός Μητρώου
								<input class={field} value={draft()!.am} onInput={(e) => set("am", e.currentTarget.value)} />
							</label>
							<Show when={props.entry!.class_id !== 0}>
								<label class={labelClass}>
									Τμήμα (γενική πτώση: «Τμῆμα …»)
									<input class={field} value={draft()!.department} onInput={(e) => set("department", e.currentTarget.value)} />
								</label>
							</Show>
						</div>

						<label class={labelClass}>
							Εκπαιδευτικό ίδρυμα φοίτησης
							<input class={field} value={draft()!.institution} onInput={(e) => set("institution", e.currentTarget.value)} />
						</label>

						<fieldset class="grid gap-2">
							<legend class="text-sm font-semibold">Έτη φοίτησης (πίνακας)</legend>
							<Index each={draft()!.rows}>
								{(row, i) => (
									<div class="flex gap-2">
										<input
											class={field}
											aria-label="Σχολικό έτος"
											value={row().year}
											onInput={(e) =>
												set(
													"rows",
													draft()!.rows.map((r, j) => (j === i ? { ...r, year: e.currentTarget.value } : r)),
												)
											}
										/>
										<input
											class={field}
											aria-label="Έτος σπουδής"
											value={row().level}
											onInput={(e) =>
												set(
													"rows",
													draft()!.rows.map((r, j) => (j === i ? { ...r, level: e.currentTarget.value } : r)),
												)
											}
										/>
										<button
											type="button"
											class={iconButton}
											aria-label="Αφαίρεση γραμμής"
											title="Αφαίρεση γραμμής"
											onClick={() =>
												set(
													"rows",
													draft()!.rows.filter((_, j) => j !== i),
												)
											}>
											<Icon name="trash" />
										</button>
									</div>
								)}
							</Index>
							<button
								type="button"
								class={secondaryButtonClass}
								onClick={() => {
									const rows = draft()!.rows;
									set("rows", [{ year: "", level: "" }, ...rows]);
								}}>
								<Icon name="plus" />
								Γραμμή στην αρχή (π.χ. έτος σε άλλη σχολή)
							</button>
						</fieldset>

						<label class={labelClass}>
							Κείμενο
							<span class="flex gap-2">
								<textarea class={`${field} min-h-36`} value={draft()!.narrative} onInput={(e) => set("narrative", e.currentTarget.value)} />
								<PolytonicButton value={draft()!.narrative} onApply={(v) => set("narrative", v)} />
							</span>
						</label>

						<fieldset class="grid gap-2">
							<legend class="text-sm font-semibold">Βαθμολογία</legend>
							<input
								class={field}
								aria-label="Τίτλος βαθμολογίας"
								value={draft()!.grades_title}
								onInput={(e) => set("grades_title", e.currentTarget.value)}
							/>
							<Index each={draft()!.grades}>
								{(grade, i) => (
									<div class="flex gap-2">
										<input
											class={field}
											aria-label="Μάθημα"
											value={grade().subject}
											onInput={(e) =>
												set(
													"grades",
													draft()!.grades.map((g, j) => (j === i ? { ...g, subject: e.currentTarget.value } : g)),
												)
											}
										/>
										<input
											class={`${field} max-w-44`}
											aria-label={`Βαθμός: ${grade().subject}`}
											value={grade().grade}
											onInput={(e) =>
												set(
													"grades",
													draft()!.grades.map((g, j) => (j === i ? { ...g, grade: e.currentTarget.value } : g)),
												)
											}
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
									onClick={() => set("grades", [...draft()!.grades, { subject: "", grade: DEFAULT_GRADE }])}>
									<Icon name="plus" />
									Μάθημα
								</button>
								<button
									type="button"
									class={secondaryButtonClass}
									onClick={() =>
										set(
											"grades",
											draft()!.grades.map((g) => ({ ...g, grade: DEFAULT_GRADE })),
										)
									}>
									Όλα «{DEFAULT_GRADE}»
								</button>
							</div>
						</fieldset>

						<label class={labelClass}>
							Υπογράφει ως Ειδικός Καθηγητής
							<select
								class={field}
								value={draft()!.teacher_id ?? ""}
								onChange={(e) => set("teacher_id", e.currentTarget.value ? Number(e.currentTarget.value) : null)}>
								<option value="">(κανείς: κενή υπογραφή)</option>
								<For each={sortedSigners()}>
									{(s) => (
										<option value={s.id}>
											{signerName(s)}
											{s.signature ? "" : " (χωρίς υπογραφή)"}
											{s.former ? " (πρώην)" : ""}
										</option>
									)}
								</For>
							</select>
						</label>

						<label class="flex items-center gap-2 text-sm font-semibold">
							<input
								type="checkbox"
								class="size-4 accent-red-800"
								checked={draft()!.included}
								onChange={(e) => set("included", e.currentTarget.checked)}
							/>
							Συμμετέχει στις εξετάσεις (τυπώνεται)
						</label>
					</form>

					<div class="grid content-start gap-2">
						<Show when={overflows()}>
							<p class="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-semibold text-red-900 dark:border-red-700 dark:bg-red-950/40 dark:text-red-100">
								Το δελτίο δεν χωράει σε μία σελίδα: συντομεύστε το κείμενο ή τη βαθμολογία.
							</p>
						</Show>
						<div
							ref={preview}
							class="overflow-hidden rounded-md shadow-lg ring-1 ring-black/10"
							style={{ width: `calc(210mm * ${PREVIEW_SCALE})`, height: `calc(297mm * ${PREVIEW_SCALE})` }}
							aria-label="Προεπισκόπηση δελτίου">
							<div style={{ transform: `scale(${PREVIEW_SCALE})`, "transform-origin": "top left" }}>
								<ExamSheetPaper
									sheet={draft()!}
									batch={props.batch}
									kind={props.kind}
									schoolYear={props.schoolYear}
									classId={props.entry!.class_id}
									signers={props.signers}
									directorId={props.directorId}
									stamp={props.stamp}
								/>
							</div>
						</div>
					</div>
				</div>

				<footer class="flex flex-wrap items-center justify-end gap-3 border-t border-line px-6 py-4 max-sm:px-4">
					<Show when={Object.keys(props.entry!.overrides).length > 0}>
						<button type="button" class={`${secondaryButtonClass} mr-auto`} disabled={busy()} onClick={reset}>
							<Icon name="undo" />
							Επαναφορά από το Μαθητολόγιο
						</button>
					</Show>
					<button type="button" class={secondaryButtonClass} disabled={busy()} onClick={close}>
						Κλείσιμο
					</button>
					<DocumentActions
						papers={() => papersIn(preview)}
						title={sheetDocument(props.entry!, props.kind, props.schoolYear).title}
						email={sheetDocument(props.entry!, props.kind, props.schoolYear).email}
						emailBlocked={dirty() ? UNSAVED : undefined}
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
