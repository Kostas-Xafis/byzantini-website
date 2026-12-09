import Icon from "@components/other/Icon.solid";
import { documentsGuideUrl } from "@lib/content/adminGuides";
import type { IconName } from "@lib/icons";
import { useNavigate, useSearchParams } from "@solidjs/router";
import { For, Match, Switch } from "solid-js";
import DegreeCertificateTab from "../degrees/DegreeCertificateTab.solid";
import DegreesTab from "../degrees/DegreesTab.solid";
import ExamSheetsTab from "../examSheets/ExamSheetsTab.solid";
import RegisterTab from "../register/RegisterTab.solid";
import FinalMinutesTab from "../voithimata/FinalMinutesTab.solid";
import PlacementCertificateTab from "../voithimata/PlacementCertificateTab.solid";
import PlacementMinutesTab from "../voithimata/PlacementMinutesTab.solid";
import StudyCertificateTab from "../voithimata/StudyCertificateTab.solid";
import TeacherUpgradeTab from "../teacherUpgrade/TeacherUpgradeTab.solid";
import DocumentSettingsTab from "./DocumentSettingsTab.solid";

/**
 * «Έγγραφα Σχολής» (`/admin/documents`, every admin): every document the principal signs, one per tab (`?tab=`), listed
 * by kind on the left (a select on phones): the certificates for one pupil, the exam documents (candidate sheets,
 * minutes) and the settings they share (principal, stamp, ministry decisions). Each prints on the letterhead
 * (`documents/paperKit.solid.tsx`) through its own print page. The old `/admin/voithimata` and `/admin/exam-sheets`
 * addresses lead here (AdminRouter).
 */

type Tab = { id: string; label: string; hint: string; icon: IconName };

const GROUPS: { title: string; tabs: Tab[] }[] = [
	{
		title: "Βεβαιώσεις",
		tabs: [
			{ id: "spoudon", label: "Βεβαίωση σπουδών", hint: "Τα έτη φοίτησης ενός μαθητή", icon: "scroll" },
			{ id: "kataxis", label: "Βεβαίωση κατάταξης", hint: "Μετά τις κατατακτήριες", icon: "graduation-cap" },
			{ id: "ptyxiou", label: "Βεβαίωση πτυχίου", hint: "Ώσπου να θεωρηθεί ο τίτλος", icon: "file-text" },
		],
	},
	{
		title: "Εξετάσεις",
		tabs: [
			{ id: "deltia", label: "Δελτία Υποψηφίων", hint: "Πτυχιακές και Διπλωματικές", icon: "certificate" },
			{ id: "praktiko-apolytirion", label: "Πρακτικό απολυτηρίων", hint: "Οι εξετάσεις του Ιουνίου", icon: "clipboard-check" },
			{ id: "praktiko-katataktirion", label: "Πρακτικό κατατακτηρίων", hint: "Οι εξετάσεις του Οκτωβρίου", icon: "clipboard-list" },
		],
	},
	{
		title: "Τίτλοι σπουδών",
		tabs: [{ id: "ptyxia", label: "Πτυχία και Διπλώματα", hint: "Από πρακτικό και δελτίο", icon: "star" }],
	},
	{
		title: "Διδάσκοντες",
		tabs: [{ id: "anavathmisi", label: "Αναδιαβάθμιση διδασκόντων", hint: "Πενταετία, επιστολή στο Υπουργείο", icon: "teacher" }],
	},
	{
		title: "Μητρώο",
		tabs: [{ id: "mitroo", label: "Μητρώο σπουδαστών", hint: "Το Γενικό Μητρώο, προβολή και εκτύπωση", icon: "book" }],
	},
	{
		title: "Ρυθμίσεις",
		tabs: [{ id: "rythmiseis", label: "Υπογραφές και αποφάσεις", hint: "Διευθυντής, σφραγίδα, αποφάσεις", icon: "feather" }],
	},
];

const TABS = GROUPS.flatMap((g) => g.tabs);
const FIRST = TABS[0]!.id;

export const documentsUrl = (tab: string, params: Record<string, string> = {}) => {
	const query = new URLSearchParams(tab === FIRST ? params : { tab, ...params }).toString();
	return `/admin/documents${query ? `?${query}` : ""}`;
};

