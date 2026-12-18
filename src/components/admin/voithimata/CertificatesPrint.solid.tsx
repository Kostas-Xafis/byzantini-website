import { Match, Switch, createSignal, onMount } from "solid-js";
import PrintShell, { PrintPages } from "../documents/PrintShell.solid";
import { DegreeCertificatePaper, PlacementCertificatePaper, StudyCertificatePaper } from "./CertificatePaper.solid";
import { takeCertificatesPrint, type PrintPayload } from "./certificatePrint";

/**
 * Print page of the «Βοηθήματα» certificates (`/admin/voithimata/print?doc=<id>`, opened in a new tab by the
 * «Βεβαίωση σπουδών» / «Βεβαίωση κατάταξης» tabs): the certificates exactly as previewed and corrected there (handed
 * over through the browser, certificatePrint.ts), one A4 page each, and the browser's print dialog once the fonts and
 * the signature have loaded (`PrintShell`). `&preview=1` shows the pages without the dialog.
 */
export default function CertificatesPrint() {
	const id = new URLSearchParams(window.location.search).get("doc") ?? "";
	const [payload, setPayload] = createSignal<PrintPayload | null>(null);
	const [error, setError] = createSignal("");

	onMount(() => {
		const taken = id ? takeCertificatesPrint(id) : null;
		if (!taken) setError("Οι βεβαιώσεις δεν βρέθηκαν. Ανοίξτε την εκτύπωση ξανά από τα «Βοηθήματα».");
		else {
			setPayload(taken);
			document.title = taken.title;
		}
	});

	return (
		<PrintShell
			icon="certificate"
			title={payload()?.title ?? "Βεβαιώσεις"}
			count={payload()?.pages.length ?? 0}
			unit={["βεβαίωση", "βεβαιώσεις"]}
			ready={!!payload() || !!error()}
			error={error()}
			empty="Δεν επιλέχθηκε καμία βεβαίωση."
			email={payload()?.pages.length === 1 ? payload()!.pages[0]!.email : null}>
			<PrintPages each={payload()?.pages ?? []} document={({ title, email }) => ({ title, email })}>
				{(page) => (
					<Switch>
						<Match when={page.kind === "study" && page}>
							{(study) => (
								<StudyCertificatePaper
									certificate={study().certificate}
									classId={study().classId}
									director={payload()!.director}
									stamp={payload()!.stamp}
								/>
							)}
						</Match>
						<Match when={page.kind === "placement" && page}>
							{(placement) => (
								<PlacementCertificatePaper
									certificate={placement().certificate}
									classId={placement().classId}
									director={payload()!.director}
									stamp={payload()!.stamp}
								/>
							)}
						</Match>
						<Match when={page.kind === "degree" && page}>
							{(degree) => (
								<DegreeCertificatePaper
									certificate={degree().certificate}
									classId={degree().classId}
									director={payload()!.director}
									stamp={payload()!.stamp}
								/>
							)}
						</Match>
					</Switch>
				)}
			</PrintPages>
		</PrintShell>
	);
}
