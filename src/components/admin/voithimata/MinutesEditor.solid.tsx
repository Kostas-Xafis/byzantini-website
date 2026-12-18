import DateInput from "@components/input/DateInput.solid";
import Dialog, { DialogCloseButton } from "@components/other/Dialog.solid";
import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import {
	NAME_ORDERS,
	NAME_ORDER_LABELS,
	PRESIDENT_ROLE,
	accusativeName,
	candidateEntry,
	committeeName,
	entryKey,
	entryName,
	memberRole,
	placementMemberRole,
	sectionLetter,
	signedName,
	sortEntries,
	type CommitteeMember,
	type MinutesCandidate,
	type MinutesDoc,
	type MinutesEntry,
} from "@lib/documents/minutes";
import type { APIResponse } from "@routes/index.client";
import { parseDayMonthYear } from "@utilities/forms";
import { For, Index, Show, createEffect, createSignal, on, type JSX } from "solid-js";
import DocumentActions from "../documents/DocumentActions.solid";
import { papersIn } from "../documents/documentPdf.client";
import { hintClass, primaryButtonClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import MinutesPaper from "./MinutesPaper.solid";

/**
 * «Πρακτικό απολυτηρίων» editor: the exam day, the committee, the ministry's representative and the candidates, with the
 * pages beside it as they will print (split into pages as on paper). Opens on a new Πρακτικό (pre-filled by
 * `newMinutes`) or a stored one; «Αποθήκευση» stores it whole.
 */

type ListData = APIResponse["ExamMinutes.list"];
type Teacher = ListData["teachers"][number];

type Props = {
	/** The Πρακτικό being edited (id null = new); null = closed. */
	open: { id: number | null; doc: MinutesDoc } | null;
	data: ListData;
	departmentLabel: string;
	onClose: () => void;
	onSaved: () => void;
};

const TITLE_ID = "minutes-editor-title";
const field = "w-full rounded-lg border border-line bg-surface-muted px-3 py-2 text-ink focus:outline-hidden focus:ring-2 focus:ring-accent-ink/40";
const labelClass = "grid gap-1 text-sm font-semibold";
const iconButton =
	"grid size-9 shrink-0 place-items-center rounded-lg border border-line text-ink-muted hover:text-accent-ink hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent-ink disabled:opacity-40 disabled:pointer-events-none";
const legendClass = "font-anaktoria text-xl";
const PREVIEW_SCALE = 0.5;

/** `yyyy-mm-dd` ↔ local-midnight timestamp, for the shared ηη/μμ/εεεε date field. */
const isoToTime = (iso: string) => {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
	return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : 0;
};
const dateToIso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const move = <T,>(list: T[], from: number, to: number) => {
	if (to < 0 || to >= list.length) return list;
	const next = [...list];
	const [item] = next.splice(from, 1);
	next.splice(to, 0, item!);
	return next;
};

function PreviewPage(props: { children: JSX.Element }) {
	return (
		<div
			class="shrink-0 overflow-hidden rounded-md shadow-lg ring-1 ring-black/10"
			style={{ width: `calc(210mm * ${PREVIEW_SCALE})`, height: `calc(297mm * ${PREVIEW_SCALE})` }}>
			<div style={{ transform: `scale(${PREVIEW_SCALE})`, "transform-origin": "top left" }}>{props.children}</div>
		</div>
	);
}

const DISCARD_PROMPT = "Οι αλλαγές δεν έχουν αποθηκευτεί. Κλείσιμο χωρίς αποθήκευση;";

export default function MinutesEditor(props: Props) {
	/** The open editor's own check (unsaved changes → ask first); Escape goes through it like the close buttons. */
	let mayClose: () => boolean = () => true;
	return (
		<Dialog
			open={!!props.open}
			onClose={props.onClose}
			beforeEscape={() => mayClose()}
			labelledBy={TITLE_ID}
			closeOnBackdrop={false}
			backdropClass="modal fixed z-5000 inset-0 grid h-full w-full bg-black/35 p-4 backdrop-blur-[3px] dark:bg-black/60"
			class="relative flex max-h-[94vh] w-[min(1400px,97vw)] flex-col place-self-center overflow-hidden rounded-2xl bg-surface text-ink shadow-2xl shadow-black/25 ring-1 ring-black/5 focus-visible:outline-hidden max-sm:max-h-[90dvh]">
			<Show when={props.open} keyed>
				{(open) => (
					<EditorBody
						id={open.id}
						initial={open.doc}
						data={props.data}
						departmentLabel={props.departmentLabel}
						onClose={props.onClose}
						onSaved={props.onSaved}
						guard={(check) => (mayClose = check)}
					/>
				)}
			</Show>
		</Dialog>
	);
}

function EditorBody(props: {
	id: number | null;
	initial: MinutesDoc;
	data: ListData;
	departmentLabel: string;
	onClose: () => void;
	onSaved: () => void;
	/** Hands the Dialog the check that runs before Escape closes it. */
	guard: (mayClose: () => boolean) => void;
}) {
	const [draft, setDraft] = createSignal<MinutesDoc>(structuredClone(props.initial));
	const [busy, setBusy] = createSignal(false);
	const [layout, setLayout] = createSignal({ pages: 1, overflow: false });
	let preview!: HTMLDivElement;
	const initialJson = JSON.stringify(props.initial);

	const d = draft;
	const set = <K extends keyof MinutesDoc>(key: K, value: MinutesDoc[K]) => setDraft((doc) => ({ ...doc, [key]: value }));
	/** Changed since it opened (a new Πρακτικό too: its pre-filled form is the starting point). */
	const dirty = () => JSON.stringify(draft()) !== initialJson;
	const mayClose = () => !dirty() || window.confirm(DISCARD_PROMPT);
	props.guard(mayClose);

	const setMember = (i: number, patch: Partial<CommitteeMember>) =>
		set(
			"committee",
			d().committee.map((m, j) => (j === i ? { ...m, ...patch } : m)),
		);
	const setEntry = (i: number, patch: Partial<MinutesEntry>) =>
		set(
			"entries",
			d().entries.map((e, j) => (j === i ? { ...e, ...patch } : e)),
		);

	/** The κατατακτήριες differ in a few fields (minutes.ts): names «Όνομα Επώνυμο», roles without «ως μέλος», ΕΤΟΣ ΚΑΤΑΤΑΞΗΣ. */
	const placement = () => props.initial.kind === "placement";
	/**
	 * The committee letter follows the group and the exam day (`sectionLetter`) until the secretariat types one: a new
	 * date or school text then picks the letter of that day's group, or the next free one.
	 */
	const autoSection = () =>
		sectionLetter(
			props.data.minutes.filter((m) => m.id !== props.id),
			d().department_title,
			d().exam_date,
		);
	const [sectionTyped, setSectionTyped] = createSignal(props.initial.section !== autoSection());
	createEffect(
		on(
			() => [d().exam_date, d().department_title],
			() => {
				if (!placement() || sectionTyped()) return;
				const letter = autoSection();
				if (letter !== d().section) set("section", letter);
			},
			{ defer: true },
		),
	);
	const defaultRole = (gender: "M" | "F") =>
		placement() ? placementMemberRole(d().department, gender, props.departmentLabel) : memberRole(d().department_title.trim(), gender);
	const nameHint = () => (placement() ? "Όνομα Επώνυμο" : "Επώνυμο Όνομα");
	const rowName = (e: Pick<MinutesEntry, "first_name" | "last_name">) =>
		placement() ? `${e.last_name} ${e.first_name}`.trim() : entryName(e, d().name_order);

	const teacherById = (id: number) => props.data.teachers.find((t) => t.id === id);
	const pickTeacher = (i: number, teacher: Teacher | undefined) => {
		if (!teacher) return setMember(i, { teacher_id: null });
		setMember(i, {
			teacher_id: teacher.id,
			name: placement() ? signedName(teacher.fullname) : committeeName(teacher.fullname),
			name_acc: "",
			role: i === 0 ? PRESIDENT_ROLE : defaultRole(teacher.gender),
		});
	};

	/** The department's candidates: in this Πρακτικό, in another one of the year (which), or free. */
	const otherMinutes = () => props.data.minutes.filter((m) => m.department === d().department && m.id !== props.id);
	const takenBy = (c: MinutesCandidate) => otherMinutes().find((m) => m.entries.some((e) => entryKey(e) === entryKey(c)));
	const available = () => {
		const here = new Set(d().entries.map(entryKey));
		return props.data.candidates.filter((c) => c.department === d().department && !here.has(entryKey(c)));
	};
	/** «Όλοι οι ελεύθεροι»: the marked ones in no other Πρακτικό (an unmarked placement is added one by one, after a check). */
	const free = () => available().filter((c) => c.flagged && !takenBy(c));
	const addCandidates = (candidates: MinutesCandidate[]) => set("entries", [...d().entries, ...candidates.map(candidateEntry)]);

	const formatDay = (iso: string) => (iso ? iso.split("-").reverse().join("/") : "");

	const close = () => {
		if (mayClose()) props.onClose();
	};

	const save = async () => {
		setBusy(true);
		try {
			await apiCall("ExamMinutes.save", { RequestObject: { id: props.id, ...draft() } });
			toast.success("Το πρακτικό αποθηκεύτηκε");
			props.onSaved();
			props.onClose();
		} catch (error) {
			toast.error(error, { title: "Αποτυχία αποθήκευσης" });
		} finally {
			setBusy(false);
		}
	};

	return (
		<>
			<header class="flex items-center gap-3 border-b border-line px-6 py-4 max-sm:px-4">
				<Icon name="clipboard-check" class="text-2xl text-accent-ink" />
				<div class="grid min-w-0 flex-1">
					<h2 id={TITLE_ID} class="truncate font-anaktoria text-2xl">
						{props.id === null ? "Νέο πρακτικό" : "Πρακτικό"}: {props.departmentLabel}
					</h2>
					<p class={hintClass}>
						{placement() ? "Κατατακτήριες" : "Απολυτήριες"} εξετάσεις {d().school_year}
						{d().exam_date ? `, ${formatDay(d().exam_date)}` : ""}
					</p>
				</div>
				<DialogCloseButton class="size-9 shrink-0 text-lg" onClick={close} />
			</header>

			<div class="grid min-h-0 flex-1 gap-6 overflow-y-auto px-6 py-5 max-sm:px-4 xl:grid-cols-[minmax(0,1fr)_auto]">
				<form
					class="grid content-start gap-6"
					onSubmit={(e) => {
						e.preventDefault();
						void save();
					}}>
					<fieldset class="grid gap-3">
						<legend class={legendClass}>Η ημέρα των εξετάσεων</legend>
						<div class="grid gap-3 sm:grid-cols-2">
							<label
								class={labelClass}
								onInput={(e) => {
									const input = e.target as HTMLInputElement;
									if (input.name !== "exam_date") return;
									const text = input.value.trim();
									const day = text ? parseDayMonthYear(text) : null;
									if (!text) set("exam_date", "");
									else if (day) set("exam_date", dateToIso(day));
								}}>
								Ημερομηνία
								<DateInput name="exam_date" prefix="minutes" value={isoToTime(d().exam_date)} />
							</label>
							<label class={labelClass}>
								Ώρα
								<input
									class={field}
									inputmode="numeric"
									placeholder="18:00"
									value={d().exam_time}
									onInput={(e) => set("exam_time", e.currentTarget.value.trim())}
								/>
							</label>
							<label class={labelClass}>
								Υπουργική απόφαση ορισμού της επιτροπής (αριθμ. πρωτ.)
								<input
									class={field}
									placeholder="π.χ. 123456/11.06.2026"
									value={d().decision}
									onInput={(e) => set("decision", e.currentTarget.value)}
								/>
							</label>
							<label class={labelClass}>
								{placement() ? "Σχολή και τμήμα στο κείμενο" : "Τμήμα στο κείμενο (γενική πτώση)"}
								<input class={field} value={d().department_title} onInput={(e) => set("department_title", e.currentTarget.value)} />
							</label>
							<label class="flex items-start gap-2 text-sm font-semibold sm:col-span-2">
								<input
									type="checkbox"
									class="mt-0.5 size-4 cursor-pointer accent-brand"
									checked={d().polytonic}
									onChange={(e) => set("polytonic", e.currentTarget.checked)}
								/>
								<span>
									Πολυτονικό κείμενο
									<span class={`block font-normal ${hintClass}`}>
										Το πρακτικό τυπώνεται σε πολυτονικό. Τα ονόματα μετατρέπονται αυτόματα: αν κάποιο δεν βγαίνει σωστά, γράψτε το εδώ σε
										πολυτονικό.
									</span>
								</span>
							</label>
							<Show when={placement()}>
								<label class={labelClass}>
									Γράμμα ενότητας («Α.» πριν από την επιτροπή, κοινό για όργανα της ίδιας ομάδας)
									<input
										class={field}
										maxLength={4}
										value={d().section}
										onInput={(e) => {
											setSectionTyped(true);
											set("section", e.currentTarget.value.trim());
										}}
									/>
								</label>
								<label class={labelClass}>
									Στήλη «ΟΡΓΑΝΟ» του πίνακα (κενό: χωρίς στήλη)
									<input class={field} value={d().instrument} onInput={(e) => set("instrument", e.currentTarget.value)} />
								</label>
							</Show>
						</div>
					</fieldset>

					<fieldset class="grid gap-3">
						<legend class={legendClass}>Επιτροπή</legend>
						<p class={hintClass}>
							Το όνομα γράφεται «{nameHint()}» στην ονομαστική (για τις υπογραφές). Η αιτιατική της λίστας (
							{placement() ? "«π. Σωτήριο Αλεβιζάκη»" : "«Αλεβιζάκη Σωτήριο»"}) συμπληρώνεται μόνη της: διορθώστε τη όπου χρειάζεται.
						</p>
						<Index each={d().committee}>
							{(member, i) => (
								<div class="grid gap-2 rounded-xl border border-line p-3">
									<div class="flex flex-wrap items-center gap-2">
										<strong class="mr-auto text-sm">{i === 0 ? "Πρόεδρος" : `Μέλος ${i}`}</strong>
										<Show when={i > 0}>
											<button
												type="button"
												class={iconButton}
												aria-label="Μετακίνηση πάνω"
												title="Μετακίνηση πάνω"
												disabled={i === 1}
												onClick={() => set("committee", move(d().committee, i, i - 1))}>
												<Icon name="chevron-up" />
											</button>
											<button
												type="button"
												class={iconButton}
												aria-label="Μετακίνηση κάτω"
												title="Μετακίνηση κάτω"
												disabled={i === d().committee.length - 1}
												onClick={() => set("committee", move(d().committee, i, i + 1))}>
												<Icon name="chevron-down" />
											</button>
											<button
												type="button"
												class={iconButton}
												aria-label={`Αφαίρεση μέλους ${i}`}
												title="Αφαίρεση μέλους"
												onClick={() =>
													set(
														"committee",
														d().committee.filter((_, j) => j !== i),
													)
												}>
												<Icon name="trash" />
											</button>
										</Show>
									</div>
									<div class="grid gap-2 sm:grid-cols-2">
										<label class={labelClass}>
											Καθηγητής
											<select
												class={field}
												value={member().teacher_id ?? ""}
												onChange={(e) => pickTeacher(i, teacherById(Number(e.currentTarget.value)))}>
												<option value="">(άλλος: πληκτρολογήστε το όνομα)</option>
												<For each={props.data.teachers}>
													{(t) => (
														<option value={t.id}>
															{t.fullname}
															{t.former ? " (πρώην)" : ""}
														</option>
													)}
												</For>
											</select>
										</label>
										<label class={labelClass}>
											Ονοματεπώνυμο (ονομαστική)
											<input
												class={field}
												placeholder={nameHint()}
												value={member().name}
												onInput={(e) => setMember(i, { name: e.currentTarget.value })}
											/>
										</label>
										<label class={labelClass}>
											Στην αιτιατική
											<input
												class={field}
												placeholder={accusativeName(member().name) || nameHint()}
												value={member().name_acc}
												onInput={(e) => setMember(i, { name_acc: e.currentTarget.value })}
											/>
										</label>
										<label class={labelClass}>
											Ιδιότητα
											<input class={field} value={member().role} onInput={(e) => setMember(i, { role: e.currentTarget.value })} />
										</label>
									</div>
								</div>
							)}
						</Index>
						<button
							type="button"
							class={secondaryButtonClass}
							disabled={d().committee.length >= 15}
							onClick={() => set("committee", [...d().committee, { teacher_id: null, name: "", name_acc: "", role: defaultRole("M") }])}>
							<Icon name="plus" />
							Μέλος επιτροπής
						</button>
					</fieldset>

					<fieldset class="grid gap-3">
						<legend class={legendClass}>Εκπρόσωπος του ΥΠ.ΠΟ.</legend>
						<div class="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
							<label class={labelClass}>
								Ονοματεπώνυμο ({nameHint()})
								<input
									class={field}
									value={d().representative.name}
									onInput={(e) => set("representative", { ...d().representative, name: e.currentTarget.value })}
								/>
							</label>
							<label class={labelClass}>
								Φύλο
								<select
									class={field}
									value={d().representative.gender}
									onChange={(e) => set("representative", { ...d().representative, gender: e.currentTarget.value === "M" ? "M" : "F" })}>
									<option value="F">Γυναίκα («Η Εκπρόσωπος»)</option>
									<option value="M">Άνδρας («Ο Εκπρόσωπος»)</option>
								</select>
							</label>
						</div>
					</fieldset>

					<fieldset class="grid gap-3">
						<legend class={legendClass}>Υποψήφιοι ({d().entries.length})</legend>
						<div class="flex flex-wrap items-center gap-3">
							<div
								class="flex rounded-lg border border-line p-0.5 text-sm"
								classList={{ hidden: placement() }}
								role="radiogroup"
								aria-label="Σειρά ονόματος">
								<For each={NAME_ORDERS}>
									{(order) => (
										<button
											type="button"
											role="radio"
											aria-checked={d().name_order === order}
											class="rounded-md px-3 py-1.5 font-bold transition-colors"
											classList={{
												"bg-brand text-brand-ink": d().name_order === order,
												"text-ink-muted hover:text-ink": d().name_order !== order,
											}}
											onClick={() => set("name_order", order)}>
											{NAME_ORDER_LABELS[order]}
										</button>
									)}
								</For>
							</div>
							<button
								type="button"
								class={secondaryButtonClass}
								disabled={d().entries.length < 2}
								onClick={() => set("entries", sortEntries(d().entries))}>
								<Icon name="sort-numeric" />
								{placement() ? "Ταξινόμηση (αλφαβητικά)" : "Ταξινόμηση (πτυχία, διπλώματα, αλφαβητικά)"}
							</button>
						</div>

						<Show
							when={d().entries.length > 0}
							fallback={<p class={hintClass}>Δεν έχουν προστεθεί υποψήφιοι: προσθέστε τους από τη λίστα παρακάτω.</p>}>
							<ol class="grid gap-2">
								<Index each={d().entries}>
									{(entry, i) => (
										<li class="grid gap-2 rounded-xl border border-line p-3">
											<div class="flex flex-wrap items-center gap-2">
												<strong class="mr-auto text-sm">
													{i + 1}. {rowName(entry()) || "(χωρίς όνομα)"} · {entry().title || "-"}
												</strong>
												<button
													type="button"
													class={iconButton}
													aria-label="Μετακίνηση πάνω"
													title="Μετακίνηση πάνω"
													disabled={i === 0}
													onClick={() => set("entries", move(d().entries, i, i - 1))}>
													<Icon name="chevron-up" />
												</button>
												<button
													type="button"
													class={iconButton}
													aria-label="Μετακίνηση κάτω"
													title="Μετακίνηση κάτω"
													disabled={i === d().entries.length - 1}
													onClick={() => set("entries", move(d().entries, i, i + 1))}>
													<Icon name="chevron-down" />
												</button>
												<button
													type="button"
													class={iconButton}
													aria-label={`Αφαίρεση: ${rowName(entry())}`}
													title="Αφαίρεση από το πρακτικό"
													onClick={() =>
														set(
															"entries",
															d().entries.filter((_, j) => j !== i),
														)
													}>
													<Icon name="trash" />
												</button>
											</div>
											<div class="grid gap-2 sm:grid-cols-4">
												<input
													class={field}
													aria-label="Όνομα"
													placeholder="Όνομα"
													value={entry().first_name}
													onInput={(e) => setEntry(i, { first_name: e.currentTarget.value })}
												/>
												<input
													class={field}
													aria-label="Επώνυμο"
													placeholder="Επώνυμο"
													value={entry().last_name}
													onInput={(e) => setEntry(i, { last_name: e.currentTarget.value })}
												/>
												<input
													class={field}
													aria-label="Όνομα πατρός"
													placeholder="Όνομα πατρός"
													value={entry().father}
													onInput={(e) => setEntry(i, { father: e.currentTarget.value })}
												/>
												<Show
													when={placement()}
													fallback={
														<input
															class={field}
															aria-label="Βαθμός"
															placeholder="Βαθμός (κενό)"
															value={entry().grade}
															onInput={(e) => setEntry(i, { grade: e.currentTarget.value })}
														/>
													}>
													<input
														class={field}
														aria-label="Έτος κατάταξης"
														placeholder="Έτος κατάταξης"
														value={entry().title}
														onInput={(e) => setEntry(i, { title: e.currentTarget.value })}
													/>
												</Show>
											</div>
										</li>
									)}
								</Index>
							</ol>
						</Show>

						<div class="grid gap-2 rounded-xl bg-surface-muted p-3">
							<div class="flex flex-wrap items-center gap-2">
								<strong class="mr-auto text-sm">
									{placement()
										? "Κατατάχθηκαν στο τμήμα και δεν είναι στο πρακτικό"
										: "Επιλεγμένοι στα «Δελτία Υποψηφίων» που δεν είναι στο πρακτικό"}
								</strong>
								<button
									type="button"
									class={secondaryButtonClass}
									disabled={free().length === 0}
									onClick={() => addCandidates(sortEntries(free()))}>
									<Icon name="plus" />
									Όλοι οι ελεύθεροι
								</button>
							</div>
							<Show
								when={available().length > 0}
								fallback={
									<p class={hintClass}>
										{placement()
											? "Όλοι όσοι κατατάχθηκαν στο τμήμα είναι στο πρακτικό."
											: "Όλοι οι επιλεγμένοι υποψήφιοι του τμήματος είναι στο πρακτικό."}
									</p>
								}>
								<ul class="grid divide-y divide-line">
									<For each={sortEntries(available())}>
										{(c) => (
											<li class="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
												<span class="min-w-0 flex-1">
													<span class="font-semibold">{rowName(c)}</span>
													<span class={hintClass}>
														{" "}
														· {c.title}
														{c.flagged ? "" : " · χωρίς σήμανση «Κατάταξη» στο Μαθητολόγιο: ελέγξτε το"}
														<Show when={takenBy(c)}>
															{(other) => (
																<>
																	{" "}
																	· ήδη στο πρακτικό{" "}
																	{other().exam_date ? `της ${formatDay(other().exam_date)}` : "άλλης ημέρας"}
																</>
															)}
														</Show>
													</span>
												</span>
												<button type="button" class={secondaryButtonClass} onClick={() => addCandidates([c])}>
													<Icon name="plus" />
													Προσθήκη
												</button>
											</li>
										)}
									</For>
								</ul>
							</Show>
						</div>
					</fieldset>
				</form>

				<div class="grid content-start gap-2">
					<p class={hintClass}>
						Προεπισκόπηση: {layout().pages} {layout().pages === 1 ? "σελίδα" : "σελίδες"}
					</p>
					<Show when={layout().overflow}>
						<p class="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-semibold text-red-900 dark:border-red-700 dark:bg-red-950/40 dark:text-red-100">
							Η πρώτη σελίδα δεν χωράει: λιγότερα μέλη ή συντομότερες ιδιότητες.
						</p>
					</Show>
					<div ref={preview} class="grid gap-4" aria-label="Προεπισκόπηση πρακτικού">
						<MinutesPaper doc={d()} Page={PreviewPage} onLayout={setLayout} />
					</div>
				</div>
			</div>

			<footer class="flex flex-wrap items-center justify-end gap-3 border-t border-line px-6 py-4 max-sm:px-4">
				<button type="button" class={secondaryButtonClass} disabled={busy()} onClick={close}>
					Κλείσιμο
				</button>
				<DocumentActions
					papers={() => papersIn(preview)}
					title={`${placement() ? "Πρακτικό κατατακτηρίων" : "Πρακτικό απολυτηρίων"}, ${d().department_title} ${d().school_year}`}
					disabled={busy()}
				/>
				<button type="button" class={primaryButtonClass} disabled={busy() || (props.id !== null && !dirty())} onClick={() => void save()}>
					<Icon name="check" />
					Αποθήκευση
				</button>
			</footer>
		</>
	);
}
