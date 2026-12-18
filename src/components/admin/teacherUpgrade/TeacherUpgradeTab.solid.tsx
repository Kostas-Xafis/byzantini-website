import Dialog, { DialogCloseButton } from "@components/other/Dialog.solid";
import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import { editsOf, todayIso, withEdits } from "@lib/documents/certificates";
import { currentSchoolYear, schoolYearOf } from "@lib/pupils/years";
import { shortSchoolYear } from "@lib/teachers/activity";
import {
	UPGRADE_DEPARTMENTS,
	UPGRADE_YEARS,
	departmentTracks,
	departmentYears,
	joinAnd,
	teachesIn,
	trackName,
	upgradeLetter,
	upgradeStatus,
	type DepartmentYears,
	type RankTrack,
	type UpgradeLetter,
	type UpgradeStatus,
	type UpgradeTeacher,
} from "@lib/teachers/upgrade";
import type { APIResponse } from "@routes/index.client";
import { teacherTitleByGender } from "@utilities/text";
import { For, Show, createEffect, createMemo, createResource, createSignal, on } from "solid-js";
import DocumentActions from "../documents/DocumentActions.solid";
import { papersIn } from "../documents/documentPdf.client";
import { Badge, PanelCard, cardClass, hintClass, primaryButtonClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import { DateField, PaperPreview, fieldClass, labelClass } from "../voithimata/CertificateEditor.solid";
import RanksDialog from "./RanksDialog.solid";
import UpgradeLetterEditor from "./UpgradeLetterEditor.solid";
import UpgradeLetterPaper from "./UpgradeLetterPaper.solid";
import { openUpgradePrint } from "./upgradePrint";

/**
 * «Αναδιαβάθμιση διδασκόντων» tab of «Έγγραφα Σχολής» (`?tab=anavathmisi`, every admin). A Δάσκαλος or Ἐπιμελητής who
 * completes five school years of teaching is upgraded to Καθηγητής by the ministry, on the school's letter:
 *
 * - the list: Βυζαντινή only (the teachers of Παραδοσιακή are «Καθηγητές Παραδοσιακής Μουσικής», the principal's
 *   answer), every current teacher who is not yet Καθηγητής, with the school years they had pupils in the register
 *   (completed, running, years without pupils between), how many completed years (five or more highlighted: only a
 *   hint, the secretariat decides) and their stored ranks and decisions per approval («Βαθμίδες»);
 * - the letter to the ministry for the teachers picked (nothing picked by default), computed (lib/teachers/upgrade.ts),
 *   corrected in the editor and printed on the letterhead with the principal's signature (nothing of it is stored);
 * - «Ορισμός ως Καθηγητές» once the ministry approves (`TeacherRanks.promote`).
 */

type ListData = APIResponse["TeacherRanks.list"];
type Row = { teacher: UpgradeTeacher; years: DepartmentYears; status: UpgradeStatus; tracks: RankTrack[] };

const STATUS_ORDER: UpgradeStatus[] = ["eligible", "soon", "not_yet"];
const surname = (fullname: string) => fullname.trim().split(/\s+/).at(-1) ?? "";
const yearsCount = (n: number) => (n === 0 ? "Κανένα ολοκληρωμένο έτος" : n === 1 ? "1 ολοκληρωμένο έτος" : `${n} ολοκληρωμένα έτη`);

export default function TeacherUpgradeTab() {
	const currentYear = currentSchoolYear();
	const [data, { refetch }] = createResource(async (): Promise<ListData | null> => {
		try {
			const res = await apiCall("TeacherRanks.list");
			return "data" in res ? res.data : null;
		} catch (error) {
			toast.error(error, { title: "Αποτυχία φόρτωσης των διδασκόντων" });
			return null;
		}
	});

	// One department today (UPGRADE_DEPARTMENTS): the code keeps the music type as a value.
	const [classId] = createSignal<number>(UPGRADE_DEPARTMENTS[0].class_id);
	const [showAll, setShowAll] = createSignal(false);
	const [picked, setPicked] = createSignal<number[]>([]);
	const [editingRanks, setEditingRanks] = createSignal<UpgradeTeacher | null>(null);
	const [promoting, setPromoting] = createSignal(false);
	const [editing, setEditing] = createSignal(false);
	const [protocol, setProtocol] = createSignal("");
	const [date, setDate] = createSignal(todayIso());
	const [edits, setEdits] = createSignal<Partial<UpgradeLetter>>({});
	const [formVersion, setFormVersion] = createSignal(0);

	const department = () => UPGRADE_DEPARTMENTS.find((d) => d.class_id === classId()) ?? UPGRADE_DEPARTMENTS[0];

	const rows = createMemo((): Row[] =>
		(data()?.teachers ?? [])
			.filter((t) => teachesIn(t, classId()) && (showAll() || t.title !== 0))
			.map((teacher) => {
				const years = departmentYears(teacher.years, classId(), currentYear);
				return { teacher, years, status: upgradeStatus(years, currentYear), tracks: departmentTracks(teacher.ranks, classId()) };
			})
			.sort(
				(a, b) =>
					STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) ||
					b.years.completed.length - a.years.completed.length ||
					surname(a.teacher.fullname).localeCompare(surname(b.teacher.fullname), "el"),
			),
	);
	const eligible = () => rows().filter((r) => r.status === "eligible" && r.teacher.title !== 0);
	const pickedRows = () => rows().filter((r) => picked().includes(r.teacher.id));
	const togglePick = (id: number, on: boolean) => setPicked((ids) => (on ? [...new Set([...ids, id])] : ids.filter((i) => i !== id)));

	// Another department: nothing picked there yet.
	createEffect(on(classId, () => setPicked([]), { defer: true }));

	const built = createMemo(() =>
		upgradeLetter({ classId: classId(), teachers: pickedRows().map((r) => r.teacher), currentYear, date: date(), protocol: protocol() }),
	);
	const letter = () => withEdits(built().letter, edits());
	// Other teachers, ranks or department: the corrections were for the other text (an edited address block stays).
	createEffect(
		on(
			() => JSON.stringify([classId(), built().letter.intro, built().letter.paragraphs, built().letter.closing]),
			() => setEdits((e) => (e.recipient === undefined ? {} : { recipient: e.recipient })),
			{ defer: true },
		),
	);
	const set = <K extends keyof UpgradeLetter>(key: K, value: UpgradeLetter[K]) => {
		if (key === "protocol") return void setProtocol(value as string);
		if (key === "date") return void setDate(value as string);
		setEdits(editsOf(built().letter, { ...letter(), [key]: value }));
	};
	const reset = () => {
		setEdits({});
		setFormVersion((v) => v + 1);
	};
	const edited = () => Object.keys(edits()).length > 0;
	const printable = () => letter().paragraphs.length > 0;

	const title = () => `Αναδιαβάθμιση διδασκόντων, ${department().label}`;
	let preview: HTMLDivElement | undefined;
	const print = () => {
		if (!printable()) return toast.warning("Επιλέξτε τουλάχιστον έναν διδάσκοντα με ολοκληρωμένα σχολικά έτη.");
		openUpgradePrint({
			title: title(),
			classId: classId(),
			director: data()?.director ?? null,
			stamp: data()?.stamp ?? "",
			letter: letter(),
		});
	};

	const paper = () => <UpgradeLetterPaper letter={letter()} classId={classId()} director={data()?.director ?? null} stamp={data()?.stamp ?? ""} />;

	/** The first school year the rank editor offers: five before the teacher's first year in the register, at most 2000-2001. */
	const firstYearOf = (teacher: UpgradeTeacher) => {
		const first = departmentYears(teacher.years, classId(), currentYear).years[0]?.year ?? currentYear;
		return schoolYearOf(Math.max(2000, Number(first.slice(0, 4)) - 5));
	};

	return (
		<>
			<div class="grid gap-5">
				<PanelCard
					icon="teacher"
					title="Αναδιαβάθμιση διδασκόντων"
					description={`Όποιος Δάσκαλος ή Επιμελητής συμπληρώνει ${UPGRADE_YEARS} σχολικά έτη διδασκαλίας αναδιαβαθμίζεται σε Καθηγητή, με επιστολή της Σχολής προς το Υπουργείο. Τα έτη έρχονται από το Μαθητολόγιο (όσα είχε μαθητές)· η βαθμίδα κάθε περιόδου και η απόφαση του Υπουργείου καταχωρίζονται εδώ, στις «Βαθμίδες».`}>
					<div class="flex flex-wrap items-end gap-4">
						<label class="flex items-center gap-2 text-sm font-semibold">
							<input type="checkbox" class="size-4 accent-red-800" checked={showAll()} onChange={(e) => setShowAll(e.currentTarget.checked)} />
							Και όσοι είναι ήδη Καθηγητές
						</label>
					</div>
					<p class={hintClass}>
						Μετράνε τα ολοκληρωμένα σχολικά έτη (πριν από το {currentYear}) με μαθητές στη Βυζαντινή Μουσική. Η ένδειξη είναι βοήθημα: ελέγξτε τα
						έτη και αποφασίστε.
					</p>
					<p class={hintClass}>
						Μόνο για τη Βυζαντινή Μουσική: οι διδάσκοντες της Παραδοσιακής είναι «Καθηγητές Παραδοσιακής Μουσικής» και δεν αναδιαβαθμίζονται.
					</p>
				</PanelCard>

				<section class={`${cardClass} grid gap-3 p-4 sm:p-5`} aria-label="Διδάσκοντες">
					<div class="flex flex-wrap items-center gap-3">
						<span class="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-ink" aria-hidden="true">
							<Icon name={classId() === 0 ? "church" : "music"} class="text-lg" />
						</span>
						<h2 class="font-anaktoria text-2xl leading-tight">{department().label}</h2>
						<Badge>{rows().length} διδάσκοντες</Badge>
						<Show when={eligible().length > 0}>
							<Badge tone="success">{eligible().length} με πενταετία</Badge>
						</Show>
						<Show when={eligible().length > 0}>
							<button
								type="button"
								class={`${secondaryButtonClass} ml-auto`}
								onClick={() => setPicked((ids) => [...new Set([...ids, ...eligible().map((r) => r.teacher.id)])])}>
								<Icon name="check-double" />
								Επιλογή όσων έχουν πενταετία
							</button>
						</Show>
					</div>
					<p class={`${hintClass} flex flex-wrap items-center gap-x-3 gap-y-1`}>
						<span>Σχολικά έτη στο Μαθητολόγιο:</span>
						<span class={yearClass("done")}>ολοκληρωμένο</span>
						<span class={yearClass("running")}>τρέχον (μετράει όταν τελειώσει)</span>
						<span class={yearClass("gap")}>χωρίς μαθητές</span>
					</p>

					<Show when={data()} fallback={<p class={hintClass}>{data.loading ? "Φόρτωση…" : "Οι διδάσκοντες δεν φορτώθηκαν."}</p>}>
						<Show when={rows().length > 0} fallback={<p class={hintClass}>Κανένας διδάσκων του τμήματος δεν είναι Δάσκαλος ή Επιμελητής.</p>}>
							<ul class="grid divide-y divide-line">
								<For each={rows()}>
									{(row) => (
										<TeacherRow
											row={row}
											currentYear={currentYear}
											picked={picked().includes(row.teacher.id)}
											onPick={(on) => togglePick(row.teacher.id, on)}
											onRanks={() => setEditingRanks(row.teacher)}
										/>
									)}
								</For>
							</ul>
						</Show>
					</Show>
				</section>

				<PanelCard
					icon="scroll"
					title="Επιστολή προς το Υπουργείο"
					description="Για όσους επιλέξετε: μία παράγραφος για κάθε διδάσκοντα ή για όσους έχουν το ίδιο ιστορικό, με τα έτη, τη βαθμίδα και την απόφαση, όπως στις επιστολές του Διευθυντή. Δεν επιλέγεται κανείς αυτόματα.">
					<Show when={pickedRows().length > 0} fallback={<p class={hintClass}>Επιλέξτε διδάσκοντες από τη λίστα.</p>}>
						<div class="grid gap-4">
							<p>
								<span class="font-semibold">Στην επιστολή: </span>
								{joinAnd(
									pickedRows().map((r) => r.teacher.fullname),
									" και ",
								)}
							</p>
							<div class="flex flex-wrap items-end gap-3">
								<label class={labelClass}>
									Αριθμ. Πρωτ.
									<input class={`${fieldClass} w-28`} value={protocol()} onInput={(e) => setProtocol(e.currentTarget.value)} />
								</label>
								{/* The editor has its own date field; this one is mounted again when it closes, with the date set there. */}
								<Show when={!editing()}>
									<DateField label="Ημερομηνία" name="upgrade-letter-date" value={date()} onChange={setDate} class="w-40" />
								</Show>
							</div>

							<Show when={!data()?.director}>
								<p class="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
									Δεν έχει οριστεί ο Διευθυντής που υπογράφει: ορίστε τον στις «Υπογραφές και αποφάσεις».
								</p>
							</Show>
							<Show when={built().warnings.length > 0}>
								<ul class="grid list-disc gap-0.5 pl-5 text-sm text-amber-800 dark:text-amber-200">
									<For each={built().warnings}>{(w) => <li>{w}</li>}</For>
								</ul>
							</Show>

							<div class="flex flex-wrap items-center gap-3">
								<button type="button" class={secondaryButtonClass} disabled={!printable()} onClick={() => setEditing(true)}>
									<Icon name="edit" />
									Προεπισκόπηση και διόρθωση
								</button>
								{/* Phones have no preview here to make the file from: the editor offers it. */}
								<DocumentActions
									papers={() => papersIn(preview)}
									title={title()}
									disabled={!printable()}
									buttonClass={`${secondaryButtonClass} max-sm:hidden`}
								/>
								<button type="button" class={primaryButtonClass} disabled={!printable()} onClick={print}>
									<Icon name="printer" />
									Εκτύπωση
								</button>
								<Show when={edited()}>
									<span class={hintClass}>Με διορθώσεις</span>
								</Show>
							</div>

							<Show when={printable()}>
								{/* Phones: the page is wider than the screen; the editor («Προεπισκόπηση και διόρθωση») shows it. */}
								<button
									type="button"
									class="w-fit cursor-zoom-in rounded-md max-sm:hidden"
									aria-label="Άνοιγμα για διόρθωση"
									onClick={() => setEditing(true)}>
									<PaperPreview scale={0.45} watch={() => JSON.stringify(letter())} ref={(el) => (preview = el)}>
										{paper()}
									</PaperPreview>
								</button>
							</Show>

							<div class="grid gap-2 border-t border-line pt-4">
								<h3 class="font-semibold">Μετά την έγκριση του Υπουργείου</h3>
								<p class={hintClass}>
									Ο τίτλος των επιλεγμένων γίνεται «Καθηγητής» (στο site, στις φόρμες και στα έγγραφα) και καταχωρίζεται η βαθμίδα με την
									απόφαση έγκρισης.
								</p>
								<button type="button" class={secondaryButtonClass} onClick={() => setPromoting(true)}>
									<Icon name="graduation-cap" />
									Ορισμός ως Καθηγητές ({pickedRows().length})
								</button>
							</div>
						</div>
					</Show>
				</PanelCard>
			</div>

			<RanksDialog
				teacher={editingRanks()}
				classId={classId()}
				departmentLabel={department().label}
				currentYear={currentYear}
				firstYear={editingRanks() ? firstYearOf(editingRanks()!) : currentYear}
				onClose={() => setEditingRanks(null)}
				onSaved={() => void refetch()}
			/>

			<UpgradeLetterEditor
				open={editing() && printable()}
				subtitle={`${department().label} · ${pickedRows().length === 1 ? "1 διδάσκων" : `${pickedRows().length} διδάσκοντες`}`}
				letter={letter()}
				warnings={built().warnings}
				edited={edited()}
				set={set}
				onReset={reset}
				onPrint={print}
				title={title()}
				onClose={() => setEditing(false)}
				paper={paper()}
				version={formVersion()}
			/>

			<PromoteDialog
				open={promoting()}
				teachers={pickedRows().map((r) => r.teacher)}
				classId={classId()}
				departmentLabel={department().label}
				currentYear={currentYear}
				onClose={() => setPromoting(false)}
				onDone={() => {
					setPicked([]);
					void refetch();
				}}
			/>
		</>
	);
}

