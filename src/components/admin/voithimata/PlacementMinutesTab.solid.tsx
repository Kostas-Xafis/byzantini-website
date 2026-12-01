import { PanelCard } from "../Panel.solid";

/**
 * «Πρακτικό κατατακτηρίων» tab of the «Βοηθήματα» page. The storage and the routes already take it
 * (`ExamMinutes.*` with `kind = 'placement'`: its candidates are the pupils the year's κατατακτήριες placed); its text
 * and layout wait for the principal's sample, so the tab only says so.
 */
export default function PlacementMinutesTab() {
	return (
		<PanelCard
			icon="clipboard-list"
			title="Πρακτικό κατατακτηρίων εξετάσεων"
			description="Το έγγραφο θα προστεθεί μόλις σταλεί το υπόδειγμα του Διευθυντή.">
			<p class="text-sm text-ink-muted">
				Θα συμπληρώνεται όπως το πρακτικό απολυτηρίων: ημέρα εξετάσεων, επιτροπή και οι μαθητές που κατατάχθηκαν το σχολικό έτος.
			</p>
		</PanelCard>
	);
}
