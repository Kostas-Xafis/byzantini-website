import { apiCall } from "@hooks/apiCall";
import { EXAM_KINDS, mergeSheet, type ExamKind } from "@lib/examSheets/build";
import type { APIResponse } from "@routes/index.client";
import { createSignal, onMount } from "solid-js";
import PrintShell, { PrintPages } from "../documents/PrintShell.solid";
import { sheetDocument } from "./ExamSheetEditor.solid";
import ExamSheetPaper from "./ExamSheetPaper.solid";

/**
 * Print page of the «Δελτία Υποψηφίων» (`/admin/exam-sheets/print?year=…&kind=…&keys=…`, opened in a new tab by the
 * list): the chosen sheets, one A4 page each, and the browser's print dialog once the fonts and signatures have
 * loaded (`PrintShell`, with «Λήψη PDF» and «Αποστολή με email»). `&preview=1` shows the pages without the dialog.
 */

type ListData = APIResponse["ExamSheets.list"];

export default function ExamSheetsPrint() {
	const params = new URLSearchParams(window.location.search);
	const year = params.get("year") ?? "";
	const kindParam = params.get("kind") ?? "";
	const kind: ExamKind = (EXAM_KINDS as readonly string[]).includes(kindParam) ? (kindParam as ExamKind) : "ptyxio";
	const keys = (params.get("keys") ?? "").split(",").filter(Boolean);

	const [data, setData] = createSignal<ListData | null>(null);
	const [error, setError] = createSignal("");

	const entries = () => {
		const sheets = data()?.sheets ?? [];
		return keys.map((key) => sheets.find((s) => s.key === key)).filter((s): s is NonNullable<typeof s> => !!s);
	};

	onMount(async () => {
		document.title = `Δελτία Υποψηφίων ${year}`;
		try {
			const res = await apiCall("ExamSheets.list", { UrlArgs: { year, kind } });
			if ("data" in res) setData(res.data);
		} catch (e) {
			setError(e instanceof Error ? e.message : "Αποτυχία φόρτωσης των δελτίων");
		}
	});

	return (
		<PrintShell
			icon="certificate"
			title={`Δελτία Υποψηφίων ${year}`}
			count={entries().length}
			unit={["δελτίο", "δελτία"]}
			ready={!!data()}
			error={error()}
			empty="Δεν βρέθηκαν τα δελτία που ζητήθηκαν."
			fileName={entries().length === 1 ? sheetDocument(entries()[0]!, kind, year).title : undefined}
			email={entries().length === 1 ? sheetDocument(entries()[0]!, kind, year).email : null}>
			<PrintPages each={entries()} document={(entry) => sheetDocument(entry, kind, year)}>
				{(entry) => (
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
				)}
			</PrintPages>
		</PrintShell>
	);
}