type YearKind = "done" | "running" | "gap";
const YEAR_CLASSES: Record<YearKind, string> = {
	done: "text-ink",
	running: "italic text-ink-muted",
	gap: "text-amber-800 line-through dark:text-amber-200",
};
const yearClass = (kind: YearKind) => `text-xs font-semibold tabular-nums ${YEAR_CLASSES[kind]}`;

/** One school year of a teacher: completed, running (counts once it ends) or without pupils between two years with. */
function YearMark(props: { year: string; kind: YearKind; pupils: number }) {
	const title = () =>
		props.kind === "gap"
			? `${props.year}: χωρίς μαθητές στο Μαθητολόγιο`
			: `${props.year}${props.kind === "running" ? " (τρέχον, δεν μετράει ακόμη)" : ""}: ${props.pupils} ${props.pupils === 1 ? "μαθητής" : "μαθητές"}`;
	return (
		<span class={yearClass(props.kind)} title={title()} aria-label={title()}>
			{shortSchoolYear(props.year)}
		</span>
	);
}

function StatusBadge(props: { row: Row; currentYear: string }) {
	const n = () => props.row.years.completed.length;
	return (
		<>
			<Show when={props.row.status === "eligible"}>
				<span class="inline-flex shrink-0 items-center gap-1 rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-bold text-green-800 dark:bg-green-900/60 dark:text-green-100">
					<Icon name="check-circle" />
					{yearsCount(n())}: συμπληρώνει πενταετία
				</span>
			</Show>
			<Show when={props.row.status === "soon"}>
				<span class="inline-flex shrink-0 items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-bold text-sky-900 dark:bg-sky-900/50 dark:text-sky-100">
					<Icon name="clock" />
					{yearsCount(n())}: η πενταετία κλείνει με το {props.currentYear}
				</span>
			</Show>
			<Show when={props.row.status === "not_yet"}>
				<span class="shrink-0 rounded-full bg-surface-sunken px-2.5 py-0.5 text-xs font-bold text-ink-muted">{yearsCount(n())}</span>
			</Show>
		</>
	);
}

