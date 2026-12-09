import { apiCall } from "@hooks/apiCall";
import { currentSchoolYear } from "@lib/pupils/years";
import type { APIResponse } from "@routes/index.client";
import { Show, createResource } from "solid-js";
import ExamSheetsSettings from "../examSheets/ExamSheetsSettings.solid";
import { PanelCard, hintClass } from "../Panel.solid";
import { toast } from "../toast";

/**
 * «Υπογραφές και αποφάσεις» tab of «Έγγραφα Σχολής»: what every document shares, the principal who signs, the school's
 * stamp and the ministry decisions of the κατατακτήριες. The teachers, the principal and the stamp come with
 * `ExamSheets.list` (any year will do).
 */

type ListData = APIResponse["ExamSheets.list"];

export default function DocumentSettingsTab() {
	const [data, { refetch }] = createResource(async (): Promise<ListData | null> => {
		try {
			const res = await apiCall("ExamSheets.list", { UrlArgs: { year: currentSchoolYear(), kind: "ptyxio" } });
			return "data" in res ? res.data : null;
		} catch (error) {
			toast.error(error, { title: "Αποτυχία φόρτωσης των ρυθμίσεων" });
			return null;
		}
	});

	return (
		<PanelCard
			icon="feather"
			title="Υπογραφές και αποφάσεις"
			description="Ισχύουν σε όλα τα έγγραφα: ο Διευθυντής που υπογράφει, η σφραγίδα της Σχολής, οι υπουργικές αποφάσεις και οι ημερομηνίες των κατατακτηρίων. Οι υπογραφές των καθηγητών ανεβαίνουν στη σελίδα «Καθηγητές»."
			id="document-settings">
			<Show when={data()} fallback={<p class={hintClass}>{data.loading ? "Φόρτωση…" : "Οι ρυθμίσεις δεν φορτώθηκαν."}</p>}>
				{(loaded) => (
					<ExamSheetsSettings signers={loaded().signers} directorId={loaded().director_id} stamp={loaded().stamp} onChanged={() => void refetch()} />
				)}
			</Show>
		</PanelCard>
	);
}
