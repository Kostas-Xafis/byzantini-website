import DateInput from "@components/input/DateInput.solid";
import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import { schoolYearOf } from "@lib/pupils/years";
import { parseDayMonthYear } from "@utilities/forms";
import { For, Index, Show, createSignal, onMount } from "solid-js";
import { dateToIso, isoToTime } from "../voithimata/certificatePrint";
import { hintClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import { stampUrl, type Signer } from "./ExamSheetPaper.solid";

/**
 * The settings behind the sheets:
 * - the ministry decision and the exam day of each year's κατατακτήριες (quoted by «Κατετάγη …», the «Βεβαίωση
 *   κατάταξης» and the «Πρακτικό κατατακτηρίων»; every admin), and the day of the απολυτήριες (the default day of a
 *   new «Πρακτικό απολυτηρίων»; each Πρακτικό keeps its own, the exams span several days);
 * - the principal, who signs every sheet. The teachers' signatures are uploaded on the «Καθηγητές» page;
 * - the school's stamp, printed between the two signatures.
 */

const field = "w-full rounded-lg border border-line bg-surface-muted px-3 py-2 text-ink focus:outline-hidden focus:ring-2 focus:ring-accent-ink/40";

/** "2025-2026": two consecutive years (what the server accepts, and what the sheets look up). */
const isSchoolYear = (year: string) => /^\d{4}-\d{4}$/.test(year) && Number(year.slice(5)) === Number(year.slice(0, 4)) + 1;

type Props = { signers: Signer[]; directorId: number | null; stamp: string; onChanged: () => void };

export default function ExamSheetsSettings(props: Props) {
	return (
		<div class="grid gap-6">
			<Decisions />
			<Principal {...props} />
			<Stamp stamp={props.stamp} onChanged={props.onChanged} />
		</div>
	);
}

type DecisionRow = { year: string; decision: string; exam_date: string; final_date: string };

function Decisions() {
	const [rows, setRows] = createSignal<DecisionRow[]>([]);
	const [busy, setBusy] = createSignal(false);
	// Saving replaces every stored decision: never before they have loaded, or it would erase them.
	const [state, setState] = createSignal<"loading" | "ready" | "failed">("loading");
	const load = async () => {
		setState("loading");
		try {
			const res = await apiCall("ExamSheets.decisions");
			if (!("data" in res)) throw new Error("Δεν φορτώθηκαν οι αποφάσεις");
			setRows(res.data.map((r) => ({ ...r, exam_date: r.exam_date ?? "", final_date: r.final_date ?? "" })));
			setState("ready");
		} catch (error) {
			setState("failed");
			toast.error(error, { title: "Αποτυχία φόρτωσης των αποφάσεων" });
		}
	};
	onMount(() => void load());
	const addYear = () => {
		const last =
			rows()
				.map((r) => Number(r.year.slice(0, 4)))
				.sort((a, b) => b - a)[0] ?? new Date().getFullYear() - 1;
		setRows([...rows(), { year: schoolYearOf(last + 1), decision: "", exam_date: "", final_date: "" }]);
	};
	const save = async () => {
		if (state() !== "ready") return;
		// A row left completely empty is dropped; anything else must be a valid year, never silently lost.
		const filled = rows().filter((r) => r.year || r.decision.trim() || r.exam_date || r.final_date);
		const invalid = filled.find((r) => !isSchoolYear(r.year));
		if (invalid)
			return toast.error(
				invalid.year
					? `Το σχολικό έτος «${invalid.year}» δεν είναι σωστό: γράψτε το όπως 2025-2026.`
					: "Συμπληρώστε το σχολικό έτος κάθε απόφασης (π.χ. 2025-2026).",
				{ title: "Οι αποφάσεις δεν αποθηκεύτηκαν" },
			);
		const years = filled.map((r) => r.year);
		const repeated = years.find((y, i) => years.indexOf(y) !== i);
		if (repeated) return toast.error(`Το σχολικό έτος ${repeated} γράφεται δύο φορές.`, { title: "Οι αποφάσεις δεν αποθηκεύτηκαν" });
		setBusy(true);
		try {
			await apiCall("ExamSheets.saveDecisions", { RequestObject: filled });
			toast.success("Οι αποφάσεις και οι ημερομηνίες αποθηκεύτηκαν: τα έγγραφα τις χρησιμοποιούν");
		} catch (error) {
			toast.error(error, { title: "Αποτυχία αποθήκευσης" });
		} finally {
			setBusy(false);
		}
	};
	return (
		<section class="grid gap-3">
			<h3 class="font-bold">Εξετάσεις: αποφάσεις και ημερομηνίες</h3>
			<p class={hintClass}>
				Για κάθε σχολικό έτος: ο αριθμός και η ημερομηνία της απόφασης του Υπουργείου Πολιτισμού για τις κατατακτήριες, όπως γράφεται στο κείμενο
				«Κατετάγη …» (π.χ. 430968/06.10.2025), η ημέρα των κατατακτηρίων και η ημέρα των απολυτηρίων. Τα χρησιμοποιούν οι βεβαιώσεις, τα δελτία και τα
				πρακτικά. Η ημέρα των απολυτηρίων μπαίνει σε κάθε νέο Πρακτικό απολυτηρίων και αλλάζει μέσα σε αυτό, όταν οι εξετάσεις γίνονται σε περισσότερες
				ημέρες.
			</p>
			<div class="grid gap-2">
				<Show when={rows().length > 0}>
					<div class="hidden gap-2 text-xs font-semibold text-ink-muted lg:flex">
						<span class="w-36 shrink-0">Σχολικό έτος</span>
						<span class="flex-1">Υπουργική απόφαση (κατατακτήριες)</span>
						<span class="w-44 shrink-0">Κατατακτήριες</span>
						<span class="w-44 shrink-0">Απολυτήριες</span>
					</div>
				</Show>
				{/* Index, not For: a row keeps its fields (and the focus) while it is typed into. */}
				<Index each={rows()}>
					{(row, i) => {
						const update = (patch: Partial<DecisionRow>) => setRows(rows().map((r, j) => (j === i ? { ...r, ...patch } : r)));
						/** The shared ηη/μμ/εεεε field: an impossible date is not taken (the field shows it as invalid). */
						const readDate = (key: "exam_date" | "final_date") => (e: Event) => {
							const text = (e.target as HTMLInputElement).value.trim();
							if (!text) return update({ [key]: "" });
							const day = parseDayMonthYear(text);
							if (day) update({ [key]: dateToIso(day) });
						};
						return (
							<div class="flex flex-wrap gap-2 lg:flex-nowrap">
								<input
									class={`${field} max-w-36`}
									aria-label="Σχολικό έτος"
									value={row().year}
									onInput={(e) => update({ year: e.currentTarget.value.trim() })}
								/>
								<input
									class={`${field} min-w-48 flex-1`}
									aria-label={`Απόφαση ${row().year}`}
									value={row().decision}
									onInput={(e) => update({ decision: e.currentTarget.value })}
								/>
								<div class="w-44 shrink-0" onInput={readDate("exam_date")} onChange={readDate("exam_date")}>
									<DateInput
										name={`placement-date-${i}`}
										prefix="decisions"
										value={isoToTime(row().exam_date)}
										ariaLabel={`Ημερομηνία κατατακτηρίων ${row().year}`}
									/>
								</div>
								<div class="w-44 shrink-0" onInput={readDate("final_date")} onChange={readDate("final_date")}>
									<DateInput
										name={`final-date-${i}`}
										prefix="decisions"
										value={isoToTime(row().final_date)}
										ariaLabel={`Ημερομηνία απολυτηρίων ${row().year}`}
									/>
								</div>
							</div>
						);
					}}
				</Index>
			</div>
			<Show when={state() === "loading"}>
				<p class={hintClass}>Φόρτωση…</p>
			</Show>
			<Show when={state() === "failed"}>
				<p class="text-sm font-semibold text-danger">
					Οι αποφάσεις δεν φορτώθηκαν, γι' αυτό δεν μπορούν να αποθηκευτούν.{" "}
					<button type="button" class="underline underline-offset-4" onClick={() => void load()}>
						Δοκιμάστε ξανά
					</button>
				</p>
			</Show>
			<div class="flex flex-wrap gap-2">
				<button type="button" class={secondaryButtonClass} disabled={state() !== "ready"} onClick={addYear}>
					<Icon name="plus" />
					Έτος
				</button>
				<button type="button" class={secondaryButtonClass} disabled={busy() || state() !== "ready"} onClick={save}>
					<Icon name="check" />
					Αποθήκευση
				</button>
			</div>
		</section>
	);
}

/**
 * The principal signs every sheet as «Ὁ Διευθυντής τῆς Σχολῆς». The signatures themselves are uploaded on the
 * «Καθηγητές» page (the teacher's «Επεξεργασία»).
 */
function Principal(props: Props) {
	const [busy, setBusy] = createSignal(false);
	const missing = () => props.signers.filter((s) => !s.former && !s.signature).length;
	const director = () => props.signers.find((s) => s.id === props.directorId);

	const save = async (id: number | null) => {
		setBusy(true);
		try {
			await apiCall("ExamSheets.saveDirector", { RequestObject: { id } });
			toast.success("Ο Διευθυντής ορίστηκε");
			props.onChanged();
		} catch (error) {
			toast.error(error, { title: "Η ενέργεια απέτυχε" });
		} finally {
			setBusy(false);
		}
	};

	return (
		<section class="grid gap-3">
			<h3 class="font-bold">Διευθυντής και υπογραφές</h3>
			<label class="grid max-w-md gap-1 text-sm font-semibold">
				Διευθυντής της Σχολής (υπογράφει όλα τα έγγραφα)
				<select
					class={field}
					disabled={busy()}
					value={props.directorId ?? ""}
					onChange={(e) => void save(e.currentTarget.value ? Number(e.currentTarget.value) : null)}>
					<option value="">(δεν έχει οριστεί)</option>
					<For each={props.signers.filter((s) => !s.former || s.id === props.directorId)}>{(s) => <option value={s.id}>{s.fullname}</option>}</For>
				</select>
			</label>
			<Show when={director() && !director()!.signature}>
				<p class="text-sm font-semibold text-amber-700 dark:text-amber-300">Ο Διευθυντής δεν έχει ακόμη υπογραφή.</p>
			</Show>
			<p class={hintClass}>
				Οι υπογραφές των καθηγητών ανεβαίνουν στη σελίδα{" "}
				<a class="font-semibold text-accent-ink underline underline-offset-4" href="/admin/teachers">
					«Καθηγητές»
				</a>
				, στην «Επεξεργασία» κάθε καθηγητή.
				<Show when={missing() > 0}> {missing()} καθηγητές δεν έχουν ακόμη υπογραφή.</Show>
			</p>
		</section>
	);
}

/** The school's round stamp, printed between the teacher's and the principal's signature on every sheet. */
function Stamp(props: { stamp: string; onChanged: () => void }) {
	const [busy, setBusy] = createSignal(false);
	let picker!: HTMLInputElement;

	const run = async (action: () => Promise<unknown>, done: string) => {
		setBusy(true);
		try {
			await action();
			toast.success(done);
			props.onChanged();
		} catch (error) {
			toast.error(error, { title: "Η ενέργεια απέτυχε" });
		} finally {
			setBusy(false);
		}
	};
	const upload = (file: File | undefined) => {
		if (!file) return;
		void run(() => apiCall("ExamSheets.stampUpload", { RequestObject: file }), "Η σφραγίδα αποθηκεύτηκε");
		picker.value = "";
	};

	return (
		<section class="grid gap-3">
			<h3 class="font-bold">Σφραγίδα της Σχολής</h3>
			<p class={hintClass}>Τυπώνεται σε κάθε δελτίο ανάμεσα στην υπογραφή του διδάσκοντος και του Διευθυντή. Εικόνα PNG, JPEG ή WebP σε λευκό φόντο.</p>
			<div class="flex flex-wrap items-center gap-4">
				<Show when={props.stamp} fallback={<p class="text-sm font-semibold text-amber-700 dark:text-amber-300">Δεν έχει ανέβει σφραγίδα.</p>}>
					<img class="size-28 rounded-lg bg-white object-contain p-1 ring-1 ring-line" src={stampUrl(props.stamp)} alt="Σφραγίδα της Σχολής" />
				</Show>
				<input ref={picker} type="file" accept="image/png,image/jpeg,image/webp" class="hidden" onChange={(e) => upload(e.currentTarget.files?.[0])} />
				<button type="button" class={secondaryButtonClass} disabled={busy()} onClick={() => picker.click()}>
					<Icon name="image" />
					{props.stamp ? "Αλλαγή σφραγίδας" : "Ανέβασμα σφραγίδας"}
				</button>
				<Show when={props.stamp}>
					<button
						type="button"
						class={secondaryButtonClass}
						disabled={busy()}
						onClick={() =>
							window.confirm("Να αφαιρεθεί η σφραγίδα από τα δελτία;") &&
							void run(() => apiCall("ExamSheets.stampDelete"), "Η σφραγίδα αφαιρέθηκε")
						}>
						<Icon name="trash" />
						Αφαίρεση
					</button>
				</Show>
			</div>
		</section>
	);
}
