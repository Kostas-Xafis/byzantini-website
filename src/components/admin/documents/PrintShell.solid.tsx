import Icon from "@components/other/Icon.solid";
import type { IconName } from "@lib/icons";
import { For, Show, createEffect, createSignal, on, type JSX } from "solid-js";
import { signaturesTrimmed } from "../examSheets/signatureTrim";

/**
 * The print page around any of the school's documents (inside `src/layouts/PrintLayout.astro`): a toolbar with the
 * title, the page count and «Εκτύπωση / PDF», the pages one under the other, and the browser's print dialog once the
 * fonts, the cropped signatures and every image have loaded («Αποθήκευση ως PDF» there gives the PDF). `?preview=1`
 * in the URL shows the pages without opening the dialog. The pages themselves come as `children`, each wrapped by the
 * caller in `<PrintPage>` (one A4 sheet per printed page).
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
	children: JSX.Element;
};

export default function PrintShell(props: Props) {
	const autoPrint = new URLSearchParams(window.location.search).get("preview") !== "1";
	const print = () => window.print();
	const [printed, setPrinted] = createSignal(false);

	createEffect(
		on(
			() => props.ready,
			async (ready) => {
				if (!ready || printed()) return;
				// Print only once the page is complete: the polytonic font and every signature image.
				await document.fonts.ready;
				await signaturesTrimmed();
				await new Promise((resolve) => requestAnimationFrame(resolve));
				await Promise.all([...document.images].map((img) => (img.complete ? Promise.resolve() : img.decode().catch(() => undefined))));
				if (autoPrint && props.count > 0 && !printed()) {
					setPrinted(true);
					setTimeout(print, 300);
				}
			},
		),
	);

	return (
		<div class="grid justify-items-center gap-6 px-4 py-6 print:block print:p-0">
			<div class="no-print sticky top-4 z-10 flex w-[210mm] max-w-full flex-wrap items-center gap-4 rounded-xl bg-white px-5 py-3 font-sans text-red-950 shadow-md">
				<Icon name={props.icon} class="text-2xl" />
				<div class="grid">
					<strong>{props.title}</strong>
					<span class="text-sm text-gray-600">
						{props.count} {props.count === 1 ? props.unit[0] : props.unit[1]}. Στις ρυθμίσεις εκτύπωσης: χαρτί A4, περιθώρια «Κανένα», χωρίς
						κεφαλίδες και υποσέλιδα.
					</span>
				</div>
				<button
					type="button"
					class="ml-auto inline-flex items-center gap-2 rounded-lg bg-red-900 px-4 py-2 font-bold text-white hover:bg-red-800"
					onClick={print}>
					<Icon name="printer" />
					Εκτύπωση / PDF
				</button>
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

/** `<For>` over the pages, each in a `PrintPage`. */
export function PrintPages<T>(props: { each: readonly T[]; children: (item: T, index: () => number) => JSX.Element }) {
	return <For each={props.each}>{(item, index) => <PrintPage>{props.children(item, index)}</PrintPage>}</For>;
}
