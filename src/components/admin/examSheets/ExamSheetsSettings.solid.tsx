import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import { schoolYearOf } from "@lib/pupils/years";
import { For, Show, createSignal, onMount } from "solid-js";
import { hintClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import { type Signer } from "./ExamSheetPaper.solid";

/**
 * The settings behind the sheets:
 * - the ministry decision of each year's κατατακτήριες (quoted by «Κατετάγη …»; every admin);
 * - the principal, who signs every sheet. The teachers' signatures are uploaded on the «Καθηγητές» page.
 */

const field = "w-full rounded-lg border border-line bg-surface-muted px-3 py-2 text-ink focus:outline-hidden focus:ring-2 focus:ring-accent-ink/40";

type Props = { signers: Signer[]; directorId: number | null; onChanged: () => void };

export default function ExamSheetsSettings(props: Props) {
	return (
		<div class="grid gap-6">
			<Decisions />
			<Principal {...props} />
		</div>
	);
}

function Decisions() {
	const [rows, setRows] = createSignal<{ year: string; decision: string }[]>([]);
	const [busy, setBusy] = createSignal(false);
	onMount(async () => {
		try {
			const res = await apiCall("ExamSheets.decisions");
			if ("data" in res) setRows(res.data);
		} catch (error) {
			toast.error(error, { title: "Αποτυχία φόρτωσης των αποφάσεων" });
		}
	});
	const addYear = () => {
		const last =
			rows()
				.map((r) => Number(r.year.slice(0, 4)))
				.sort((a, b) => b - a)[0] ?? new Date().getFullYear() - 1;
		setRows([...rows(), { year: schoolYearOf(last + 1), decision: "" }]);
	};
	const save = async () => {
		setBusy(true);
		try {
			await apiCall("ExamSheets.saveDecisions", { RequestObject: rows().filter((r) => /^\d{4}-\d{4}$/.test(r.year)) });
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
			<div class="flex flex-wrap gap-2">
				<button type="button" class={secondaryButtonClass} onClick={addYear}>
					<Icon name="plus" />
					Έτος
				</button>
				<button type="button" class={secondaryButtonClass} disabled={busy()} onClick={save}>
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
				Διευθυντής της Σχολής (υπογράφει όλα τα δελτία)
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