function TeacherRow(props: { row: Row; currentYear: string; picked: boolean; onPick: (on: boolean) => void; onRanks: () => void }) {
	const t = () => props.row.teacher;
	const marks = () =>
		[
			...props.row.years.years.map((y) => ({
				year: y.year,
				pupils: y.pupils,
				kind: y.year < props.currentYear ? ("done" as const) : ("running" as const),
			})),
			...props.row.years.gaps.map((year) => ({ year, pupils: 0, kind: "gap" as const })),
		].sort((a, b) => a.year.localeCompare(b.year));
	const rankLabel = (title: 0 | 1 | 2) => teacherTitleByGender(title, t().gender);
	return (
		<li class="flex items-start gap-3 py-3" classList={{ "bg-accent-soft/40": props.picked }}>
			<input
				type="checkbox"
				class="mt-1 size-4 shrink-0 accent-red-800"
				checked={props.picked}
				aria-label={`Στην επιστολή: ${t().fullname}`}
				onChange={(e) => props.onPick(e.currentTarget.checked)}
			/>
			<div class="grid min-w-0 flex-1 gap-1.5">
				<div class="flex flex-wrap items-center gap-2">
					<span class="font-bold wrap-anywhere">{t().fullname}</span>
					<Badge>{rankLabel(t().title)}</Badge>
					<StatusBadge row={props.row} currentYear={props.currentYear} />
				</div>
				<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
					<Show when={marks().length > 0} fallback={<span class={hintClass}>Χωρίς μαθητές στο Μαθητολόγιο του τμήματος.</span>}>
						<For each={marks()}>{(mark) => <YearMark year={mark.year} kind={mark.kind} pupils={mark.pupils} />}</For>
					</Show>
				</div>
				<Show
					when={props.row.tracks.length > 0}
					fallback={<span class="text-sm text-amber-700 dark:text-amber-300">Δεν έχουν καταχωριστεί βαθμίδες και αποφάσεις.</span>}>
					<For each={props.row.tracks}>
						{(track) => (
							<span class={`${hintClass} wrap-anywhere`}>
								<Show when={props.row.tracks.length > 1}>
									<span class="font-semibold">{trackName(track)}: </span>
								</Show>
								<For each={track.ranks}>
									{(rank, i) => (
										<>
											{i() > 0 ? " · " : ""}
											{rankLabel(rank.title)} από <span class="whitespace-nowrap">{rank.from_year}</span>{" "}
											<Show
												when={rank.decision}
												fallback={<span class="font-semibold text-amber-700 dark:text-amber-300">(χωρίς απόφαση)</span>}>
												(απόφ. {rank.decision})
											</Show>
										</>
									)}
								</For>
							</span>
						)}
					</For>
				</Show>
			</div>
			<button type="button" class={`${secondaryButtonClass} shrink-0`} onClick={props.onRanks} aria-label={`Βαθμίδες: ${t().fullname}`}>
				<Icon name="edit" />
				<span class="max-sm:hidden">Βαθμίδες</span>
			</button>
		</li>
	);
}