export default function DocumentsPage() {
	const [params] = useSearchParams<{ tab?: string }>();
	const navigate = useNavigate();
	const tab = () => TABS.find((t) => t.id === params.tab)?.id ?? FIRST;
	/** Another tab starts afresh: the previous tab's parameters (`?pupil=` …) are dropped, so nothing opens by itself. */
	const switchTo = (id: string) => {
		if (id !== tab()) navigate(documentsUrl(id));
	};

	return (
		<div class="h-full min-h-0 w-full overflow-y-auto bg-page text-ink">
			<div class="mx-auto grid w-full max-w-6xl gap-5 px-4 py-6 sm:px-8 sm:py-10">
				<header class="grid gap-1">
					<h1 class="font-anaktoria text-4xl">Έγγραφα Σχολής</h1>
					<p class="text-sm text-ink-muted sm:text-base">
						Βεβαιώσεις, δελτία και πρακτικά της Σχολής, συμπληρωμένα από το Μαθητολόγιο και έτοιμα για υπογραφή και εκτύπωση.
					</p>
					{/* The step-by-step guide of this tab («Οδηγίες», lib/content/adminGuides.ts), in a new tab beside the work. */}
					<a
						class="flex w-fit items-center gap-1.5 text-sm font-semibold text-accent-ink underline decoration-accent-ink/40 underline-offset-4 hover:decoration-accent-ink"
						href={documentsGuideUrl(tab())}
						target="_blank"
						rel="noopener">
						<Icon name="info" />
						Οδηγίες για αυτή τη σελίδα
					</a>
				</header>

				<div class="grid items-start gap-5 xl:grid-cols-[15rem_minmax(0,1fr)]">
					{/* Phones and tablets: one select, the documents grouped as in the side list. */}
					<label class="grid gap-1 text-sm font-semibold xl:hidden">
						Έγγραφο
						<select
							class="rounded-lg border border-line bg-surface px-3 py-2.5 text-base text-ink focus:outline-hidden focus:ring-2 focus:ring-accent-ink/40"
							value={tab()}
							onChange={(e) => switchTo(e.currentTarget.value)}>
							<For each={GROUPS}>
								{(group) => (
									<optgroup label={group.title}>
										<For each={group.tabs}>{(t) => <option value={t.id}>{t.label}</option>}</For>
									</optgroup>
								)}
							</For>
						</select>
					</label>

					<nav aria-label="Έγγραφα" class="sticky top-4 hidden gap-4 rounded-2xl border border-line bg-surface p-2 shadow-sm shadow-shade xl:grid">
						<For each={GROUPS}>
							{(group) => (
								<div class="grid gap-0.5">
									<h2 class="px-3 pt-2 pb-1 text-xs font-bold tracking-wide text-ink-muted uppercase">{group.title}</h2>
									<For each={group.tabs}>
										{(t) => (
											<button
												type="button"
												aria-current={tab() === t.id ? "page" : undefined}
												class="flex cursor-pointer items-start gap-3 rounded-xl px-3 py-2 text-left transition-colors"
												classList={{
													"bg-accent-soft text-accent-ink": tab() === t.id,
													"text-ink hover:bg-surface-muted": tab() !== t.id,
												}}
												onClick={() => switchTo(t.id)}>
												<Icon name={t.icon} class="mt-0.5 text-lg" />
												<span class="grid">
													<span class="font-semibold">{t.label}</span>
													<span class="text-xs text-ink-muted">{t.hint}</span>
												</span>
											</button>
										)}
									</For>
								</div>
							)}
						</For>
					</nav>

					<div class="grid min-w-0 gap-5">
						<Switch>
							<Match when={tab() === "spoudon"}>
								<StudyCertificateTab />
							</Match>
							<Match when={tab() === "kataxis"}>
								<PlacementCertificateTab />
							</Match>
							<Match when={tab() === "deltia"}>
								<ExamSheetsTab />
							</Match>
							<Match when={tab() === "praktiko-apolytirion"}>
								<FinalMinutesTab />
							</Match>
							<Match when={tab() === "praktiko-katataktirion"}>
								<PlacementMinutesTab />
							</Match>
							<Match when={tab() === "anavathmisi"}>
								<TeacherUpgradeTab />
							</Match>
							<Match when={tab() === "ptyxiou"}>
								<DegreeCertificateTab />
							</Match>
							<Match when={tab() === "ptyxia"}>
								<DegreesTab />
							</Match>
							<Match when={tab() === "rythmiseis"}>
								<DocumentSettingsTab />
							</Match>
							<Match when={tab() === "mitroo"}>
								<RegisterTab />
							</Match>
						</Switch>
					</div>
				</div>
			</div>
		</div>
	);
}
