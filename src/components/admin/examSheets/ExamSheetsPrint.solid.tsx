import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import { EXAM_KINDS, mergeSheet, type ExamKind } from "@lib/examSheets/build";
import type { APIResponse } from "@routes/index.client";
import { For, Show, createSignal, onMount } from "solid-js";
import ExamSheetPaper from "./ExamSheetPaper.solid";
import { signaturesTrimmed } from "./signatureTrim";

/**
 * Print page of the «Δελτία Υποψηφίων» (`/admin/exam-sheets/print?year=…&kind=…&keys=…`, opened in a new tab by the
 * list): the chosen sheets, one A4 page each, and the browser's print dialog once the fonts and signatures have
 * loaded («Αποθήκευση ως PDF» there gives the PDF). `&preview=1` shows the pages without the dialog.
 */

type ListData = APIResponse["ExamSheets.list"];

export default function ExamSheetsPrint() {
	const params = new URLSearchParams(window.location.search);
	const year = params.get("year") ?? "";
	const kindParam = params.get("kind") ?? "";
	const kind: ExamKind = (EXAM_KINDS as readonly string[]).includes(kindParam) ? (kindParam as ExamKind) : "ptyxio";
	const keys = (params.get("keys") ?? "").split(",").filter(Boolean);
	// `preview=1`: show the pages without opening the print dialog.
	const autoPrint = params.get("preview") !== "1";

	const [data, setData] = createSignal<ListData | null>(null);
	const [error, setError] = createSignal("");

	const entries = () => {
		const sheets = data()?.sheets ?? [];
		return keys.map((key) => sheets.find((s) => s.key === key)).filter((s): s is NonNullable<typeof s> => !!s);
	};

	const print = () => window.print();

	onMount(async () => {
		try {
			const res = await apiCall("ExamSheets.list", { UrlArgs: { year, kind } });
			if ("data" in res) setData(res.data);
			document.title = `Δελτία Υποψηφίων ${year}`;
			// Print only once the page is complete: the polytonic font and every signature image.
			await document.fonts.ready;
			await signaturesTrimmed();
			await new Promise((resolve) => requestAnimationFrame(resolve));
			await Promise.all([...document.images].map((img) => (img.complete ? Promise.resolve() : img.decode().catch(() => undefined))));
			if (autoPrint && entries().length > 0) setTimeout(print, 300);
		} catch (e) {
			setError(e instanceof Error ? e.message : "Αποτυχία φόρτωσης των δελτίων");
		}
	});

	return (
		<div class="grid justify-items-center gap-6 px-4 py-6 print:block print:p-0">
			<div class="no-print sticky top-4 z-10 flex w-[210mm] max-w-full flex-wrap items-center gap-4 rounded-xl bg-white px-5 py-3 font-sans text-red-950 shadow-md">
				<Icon name="certificate" class="text-2xl" />
				<div class="grid">
					<strong>Δελτία Υποψηφίων {year}</strong>
					<span class="text-sm text-gray-600">
						{entries().length} {entries().length === 1 ? "δελτίο" : "δελτία"}. Στις ρυθμίσεις εκτύπωσης: χαρτί A4, περιθώρια «Κανένα», χωρίς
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

			<Show when={error()}>
				<p class="no-print rounded-lg bg-red-50 px-4 py-3 font-sans text-red-900">{error()}</p>
			</Show>
			<Show when={data() && entries().length === 0}>
				<p class="no-print rounded-lg bg-amber-50 px-4 py-3 font-sans text-amber-900">Δεν βρέθηκαν τα δελτία που ζητήθηκαν.</p>
			</Show>

			<For each={entries()}>
				{(entry) => (
					<div class="print-sheet w-fit shadow-lg">
						<ExamSheetPaper
							sheet={mergeSheet(entry.defaults, entry.overrides)}
							batch={data()!.batches[entry.department] ?? { protocol: "", date: "", exam_month: "" }}
							kind={kind}
							schoolYear={year}
							classId={entry.class_id}
							signers={data()!.signers}
							directorId={data()!.director_id}
							stamp={data()!.stamp}
						/>
					</div>
				)}
			</For>
		</div>
	);
}
