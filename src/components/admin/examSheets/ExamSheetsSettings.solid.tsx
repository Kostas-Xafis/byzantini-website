import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import { schoolYearOf } from "@lib/pupils/years";
import { For, Show, createSignal, onMount } from "solid-js";
import { hintClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import { stampUrl, type Signer } from "./ExamSheetPaper.solid";

/**
 * The settings behind the sheets:
 * - the ministry decision of each year's κατατακτήριες (quoted by «Κατετάγη …»; every admin);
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

function Decisions() {
	const [rows, setRows] = createSignal<{ year: string; decision: string }[]>([]);
	const [busy, setBusy] = createSignal(false);
	// Saving replaces every stored decision: never before they have loaded, or it would erase them.
	const [state, setState] = createSignal<"loading" | "ready" | "failed">("loading");
	const load = async () => {
		setState("loading");
		try {
			const res = await apiCall("ExamSheets.decisions");
			if (!("data" in res)) throw new Error("Δεν φορτώθηκαν οι αποφάσεις");
			setRows(res.data);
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
		setRows([...rows(), { year: schoolYearOf(last + 1), decision: "" }]);
	};
	const save = async () => {
		if (state() !== "ready") return;
		// A row left completely empty is dropped; anything else must be a valid year, never silently lost.
		const filled = rows().filter((r) => r.year || r.decision.trim());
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
			toast.success("Οι αποφάσεις αποθηκεύτηκαν: τα δελτία τις χρησιμοποιούν");
		} catch (error) {
			toast.error(error, { title: "Αποτυχία αποθήκευσης" });
		} finally {
			setBusy(false);
		}
	};
	return (
		<section class="grid gap-3">
			<h3 class="font-bold">Υπουργικές αποφάσεις κατατακτηρίων</h3>
			<p class={hintClass}>
				Ο αριθμός και η ημερομηνία της απόφασης του Υπουργείου Πολιτισμού για τις κατατακτήριες κάθε σχολικού έτους, όπως γράφεται στο κείμενο «Κατετάγη
				…» (π.χ. 430968/06.10.2025).
			</p>
			<div class="grid gap-2">
				<For each={rows()}>
					{(row, i) => (
						<div class="flex gap-2">
							<input
								class={`${field} max-w-36`}
								aria-label="Σχολικό έτος"
								value={row.year}
								onInput={(e) => setRows(rows().map((r, j) => (j === i() ? { ...r, year: e.currentTarget.value.trim() } : r)))}
							/>
							<input
								class={field}
								aria-label={`Απόφαση ${row.year}`}
								value={row.decision}
								onInput={(e) => setRows(rows().map((r, j) => (j === i() ? { ...r, decision: e.currentTarget.value } : r)))}
							/>
						</div>
					)}
				</For>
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
					Αποθήκευση αποφάσεων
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
