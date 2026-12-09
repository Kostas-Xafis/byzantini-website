import { Show, createSignal, onMount } from "solid-js";
import PrintShell, { PrintPage } from "../documents/PrintShell.solid";
import UpgradeLetterPaper from "./UpgradeLetterPaper.solid";
import { takeUpgradePrint, type UpgradePrintPayload } from "./upgradePrint";

/**
 * Print page of the «Αναδιαβάθμιση διδασκόντων» letter (`/admin/voithimata/anavathmisi?doc=<id>`, opened in a new tab
 * by the tab of «Έγγραφα Σχολής»): the letter exactly as previewed and corrected there (handed over through the
 * browser, upgradePrint.ts) and the print dialog once the fonts and the signature have loaded (`PrintShell`).
 * `&preview=1` shows the page without the dialog.
 */
export default function UpgradePrint() {
	const id = new URLSearchParams(window.location.search).get("doc") ?? "";
	const [payload, setPayload] = createSignal<UpgradePrintPayload | null>(null);
	const [error, setError] = createSignal("");

	onMount(() => {
		const taken = id ? takeUpgradePrint(id) : null;
		if (!taken) setError("Η επιστολή δεν βρέθηκε. Ανοίξτε την εκτύπωση ξανά από τα «Έγγραφα Σχολής» → «Αναδιαβάθμιση διδασκόντων».");
		else {
			setPayload(taken);
			document.title = taken.title;
		}
	});

	return (
		<PrintShell
			icon="teacher"
			title={payload()?.title ?? "Αναδιαβάθμιση διδασκόντων"}
			count={payload() ? 1 : 0}
			unit={["επιστολή", "επιστολές"]}
			ready={!!payload() || !!error()}
			error={error()}>
			<Show when={payload()}>
				{(p) => (
					<PrintPage>
						<UpgradeLetterPaper letter={p().letter} classId={p().classId} director={p().director} stamp={p().stamp} />
					</PrintPage>
				)}
			</Show>
		</PrintShell>
	);
}
