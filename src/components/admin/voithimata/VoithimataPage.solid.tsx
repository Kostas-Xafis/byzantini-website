import Icon from "@components/other/Icon.solid";
import type { IconName } from "@lib/icons";
import { useNavigate, useSearchParams } from "@solidjs/router";
import { For, Match, Switch } from "solid-js";
import { PanelPage } from "../Panel.solid";
import FinalMinutesTab from "./FinalMinutesTab.solid";
import PlacementCertificateTab from "./PlacementCertificateTab.solid";
import PlacementMinutesTab from "./PlacementMinutesTab.solid";
import StudyCertificateTab from "./StudyCertificateTab.solid";

/**
 * «Βοηθήματα» (`/admin/voithimata`, every admin): the school's documents the principal signs besides the «Δελτία
 * Υποψηφίων», each in its own tab (`?tab=`): the two certificates for one pupil and the minutes of the exams. Every
 * document prints on the letterhead (`documents/paperKit.solid.tsx`) through its own print page.
 */

const TABS = [
	{ id: "spoudon", label: "Βεβαίωση σπουδών", icon: "certificate" },
	{ id: "kataxis", label: "Βεβαίωση κατάταξης", icon: "graduation-cap" },
	{ id: "praktiko-katataktirion", label: "Πρακτικό κατατακτηρίων", icon: "clipboard-list" },
	{ id: "praktiko-apolytirion", label: "Πρακτικό απολυτηρίων", icon: "clipboard-check" },
] as const satisfies readonly { id: string; label: string; icon: IconName }[];

type TabId = (typeof TABS)[number]["id"];

export default function VoithimataPage() {
	const [params] = useSearchParams<{ tab?: string }>();
	const navigate = useNavigate();
	const tab = (): TabId => (TABS.find((t) => t.id === params.tab)?.id ?? "spoudon") as TabId;
	/** Another tab starts afresh: the previous tab's parameters (`?pupil=` …) are dropped, so nothing opens by itself. */
	const switchTo = (id: TabId) => {
		if (id !== tab()) navigate(id === "spoudon" ? "/admin/voithimata" : `/admin/voithimata?tab=${id}`);
	};

	return (
		<PanelPage title="Βοηθήματα" subtitle="Βεβαιώσεις και πρακτικά της Σχολής, έτοιμα για υπογραφή και εκτύπωση.">
			<div role="tablist" aria-label="Έγγραφα" class="flex flex-wrap gap-2">
				<For each={TABS}>
					{(t) => (
						<button
							type="button"
							role="tab"
							aria-selected={tab() === t.id}
							class={
								"inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition-colors " +
								(tab() === t.id ? "border-transparent bg-brand text-brand-ink" : "border-line bg-surface text-ink hover:bg-surface-muted")
							}
							onClick={() => switchTo(t.id)}>
							<Icon name={t.icon} />
							{t.label}
						</button>
					)}
				</For>
			</div>
			<div role="tabpanel">
				<Switch>
					<Match when={tab() === "spoudon"}>
						<StudyCertificateTab />
					</Match>
					<Match when={tab() === "kataxis"}>
						<PlacementCertificateTab />
					</Match>
					<Match when={tab() === "praktiko-katataktirion"}>
						<PlacementMinutesTab />
					</Match>
					<Match when={tab() === "praktiko-apolytirion"}>
						<FinalMinutesTab />
					</Match>
				</Switch>
			</div>
		</PanelPage>
	);
}
