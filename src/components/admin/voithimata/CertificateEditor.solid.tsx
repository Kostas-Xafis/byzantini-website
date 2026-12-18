import DateInput from "@components/input/DateInput.solid";
import Dialog, { DialogCloseButton } from "@components/other/Dialog.solid";
import Icon from "@components/other/Icon.solid";
import type { DocumentEmailTarget } from "@lib/documents/email";
import { toPolytonic } from "@lib/examSheets/polytonic";
import { parseDayMonthYear } from "@utilities/forms";
import { For, Show, createEffect, createSignal, on, onCleanup, type JSX } from "solid-js";
import DocumentActions from "../documents/DocumentActions.solid";
import { papersIn } from "../documents/documentPdf.client";
import { hintClass, primaryButtonClass, secondaryButtonClass } from "../Panel.solid";
import { dateToIso, isoToTime } from "./certificatePrint";

/**
 * The editor of one certificate (both «Βοηθήματα» tabs): the fields on the left, the A4 page on the right as it will
 * print, and «Λήψη PDF», «Αποστολή με email», «Εκτύπωση». Nothing is saved: the corrections live in the tab until the
 * pupil changes; «Επαναφορά» gives back the register's text.
 */

export const fieldClass = "w-full rounded-lg border border-line bg-surface-muted px-3 py-2 text-ink focus:outline-hidden focus:ring-2 focus:ring-accent-ink/40";
/** `content-start`: in a grid row made taller by a neighbour's hint, the field stays under its label, level with the others. */
export const labelClass = "grid content-start gap-1 text-sm font-semibold";
const iconButton =
	"grid size-9 shrink-0 place-items-center rounded-lg border border-line text-ink-muted hover:text-accent-ink hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent-ink";
const TITLE_ID = "certificate-editor-title";

/** A scaled A4 page (the preview); `onOverflow` says whether its body still fits on one page. */
export function PaperPreview(props: {
	scale: number;
	watch: () => unknown;
	onOverflow?: (overflows: boolean) => void;
	/** The box around the page (the PDF is made from the page inside it). */
	ref?: (el: HTMLDivElement) => void;
	children: JSX.Element;
}) {
	let box!: HTMLDivElement;
	createEffect(
		on(props.watch, () => {
			// After the paper's own fit (DocumentPaper shrinks the text first): two frames later.
			let frame = requestAnimationFrame(() => {
				frame = requestAnimationFrame(() => {
					const paper = box?.querySelector<HTMLElement>(".exam-sheet");
					props.onOverflow?.(!!paper && paper.scrollHeight > paper.clientHeight + 1);
				});
			});
			onCleanup(() => cancelAnimationFrame(frame));
		}),
	);
	return (
		<div
			ref={(el) => {
				box = el;
				props.ref?.(el);
			}}
			class="overflow-hidden rounded-md shadow-lg ring-1 ring-black/10"
			style={{ width: `calc(210mm * ${props.scale})`, height: `calc(297mm * ${props.scale})` }}
			aria-label="Προεπισκόπηση βεβαίωσης">
			<div style={{ transform: `scale(${props.scale})`, "transform-origin": "top left" }}>{props.children}</div>
		</div>
	);
}

/** The «ἀ» button: converts a field's text to polytonic. */
function PolytonicButton(props: { value: string; onApply: (value: string) => void }) {
	return (
		<button
			type="button"
			class={iconButton}
			title="Μετατροπή σε πολυτονικό"
			aria-label="Μετατροπή σε πολυτονικό"
			onClick={() => props.onApply(toPolytonic(props.value))}>
			<span class="font-bold" aria-hidden="true">
				ἀ
			</span>
		</button>
	);
}

export function TextField(props: { label: string; value: string; onInput: (value: string) => void; polytonic?: boolean; hint?: string }) {
	return (
		<label class={labelClass}>
			{props.label}
			<span class="flex gap-2">
				<input class={fieldClass} value={props.value} onInput={(e) => props.onInput(e.currentTarget.value)} />
				<Show when={props.polytonic}>
					<PolytonicButton value={props.value} onApply={props.onInput} />
				</Show>
			</span>
			<Show when={props.hint}>
				<span class={`${hintClass} font-normal`}>{props.hint}</span>
			</Show>
		</label>
	);
}

export function TextArea(props: { label: string; value: string; onInput: (value: string) => void; rows?: number }) {
	return (
		<label class={labelClass}>
			{props.label}
			<span class="flex gap-2">
				<textarea class={fieldClass} rows={props.rows ?? 4} value={props.value} onInput={(e) => props.onInput(e.currentTarget.value)} />
				<PolytonicButton value={props.value} onApply={props.onInput} />
			</span>
		</label>
	);
}

