import Dialog, { DialogCloseButton } from "@components/other/Dialog.solid";
import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import { schoolYearOf } from "@lib/pupils/years";
import { RANK_ORDER, departmentRanks, rankOrderError, type RankTitle, type UpgradeTeacher } from "@lib/teachers/upgrade";
import { teacherTitleByGender } from "@utilities/text";
import { For, Show, createSignal } from "solid-js";
import { hintClass, primaryButtonClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import { fieldClass, labelClass } from "../voithimata/CertificateEditor.solid";

/**
 * «Βαθμίδες» of one teacher in one department (the «Αναδιαβάθμιση διδασκόντων» tab): the rank today (`teachers.title`)
 * and, for each rank held, from which school year and by which ministry decision (`TeacherRanks.save`). What the
 * register cannot know; the letter to the ministry quotes it.
 */

type Props = {
	teacher: UpgradeTeacher | null;
	classId: number;
	departmentLabel: string;
	/** The running school year: the latest one offered. */
	currentYear: string;
	/** The first school year to offer (the teacher's first year in the register, or earlier). */
	firstYear: string;
	onClose: () => void;
	onSaved: () => void;
};

type Draft = { held: boolean; from_year: string; decision: string };

const TITLE_ID = "teacher-ranks-title";

/** Every school year from `first` to `last`, the latest first. */
function yearOptions(first: string, last: string): string[] {
	const years: string[] = [];
	for (let start = Number(last.slice(0, 4)); start >= Number(first.slice(0, 4)); start--) years.push(schoolYearOf(start));
	return years;
}

export default function RanksDialog(props: Props) {
	return (
		<Dialog
			open={!!props.teacher}
			onClose={props.onClose}
			labelledBy={TITLE_ID}
			closeOnBackdrop={false}
			backdropClass="modal fixed z-5000 inset-0 grid h-full w-full bg-black/35 p-4 backdrop-blur-[3px] dark:bg-black/60"
			class="relative flex max-h-[94vh] w-[min(760px,97vw)] flex-col place-self-center overflow-hidden rounded-2xl bg-surface text-ink shadow-2xl shadow-black/25 ring-1 ring-black/5 focus-visible:outline-hidden max-sm:max-h-[90dvh]">
			<Show when={props.teacher} keyed>
				{(teacher) => <RanksForm {...props} teacher={teacher} />}
			</Show>
		</Dialog>
	);
}

function RanksForm(props: Props & { teacher: UpgradeTeacher }) {
	const stored = departmentRanks(props.teacher.ranks, props.classId);
	const years = yearOptions(props.firstYear, props.currentYear);
	const [title, setTitle] = createSignal<RankTitle>(props.teacher.title);
	const [drafts, setDrafts] = createSignal<Record<RankTitle, Draft>>(
		Object.fromEntries(
			RANK_ORDER.map((t) => {
				const rank = stored.find((r) => r.title === t);
				return [t, { held: !!rank, from_year: rank?.from_year ?? (t === 0 ? props.currentYear : props.firstYear), decision: rank?.decision ?? "" }];
			}),
		) as Record<RankTitle, Draft>,
	);
	const [busy, setBusy] = createSignal(false);
	const label = (t: RankTitle) => teacherTitleByGender(t, props.teacher.gender);
	const update = (t: RankTitle, change: Partial<Draft>) => setDrafts((d) => ({ ...d, [t]: { ...d[t], ...change } }));
	const ranks = () =>
		RANK_ORDER.filter((t) => drafts()[t].held).map((t) => ({ title: t, from_year: drafts()[t].from_year, decision: drafts()[t].decision.trim() }));
	const invalid = () => rankOrderError(ranks());

	const save = async () => {
		if (invalid()) return toast.warning(invalid()!);
		setBusy(true);
		try {
			await apiCall("TeacherRanks.save", { RequestObject: { teacher_id: props.teacher.id, class_id: props.classId, title: title(), ranks: ranks() } });
			toast.success("Οι βαθμίδες αποθηκεύτηκαν");
			props.onSaved();
			props.onClose();
		} catch (error) {
			toast.error(error, { title: "Οι βαθμίδες δεν αποθηκεύτηκαν" });
		} finally {
			setBusy(false);
		}
	};

	return (
		<>
			<header class="flex items-center gap-3 border-b border-line px-6 py-4 max-sm:px-4">
				<Icon name="teacher" class="text-2xl text-accent-ink" />
				<div class="grid min-w-0 flex-1">
					<h2 id={TITLE_ID} class="truncate font-anaktoria text-2xl">
						{props.teacher.fullname}
					</h2>
					<p class={hintClass}>Βαθμίδες και αποφάσεις · {props.departmentLabel}</p>
				</div>
				<DialogCloseButton class="size-9 shrink-0 text-lg" onClick={props.onClose} />
			</header>

			<form
				class="grid min-h-0 flex-1 content-start gap-5 overflow-y-auto px-6 py-5 max-sm:px-4"
				id="teacher-ranks-form"
				onSubmit={(e) => {
					e.preventDefault();
					void save();
				}}>
				<label class={`${labelClass} w-fit`}>
					Τίτλος σήμερα
					<select class={fieldClass} value={title()} onChange={(e) => setTitle(Number(e.currentTarget.value) as RankTitle)}>
						<For each={[0, 1, 2] as RankTitle[]}>{(t) => <option value={t}>{label(t)}</option>}</For>
					</select>
				</label>

				<fieldset class="grid gap-3">
					<legend class="mb-1 text-sm font-semibold">Ιστορικό βαθμίδων</legend>
					<p class={hintClass}>
						Από ποιο σχολικό έτος δίδαξε με κάθε βαθμίδα και με ποια απόφαση του Υπουργείου εγκρίθηκε (αριθμός πρωτοκόλλου και ημερομηνία, όπως
						γράφεται στην επιστολή, π.χ. 123456/01.12.2020). Μόνο όσες βαθμίδες είχε.
					</p>
					<For each={RANK_ORDER}>
						{(t) => (
							<div
								class="grid items-end gap-3 rounded-xl border border-line p-3 sm:grid-cols-[10rem_11rem_minmax(0,1fr)]"
								classList={{ "bg-surface-muted": drafts()[t].held }}>
								<label class="flex items-center gap-2 self-center font-semibold">
									<input
										type="checkbox"
										class="size-4 accent-red-800"
										checked={drafts()[t].held}
										onChange={(e) => update(t, { held: e.currentTarget.checked })}
									/>
									{label(t)}
								</label>
								<label class={labelClass} classList={{ "opacity-50": !drafts()[t].held }}>
									Από το σχολικό έτος
									<select
										class={fieldClass}
										disabled={!drafts()[t].held}
										value={drafts()[t].from_year}
										onChange={(e) => update(t, { from_year: e.currentTarget.value })}>
										<For each={years}>{(y) => <option value={y}>{y}</option>}</For>
									</select>
								</label>
								<label class={labelClass} classList={{ "opacity-50": !drafts()[t].held }}>
									Απόφαση του Υπουργείου
									<input
										class={fieldClass}
										disabled={!drafts()[t].held}
										maxLength={120}
										value={drafts()[t].decision}
										placeholder="αριθμός/ημερομηνία"
										onInput={(e) => update(t, { decision: e.currentTarget.value })}
									/>
								</label>
							</div>
						)}
					</For>
					<Show when={invalid()}>
						<p class="text-sm font-semibold text-amber-700 dark:text-amber-300">{invalid()}</p>
					</Show>
				</fieldset>
			</form>

			<footer class="flex flex-wrap items-center justify-end gap-3 border-t border-line px-6 py-4 max-sm:px-4">
				<button type="button" class={secondaryButtonClass} onClick={props.onClose}>
					Άκυρο
				</button>
				<button type="submit" form="teacher-ranks-form" class={primaryButtonClass} disabled={busy() || !!invalid()}>
					<Icon name={busy() ? "spinner" : "check"} spin={busy()} />
					Αποθήκευση
				</button>
			</footer>
		</>
	);
}
