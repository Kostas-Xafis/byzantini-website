import Dialog, { DialogCloseButton } from "@components/other/Dialog.solid";
import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import { schoolYearOf } from "@lib/pupils/years";
import { MAX_TRACKS, RANK_ORDER, departmentTracks, rankOrderError, type RankTitle, type UpgradeTeacher } from "@lib/teachers/upgrade";
import { teacherTitleByGender } from "@utilities/text";
import { For, Index, Show, createSignal } from "solid-js";
import { hintClass, primaryButtonClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import { fieldClass, labelClass } from "../voithimata/CertificateEditor.solid";

/**
 * «Βαθμίδες» of one teacher in one department (the «Αναδιαβάθμιση διδασκόντων» tab): the rank today (`teachers.title`)
 * and, for each rank held, from which school year and by which ministry decision (`TeacherRanks.save`). What the
 * register cannot know; the letter to the ministry quotes it. A teacher approved more than once (one approval per
 * degree, «Πτυχίο 1», «Πτυχίο 2», …) has one set of ranks per approval, and the letter names them once per approval.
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
type TrackDraft = { label: string; ranks: Record<RankTitle, Draft> };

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
	const stored = departmentTracks(props.teacher.ranks, props.classId);
	const years = yearOptions(props.firstYear, props.currentYear);
	const [title, setTitle] = createSignal<RankTitle>(props.teacher.title);
	const emptyTrack = (): TrackDraft => ({
		label: "",
		ranks: Object.fromEntries(
			RANK_ORDER.map((t) => [t, { held: false, from_year: t === 0 ? props.currentYear : props.firstYear, decision: "" }]),
		) as Record<RankTitle, Draft>,
	});
	const [tracks, setTracks] = createSignal<TrackDraft[]>(
		stored.length === 0
			? [emptyTrack()]
			: stored.map((track) => {
					const draft = emptyTrack();
					draft.label = track.label;
					for (const rank of track.ranks) draft.ranks[rank.title] = { held: true, from_year: rank.from_year, decision: rank.decision };
					return draft;
				}),
	);
	const [busy, setBusy] = createSignal(false);
	const label = (t: RankTitle) => teacherTitleByGender(t, props.teacher.gender);
	const update = (i: number, t: RankTitle, change: Partial<Draft>) =>
		setTracks((all) => all.map((track, j) => (j === i ? { ...track, ranks: { ...track.ranks, [t]: { ...track.ranks[t], ...change } } } : track)));
	const setLabel = (i: number, value: string) => setTracks((all) => all.map((track, j) => (j === i ? { ...track, label: value } : track)));
	const ranks = () =>
		tracks().flatMap((track, i) =>
			RANK_ORDER.filter((t) => track.ranks[t].held).map((t) => ({
				track: i,
				track_label: track.label.trim(),
				title: t,
				from_year: track.ranks[t].from_year,
				decision: track.ranks[t].decision.trim(),
			})),
		);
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

				<p class={hintClass}>
					Από ποιο σχολικό έτος δίδαξε με κάθε βαθμίδα και με ποια απόφαση του Υπουργείου εγκρίθηκε (αριθμός πρωτοκόλλου και ημερομηνία, όπως γράφεται
					στην επιστολή, π.χ. 123456/01.12.2020). Μόνο όσες βαθμίδες είχε. Όποιος εγκρίθηκε ξεχωριστά για περισσότερα πτυχία έχει ένα ιστορικό για
					κάθε πτυχίο («Προσθήκη πτυχίου»): η επιστολή τον αναφέρει μία φορά για το καθένα.
				</p>

				<Index each={tracks()}>
					{(track, i) => (
						<fieldset class="grid gap-3">
							<legend class="mb-1 flex w-full flex-wrap items-center gap-2 text-sm font-semibold">
								<span>{tracks().length > 1 ? `Ιστορικό βαθμίδων, πτυχίο ${i + 1}` : "Ιστορικό βαθμίδων"}</span>
								<Show when={tracks().length > 1}>
									<button
										type="button"
										class="ml-auto text-sm font-semibold text-danger underline underline-offset-4"
										onClick={() => setTracks((all) => all.filter((_, j) => j !== i))}>
										Αφαίρεση πτυχίου
									</button>
								</Show>
							</legend>
							<Show when={tracks().length > 1}>
								<label class={`${labelClass} max-w-md`}>
									Ποιο πτυχίο (σημείωση για τη Γραμματεία, δεν τυπώνεται)
									<input
										class={fieldClass}
										maxLength={80}
										value={track().label}
										placeholder="π.χ. Πτυχίο Βυζαντινής Μουσικής"
										onInput={(e) => setLabel(i, e.currentTarget.value)}
									/>
								</label>
							</Show>
							<For each={RANK_ORDER}>
								{(t) => (
									<div
										class="grid items-end gap-3 rounded-xl border border-line p-3 sm:grid-cols-[10rem_11rem_minmax(0,1fr)]"
										classList={{ "bg-surface-muted": track().ranks[t].held }}>
										<label class="flex items-center gap-2 self-center font-semibold">
											<input
												type="checkbox"
												class="size-4 accent-red-800"
												checked={track().ranks[t].held}
												onChange={(e) => update(i, t, { held: e.currentTarget.checked })}
											/>
											{label(t)}
										</label>
										<label class={labelClass} classList={{ "opacity-50": !track().ranks[t].held }}>
											Από το σχολικό έτος
											<select
												class={fieldClass}
												disabled={!track().ranks[t].held}
												value={track().ranks[t].from_year}
												onChange={(e) => update(i, t, { from_year: e.currentTarget.value })}>
												<For each={years}>{(y) => <option value={y}>{y}</option>}</For>
											</select>
										</label>
										<label class={labelClass} classList={{ "opacity-50": !track().ranks[t].held }}>
											Απόφαση του Υπουργείου
											<input
												class={fieldClass}
												disabled={!track().ranks[t].held}
												maxLength={120}
												value={track().ranks[t].decision}
												placeholder="αριθμός/ημερομηνία"
												onInput={(e) => update(i, t, { decision: e.currentTarget.value })}
											/>
										</label>
									</div>
								)}
							</For>
						</fieldset>
					)}
				</Index>
				<Show when={tracks().length < MAX_TRACKS}>
					<button type="button" class={`${secondaryButtonClass} w-fit`} onClick={() => setTracks((all) => [...all, emptyTrack()])}>
						<Icon name="plus" />
						Προσθήκη πτυχίου
					</button>
				</Show>
				<Show when={invalid()}>
					<p class="text-sm font-semibold text-amber-700 dark:text-amber-300">{invalid()}</p>
				</Show>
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