/** «Ὁ» / «Ἡ» before the name. */
export function GenderField(props: { value: "M" | "F"; onChange: (value: "M" | "F") => void }) {
	return (
		<label class={labelClass}>
			Φύλο
			<select class={fieldClass} value={props.value} onChange={(e) => props.onChange(e.currentTarget.value === "F" ? "F" : "M")}>
				<option value="M">Άνδρας («ὁ»)</option>
				<option value="F">Γυναίκα («ἡ»)</option>
			</select>
		</label>
	);
}

/**
 * A date as yyyy-mm-dd ('' = none) through the shared ηη/μμ/εεεε field. That field keeps what it was given first, so
 * the caller remounts it (a `<Show keyed>`) when the value changes from outside (e.g. «Επαναφορά»). It is as wide as its
 * container (a grid column); `class` goes on the field's box, e.g. a width in a flex row.
 */
export function DateField(props: { label: string; name: string; value: string; onChange: (iso: string) => void; class?: string }) {
	const read = (e: Event) => {
		const target = e.target as HTMLInputElement;
		if (target.name !== props.name) return;
		const text = target.value.trim();
		if (!text) return props.onChange("");
		const day = parseDayMonthYear(text);
		if (day) props.onChange(dateToIso(day));
	};
	return (
		<label class={labelClass} onInput={read} onChange={read}>
			{props.label}
			<DateInput name={props.name} prefix={`certificate-${props.name}`} value={isoToTime(props.value)} class={props.class} />
		</label>
	);
}

type EditorProps = {
	open: boolean;
	title: string;
	subtitle: string;
	warnings: string[];
	/** Something differs from the register's text («Επαναφορά» is offered). */
	edited: boolean;
	onReset: () => void;
	onPrint: () => void;
	/** The PDF's name and the pupil it can be emailed to. */
	document: { title: string; email: DocumentEmailTarget | null };
	onClose: () => void;
	/** Read to re-check whether the page still fits. */
	watch: () => unknown;
	/** The A4 page. */
	paper: JSX.Element;
	/** The fields. */
	children: JSX.Element;
};

export default function CertificateEditor(props: EditorProps) {
	const [overflows, setOverflows] = createSignal(false);
	let preview: HTMLDivElement | undefined;
	return (
		<Dialog
			open={props.open}
			onClose={props.onClose}
			labelledBy={TITLE_ID}
			closeOnBackdrop={false}
			backdropClass="modal fixed z-5000 inset-0 grid h-full w-full bg-black/35 p-4 backdrop-blur-[3px] dark:bg-black/60"
			class="relative flex max-h-[94vh] w-[min(1300px,97vw)] flex-col place-self-center overflow-hidden rounded-2xl bg-surface text-ink shadow-2xl shadow-black/25 ring-1 ring-black/5 focus-visible:outline-hidden max-sm:max-h-[90dvh]">
			<header class="flex items-center gap-3 border-b border-line px-6 py-4 max-sm:px-4">
				<Icon name="certificate" class="text-2xl text-accent-ink" />
				<div class="grid min-w-0 flex-1">
					<h2 id={TITLE_ID} class="truncate font-anaktoria text-2xl">
						{props.title}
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
					{props.children}
					<p class={hintClass}>
						Οι διορθώσεις δεν αποθηκεύονται στο Μαθητολόγιο: ισχύουν για αυτή την εκτύπωση, το PDF και το email. Με **διπλούς αστερίσκους** γύρω από
						λέξεις, αυτές τυπώνονται με έντονα γράμματα.
					</p>
				</div>

				<div class="grid content-start gap-2">
					<Show when={overflows()}>
						<p class="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-semibold text-red-900 dark:border-red-700 dark:bg-red-950/40 dark:text-red-100">
							Η βεβαίωση δεν χωράει σε μία σελίδα: συντομεύστε το κείμενο.
						</p>
					</Show>
					<PaperPreview scale={0.62} watch={props.watch} onOverflow={setOverflows} ref={(el) => (preview = el)}>
						{props.paper}
					</PaperPreview>
				</div>
			</div>

			<footer class="flex flex-wrap items-center justify-end gap-3 border-t border-line px-6 py-4 max-sm:px-4">
				<Show when={props.edited}>
					<button type="button" class={`${secondaryButtonClass} mr-auto`} onClick={props.onReset}>
						<Icon name="undo" />
						Επαναφορά από το Μαθητολόγιο
					</button>
				</Show>
				<button type="button" class={secondaryButtonClass} onClick={props.onClose}>
					Κλείσιμο
				</button>
				<DocumentActions papers={() => papersIn(preview)} title={props.document.title} email={props.document.email} />
				<button type="button" class={primaryButtonClass} onClick={props.onPrint}>
					<Icon name="printer" />
					Εκτύπωση
				</button>
			</footer>
		</Dialog>
	);
}
