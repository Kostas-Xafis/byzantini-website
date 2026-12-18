import Dialog, { DialogCloseButton } from "@components/other/Dialog.solid";
import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import { DOCUMENT_EMAILS, documentFileName, type DocumentEmailTarget } from "@lib/documents/email";
import { Show, createResource, createSignal, createUniqueId } from "solid-js";
import { hintClass, primaryButtonClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import { documentHtml, downloadDocumentPdf, hasBlanks } from "./documentPdf.client";

/**
 * «Λήψη PDF» and, for a document about one student, «Αποστολή με email»: the two buttons every preview of «Έγγραφα
 * Σχολής» has (the editors, the tabs' previews, the print pages). `papers` reads the A4 pages at the moment of the
 * click, so what is downloaded or sent is what is on screen. The caller lays the buttons out (they are siblings).
 */

type Props = {
	papers: () => HTMLElement[];
	/** «Βεβαίωση σπουδών, Παπαδόπουλος Γεώργιος»: the file's name. */
	title: string;
	/** The student it is about; without it there is no email button. */
	email?: DocumentEmailTarget | null;
	/** Why the document cannot be sent yet (e.g. unsaved changes); the email button is disabled and says so. */
	emailBlocked?: string;
	disabled?: boolean;
	buttonClass?: string;
};

export default function DocumentActions(props: Props) {
	const [downloading, setDownloading] = createSignal(false);
	const [sending, setSending] = createSignal<DocumentEmailTarget | null>(null);
	const buttonClass = () => props.buttonClass ?? secondaryButtonClass;

	const download = async () => {
		setDownloading(true);
		try {
			await downloadDocumentPdf(props.papers, props.title);
		} catch (error) {
			toast.error(error, { title: "Αποτυχία λήψης του PDF" });
		} finally {
			setDownloading(false);
		}
	};

	return (
		<>
			<button type="button" class={buttonClass()} disabled={props.disabled || downloading()} onClick={() => void download()}>
				<Icon name={downloading() ? "spinner" : "download"} spin={downloading()} />
				{downloading() ? "Δημιουργία PDF…" : "Λήψη PDF"}
			</button>
			<Show when={props.email}>
				{(target) => (
					<button
						type="button"
						class={buttonClass()}
						disabled={props.disabled || !!props.emailBlocked}
						title={props.emailBlocked}
						onClick={() => setSending(target())}>
						<Icon name="mail" />
						Αποστολή με email
					</button>
				)}
			</Show>
			<Dialog
				open={!!sending()}
				onClose={() => setSending(null)}
				label="Αποστολή με email"
				closeOnBackdrop={false}
				backdropClass="modal no-print fixed z-6000 inset-0 grid h-full w-full bg-black/35 p-4 backdrop-blur-[3px] dark:bg-black/60"
				class="relative grid max-h-[94vh] w-full max-w-140 place-self-center overflow-y-auto rounded-2xl bg-surface font-sans text-ink shadow-2xl shadow-black/25 ring-1 ring-black/5 focus-visible:outline-hidden">
				<SendForm target={sending()!} title={props.title} papers={props.papers} onClose={() => setSending(null)} />
			</Dialog>
		</>
	);
}

const fieldClass = "w-full rounded-lg border border-line bg-surface-muted px-3 py-2 text-ink focus:outline-hidden focus:ring-2 focus:ring-accent-ink/40";

function SendForm(props: { target: DocumentEmailTarget; title: string; papers: () => HTMLElement[]; onClose: () => void }) {
	const id = createUniqueId();
	const [recipient] = createResource(
		() => props.target.pupil_id,
		async (pupil) => {
			try {
				const res = await apiCall("Documents.recipient", { UrlArgs: { id: pupil } });
				return "data" in res ? res.data : null;
			} catch (error) {
				toast.error(error, { title: "Αποτυχία φόρτωσης του email του μαθητή" });
				return null;
			}
		},
	);
	/** What the admin typed; until then the address of the Μαθητολόγιο. */
	const [typed, setTyped] = createSignal<string | null>(null);
	const [message, setMessage] = createSignal("");
	const [busy, setBusy] = createSignal(false);
	const email = () => typed() ?? recipient()?.email ?? "";
	const blanks = hasBlanks(props.papers());

	const send = async () => {
		setBusy(true);
		try {
			const to = email().trim();
			const { kind, pupil_id, class_id, instrument_id, school_year, exam_kind } = props.target;
			const res = await apiCall("Documents.email", {
				RequestObject: {
					kind,
					pupil_id,
					class_id,
					instrument_id,
					school_year,
					exam_kind,
					title: props.title,
					email: to,
					message: message(),
					html: await documentHtml(props.papers, props.title),
				},
			});
			if ("data" in res && res.data.dry_run) toast.warning(`Δοκιμαστική λειτουργία: το email προς ${to} ετοιμάστηκε, αλλά δεν στάλθηκε.`);
			else toast.success(`Το έγγραφο στάλθηκε στο ${to}`);
			props.onClose();
		} catch (error) {
			toast.error(error, { title: "Αποτυχία αποστολής" });
		} finally {
			setBusy(false);
		}
	};

	return (
		<form
			class="grid gap-4 p-6 max-sm:p-4"
			onSubmit={(e) => {
				e.preventDefault();
				if (!busy()) void send();
			}}>
			<header class="flex items-center gap-3">
				<Icon name="mail" class="text-2xl text-accent-ink" />
				<div class="grid min-w-0 flex-1">
					<h2 class="font-anaktoria text-2xl">Αποστολή με email</h2>
					<p class={hintClass}>
						{DOCUMENT_EMAILS[props.target.kind].label}
						{recipient()?.name ? ` · ${recipient()!.name}` : ""}
					</p>
				</div>
				<DialogCloseButton class="size-9 shrink-0 text-lg" onClick={props.onClose} />
			</header>

			<Show when={blanks}>
				<p class="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
					Το έγγραφο έχει κενά που δεν έχουν συμπληρωθεί. Ελέγξτε το πριν το στείλετε.
				</p>
			</Show>

			<label class="grid gap-1 text-sm font-semibold">
				Προς
				<input
					class={fieldClass}
					type="email"
					required
					maxlength={254}
					autocomplete="off"
					data-autofocus
					placeholder={recipient.loading ? "Φόρτωση…" : "email"}
					value={email()}
					onInput={(e) => setTyped(e.currentTarget.value)}
					aria-describedby={`${id}-to`}
				/>
				<span id={`${id}-to`} class={`${hintClass} font-normal`}>
					{recipient.loading
						? "Φόρτωση του email από το Μαθητολόγιο…"
						: recipient()?.email
							? "Το email του μαθητή στο Μαθητολόγιο. Μπορείτε να γράψετε άλλο για αυτή την αποστολή."
							: "Ο μαθητής δεν έχει email στο Μαθητολόγιο: γράψτε το εδώ."}
				</span>
			</label>

			<label class="grid gap-1 text-sm font-semibold">
				Μήνυμα (προαιρετικό)
				<textarea class={fieldClass} rows={4} maxlength={2000} value={message()} onInput={(e) => setMessage(e.currentTarget.value)} />
				<span class={`${hintClass} font-normal`}>Μπαίνει στο έτοιμο κείμενο του email, μετά την πρώτη πρόταση.</span>
			</label>

			<p class="flex items-center gap-2 rounded-lg bg-surface-muted px-3 py-2 text-sm wrap-anywhere">
				<Icon name="file-pdf" class="shrink-0 text-lg text-accent-ink" />
				{documentFileName(props.title)}
			</p>

			<footer class="flex flex-wrap items-center justify-end gap-3">
				<button type="button" class={secondaryButtonClass} disabled={busy()} onClick={props.onClose}>
					Ακύρωση
				</button>
				<button type="submit" class={primaryButtonClass} disabled={busy() || recipient.loading}>
					<Icon name={busy() ? "spinner" : "send"} spin={busy()} />
					{busy() ? "Αποστολή…" : "Αποστολή"}
				</button>
			</footer>
		</form>
	);
}
