import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import { classYearLabel } from "@lib/classYears";
import {
	buildPlacementCertificate,
	departmentId,
	editsOf,
	pupilPlacements,
	todayIso,
	withEdits,
	type Built,
	type PlacementCertificate,
} from "@lib/documents/certificates";
import { currentSchoolYear, schoolYearOf } from "@lib/pupils/years";
import type { APIResponse } from "@routes/index.client";
import { useSearchParams } from "@solidjs/router";
import { For, Show, createEffect, createMemo, createResource, createSignal, on } from "solid-js";
import { PanelCard, hintClass, primaryButtonClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import CertificateEditor, { DateField, GenderField, TextField, fieldClass, labelClass } from "./CertificateEditor.solid";
import { PlacementCertificatePaper } from "./CertificatePaper.solid";
import { openCertificatesPrint, type PrintPage } from "./certificatePrint";
import PupilPicker from "./PupilPicker.solid";

/**
 * «Βεβαίωση κατάταξης» tab of the «Βοηθήματα» page: the pupils placed by one school year's κατατακτήριες, one
 * certificate each (lib/documents/certificates.ts), printed one by one or all together (one page each).
 *
 * - The year's exam day is stored (`Certificates.savePlacementDate`); the ministry decision comes from the «Δελτία
 *   Υποψηφίων» settings and the issue date defaults to the exam day: both can be changed for this print only.
 * - The list holds the enrollments marked «Κατάταξη» (none ticked at first) and, on request, the first enrollments of a
 *   department above its starting class without that mark (the register's older years; not ticked).
 * - A pupil picked by name (or `?pupil=<id>` from the Μαθητολόγιο card) shows their placements, and any other of their
 *   enrollments can be used when the register lacks the mark.
 */

type Placements = APIResponse["Certificates.placements"];
type Row = Placements["rows"][number];
type PupilData = APIResponse["Certificates.pupil"];

/** One certificate per pupil and department (the class too: a Βυζαντινή row and a theory-only Παραδοσιακή row both have instrument 0). */
const rowKey = (row: Pick<Row, "pupil" | "class_id" | "instrument_id">) => `${row.pupil.id}:${departmentId(row.class_id, row.instrument_id)}`;

const yearOptions = () => {
	const start = Number(currentSchoolYear().slice(0, 4));
	return Array.from({ length: start - 2015 + 1 }, (_, i) => schoolYearOf(start - i));
};

export default function PlacementCertificateTab() {
	const [params, setParams] = useSearchParams<{ pupil?: string }>();
	const [year, setYear] = createSignal(currentSchoolYear());
	const [data] = createResource(year, async (y): Promise<Placements | null> => {
		try {
			const res = await apiCall("Certificates.placements", { UrlArgs: { year: y } });
			return "data" in res ? res.data : null;
		} catch (error) {
			toast.error(error, { title: "Αποτυχία φόρτωσης των κατατάξεων" });
			return null;
		}
	});

	// What this print uses: the exam day (stored with «Αποθήκευση»), the decision and the issue date (this print only).
	const [examDate, setExamDate] = createSignal("");
	const [storedExamDate, setStoredExamDate] = createSignal("");
	const [decision, setDecision] = createSignal("");
	const [issueDate, setIssueDate] = createSignal("");
	const [extras, setExtras] = createSignal<Row[]>([]);
	const [selected, setSelected] = createSignal<Set<string>>(new Set());
	const [showInferred, setShowInferred] = createSignal(false);
	const [edits, setEdits] = createSignal<Record<string, Partial<PlacementCertificate>>>({});
	const [editingKey, setEditingKey] = createSignal<string | null>(null);
	const [formVersion, setFormVersion] = createSignal(0);
	const [savingDate, setSavingDate] = createSignal(false);
	/** A pupil's certificate to open once their year has loaded. */
	const [pending, setPending] = createSignal<Row | null>(null);

	// A new year's list: its stored exam day and decision, the marked ones ticked, no corrections.
	createEffect(
		on(data, (loaded) => {
			if (!loaded) return;
			setExamDate(loaded.exam_date);
			setStoredExamDate(loaded.exam_date);
			setDecision(loaded.decision);
			setIssueDate("");
			setEdits({});
			setShowInferred(false);
			const wanted = pending();
			const extra = wanted && wanted.class_year && !loaded.rows.some((r) => rowKey(r) === rowKey(wanted)) ? [wanted] : [];
			setExtras(extra);
			// Nothing is ticked by itself: the secretariat picks whom to print (only a pupil asked for by name is ticked).
			setSelected(new Set(wanted ? [rowKey(wanted)] : []));
			if (wanted) {
				if (!wanted.flagged && loaded.rows.some((r) => rowKey(r) === rowKey(wanted))) setShowInferred(true);
				setEditingKey(rowKey(wanted));
				setPending(null);
			}
		}),
	);

	const rows = () => [...(data()?.rows ?? []), ...extras()];
	const flaggedRows = () => rows().filter((r) => r.flagged || extras().includes(r));
	const inferredRows = () => rows().filter((r) => !r.flagged && !extras().includes(r));
	const visibleRows = () => (showInferred() ? rows() : flaggedRows());

	const builtOf = (row: Row): Built<PlacementCertificate> => {
		const built = buildPlacementCertificate({
			schoolYear: year(),
			classId: row.class_id === 0 ? 0 : 1,
			instrumentId: row.instrument_id,
			instrumentName: row.instrument_name,
			classYear: row.class_year,
			pupil: row.pupil,
			examDate: examDate(),
			decision: decision(),
			today: todayIso(),
		});
		if (issueDate()) built.certificate.date = issueDate();
		return built;
	};
	const certificateOf = (row: Row) => withEdits(builtOf(row).certificate, edits()[rowKey(row)]);
	/** The PDF's name and the pupil it can be emailed to. */
	const documentOf = (row: Row) => ({
		title: `Βεβαίωση κατάταξης, ${row.pupil.last_name} ${row.pupil.first_name}`,
		email: { kind: "placement", pupil_id: row.pupil.id, class_id: row.class_id, instrument_id: row.instrument_id, school_year: year() } as const,
	});
	const pageOf = (row: Row): PrintPage => ({ kind: "placement", classId: row.class_id, certificate: certificateOf(row), ...documentOf(row) });

	const editingRow = () => rows().find((r) => rowKey(r) === editingKey()) ?? null;
	const editingBuilt = createMemo(() => (editingRow() ? builtOf(editingRow()!) : null));
	const editingCertificate = () => (editingRow() ? certificateOf(editingRow()!) : null);
	const set = <K extends keyof PlacementCertificate>(key: K, value: PlacementCertificate[K]) => {
		const row = editingRow();
		const defaults = editingBuilt()?.certificate;
		if (!row || !defaults) return;
		setEdits((all) => ({ ...all, [rowKey(row)]: editsOf(defaults, { ...certificateOf(row), [key]: value }) }));
	};
	const editedKeys = () =>
		new Set(
			Object.entries(edits())
				.filter(([, e]) => Object.keys(e).length > 0)
				.map(([key]) => key),
		);

	const print = (which: Row[]) => {
		if (which.length === 0) return toast.warning("Επιλέξτε τουλάχιστον έναν μαθητή");
		openCertificatesPrint({
			title: which.length === 1 ? documentOf(which[0]!).title : `Βεβαιώσεις κατάταξης ${year()}`,
			director: data()?.director ?? null,
			stamp: data()?.stamp ?? "",
			pages: which.map(pageOf),
		});
	};

	const toggle = (key: string, on: boolean) =>
		setSelected((current) => {
			const next = new Set(current);
			if (on) next.add(key);
			else next.delete(key);
			return next;
		});
	const allVisibleSelected = () => visibleRows().length > 0 && visibleRows().every((r) => selected().has(rowKey(r)));

	const saveExamDate = async () => {
		setSavingDate(true);
		try {
			await apiCall("Certificates.savePlacementDate", { RequestObject: { school_year: year(), date: examDate() } });
			toast.success(examDate() ? "Η ημερομηνία των κατατακτηρίων αποθηκεύτηκε" : "Η ημερομηνία των κατατακτηρίων διαγράφηκε");
			// The list stays as it is (ticks, corrections): only the stored day changed.
			setStoredExamDate(examDate());
		} catch (error) {
			toast.error(error, { title: "Αποτυχία αποθήκευσης" });
		} finally {
			setSavingDate(false);
		}
	};

	/* ---- a pupil picked by name, or from the Μαθητολόγιο (`?pupil=`) ---- */

	const pupilId = () => {
		const id = Number(params.pupil);
		return Number.isInteger(id) && id > 0 ? id : null;
	};
	const [pupil] = createResource(pupilId, async (id): Promise<PupilData | null> => {
		try {
			const res = await apiCall("Certificates.pupil", { UrlArgs: { id } });
			return "data" in res ? res.data : null;
		} catch (error) {
			toast.error(error, { title: "Αποτυχία φόρτωσης του μαθητή" });
			return null;
		}
	});
	const rowFor = (p: PupilData, e: { class_id: number; instrument_id: number; class_year: string; flagged: boolean }): Row => ({
		pupil: p.pupil,
		class_id: e.class_id,
		instrument_id: e.class_id === 0 ? 0 : e.instrument_id,
		instrument_name: e.class_id === 0 ? "Βυζαντινή Μουσική" : (p.instruments[String(e.instrument_id)] ?? "Παραδοσιακή Μουσική"),
		class_year: e.class_year,
		flagged: e.flagged,
	});
	const pupilPlaced = () => (pupil() ? pupilPlacements(pupil()!.pupil, pupil()!.enrollments) : []);
	/** The pupil's other enrollments with a class (Βυζαντινή, Παραδοσιακή), for a placement the register does not mark. */
	const pupilOthers = () => {
		const p = pupil();
		if (!p) return [];
		const placed = new Set(pupilPlaced().map((x) => `${x.registration_year}|${departmentId(x.class_id, x.instrument_id)}`));
		return p.enrollments
			.filter(
				(e) =>
					(e.class_id === 0 || e.class_id === 1) &&
					e.class_year &&
					!placed.has(`${e.registration_year}|${departmentId(e.class_id, e.instrument_id)}`),
			)
			.sort((a, b) => b.registration_year.localeCompare(a.registration_year));
	};
	const open = (registrationYear: string, row: Row) => {
		if (registrationYear === year() && data()) {
			if (!rows().some((r) => rowKey(r) === rowKey(row))) setExtras((list) => [...list, row]);
			// The pupil asked for is ticked for «Εκτύπωση επιλεγμένων».
			toggle(rowKey(row), true);
			if (!row.flagged && inferredRows().some((r) => rowKey(r) === rowKey(row))) setShowInferred(true);
			setEditingKey(rowKey(row));
			return;
		}
		setPending(row);
		setYear(registrationYear);
	};
	// From the Μαθητολόγιο: the pupil's latest placement opens by itself.
	createEffect(
		on(pupil, (p) => {
			const latest = pupilPlaced().at(-1);
			if (p && latest) open(latest.registration_year, rowFor(p, latest));
		}),
	);

	return (
		<PanelCard
			icon="graduation-cap"
			title="Βεβαίωση κατάταξης"
			description="Για τους μαθητές που κατατάχθηκαν με τις κατατακτήριες εξετάσεις ενός σχολικού έτους: μία σελίδα ο καθένας.">
			<div class="grid gap-4">
				<label class={`${labelClass} max-w-60`}>
					Σχολικό έτος κατατακτηρίων
					<select class={fieldClass} value={year()} onChange={(e) => setYear(e.currentTarget.value)}>
						<For each={yearOptions()}>{(y) => <option value={y}>{y}</option>}</For>
					</select>
				</label>

				<Show when={data()} keyed>
					{(loaded) => (
						<div class="grid gap-3 rounded-xl bg-surface-muted p-4">
							<div class="flex flex-wrap items-end gap-3">
								<DateField
									label="Ημερομηνία εξετάσεων"
									name="placement-exam-date"
									value={loaded.exam_date}
									onChange={setExamDate}
									class="w-44"
								/>
								<button
									type="button"
									class={secondaryButtonClass}
									disabled={savingDate() || examDate() === storedExamDate()}
									onClick={saveExamDate}>
									<Icon name="check" />
									Αποθήκευση
								</button>
								<Show when={!examDate()}>
									<span class="text-sm font-semibold text-amber-700 dark:text-amber-300">Συμπληρώστε την ημερομηνία των εξετάσεων</span>
								</Show>
							</div>
							<div class="grid gap-3 sm:grid-cols-2">
								<TextField
									label="Υπουργική απόφαση"
									value={decision()}
									onInput={setDecision}
									hint="Από τις «Υπογραφές και αποφάσεις». Η αλλαγή εδώ ισχύει μόνο για αυτή την εκτύπωση."
								/>
								<DateField label="Ημερομηνία βεβαιώσεων (κενή: των εξετάσεων)" name="placement-issue-date" value="" onChange={setIssueDate} />
							</div>
							<Show when={!loaded.director}>
								<p class="text-sm text-amber-800 dark:text-amber-200">
									Δεν έχει οριστεί ο Διευθυντής που υπογράφει: ορίστε τον στις «Υπογραφές και αποφάσεις».
								</p>
							</Show>
						</div>
					)}
				</Show>

				<PupilPicker label="Βεβαίωση για συγκεκριμένο μαθητή" onPick={(id) => setParams({ pupil: String(id) })} />
				<Show when={pupilId() ? pupil() : null}>
					{(p) => (
						<div class="grid gap-2 rounded-xl border border-line p-4">
							<div class="flex flex-wrap items-center gap-3">
								<Icon name="student" class="text-xl text-accent-ink" />
								<span class="flex-1 font-semibold">
									{p().pupil.last_name} {p().pupil.first_name} · ΑΜ {p().pupil.am ?? "-"}
								</span>
								<button type="button" class={secondaryButtonClass} onClick={() => setParams({ pupil: undefined })}>
									<Icon name="close" />
									Κλείσιμο
								</button>
							</div>
							<Show when={pupilPlaced().length > 0} fallback={<p class={hintClass}>Το Μαθητολόγιο δεν έχει κατάταξη για αυτόν τον μαθητή.</p>}>
								<For each={pupilPlaced()}>
									{(x) => (
										<button
											type="button"
											class="flex flex-wrap items-baseline gap-x-3 rounded-lg px-3 py-2 text-left hover:bg-accent-soft"
											onClick={() => open(x.registration_year, rowFor(p(), x))}>
											<span class="font-semibold tabular-nums">{x.registration_year}</span>
											<span>{rowFor(p(), x).instrument_name}</span>
											<span>{x.class_year}</span>
											<span class={hintClass}>{x.flagged ? "σημειωμένη «Κατάταξη»" : "πρώτη εγγραφή σε μεγαλύτερη τάξη"}</span>
										</button>
									)}
								</For>
							</Show>
							<Show when={pupilOthers().length > 0}>
								<details class="text-sm">
									<summary class="cursor-pointer font-semibold">Βεβαίωση από άλλη εγγραφή του μαθητή</summary>
									<div class="mt-2 grid gap-1">
										<For each={pupilOthers()}>
											{(e) => (
												<button
													type="button"
													class="flex flex-wrap items-baseline gap-x-3 rounded-lg px-3 py-1.5 text-left hover:bg-accent-soft"
													onClick={() => open(e.registration_year, rowFor(p(), { ...e, flagged: false }))}>
													<span class="font-semibold tabular-nums">{e.registration_year}</span>
													<span>{rowFor(p(), { ...e, flagged: false }).instrument_name}</span>
													<span>{e.class_year}</span>
												</button>
											)}
										</For>
									</div>
								</details>
							</Show>
						</div>
					)}
				</Show>

				<Show when={!data.loading} fallback={<p class={hintClass}>Φόρτωση…</p>}>
					<div class="flex flex-wrap items-center gap-3">
						<h3 class="flex-1 font-semibold">
							Κατατάχθηκαν το {year()} ({flaggedRows().length})
						</h3>
						<label class="flex items-center gap-2 text-sm font-semibold">
							<input
								type="checkbox"
								class="size-4 accent-red-800"
								checked={allVisibleSelected()}
								onChange={(e) => {
									for (const r of visibleRows()) toggle(rowKey(r), e.currentTarget.checked);
								}}
							/>
							Όλοι
						</label>
						<button
							type="button"
							class={primaryButtonClass}
							disabled={selected().size === 0}
							onClick={() => print(rows().filter((r) => selected().has(rowKey(r))))}>
							<Icon name="printer" />
							Εκτύπωση επιλεγμένων ({rows().filter((r) => selected().has(rowKey(r))).length})
						</button>
					</div>

					<Show when={visibleRows().length > 0} fallback={<p class={hintClass}>Δεν υπάρχουν εγγραφές με «Κατάταξη» για το {year()}.</p>}>
						<ul class="grid divide-y divide-line overflow-hidden rounded-xl border border-line">
							<For each={visibleRows()}>
								{(row) => (
									<li
										class="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2"
										classList={{ "bg-accent-soft": editingKey() === rowKey(row) }}>
										<input
											type="checkbox"
											class="size-4 accent-red-800"
											aria-label={`Επιλογή: ${row.pupil.last_name} ${row.pupil.first_name}`}
											checked={selected().has(rowKey(row))}
											onChange={(e) => toggle(rowKey(row), e.currentTarget.checked)}
										/>
										<span class="w-12 font-semibold tabular-nums text-ink-muted">{row.pupil.am ?? "-"}</span>
										<span class="min-w-40 flex-1 font-semibold">
											{row.pupil.last_name} {row.pupil.first_name}
										</span>
										<span class="text-sm">
											{row.instrument_name} · {classYearLabel(row.class_year)}
										</span>
										<Show when={!row.flagged}>
											<span class="rounded-full bg-amber-100 px-2 text-xs font-semibold text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">
												χωρίς «Κατάταξη»
											</span>
										</Show>
										<Show when={editedKeys().has(rowKey(row))}>
											<span class={`${hintClass} text-xs`}>με διορθώσεις</span>
										</Show>
										<span class="ml-auto flex gap-2">
											<button type="button" class={secondaryButtonClass} onClick={() => setEditingKey(rowKey(row))}>
												<Icon name="edit" />
												Προβολή
											</button>
											<button
												type="button"
												class={secondaryButtonClass}
												aria-label={`Εκτύπωση: ${row.pupil.last_name} ${row.pupil.first_name}`}
												title="Εκτύπωση"
												onClick={() => print([row])}>
												<Icon name="printer" />
											</button>
										</span>
									</li>
								)}
							</For>
						</ul>
					</Show>

					<Show when={inferredRows().length > 0}>
						<div class="grid gap-1">
							<button type="button" class={`${secondaryButtonClass}`} onClick={() => setShowInferred((v) => !v)}>
								<Icon name={showInferred() ? "eye-off" : "eye"} />
								{showInferred() ? "Απόκρυψη" : "Εμφάνιση"} {inferredRows().length} εγγραφών χωρίς «Κατάταξη»
							</button>
							<p class={hintClass}>
								Μαθητές που ξεκίνησαν το τμήμα το {year()} σε μεγαλύτερη τάξη από την πρώτη, χωρίς σημείωση «Κατάταξη» στο Μαθητολόγιο (π.χ. έτη
								πριν μπει η σημείωση). Ελέγξτε τους πριν τους επιλέξετε.
							</p>
						</div>
					</Show>
					<Show when={(data()?.pending ?? 0) > 0}>
						<p class={hintClass}>{data()!.pending} εγγραφές του έτους περιμένουν ακόμα κατάταξη (χωρίς τάξη): ορίστε την τάξη στο Μαθητολόγιο.</p>
					</Show>
				</Show>
			</div>

			<CertificateEditor
				open={!!editingRow()}
				title={editingRow() ? `${editingRow()!.pupil.last_name} ${editingRow()!.pupil.first_name}` : ""}
				subtitle={editingRow() ? `Βεβαίωση κατάταξης ${year()} · ${editingRow()!.instrument_name}` : ""}
				warnings={editingBuilt()?.warnings ?? []}
				edited={!!editingKey() && editedKeys().has(editingKey()!)}
				onReset={() => {
					setEdits((all) => ({ ...all, [editingKey()!]: {} }));
					setFormVersion((v) => v + 1);
				}}
				onPrint={() => editingRow() && print([editingRow()!])}
				document={editingRow() ? documentOf(editingRow()!) : { title: "Βεβαίωση κατάταξης", email: null }}
				onClose={() => setEditingKey(null)}
				watch={() => JSON.stringify(editingCertificate())}
				paper={
					<Show when={editingCertificate()}>
						<PlacementCertificatePaper
							certificate={editingCertificate()!}
							classId={editingRow()?.class_id ?? 0}
							director={data()?.director ?? null}
							stamp={data()?.stamp ?? ""}
						/>
					</Show>
				}>
				<Show when={editingCertificate()}>
					{(c) => (
						<div class="grid gap-3 sm:grid-cols-2">
							<Show when={`${editingKey()}:${formVersion()}`} keyed>
								<DateField
									label="Ημερομηνία βεβαίωσης"
									name="placement-certificate-date"
									value={c().date}
									onChange={(iso) => set("date", iso)}
								/>
							</Show>
							<TextField label="Τίτλος" value={c().title} onInput={(v) => set("title", v)} />
							<TextField label="Ονοματεπώνυμο" value={c().name} onInput={(v) => set("name", v)} polytonic />
							<TextField
								label="Όνομα πατρός (γενική)"
								value={c().father}
								onInput={(v) => set("father", v)}
								polytonic
								hint="Τυπώνεται «τοῦ …»: γράψτε το στη γενική."
							/>
							<GenderField value={c().gender} onChange={(v) => set("gender", v)} />
							<Show when={`${editingKey()}:${formVersion()}`} keyed>
								<DateField
									label="Ημερομηνία εξετάσεων"
									name="placement-certificate-exam-date"
									value={c().exam_date}
									onChange={(iso) => set("exam_date", iso)}
								/>
							</Show>
							<TextField label="Υπουργική απόφαση" value={c().decision} onInput={(v) => set("decision", v)} />
							<TextField label="Υπουργείο (γενική)" value={c().ministry} onInput={(v) => set("ministry", v)} />
							<div class="sm:col-span-2">
								<TextField
									label="Κατετάγη…"
									value={c().placed}
									onInput={(v) => set("placed", v)}
									polytonic
									hint="Π.χ. «στὸ **Δ΄ Ἔτος** τῆς Βυζαντινῆς Μουσικῆς»."
								/>
							</div>
						</div>
					)}
				</Show>
			</CertificateEditor>
		</PanelCard>
	);
}
