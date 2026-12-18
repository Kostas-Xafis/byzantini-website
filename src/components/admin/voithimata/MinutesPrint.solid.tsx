import { apiCall } from "@hooks/apiCall";
import type { APIResponse } from "@routes/index.client";
import { For, createSignal, onMount } from "solid-js";
import PrintShell, { PrintPage } from "../documents/PrintShell.solid";
import MinutesPaper from "./MinutesPaper.solid";

/**
 * Print page of «Πρακτικά» (`/admin/voithimata/praktiko?id=…`, opened in a new tab by the «Βοηθήματα» page): one
 * Πρακτικό, or several one after another (`id=3,4`: the instruments of one group of the κατατακτήριες, as the principal's
 * files print them together), then the browser's print dialog once the fonts have loaded and every Πρακτικό is split
 * into pages (`PrintShell`, with «Λήψη PDF»). `&preview=1` shows the pages without the dialog.
 */

type Minutes = APIResponse["ExamMinutes.get"];

const KIND_TITLE = { final: "Πρακτικό απολυτηρίων", placement: "Πρακτικό κατατακτηρίων" } as const;

export default function MinutesPrint() {
	const ids = [
		...new Set(
			(new URLSearchParams(window.location.search).get("id") ?? "")
				.split(",")
				.map(Number)
				.filter((id) => Number.isInteger(id) && id > 0),
		),
	].slice(0, 20);
	const [minutes, setMinutes] = createSignal<Minutes[]>([]);
	/** The page count of each Πρακτικό once it is laid out. */
	const [pages, setPages] = createSignal<Record<number, number>>({});
	const [error, setError] = createSignal("");
	const [loaded, setLoaded] = createSignal(false);

	const total = () => Object.values(pages()).reduce((sum, n) => sum + n, 0);
	const laidOut = () => minutes().every((_, i) => pages()[i] !== undefined);
	const title = () => {
		const list = minutes();
		if (list.length === 0) return "Πρακτικό εξετάσεων";
		return list.length === 1 ? `${KIND_TITLE[list[0]!.kind]}: ${list[0]!.department_title}` : `${KIND_TITLE[list[0]!.kind]}: ${list.length} πρακτικά`;
	};

	onMount(async () => {
		document.title = "Πρακτικό εξετάσεων";
		if (ids.length === 0) {
			setError("Δεν δόθηκε πρακτικό για εκτύπωση.");
			return setLoaded(true);
		}
		// One missing or unreadable Πρακτικό does not stop the others: they print, with a note naming it.
		const found: Minutes[] = [];
		const missing: number[] = [];
		for (const id of ids) {
			try {
				const res = await apiCall("ExamMinutes.get", { UrlArgs: { id } });
				if ("data" in res) found.push(res.data);
				else missing.push(id);
			} catch {
				missing.push(id);
			}
		}
		if (found[0]) document.title = `${KIND_TITLE[found[0].kind]} ${found[0].school_year}`;
		if (missing.length > 0)
			setError(
				found.length > 0
					? `Δεν βρέθηκ${missing.length === 1 ? "ε το πρακτικό" : "αν τα πρακτικά"} #${missing.join(", #")}: τυπώνονται τα υπόλοιπα.`
					: "Το πρακτικό δεν βρέθηκε.",
			);
		setMinutes(found);
		setLoaded(true);
	});

	return (
		<PrintShell
			icon="clipboard-check"
			title={title()}
			count={total()}
			unit={["σελίδα", "σελίδες"]}
			ready={loaded() && laidOut()}
			error={error()}
			empty="Το πρακτικό δεν βρέθηκε."
			fileName={minutes()[0] ? `${title().replace(": ", ", ")} ${minutes()[0]!.school_year}` : undefined}>
			<For each={minutes()}>
				{(doc, i) => <MinutesPaper doc={doc} Page={PrintPage} onLayout={(info) => setPages((p) => ({ ...p, [i()]: info.pages }))} />}
			</For>
		</PrintShell>
	);
}
