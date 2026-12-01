import { apiCall } from "@hooks/apiCall";
import type { APIResponse } from "@routes/index.client";
import { Show, createSignal, onMount } from "solid-js";
import PrintShell, { PrintPage } from "../documents/PrintShell.solid";
import MinutesPaper from "./MinutesPaper.solid";

/**
 * Print page of one «Πρακτικό» (`/admin/voithimata/praktiko?id=…`, opened in a new tab by the «Βοηθήματα» page): its
 * pages, then the browser's print dialog once the fonts have loaded and the rows are split into pages (`PrintShell`;
 * «Αποθήκευση ως PDF» there gives the PDF). `&preview=1` shows the pages without the dialog.
 */

type Minutes = APIResponse["ExamMinutes.get"];

export default function MinutesPrint() {
	const id = Number(new URLSearchParams(window.location.search).get("id"));
	const [minutes, setMinutes] = createSignal<Minutes | null>(null);
	const [pages, setPages] = createSignal(0);
	const [error, setError] = createSignal("");

	onMount(async () => {
		document.title = "Πρακτικό εξετάσεων";
		if (!Number.isInteger(id) || id <= 0) return setError("Δεν δόθηκε πρακτικό για εκτύπωση.");
		try {
			const res = await apiCall("ExamMinutes.get", { UrlArgs: { id } });
			if (!("data" in res)) return;
			if (res.data.kind !== "final") return setError("Η εκτύπωση αυτού του πρακτικού δεν είναι ακόμη διαθέσιμη.");
			document.title = `Πρακτικό ${res.data.department_title} ${res.data.school_year}`;
			setMinutes(res.data);
		} catch (e) {
			setError(e instanceof Error ? e.message : "Αποτυχία φόρτωσης του πρακτικού");
		}
	});

	return (
		<PrintShell
			icon="clipboard-check"
			title={minutes() ? `Πρακτικό απολυτηρίων: ${minutes()!.department_title}` : "Πρακτικό απολυτηρίων"}
			count={pages()}
			unit={["σελίδα", "σελίδες"]}
			ready={pages() > 0 || !!error()}
			error={error()}
			empty="Το πρακτικό δεν βρέθηκε.">
			<Show when={minutes()}>{(doc) => <MinutesPaper doc={doc()} Page={PrintPage} onLayout={(info) => setPages(info.pages)} />}</Show>
		</PrintShell>
	);
}