type PromoteProps = {
	open: boolean;
	teachers: UpgradeTeacher[];
	classId: number;
	departmentLabel: string;
	currentYear: string;
	onClose: () => void;
	onDone: () => void;
};

const PROMOTE_TITLE_ID = "teacher-promote-title";

/** «Ορισμός ως Καθηγητές»: after the ministry's approval, the picked teachers become Καθηγητές from a school year. */
function PromoteDialog(props: PromoteProps) {
	return (
		<Dialog
			open={props.open}
			onClose={props.onClose}
			labelledBy={PROMOTE_TITLE_ID}
			closeOnBackdrop={false}
			backdropClass="modal fixed z-5000 inset-0 grid h-full w-full bg-black/35 p-4 backdrop-blur-[3px] dark:bg-black/60"
			class="relative flex max-h-[94vh] w-[min(620px,97vw)] flex-col place-self-center overflow-hidden rounded-2xl bg-surface text-ink shadow-2xl shadow-black/25 ring-1 ring-black/5 focus-visible:outline-hidden max-sm:max-h-[90dvh]">
			<PromoteForm {...props} />
		</Dialog>
	);
}

function PromoteForm(props: PromoteProps) {
	const start = Number(props.currentYear.slice(0, 4));
	const years = [start + 1, start, start - 1, start - 2].map(schoolYearOf);
	const [year, setYear] = createSignal(props.currentYear);
	const [decision, setDecision] = createSignal("");
	const [busy, setBusy] = createSignal(false);

	const promote = async () => {
		setBusy(true);
		try {
			await apiCall("TeacherRanks.promote", {
				RequestObject: { ids: props.teachers.map((t) => t.id), class_id: props.classId, school_year: year(), decision: decision().trim() },
			});
			toast.success(props.teachers.length === 1 ? "Ο τίτλος άλλαξε σε «Καθηγητής»" : `${props.teachers.length} διδάσκοντες ορίστηκαν Καθηγητές`);
			props.onDone();
			props.onClose();
		} catch (error) {
			toast.error(error, { title: "Ο ορισμός ως Καθηγητές απέτυχε" });
		} finally {
			setBusy(false);
		}
	};

	return (
		<>
			<header class="flex items-center gap-3 border-b border-line px-6 py-4 max-sm:px-4">
				<Icon name="graduation-cap" class="text-2xl text-accent-ink" />
				<div class="grid min-w-0 flex-1">
					<h2 id={PROMOTE_TITLE_ID} class="truncate font-anaktoria text-2xl">
						Ορισμός ως Καθηγητές
					</h2>
					<p class={hintClass}>{props.departmentLabel}</p>
				</div>
				<DialogCloseButton class="size-9 shrink-0 text-lg" onClick={props.onClose} />
			</header>
			<form
				id="teacher-promote-form"
				class="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-6 py-5 max-sm:px-4"
				onSubmit={(e) => {
					e.preventDefault();
					void promote();
				}}>
				<p>
					Αφού εγκρίνει το Υπουργείο την αναδιαβάθμιση: ο τίτλος γίνεται «{teacherTitleByGender(0, "M")}» ή «{teacherTitleByGender(0, "F")}» στο site,
					στις φόρμες εγγραφής και στα έγγραφα, και καταχωρίζεται η βαθμίδα με την απόφαση.
				</p>
				<ul class="grid list-disc gap-0.5 pl-5 font-semibold">
					<For each={props.teachers}>{(t) => <li>{t.fullname}</li>}</For>
				</ul>
				<div class="grid gap-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
					<label class={labelClass}>
						Από το σχολικό έτος
						<select class={fieldClass} value={year()} onChange={(e) => setYear(e.currentTarget.value)}>
							<For each={years}>{(y) => <option value={y}>{y}</option>}</For>
						</select>
					</label>
					<label class={labelClass}>
						Απόφαση έγκρισης του Υπουργείου
						<input
							class={fieldClass}
							maxLength={120}
							value={decision()}
							placeholder="αριθμός/ημερομηνία"
							onInput={(e) => setDecision(e.currentTarget.value)}
						/>
					</label>
				</div>
				<p class={hintClass}>Αλλάζει ξανά από τις «Βαθμίδες» κάθε διδάσκοντα (Τίτλος σήμερα).</p>
			</form>
			<footer class="flex flex-wrap items-center justify-end gap-3 border-t border-line px-6 py-4 max-sm:px-4">
				<button type="button" class={secondaryButtonClass} onClick={props.onClose}>
					Άκυρο
				</button>
				<button type="submit" form="teacher-promote-form" class={primaryButtonClass} disabled={busy() || props.teachers.length === 0}>
					<Icon name={busy() ? "spinner" : "graduation-cap"} spin={busy()} />
					Ορισμός ως Καθηγητές
				</button>
			</footer>
		</>
	);
}
