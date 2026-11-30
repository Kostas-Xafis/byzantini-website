import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import { toPolytonic } from "@lib/examSheets/polytonic";
import { schoolYearOf } from "@lib/pupils/years";
import { For, Show, createMemo, createSignal, onMount } from "solid-js";
import { useCurrentUser } from "../currentUser";
import { hintClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import { signatureUrl, signerName, type Signer } from "./ExamSheetPaper.solid";

/**
 * The settings behind the sheets:
 * - the ministry decision of each year's κατατακτήριες (quoted by «Κατετάγη …»; every admin);
 * - the principal (signs every sheet) and each teacher's scanned signature and printed name (owner + sysadmin,
 *   permission `signatures`; everyone else sees them read-only). Signatures are private files, never public.
 */

const field = "w-full rounded-lg border border-line bg-surface-muted px-3 py-2 text-ink focus:outline-hidden focus:ring-2 focus:ring-accent-ink/40";

type Props = { signers: Signer[]; directorId: number | null; onChanged: () => void };

export default function ExamSheetsSettings(props: Props) {
	const user = useCurrentUser();
	const canEdit = () => user()?.permissions.signatures === true;

	return (
		<div class="grid gap-6">
			<Decisions />
			<Signatures {...props} canEdit={canEdit()} />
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

function Signatures(props: Props & { canEdit: boolean }) {
	const [query, setQuery] = createSignal("");
	const [showFormer, setShowFormer] = createSignal(false);
	const [busy, setBusy] = createSignal<number | null>(null);

	const visible = createMemo(() => {
		const q = query().trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
		return props.signers
			.filter((s) => showFormer() || !s.former || s.id === props.directorId)
			.filter((s) => !q || s.fullname.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").includes(q));
	});
	const missing = () => props.signers.filter((s) => !s.former && !s.signature).length;

	const run = async (id: number, action: () => Promise<unknown>, message: string) => {
		setBusy(id);
		try {
			await action();
			toast.success(message);
			props.onChanged();
		} catch (error) {
			toast.error(error, { title: "Η ενέργεια απέτυχε" });
		} finally {
			setBusy(null);
		}
	};

	const upload = (signer: Signer, file: File | undefined) => {
		if (!file) return;
		void run(signer.id, () => apiCall("ExamSheets.uploadSignature", { RequestObject: file, UrlArgs: { id: signer.id } }), "Η υπογραφή αποθηκεύτηκε");
	};

	return (
		<section class="grid gap-3">
			<h3 class="font-bold">Υπογραφές</h3>
			<p class={hintClass}>
				Η σκαναρισμένη υπογραφή κάθε καθηγητή (PNG ή JPEG, σε λευκό φόντο) και το όνομα που τυπώνεται κάτω από αυτή, σε πολυτονικό και με τον τίτλο
				(π.χ. «Πρωτ. Σωτήριος Ἀλεβιζάκης»). Οι υπογραφές δεν δημοσιεύονται πουθενά: φαίνονται μόνο εδώ και στα δελτία.
				<Show when={!props.canEdit}> Αλλαγές κάνει μόνο ο ιδιοκτήτης ή ο διαχειριστής συστήματος.</Show>
			</p>

			<label class="grid max-w-md gap-1 text-sm font-semibold">
				Διευθυντής της Σχολής (υπογράφει όλα τα δελτία)
				<select
					class={field}
					disabled={!props.canEdit}
					value={props.directorId ?? ""}
					onChange={(e) => {
						const id = e.currentTarget.value ? Number(e.currentTarget.value) : null;
						void run(id ?? 0, () => apiCall("ExamSheets.saveDirector", { RequestObject: { id } }), "Ο Διευθυντής ορίστηκε");
					}}>
					<option value="">(δεν έχει οριστεί)</option>
					<For each={props.signers.filter((s) => !s.former || s.id === props.directorId)}>{(s) => <option value={s.id}>{s.fullname}</option>}</For>
				</select>
			</label>

			<div class="flex flex-wrap items-center gap-3">
				<input
					class={`${field} max-w-xs`}
					type="search"
					placeholder="Αναζήτηση καθηγητή"
					aria-label="Αναζήτηση καθηγητή"
					value={query()}
					onInput={(e) => setQuery(e.currentTarget.value)}
				/>
				<label class="flex items-center gap-2 text-sm">
					<input type="checkbox" class="size-4 accent-red-800" checked={showFormer()} onChange={(e) => setShowFormer(e.currentTarget.checked)} />
					Και οι πρώην διδάσκοντες
				</label>
				<Show when={missing() > 0}>
					<span class="text-sm font-semibold text-amber-700 dark:text-amber-300">{missing()} καθηγητές χωρίς υπογραφή</span>
				</Show>
			</div>

			<ul class="grid divide-y divide-line">
				<For each={visible()}>
					{(signer) => (
						<li class="grid gap-2 py-3 sm:grid-cols-[minmax(0,14rem)_8rem_minmax(0,1fr)_auto] sm:items-center">
							<div class="grid min-w-0">
								<span class="font-bold wrap-anywhere">{signer.fullname}</span>
								<Show when={signer.id === props.directorId}>
									<span class="text-xs font-semibold text-accent-ink">Διευθυντής</span>
								</Show>
							</div>
							<div class="grid h-14 w-32 place-items-center overflow-hidden rounded-md bg-white ring-1 ring-black/10">
								<Show when={signer.signature} fallback={<span class="text-xs text-gray-500">χωρίς υπογραφή</span>}>
									<img src={signatureUrl(signer)} alt={`Υπογραφή: ${signer.fullname}`} class="max-h-13 max-w-30 object-contain" />
								</Show>
							</div>
							<SignerName
								signer={signer}
								disabled={!props.canEdit || busy() === signer.id}
								onSave={(name) =>
									run(
										signer.id,
										() => apiCall("ExamSheets.saveSigner", { RequestObject: { id: signer.id, signature_name: name } }),
										"Το όνομα αποθηκεύτηκε",
									)
								}
							/>
							<Show when={props.canEdit}>
								<div class="flex gap-2">
									<label
										class={`${secondaryButtonClass} cursor-pointer`}
										classList={{ "pointer-events-none opacity-50": busy() === signer.id }}>
										<Icon name={busy() === signer.id ? "spinner" : "image"} spin={busy() === signer.id} />
										{signer.signature ? "Αλλαγή" : "Ανέβασμα"}
										<input
											type="file"
											accept="image/png,image/jpeg,image/webp"
											class="sr-only"
											onChange={(e) => {
												upload(signer, e.currentTarget.files?.[0]);
												e.currentTarget.value = "";
											}}
										/>
									</label>
									<Show when={signer.signature}>
										<button
											type="button"
											class={secondaryButtonClass}
											aria-label={`Διαγραφή υπογραφής: ${signer.fullname}`}
											disabled={busy() === signer.id}
											onClick={() => {
												if (!window.confirm(`Διαγραφή της υπογραφής του/της ${signer.fullname};`)) return;
												void run(
													signer.id,
													() => apiCall("ExamSheets.deleteSignature", { UrlArgs: { id: signer.id } }),
													"Η υπογραφή διαγράφηκε",
												);
											}}>
											<Icon name="trash" />
										</button>
									</Show>
								</div>
							</Show>
						</li>
					)}
				</For>
			</ul>
		</section>
	);
}

function SignerName(props: { signer: Signer; disabled: boolean; onSave: (name: string) => Promise<void> }) {
	const [value, setValue] = createSignal(props.signer.signature_name);
	const placeholder = () => toPolytonic(props.signer.fullname);
	return (
		<form
			class="flex gap-2"
			onSubmit={(e) => {
				e.preventDefault();
				void props.onSave(value().trim());
			}}>
			<input
				class={field}
				aria-label={`Όνομα υπογραφής: ${props.signer.fullname}`}
				placeholder={placeholder()}
				title={`Κενό: τυπώνεται «${signerName({ ...props.signer, signature_name: "" })}»`}
				disabled={props.disabled}
				value={value()}
				onInput={(e) => setValue(e.currentTarget.value)}
			/>
			<Show when={value().trim() !== props.signer.signature_name}>
				<button type="submit" class={secondaryButtonClass} disabled={props.disabled} aria-label="Αποθήκευση ονόματος">
					<Icon name="check" />
				</button>
			</Show>
		</form>
	);
}
