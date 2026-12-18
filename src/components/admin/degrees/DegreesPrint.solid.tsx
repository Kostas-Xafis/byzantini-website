import { apiCall } from "@hooks/apiCall";
import { mergeDegree } from "@lib/documents/degrees";
import type { APIResponse } from "@routes/index.client";
import { createSignal, onMount } from "solid-js";
import PrintShell, { PrintPages } from "../documents/PrintShell.solid";
import { degreeDocument } from "./DegreeEditor.solid";
import DegreePaper, { type DegreeOptions } from "./DegreePaper.solid";

/**
 * Print page of the «Πτυχία και Διπλώματα» (`/admin/voithimata/ptyxia?year=…&keys=…`, opened in a new tab by the
 * «Τίτλοι σπουδών» tab): the chosen titles in the order given, one A4 page each, and the browser's print dialog once
 * the fonts (and any printed signature) have loaded (`PrintShell`). The options are in the address too
 * (`letterhead=0`, `frame=0`, `signatures=1`: the defaults are letterhead and frame, signed by hand); `&preview=1` shows the pages without the dialog.
 */

type ListData = APIResponse["Degrees.list"];

/** The print page's address for `keys` of `year`. */
export const degreesPrintUrl = (year: string, keys: string[], options: DegreeOptions) => {
	const params = new URLSearchParams({ year, keys: keys.join(",") });
	if (!options.letterhead) params.set("letterhead", "0");
	if (!options.frame) params.set("frame", "0");
	if (options.signatures) params.set("signatures", "1");
	return `/admin/voithimata/ptyxia?${params.toString()}`;
};

export default function DegreesPrint() {
	const params = new URLSearchParams(window.location.search);
	const year = params.get("year") ?? "";
	const keys = (params.get("keys") ?? "").split(",").filter(Boolean);
	const options: DegreeOptions = {
		letterhead: params.get("letterhead") !== "0",
		frame: params.get("frame") !== "0",
		signatures: params.get("signatures") === "1",
	};
	const [data, setData] = createSignal<ListData | null>(null);
	const [error, setError] = createSignal("");

	const entries = () => {
		const degrees = data()?.degrees ?? [];
		return keys.map((key) => degrees.find((d) => d.key === key)).filter((d): d is NonNullable<typeof d> => !!d);
	};

	onMount(async () => {
		document.title = `Πτυχία και Διπλώματα ${year}`;
		try {
			const res = await apiCall("Degrees.list", { UrlArgs: { year } });
			if ("data" in res) setData(res.data);
		} catch (e) {
			setError(e instanceof Error ? e.message : "Αποτυχία φόρτωσης των τίτλων");
		}
	});

	return (
		<PrintShell
			icon="star"
			title={`Πτυχία και Διπλώματα ${year}`}
			count={entries().length}
			unit={["τίτλος", "τίτλοι"]}
			ready={!!data() || !!error()}
			error={error()}
			empty="Δεν βρέθηκαν οι τίτλοι που ζητήθηκαν."
			fileName={entries().length === 1 ? degreeDocument(entries()[0]!, year).title : undefined}
			email={entries().length === 1 ? degreeDocument(entries()[0]!, year).email : null}>
			<PrintPages each={entries()} document={(entry) => degreeDocument(entry, year)}>
				{(entry) => (
					<DegreePaper
						degree={mergeDegree(entry.defaults, entry.overrides)}
						number={entry.number}
						classId={entry.class_id}
						options={options}
						signers={data()!.signers}
						stamp={data()!.stamp}
					/>
				)}
			</PrintPages>
		</PrintShell>
	);
}
