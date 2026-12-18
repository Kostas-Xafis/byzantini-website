import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import {
	buildStudyCertificate,
	departmentId,
	editsOf,
	pupilDepartments,
	studyClosingsOf,
	studyYears,
	todayIso,
	withEdits,
	type ClosingChoice,
	type StudyCertificate,
	type StudyVariant,
} from "@lib/documents/certificates";
import { classYearLabel } from "@lib/classYears";
import { currentSchoolYear } from "@lib/pupils/years";
import type { APIResponse } from "@routes/index.client";
import { useSearchParams } from "@solidjs/router";
import { For, Index, Show, createEffect, createMemo, createResource, createSignal, on } from "solid-js";
import DocumentActions from "../documents/DocumentActions.solid";
import { papersIn } from "../documents/documentPdf.client";
import { PanelCard, hintClass, primaryButtonClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import CertificateEditor, { DateField, GenderField, PaperPreview, TextArea, TextField, fieldClass, labelClass } from "./CertificateEditor.solid";
import { StudyCertificatePaper } from "./CertificatePaper.solid";
import { openCertificatesPrint } from "./certificatePrint";
import PupilPicker from "./PupilPicker.solid";

/**
 * «Βεβαίωση σπουδών» tab of the «Βοηθήματα» page: one pupil (`?pupil=<id>`, also the Μαθητολόγιο card's button), one
 * department, either the years at the school (`history`: how the pupil came in, the years table, a closing line) or
 * the enrollment of one school year (`year`). Computed from the register (lib/documents/certificates.ts), corrected in
 * the editor, printed on the letterhead with the principal's signature and the stamp. Nothing is stored.
 */

type PupilData = APIResponse["Certificates.pupil"];

export const VARIANT_LABELS: Record<StudyVariant, string> = {
	history: "Ιστορικό φοίτησης (έτη και τάξεις)",
	year: "Εγγραφή για ένα σχολικό έτος",
};

export default function StudyCertificateTab() {
	const [params, setParams] = useSearchParams<{ pupil?: string }>();
	const pupilId = () => {
		const id = Number(params.pupil);
		return Number.isInteger(id) && id > 0 ? id : null;
	};
	const [data] = createResource(pupilId, async (id): Promise<PupilData | null> => {
		try {
			const res = await apiCall("Certificates.pupil", { UrlArgs: { id } });
			return "data" in res ? res.data : null;
		} catch (error) {
			toast.error(error, { title: "Αποτυχία φόρτωσης του μαθητή" });
			return null;
		}
	});

	const departments = createMemo(() => (data() ? pupilDepartments(data()!.enrollments, data()!.instruments) : []));
	const [departmentKey, setDepartmentKey] = createSignal("");
	const [variant, setVariant] = createSignal<StudyVariant>("history");
	const [year, setYear] = createSignal("");
	const [edits, setEdits] = createSignal<Partial<StudyCertificate>>({});
	const [editing, setEditing] = createSignal(false);
	/** Bumped by «Επαναφορά»: the date field keeps what it was given first, so it is remounted. */
	const [formVersion, setFormVersion] = createSignal(0);

	const department = () => departments().find((d) => departmentId(d.class_id, d.instrument_id) === departmentKey()) ?? departments()[0];
	const years = () => {
		const d = department();
		return d && data() ? studyYears({ classId: d.class_id, instrumentId: d.instrument_id, enrollments: data()!.enrollments }) : [];
	};

	// Another pupil: the first department, the history, no corrections.
	createEffect(
		on(data, () => {
			setDepartmentKey(departments()[0] ? departmentId(departments()[0]!.class_id, departments()[0]!.instrument_id) : "");
			setVariant("history");
			setEdits({});
		}),
	);
	// Another department: its latest year for the one-year certificate.
	createEffect(on(department, () => setYear(years()[0] ?? "")));
	// Another department, kind or year: the corrections were for the other text.
	createEffect(on([department, variant, year], () => setEdits({}), { defer: true }));

	const built = createMemo(() => {
		const d = department();
		const pupil = data();
		if (!d || !pupil) return null;
		return buildStudyCertificate({
			variant: variant(),
			year: year() || undefined,
			classId: d.class_id,
			instrumentId: d.instrument_id,
			instrumentName: d.label,
			pupil: pupil.pupil,
			enrollments: pupil.enrollments,
			decisions: pupil.decisions,
			today: todayIso(),
			currentYear: currentSchoolYear(),
		});
	});
	const certificate = () => (built() ? withEdits(built()!.certificate, edits()) : null);
	/** What to check; «διαλέξτε την Τελευταία πρόταση» goes once a last line is there. */
	const warnings = () => (built()?.warnings ?? []).filter((w) => !(w.includes("«Τελευταία πρόταση»") && certificate()?.closing.trim()));
	/** The endings that fit the department's last year (the history only): the secretariat picks when the register cannot tell. */
	const closings = createMemo(() => {
		const d = department();
		const pupil = data();
		if (!d || !pupil || variant() !== "history") return null;
		return studyClosingsOf({
			classId: d.class_id,
			instrumentId: d.instrument_id,
			enrollments: pupil.enrollments,
			pupil: pupil.pupil,
			currentYear: currentSchoolYear(),
		});
	});
	const set = <K extends keyof StudyCertificate>(key: K, value: StudyCertificate[K]) => {
		const defaults = built()?.certificate;
		const current = certificate();
		if (defaults && current) setEdits(editsOf(defaults, { ...current, [key]: value }));
	};
	const reset = () => {
		setEdits({});
		setFormVersion((v) => v + 1);
	};

	/** The PDF's name and the pupil it can be emailed to. */
	const pdfInfo = () => {
		const d = department();
		const pupil = data()?.pupil;
		return {
			title: pupil ? `Βεβαίωση σπουδών, ${pupil.last_name} ${pupil.first_name}` : "Βεβαίωση σπουδών",
			email: pupil && d ? ({ kind: "study", pupil_id: pupil.id, class_id: d.class_id, instrument_id: d.instrument_id, school_year: "" } as const) : null,
		};
	};
	let preview: HTMLDivElement | undefined;

	const print = () => {
		const c = certificate();
		const d = department();
		const pupil = data();
		const { title, email } = pdfInfo();
		if (!c || !d || !pupil || !email) return;
		openCertificatesPrint({
			title,
			director: pupil.director,
			stamp: pupil.stamp,
			pages: [{ kind: "study", classId: d.class_id, certificate: c, title, email }],
		});
	};

	const paper = () => (
		<StudyCertificatePaper
			certificate={certificate()!}
			classId={department()?.class_id ?? 0}
			director={data()?.director ?? null}
			stamp={data()?.stamp ?? ""}
		/>
	);

	/** The pupil's enrollments in this department, for the summary line. */
	const departmentRows = () => {
		const d = department();
		return (data()?.enrollments ?? [])
			.filter((e) => d && e.class_id === d.class_id && (d.class_id === 0 || e.instrument_id === d.instrument_id))
			.map((e) => `${e.registration_year} ${classYearLabel(e.class_year, e.evaluation)}`);
	};

	return (
		<PanelCard
			icon="certificate"
			title="Βεβαίωση σπουδών"
			description="Τα έτη φοίτησης ενός μαθητή σε ένα τμήμα, όπως τα έχει το Μαθητολόγιο, με την υπογραφή του Διευθυντή και τη σφραγίδα.">
			<Show when={pupilId()} fallback={<PupilPicker onPick={(id) => setParams({ pupil: String(id) })} />}>
				<Show when={!data.loading} fallback={<p class={hintClass}>Φόρτωση…</p>}>
					<Show when={data()} fallback={<p class={hintClass}>Ο μαθητής δεν βρέθηκε.</p>}>
						{(pupil) => (
							<div class="grid gap-4">
								<div class="flex flex-wrap items-center gap-3 rounded-xl bg-surface-muted px-4 py-3">
									<Icon name="student" class="text-xl text-accent-ink" />
									<div class="grid min-w-0 flex-1">
										<span class="font-semibold">
											{pupil().pupil.last_name} {pupil().pupil.first_name}
										</span>
										<span class={hintClass}>ΑΜ {pupil().pupil.am ?? "-"}</span>
									</div>
									<a class={secondaryButtonClass} href={`/admin/pupils?pupil=${pupil().pupil.id}`}>
										<Icon name="external-link" />
										Μαθητολόγιο
									</a>
									<button type="button" class={secondaryButtonClass} onClick={() => setParams({ pupil: undefined })}>
										<Icon name="search" />
										Άλλος μαθητής
									</button>
								</div>

								<Show
									when={departments().length > 0}
									fallback={<p class={hintClass}>Ο μαθητής δεν έχει εγγραφές στη Βυζαντινή ή στην Παραδοσιακή Μουσική.</p>}>
									<div class="grid gap-3 sm:grid-cols-2">
										<label class={labelClass}>
											Τμήμα
											<select class={fieldClass} value={departmentKey()} onChange={(e) => setDepartmentKey(e.currentTarget.value)}>
												<For each={departments()}>
													{(d) => <option value={departmentId(d.class_id, d.instrument_id)}>{d.label}</option>}
												</For>
											</select>
										</label>
										<label class={labelClass}>
											Είδος
											<select class={fieldClass} value={variant()} onChange={(e) => setVariant(e.currentTarget.value as StudyVariant)}>
												<For each={Object.entries(VARIANT_LABELS)}>{([value, label]) => <option value={value}>{label}</option>}</For>
											</select>
										</label>
										<Show when={(closings()?.choices.length ?? 0) > 1}>
											<ClosingPicker
												choices={closings()!.choices}
												closing={certificate()?.closing ?? ""}
												onPick={(text) => set("closing", text)}
											/>
										</Show>
										<Show when={variant() === "year"}>
											<label class={labelClass}>
												Σχολικό έτος
												<select class={fieldClass} value={year()} onChange={(e) => setYear(e.currentTarget.value)}>
													<For each={years()}>{(y) => <option value={y}>{y}</option>}</For>
												</select>
											</label>
										</Show>
									</div>
									<p class={hintClass}>Εγγραφές του τμήματος: {departmentRows().join(" · ") || "-"}</p>

									<Show when={!pupil().director}>
										<p class="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
											Δεν έχει οριστεί ο Διευθυντής που υπογράφει: ορίστε τον στις «Υπογραφές και αποφάσεις».
										</p>
									</Show>
									<Show when={warnings().length > 0}>
										<ul class="grid list-disc gap-0.5 pl-5 text-sm text-amber-800 dark:text-amber-200">
											<For each={warnings()}>{(w) => <li>{w}</li>}</For>
										</ul>
									</Show>

									<div class="flex flex-wrap gap-3">
										<button type="button" class={secondaryButtonClass} onClick={() => setEditing(true)}>
											<Icon name="edit" />
											Προεπισκόπηση και διόρθωση
										</button>
										<DocumentActions papers={() => papersIn(preview)} title={pdfInfo().title} email={pdfInfo().email} />
										<button type="button" class={primaryButtonClass} onClick={print}>
											<Icon name="printer" />
											Εκτύπωση
										</button>
										<Show when={Object.keys(edits()).length > 0}>
											<span class={`${hintClass} self-center`}>Με διορθώσεις</span>
										</Show>
									</div>

									<Show when={certificate()}>
										<button
											type="button"
											class="w-fit cursor-zoom-in rounded-md"
											aria-label="Άνοιγμα για διόρθωση"
											onClick={() => setEditing(true)}>
											<PaperPreview scale={0.45} watch={() => JSON.stringify(certificate())} ref={(el) => (preview = el)}>
												{paper()}
											</PaperPreview>
										</button>
									</Show>
								</Show>

								<CertificateEditor
									open={editing() && !!certificate()}
									title={`${pupil().pupil.last_name} ${pupil().pupil.first_name}`}
									subtitle={`Βεβαίωση σπουδών · ${department()?.label ?? ""}`}
									warnings={warnings()}
									edited={Object.keys(edits()).length > 0}
									onReset={reset}
									onPrint={print}
									document={pdfInfo()}
									onClose={() => setEditing(false)}
									watch={() => JSON.stringify(certificate())}
									paper={paper()}>
									<StudyFields certificate={certificate()!} set={set} version={formVersion()} />
								</CertificateEditor>
							</div>
						)}
					</Show>
				</Show>
			</Show>
		</PanelCard>
	);
}

/** «Τελευταία πρόταση»: how the certificate ends (promoted to the next class, stays in it, …); its text stays editable. */
function ClosingPicker(props: { choices: ClosingChoice[]; closing: string; onPick: (text: string) => void }) {
	const chosen = () => props.choices.find((c) => c.text === props.closing.trim())?.id ?? (props.closing.trim() ? "custom" : "");
	return (
		<label class={labelClass}>
			Τελευταία πρόταση
			<select
				class={`${fieldClass} ${chosen() ? "" : "ring-2 ring-amber-500"}`}
				value={chosen()}
				onChange={(e) => {
					const choice = props.choices.find((c) => c.id === e.currentTarget.value);
					if (choice) props.onPick(choice.text);
				}}>
				<Show when={!chosen()}>
					<option value="">Διαλέξτε…</option>
				</Show>
				<For each={props.choices}>{(c) => <option value={c.id}>{c.label}</option>}</For>
				<Show when={chosen() === "custom"}>
					<option value="custom">Δική σας διατύπωση</option>
				</Show>
			</select>
			<Show when={props.closing.trim()}>
				<span class={`font-normal ${hintClass}`}>{props.closing}</span>
			</Show>
		</label>
	);
}

function StudyFields(props: {
	certificate: StudyCertificate;
	set: <K extends keyof StudyCertificate>(key: K, value: StudyCertificate[K]) => void;
	version: number;
}) {
	const c = () => props.certificate;
	const setRow = (i: number, field: "year" | "level", value: string) =>
		props.set(
			"rows",
			c().rows.map((r, j) => (j === i ? { ...r, [field]: value } : r)),
		);
	return (
		<div class="grid gap-4">
			<div class="grid gap-3 sm:grid-cols-2">
				<Show when={props.version + 1} keyed>
					<DateField label="Ημερομηνία βεβαίωσης" name="certificate-date" value={c().date} onChange={(iso) => props.set("date", iso)} />
				</Show>
				<TextField label="Τίτλος" value={c().title} onInput={(v) => props.set("title", v)} />
				<TextField label="Ονοματεπώνυμο" value={c().name} onInput={(v) => props.set("name", v)} polytonic />
				<TextField
					label="Όνομα πατρός (γενική)"
					value={c().father}
					onInput={(v) => props.set("father", v)}
					polytonic
					hint="Τυπώνεται «τοῦ …»: γράψτε το στη γενική."
				/>
				<GenderField value={c().gender} onChange={(v) => props.set("gender", v)} />
				<TextField label="Αριθμός Μητρώου" value={c().am} onInput={(v) => props.set("am", v)} />
			</div>
			<TextArea label="Κείμενο (μετά το όνομα)" value={c().text} onInput={(v) => props.set("text", v)} rows={5} />
			<TextField label="Πριν τον πίνακα" value={c().table_intro} onInput={(v) => props.set("table_intro", v)} />
			<fieldset class="grid gap-2">
				<legend class="text-sm font-semibold">Έτη φοίτησης (πίνακας)</legend>
				<Index each={c().rows}>
					{(row, i) => (
						<div class="flex gap-2">
							<input class={fieldClass} aria-label="Σχολικό έτος" value={row().year} onInput={(e) => setRow(i, "year", e.currentTarget.value)} />
							<input
								class={fieldClass}
								aria-label="Έτος σπουδής"
								value={row().level}
								onInput={(e) => setRow(i, "level", e.currentTarget.value)}
							/>
							<button
								type="button"
								class="grid size-9 shrink-0 place-items-center rounded-lg border border-line text-ink-muted hover:bg-accent-soft hover:text-accent-ink"
								aria-label="Αφαίρεση γραμμής"
								title="Αφαίρεση γραμμής"
								onClick={() =>
									props.set(
										"rows",
										c().rows.filter((_, j) => j !== i),
									)
								}>
								<Icon name="trash" />
							</button>
						</div>
					)}
				</Index>
				<button type="button" class={secondaryButtonClass} onClick={() => props.set("rows", [...c().rows, { year: "", level: "" }])}>
					<Icon name="plus" />
					Γραμμή
				</button>
			</fieldset>
			<TextField label="Μετά τον πίνακα" value={c().closing} onInput={(v) => props.set("closing", v)} polytonic />
		</div>
	);
}
