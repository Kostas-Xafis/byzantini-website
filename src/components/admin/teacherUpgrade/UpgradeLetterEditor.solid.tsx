import Dialog, { DialogCloseButton } from "@components/other/Dialog.solid";
import Icon from "@components/other/Icon.solid";
import type { UpgradeLetter } from "@lib/teachers/upgrade";
import { For, Index, Show, createSignal, type JSX } from "solid-js";
import DocumentActions from "../documents/DocumentActions.solid";
import { papersIn } from "../documents/documentPdf.client";
import { hintClass, primaryButtonClass, secondaryButtonClass } from "../Panel.solid";
import { DateField, PaperPreview, TextArea, TextField } from "../voithimata/CertificateEditor.solid";

/**
 * The editor of the «Αναδιαβάθμιση διδασκόντων» letter: every text of it on the left, the A4 page on the right as it
 * will print, and «Λήψη PDF», «Εκτύπωση». Nothing is saved: the corrections live in the tab until the teachers picked or
 * their ranks change; «Επαναφορά» gives back the computed text.
 */

type Props = {
	open: boolean;
	subtitle: string;
	letter: UpgradeLetter;
	warnings: string[];
	/** Something differs from the computed text («Επαναφορά» is offered). */
	edited: boolean;
	set: <K extends keyof UpgradeLetter>(key: K, value: UpgradeLetter[K]) => void;
	onReset: () => void;
	onPrint: () => void;
	/** The PDF's file name. */
	title: string;
	onClose: () => void;
	/** The A4 page. */
	paper: JSX.Element;
	/** Bumped by «Επαναφορά»: the date field keeps what it was given first, so it is remounted. */
	version: number;
};

const TITLE_ID = "upgrade-letter-editor-title";

export default function UpgradeLetterEditor(props: Props) {
	const [overflows, setOverflows] = createSignal(false);
	let preview: HTMLDivElement | undefined;
	const l = () => props.letter;
	return (
		<Dialog
			open={props.open}
			onClose={props.onClose}
			labelledBy={TITLE_ID}
			closeOnBackdrop={false}
			backdropClass="modal fixed z-5000 inset-0 grid h-full w-full bg-black/35 p-4 backdrop-blur-[3px] dark:bg-black/60"
			class="relative flex max-h-[94vh] w-[min(1300px,97vw)] flex-col place-self-center overflow-hidden rounded-2xl bg-surface text-ink shadow-2xl shadow-black/25 ring-1 ring-black/5 focus-visible:outline-hidden max-sm:max-h-[90dvh]">
			<header class="flex items-center gap-3 border-b border-line px-6 py-4 max-sm:px-4">
				<Icon name="scroll" class="text-2xl text-accent-ink" />
				<div class="grid min-w-0 flex-1">
					<h2 id={TITLE_ID} class="truncate font-anaktoria text-2xl">
						Επιστολή αναδιαβάθμισης
					</h2>
					<p class={hintClass}>{props.subtitle}</p>
				</div>
				<DialogCloseButton class="size-9 shrink-0 text-lg" onClick={props.onClose} />
			</header>

			<div class="grid min-h-0 flex-1 gap-6 overflow-y-auto px-6 py-5 max-sm:px-4 xl:grid-cols-[minmax(0,1fr)_auto]">
				<div class="grid content-start gap-4">
					<Show when={props.warnings.length > 0}>
						<div class="grid gap-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
							<p class="font-bold">Ελέγξτε πριν την εκτύπωση:</p>
							<ul class="list-disc pl-5">
								<For each={props.warnings}>{(w) => <li>{w}</li>}</For>
							</ul>
						</div>
					</Show>
					<div class="grid gap-3 sm:grid-cols-2">
						<TextField label="Αριθμ. Πρωτ." value={l().protocol} onInput={(v) => props.set("protocol", v)} />
						<Show when={props.version + 1} keyed>
							<DateField label="Ημερομηνία" name="upgrade-letter-editor-date" value={l().date} onChange={(iso) => props.set("date", iso)} />
						</Show>
					</div>
					<TextArea label="Παραλήπτης" value={l().recipient} onInput={(v) => props.set("recipient", v)} rows={6} />
					<Show when={l().intro.trim() || l().paragraphs.length > 1}>
						<TextField label="Εισαγωγή" value={l().intro} onInput={(v) => props.set("intro", v)} polytonic />
					</Show>
					<Index each={l().paragraphs}>
						{(paragraph, i) => (
							<TextArea
								label={l().paragraphs.length > 1 ? `Παράγραφος ${i + 1}` : "Κείμενο"}
								value={paragraph()}
								rows={5}
								onInput={(v) =>
									props.set(
										"paragraphs",
										l().paragraphs.map((p, j) => (j === i ? v : p)),
									)
								}
							/>
						)}
					</Index>
					<TextArea label="Κλείσιμο" value={l().closing} onInput={(v) => props.set("closing", v)} rows={3} />
					<p class={hintClass}>
						Οι διορθώσεις δεν αποθηκεύονται: ισχύουν για αυτή την εκτύπωση. Με **διπλούς αστερίσκους** γύρω από λέξεις, αυτές τυπώνονται με έντονα
						γράμματα. Οι αποφάσεις και οι βαθμίδες διορθώνονται μόνιμα από το κουμπί «Βαθμίδες» κάθε διδάσκοντα.
					</p>
				</div>

				<div class="grid content-start gap-2">
					<Show when={overflows()}>
						<p class="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-semibold text-red-900 dark:border-red-700 dark:bg-red-950/40 dark:text-red-100">
							Η επιστολή δεν χωράει σε μία σελίδα: συντομεύστε το κείμενο ή χωρίστε τους διδάσκοντες σε δύο επιστολές.
						</p>
					</Show>
					<PaperPreview scale={0.62} watch={() => JSON.stringify(props.letter)} onOverflow={setOverflows} ref={(el) => (preview = el)}>
						{props.paper}
					</PaperPreview>
				</div>
			</div>

			<footer class="flex flex-wrap items-center justify-end gap-3 border-t border-line px-6 py-4 max-sm:px-4">
				<Show when={props.edited}>
					<button type="button" class={`${secondaryButtonClass} mr-auto`} onClick={props.onReset}>
						<Icon name="undo" />
						Επαναφορά του κειμένου
					</button>
				</Show>
				<button type="button" class={secondaryButtonClass} onClick={props.onClose}>
					Κλείσιμο
				</button>
				<DocumentActions papers={() => papersIn(preview)} title={props.title} />
				<button type="button" class={primaryButtonClass} onClick={props.onPrint}>
					<Icon name="printer" />
					Εκτύπωση
				</button>
			</footer>
		</Dialog>
	);
}
