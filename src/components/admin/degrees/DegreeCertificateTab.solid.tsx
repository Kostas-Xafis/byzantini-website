import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import { editsOf, todayIso, withEdits } from "@lib/documents/certificates";
import { DEGREE_KIND_LABELS, buildDegreeCertificate, mergeDegree, regenderDegree, type DegreeCertificate } from "@lib/documents/degrees";
import type { APIResponse } from "@routes/index.client";
import { useSearchParams } from "@solidjs/router";
import { For, Show, createEffect, createMemo, createResource, createSignal, on } from "solid-js";
import DocumentActions from "../documents/DocumentActions.solid";
import { papersIn } from "../documents/documentPdf.client";
import { PanelCard, hintClass, primaryButtonClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import CertificateEditor, { DateField, PaperPreview, TextArea, TextField, fieldClass, labelClass } from "../voithimata/CertificateEditor.solid";
import { DegreeCertificatePaper } from "../voithimata/CertificatePaper.solid";
import { openCertificatesPrint } from "../voithimata/certificatePrint";
import { defaultExamYear, examYearOptions } from "./DegreesTab.solid";

/**
 * «Βεβαίωση πτυχίου» tab of «Έγγραφα Σχολής» (every admin): what the families ask for while a title waits for the
 * ministry's stamp. The pupils are the ones with a title in a school year's «Πρακτικά απολυτηρίων» (`Degrees.list`, the
 * same titles as the «Πτυχία και Διπλώματα» tab, with their edits); `?year=&title=<key>` opens one (the titles' list
 * links here). The text is computed from the title and its Πρακτικό (lib/documents/degrees.ts), corrected in the editor
 * and printed through the certificates' print page. Nothing is stored.
 */

type ListData = APIResponse["Degrees.list"];
type Entry = ListData["degrees"][number];

export default function DegreeCertificateTab() {
	const [params, setParams] = useSearchParams<{ year?: string; title?: string }>();
	const year = () => (params.year && /^\d{4}-\d{4}$/.test(params.year) ? params.year : defaultExamYear());
	const [data] = createResource(year, async (y): Promise<ListData | null> => {
		try {
			const res = await apiCall("Degrees.list", { UrlArgs: { year: y } });
			return "data" in res ? res.data : null;
		} catch (error) {
			toast.error(error, { title: "Αποτυχία φόρτωσης των τίτλων" });
			return null;
		}
	});

	const [query, setQuery] = createSignal("");
	const [edits, setEdits] = createSignal<Partial<DegreeCertificate>>({});
	const [editing, setEditing] = createSignal(false);
	/** Bumped by «Επαναφορά»: the date field keeps what it was given first, so it is remounted. */
	const [formVersion, setFormVersion] = createSignal(0);

	const entry = () => data()?.degrees.find((d) => d.key === params.title) ?? null;
	const matches = createMemo(() => {
		const words = query().toLocaleLowerCase("el").normalize("NFD").replace(/[̀-ͯ]/g, "").split(/\s+/).filter(Boolean);
		const plain = (text: string) => text.toLocaleLowerCase("el").normalize("NFD").replace(/[̀-ͯ]/g, "");
		return (data()?.degrees ?? []).filter((d) => {
			const text = plain(`${mergeDegree(d.defaults, d.overrides).name} ${d.department_label}`);
			return words.every((w) => text.includes(w));
		});
	});

	// Another title: the corrections were for the other text.
	createEffect(on(entry, () => setEdits({}), { defer: true }));

	const built = createMemo(() => {
		const e = entry();
		if (!e) return null;
		return buildDegreeCertificate({
			degree: mergeDegree(e.defaults, e.overrides),
			kind: e.kind,
			classId: e.class_id === 0 ? 0 : 1,
			instrumentId: e.instrument_id,
			instrumentName: e.department_label,
			schoolYear: year(),
			examDate: e.exam_date,
			decision: e.decision,
			today: todayIso(),
		});
	});
	const certificate = () => (built() ? withEdits(built()!.certificate, edits()) : null);
	const set = <K extends keyof DegreeCertificate>(key: K, value: DegreeCertificate[K]) => {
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
		const e = entry();
		return {
			title: `Βεβαίωση πτυχίου, ${certificate()?.name ?? ""}`,
			email: e
				? ({
						kind: "degree_certificate",
						pupil_id: e.pupil_id,
						class_id: e.class_id,
						instrument_id: e.instrument_id,
						school_year: year(),
						exam_kind: e.kind,
					} as const)
				: null,
		};
	};
	let preview: HTMLDivElement | undefined;

	const print = () => {
		const c = certificate();
		const e = entry();
		const { title, email } = pdfInfo();
		if (!c || !e || !email) return;
		openCertificatesPrint({
			title,
			director: data()?.director ?? null,
			stamp: data()?.stamp ?? "",
			pages: [{ kind: "degree", classId: e.class_id, certificate: c, title, email }],
		});
	};

	const paper = () => (
		<DegreeCertificatePaper certificate={certificate()!} classId={entry()?.class_id ?? 0} director={data()?.director ?? null} stamp={data()?.stamp ?? ""} />
	);

	const label = (e: Entry) => `${DEGREE_KIND_LABELS[e.kind]} ${e.department_label}`;

	return (
		<PanelCard
			icon="file-text"
			title="Βεβαίωση πτυχίου"
			description="Για όσους πήραν πτυχίο ή δίπλωμα και περιμένουν τον τίτλο θεωρημένο από το Υπουργείο. Στοιχεία από τον τίτλο και το «Πρακτικό απολυτηρίων».">
			<Show
				when={entry()}
				fallback={
					<div class="grid gap-3">
						<div class="flex flex-wrap items-end gap-3">
							<label class={`${labelClass} w-fit`}>
								Σχολικό έτος εξετάσεων
								<select class={fieldClass} value={year()} onChange={(e) => setParams({ year: e.currentTarget.value, title: undefined })}>
									<For each={examYearOptions()}>{(y) => <option value={y}>{y}</option>}</For>
								</select>
							</label>
							<label class={`${labelClass} min-w-60 flex-1`}>
								Αναζήτηση
								<input
									class={fieldClass}
									type="search"
									placeholder="Όνομα ή τμήμα"
									value={query()}
									onInput={(e) => setQuery(e.currentTarget.value)}
								/>
							</label>
						</div>
						<Show when={!data.loading} fallback={<p class={hintClass}>Φόρτωση…</p>}>
							<Show
								when={matches().length > 0}
								fallback={
									<p class={hintClass}>
										{(data()?.degrees.length ?? 0) === 0
											? `Δεν υπάρχουν τίτλοι του ${year()}: οι τίτλοι προκύπτουν από τους υποψηφίους του «Πρακτικού απολυτηρίων».`
											: "Δεν βρέθηκε τίτλος."}
									</p>
								}>
								<ul class="grid divide-y divide-line overflow-hidden rounded-lg border border-line">
									<For each={matches()}>
										{(d) => (
											<li>
												<button
													type="button"
													class="flex w-full flex-wrap items-baseline gap-x-3 px-3 py-2 text-left hover:bg-accent-soft"
													onClick={() => setParams({ year: year(), title: d.key })}>
													<span class="w-16 shrink-0 font-semibold tabular-nums text-ink-muted">{d.number ?? "-"}</span>
													<span class="font-semibold">{mergeDegree(d.defaults, d.overrides).name}</span>
													<span class={`${hintClass} ml-auto`}>{label(d)}</span>
												</button>
											</li>
										)}
									</For>
								</ul>
							</Show>
						</Show>
					</div>
				}>
				{(e) => (
					<div class="grid gap-4">
						<div class="flex flex-wrap items-center gap-3 rounded-xl bg-surface-muted px-4 py-3">
							<Icon name="student" class="text-xl text-accent-ink" />
							<div class="grid min-w-0 flex-1">
								<span class="font-semibold">{mergeDegree(e().defaults, e().overrides).name}</span>
								<span class={hintClass}>
									{label(e())} · {year()}
									{e().number ? ` · αρ. τίτλου ${e().number}` : ""}
								</span>
							</div>
							<button type="button" class={secondaryButtonClass} onClick={() => setParams({ title: undefined })}>
								<Icon name="search" />
								Άλλος τίτλος
							</button>
						</div>

						<Show when={!data()?.director}>
							<p class="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
								Δεν έχει οριστεί ο Διευθυντής που υπογράφει: ορίστε τον στις «Υπογραφές και αποφάσεις».
							</p>
						</Show>
						<Show when={(built()?.warnings.length ?? 0) > 0}>
							<ul class="grid list-disc gap-0.5 pl-5 text-sm text-amber-800 dark:text-amber-200">
								<For each={built()!.warnings}>{(w) => <li>{w}</li>}</For>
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
							<button type="button" class="w-fit cursor-zoom-in rounded-md" aria-label="Άνοιγμα για διόρθωση" onClick={() => setEditing(true)}>
								<PaperPreview scale={0.45} watch={() => JSON.stringify(certificate())} ref={(el) => (preview = el)}>
									{paper()}
								</PaperPreview>
							</button>
						</Show>

						<CertificateEditor
							open={editing() && !!certificate()}
							title={mergeDegree(e().defaults, e().overrides).name}
							subtitle={`Βεβαίωση πτυχίου · ${label(e())}`}
							warnings={built()?.warnings ?? []}
							edited={Object.keys(edits()).length > 0}
							onReset={reset}
							onPrint={print}
							document={pdfInfo()}
							onClose={() => setEditing(false)}
							watch={() => JSON.stringify(certificate())}
							paper={paper()}>
							<Show when={certificate()}>
								{(c) => (
									<div class="grid gap-4">
										<div class="grid gap-3 sm:grid-cols-2">
											<Show when={formVersion() + 1} keyed>
												<DateField
													label="Ημερομηνία βεβαίωσης"
													name="degree-certificate-date"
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
											<label class={labelClass}>
												Φύλο
												<select
													class={fieldClass}
													value={c().gender}
													onChange={(ev) => {
														const gender = ev.currentTarget.value === "F" ? "F" : "M";
														set("gender", gender);
														set("text", regenderDegree(c().text, gender));
													}}>
													<option value="M">Άνδρας («ὁ», «Περατώσας»)</option>
													<option value="F">Γυναίκα («ἡ», «Περατώσασα»)</option>
												</select>
											</label>
										</div>
										<TextArea label="Κείμενο (μετά το όνομα)" value={c().text} onInput={(v) => set("text", v)} rows={8} />
									</div>
								)}
							</Show>
						</CertificateEditor>
					</div>
				)}
			</Show>
		</PanelCard>
	);
}
