import Icon from "@components/other/Icon.solid";
import type { IconName } from "@lib/icons";
import type { DocumentEmailTarget } from "@lib/documents/email";
import { For, Show, createEffect, createSignal, on, type JSX } from "solid-js";
import AlertStack from "../Alert.solid";
import DocumentActions from "./DocumentActions.solid";
import { documentLoaded, papersIn } from "./documentPdf.client";

/**
 * The print page around any of the school's documents (inside `src/layouts/PrintLayout.astro`): a toolbar with the
 * title, the page count, «Λήψη PDF» (all the pages in one file), «Αποστολή με email» when the page is one student's
 * document, and «Εκτύπωση»; the pages one under the other; and the browser's print dialog once the fonts, the cropped
 * signatures and every image have loaded. `?preview=1` in the URL shows the pages without opening the dialog. The pages
 * themselves come as `children`, each wrapped by the caller in `<PrintPage>` (one A4 sheet per printed page). With
 * several students' documents, `<PrintPages document>` gives each sheet its own two buttons.
 */

type Props = {
	icon: IconName;
	title: string;
	/** How many pages (sheets) are shown, and the word for one / many («δελτίο» / «δελτία»). */
	count: number;
	unit: [one: string, many: string];
	/** False while the data loads; once true (and `count` > 0) the dialog opens after everything has loaded. */
	ready: boolean;
	error?: string;
	/** Shown when `ready` and nothing matched. */
	empty?: string;
	/** The PDF's file name, without «.pdf» (default: the title). */
	fileName?: string;
	/** The student the one document shown is about: offers «Αποστολή με email». */
	email?: DocumentEmailTarget | null;
	children: JSX.Element;
};

/** The toolbar's second look (the print pages are light in both themes, so no dashboard tokens). */
const outlineButton =
	"inline-flex items-center gap-2 rounded-lg border border-red-900/50 bg-white px-4 py-2 font-bold text-red-900 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50";

export default function PrintShell(props: Props) {
	const autoPrint = new URLSearchParams(window.location.search).get("preview") !== "1";
	const print = () => window.print();
	const [printed, setPrinted] = createSignal(false);
	let sheets!: HTMLDivElement;

	createEffect(
		on(
			() => props.ready,
			async (ready) => {
				if (!ready || printed()) return;
				// Print only once the page is complete: the polytonic font and every signature image.
				await documentLoaded();
				if (autoPrint && props.count > 0 && !printed()) {
					setPrinted(true);
					setTimeout(print, 300);
				}
			},
		),
	);

	return (
		<div ref={sheets} class="grid justify-items-center gap-6 px-4 py-6 print:block print:p-0">
			<div class="no-print absolute font-sans">
				<AlertStack />
			</div>
			<div class="no-print sticky top-4 z-10 flex w-[210mm] max-w-full flex-wrap items-center gap-4 rounded-xl bg-white px-5 py-3 font-sans text-red-950 shadow-md">
				<Icon name={props.icon} class="text-2xl" />
				<div class="grid">
					<strong>{props.title}</strong>
					<span class="text-sm text-gray-600">
						{props.count} {props.count === 1 ? props.unit[0] : props.unit[1]}. Στις ρυθμίσεις εκτύπωσης: χαρτί A4, περιθώρια «Κανένα», χωρίς
						κεφαλίδες και υποσέλιδα.
					</span>
				</div>
				<div class="ml-auto flex flex-wrap gap-3">
					<DocumentActions
						papers={() => (props.ready ? papersIn(sheets) : [])}
						title={props.fileName ?? props.title}
						email={props.email}
						disabled={!props.ready || props.count === 0}
						buttonClass={outlineButton}
					/>
					<button
						type="button"
						class="inline-flex items-center gap-2 rounded-lg bg-red-900 px-4 py-2 font-bold text-white hover:bg-red-800"
						onClick={print}>
						<Icon name="printer" />
						Εκτύπωση
					</button>
				</div>
			</div>

			<Show when={props.error}>
				<p class="no-print rounded-lg bg-red-50 px-4 py-3 font-sans text-red-900">{props.error}</p>
			</Show>
			<Show when={props.ready && props.count === 0 && !props.error}>
				<p class="no-print rounded-lg bg-amber-50 px-4 py-3 font-sans text-amber-900">{props.empty ?? "Δεν βρέθηκαν τα έγγραφα που ζητήθηκαν."}</p>
			</Show>

			{props.children}
		</div>
	);
}

/** One printed A4 sheet (a page break after it on paper, a shadow on screen). */
export function PrintPage(props: { children: JSX.Element }) {
	return <div class="print-sheet w-fit shadow-lg">{props.children}</div>;
}

/** What one student's sheet is called and who it is about (the sheet's own «Λήψη PDF» and «Αποστολή με email»). */
export type SheetDocument = { title: string; email: DocumentEmailTarget | null };

/**
 * `<For>` over the pages, each in a `PrintPage`. With `document` and more than one page, every sheet has its own
 * buttons above it (a single one uses the toolbar's: pass the same document to `PrintShell`).
 */
export function PrintPages<T>(props: { each: readonly T[]; document?: (item: T) => SheetDocument; children: (item: T, index: () => number) => JSX.Element }) {
	return (
		<For each={props.each}>
			{(item, index) => {
				let sheet!: HTMLDivElement;
				return (
					<Show when={props.document && props.each.length > 1} fallback={<PrintPage>{props.children(item, index)}</PrintPage>}>
						<div class="grid gap-2 print:contents">
							<div class="no-print flex flex-wrap items-center gap-3 font-sans text-red-950">
								<strong class="mr-auto">{props.document!(item).title}</strong>
								<DocumentActions
									papers={() => papersIn(sheet)}
									title={props.document!(item).title}
									email={props.document!(item).email}
									buttonClass={`${outlineButton} px-3! py-1.5! text-sm`}
								/>
							</div>
							<div ref={sheet} class="print:contents">
								<PrintPage>{props.children(item, index)}</PrintPage>
							</div>
						</div>
					</Show>
				);
			}}
		</For>
	);
}
