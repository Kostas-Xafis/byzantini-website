import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import { groupDetails, type AudienceGroup, type AudienceNames } from "@lib/campaigns/audience";
import type { MailLimitsView } from "@lib/campaigns/limits";
import { SITE_URL, renderCampaignHtml } from "@lib/campaigns/render";
import type { IconName } from "@lib/icons";
import type { APIResponse } from "@routes/index.client";
import { useSearchParams } from "@solidjs/router";
import { For, Show, createEffect, createSignal, on, onCleanup, onMount } from "solid-js";
import { Badge, PanelCollapsible, cardClass, hintClass, inputClass, primaryButtonClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import type { CampaignOptions } from "./AudienceEditor.solid";
import EmailEditor, { type Draft } from "./EmailEditor.solid";
import EmailPreview from "./EmailPreview.solid";
import MailLimits from "./MailLimits.solid";
import ViberChannels, { type ViberChannel } from "./ViberChannels.solid";
import ViberPost from "./ViberPost.solid";

/**
 * «Μαζικά email» (`/admin/emails`, every admin): the emails the secretariat and the principal send to groups of pupils,
 * teachers and subscribers. The list shows drafts and what was sent, with live progress; `?id=` opens one, `?id=new`
 * starts one. A sent email never changes: «Αντίγραφο» starts a new draft from it.
 */

type Summary = APIResponse["EmailCampaigns.list"][number];
type Campaign = APIResponse["EmailCampaigns.get"];
type Action = "pause" | "resume" | "cancel" | "retry";

const NEW_DRAFT: Draft = { subject: "", body: "", button_label: "", button_url: "", files: [], audience: [], design: null };
const STATUS = { draft: "Πρόχειρο", sending: "Στέλνεται", paused: "Σε παύση", sent: "Στάλθηκε", cancelled: "Ακυρώθηκε" } as const;
const PAUSE_REASONS: Record<string, string> = {
	account: "Η υπηρεσία email αρνήθηκε την αποστολή (λογαριασμός ή όριο). Ενημερώστε τον διαχειριστή του συστήματος.",
	failures: "Πολλές αποτυχίες στη σειρά. Ενημερώστε τον διαχειριστή του συστήματος πριν συνεχίσετε.",
	attachment: "Ένα συνημμένο δεν βρέθηκε. Φτιάξτε αντίγραφο και ανεβάστε το ξανά.",
};
const PROBLEMS: Record<string, string> = { optout: "δεν λαμβάνει ποτέ μαζικά email", unsubscribed: "απεγγράφηκε στο μεταξύ", interrupted: "άγνωστο αν έφυγε" };
const REFRESH_MS = 10_000;

/**
 * The sent email exactly as it was frozen. Its pictures point at the site's address: they load from this one, so the
 * preview site and local dev show their own files (the same address in production).
 */
const sentHtml = (campaign: Campaign) =>
	campaign.html
		? campaign.html.replaceAll(`"${SITE_URL}/emails/files/`, `"${window.location.origin}/emails/files/`)
		: renderCampaignHtml(campaign, window.location.origin);

const waitUntil = (ms: number) => new Date(ms).toLocaleString("el-GR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const dateTime = (ms: number) => new Date(ms).toLocaleString("el-GR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const GROUP_ICONS: Record<AudienceGroup["type"], IconName> = { students: "student", teachers: "teacher", newsletter: "mail-open" };

/** One group of recipients, each of its choices under its own label. */
function GroupCard(props: { group: AudienceGroup; names: AudienceNames }) {
	const details = () => groupDetails(props.group, props.names);
	return (
		<li class="grid content-start gap-2 rounded-lg border border-line bg-surface-muted p-3">
			<p class="flex items-center gap-2 font-bold">
				<Icon name={GROUP_ICONS[props.group.type]} class="text-accent-ink" />
				{details().title}
			</p>
			<Show when={details().rows.length} fallback={<p class="text-sm">{details().summary}</p>}>
				<dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
					<For each={details().rows}>
						{(row) => (
							<>
								<dt class="text-ink-muted">{row.label}</dt>
								<dd class="min-w-0 wrap-anywhere">
									<For each={row.value}>{(line) => <span class="block">{line}</span>}</For>
								</dd>
							</>
						)}
					</For>
				</dl>
			</Show>
		</li>
	);
}

function Progress(props: { campaign: Summary }) {
	const done = () => props.campaign.sent + props.campaign.failed + props.campaign.skipped;
	return (
		<div class="grid gap-1">
			<div
				class="h-2 overflow-hidden rounded-full bg-surface-sunken"
				role="progressbar"
				aria-valuenow={done()}
				aria-valuemax={props.campaign.total}
				aria-label="Πρόοδος αποστολής">
				<div class="h-full bg-brand transition-[width]" style={{ width: `${props.campaign.total ? (100 * done()) / props.campaign.total : 0}%` }} />
			</div>
			<p class={hintClass}>
				{props.campaign.sent} από {props.campaign.total} στάλθηκαν
				{props.campaign.failed ? `, ${props.campaign.failed} απέτυχαν` : ""}
				{props.campaign.skipped ? `, ${props.campaign.skipped} παραλείφθηκαν` : ""}
			</p>
			<Show when={props.campaign.status === "sending" && props.campaign.not_before > Date.now()}>
				<p class={hintClass}>
					{props.campaign.pause_reason === "period"
						? "Συμπληρώθηκε το πακέτο των 30 ημερών του MailerSend."
						: props.campaign.pause_reason === "daily"
							? "Συμπληρώθηκε το σημερινό όριο του MailerSend."
							: "Το MailerSend ζήτησε μια μικρή παύση."}{" "}
					Η αποστολή συνεχίζεται μόνη της, {waitUntil(props.campaign.not_before)}, χωρίς χρέωση.
				</p>
			</Show>
			<Show when={props.campaign.dry_run}>
				<p class="font-bold text-danger">Δοκιμαστική εκτέλεση: δεν έφυγε κανένα email.</p>
			</Show>
			<Show when={props.campaign.status === "paused" && PAUSE_REASONS[props.campaign.pause_reason]}>
				{(reason) => <p class="font-bold text-danger">{reason()}</p>}
			</Show>
		</div>
	);
}

export default function EmailsPage() {
	const [params, setParams] = useSearchParams<{ id?: string }>();
	const [campaigns, setCampaigns] = createSignal<Summary[]>();
	const [options, setOptions] = createSignal<CampaignOptions>();
	const [draft, setDraft] = createSignal<Draft | null>(null);
	const [opened, setOpened] = createSignal<Campaign | null>(null);
	const [optouts, setOptouts] = createSignal<string[]>([]);
	const [channels, setChannels] = createSignal<ViberChannel[]>([]);
	const [limits, setLimits] = createSignal<MailLimitsView>();
	const loadLimits = () =>
		apiCall("EmailCampaigns.limits").then(
			(res) => "data" in res && setLimits(res.data),
			(error) => toast.error(error, { title: "Αποτυχία φόρτωσης των ορίων αποστολής", id: "mail-limits" }),
		);
	const loadChannels = () =>
		apiCall("ViberChannels.list").then(
			(res) => "data" in res && setChannels(res.data),
			(error) => toast.error(error, { title: "Αποτυχία φόρτωσης των καναλιών Viber" }),
		);

	const load = async () => {
		try {
			const res = await apiCall("EmailCampaigns.list");
			if ("data" in res) setCampaigns(res.data);
		} catch (error) {
			toast.error(error, { title: "Αποτυχία φόρτωσης των email", id: "emails-load" });
		}
	};
	const loadOptouts = async () => {
		const res = await apiCall("EmailCampaigns.optouts");
		if ("data" in res) setOptouts(res.data.map((row) => row.email));
	};
	onMount(() => {
		void load();
		void loadOptouts().catch(() => {});
		void loadChannels();
		void loadLimits();
		void apiCall("EmailCampaigns.options").then(
			(res) => "data" in res && setOptions(res.data),
			(error) => toast.error(error, { title: "Αποτυχία φόρτωσης των επιλογών" }),
		);
	});
	const refresh = setInterval(() => {
		if (document.hidden || draft() || !campaigns()?.some((c) => c.status === "sending")) return;
		void load();
		const current = opened();
		if (current) void open(current.id);
	}, REFRESH_MS);
	onCleanup(() => clearInterval(refresh));

	const open = async (id: number) => {
		try {
			const res = await apiCall("EmailCampaigns.get", { UrlArgs: { id } });
			if (!("data" in res) || params.id !== String(id)) return;
			if (res.data.status === "draft") setDraft(res.data);
			else setOpened(res.data);
		} catch (error) {
			toast.error(error, { title: "Το email δεν άνοιξε" });
			setParams({ id: undefined });
		}
	};
	createEffect(
		on(
			() => params.id,
			(id) => {
				setOpened(null);
				// A copy sets its draft before the address changes.
				if (id !== "new") setDraft(null);
				else if (!draft()) setDraft(NEW_DRAFT);
				if (id && id !== "new") void open(Number(id));
				if (!id) {
					void load();
					void loadLimits();
				}
			},
		),
	);
	const copy = (campaign: Campaign) => {
		const { subject, body, button_label, button_url, files, audience, design } = campaign;
		setDraft({ subject, body, button_label, button_url, files, audience, design });
		setParams({ id: "new" });
	};
	const act = async (id: number, action: Action) => {
		if (action === "cancel" && !window.confirm("Ακύρωση της αποστολής; Όσοι δεν το έλαβαν ακόμη δεν θα το λάβουν.")) return;
		if (action === "retry" && !window.confirm("Νέα προσπάθεια για όσα απέτυχαν; Όποιο είναι «άγνωστο αν έφυγε» μπορεί να φτάσει δεύτερη φορά.")) return;
		try {
			const res = await apiCall("EmailCampaigns.action", { RequestObject: { id, action } });
			if ("message" in res) toast.success(res.message);
		} catch (error) {
			toast.error(error);
		}
		void load();
		void open(id);
	};
	const remove = async (campaign: Summary) => {
		if (!window.confirm(`Διαγραφή του πρόχειρου «${campaign.subject || "χωρίς τίτλο"}»;`)) return;
		try {
			await apiCall("EmailCampaigns.delete", { RequestObject: { id: campaign.id } });
		} catch (error) {
			toast.error(error, { title: "Αποτυχία διαγραφής" });
		}
		void load();
	};
	const changeOptouts = async (endpoint: "EmailCampaigns.optoutAdd" | "EmailCampaigns.optoutDelete", email: string) => {
		try {
			await apiCall(endpoint, { RequestObject: { email } });
			await loadOptouts();
			return true;
		} catch (error) {
			toast.error(error);
			return false;
		}
	};
	const names = () => ({
		teachers: new Map(options()?.teachers.map((t) => [t.id, t.fullname])),
		instruments: new Map(options()?.instruments.map((i) => [i.id, i.name])),
	});

	return (
		<div class="h-full min-h-0 w-full overflow-y-auto bg-page text-ink">
			<div class="mx-auto grid w-full gap-5 px-4 py-6 sm:px-8 sm:py-10" classList={{ "max-w-3xl": !draft(), "max-w-7xl": !!draft() }}>
				<header class="flex flex-wrap items-end justify-between gap-3">
					<div class="grid gap-1">
						<h1 class="font-anaktoria text-4xl">Μαζικά email</h1>
						<p class="text-sm text-ink-muted sm:text-base">Ενημερώσεις και προσκλήσεις προς μαθητές, καθηγητές και φίλους της Σχολής.</p>
					</div>
					<Show when={!params.id}>
						<button type="button" class={primaryButtonClass} onClick={() => setParams({ id: "new" })}>
							<Icon name="plus" />
							Νέο email
						</button>
					</Show>
				</header>

				<Show when={params.id && draft() && options()}>
					<Show when={draft()} keyed>
						{(current) => (
							<EmailEditor
								draft={current}
								options={options()!}
								channels={channels()}
								limits={limits()}
								onClose={() => setParams({ id: undefined })}
								onSent={() => setParams({ id: undefined })}
							/>
						)}
					</Show>
				</Show>

				<Show when={opened()}>
					{(campaign) => (
						<>
							<button type="button" class={secondaryButtonClass} onClick={() => setParams({ id: undefined })}>
								<Icon name="arrow-left" />
								Όλα τα email
							</button>
							<section class={`${cardClass} grid gap-4 p-5 sm:p-6`}>
								<div class="flex flex-wrap items-center gap-2">
									<h2 class="text-xl font-bold wrap-anywhere">{campaign().subject}</h2>
									<Badge>{STATUS[campaign().status]}</Badge>
								</div>
								<p class={hintClass}>
									{dateTime(campaign().started_at ?? campaign().updated_at)}, από {campaign().sent_by}
								</p>
								<div class="grid gap-2">
									<h3 class="font-bold">
										Παραλήπτες{" "}
										<span class="font-normal text-ink-muted">
											({campaign().total} {campaign().total === 1 ? "διεύθυνση" : "διευθύνσεις"})
										</span>
									</h3>
									<Show when={campaign().audience.length > 1}>
										<p class={hintClass}>Όποιος ανήκει σε περισσότερες ομάδες το λαμβάνει μία φορά.</p>
									</Show>
									<ul class="grid gap-2 sm:grid-cols-2">
										<For each={campaign().audience}>{(group) => <GroupCard group={group} names={names()} />}</For>
									</ul>
								</div>
								<Progress campaign={campaign()} />
								<div class="flex flex-wrap gap-3">
									<Show when={campaign().status === "sending"}>
										<button type="button" class={secondaryButtonClass} onClick={() => act(campaign().id, "pause")}>
											Παύση
										</button>
									</Show>
									<Show when={campaign().status === "paused"}>
										<button type="button" class={primaryButtonClass} onClick={() => act(campaign().id, "resume")}>
											Συνέχιση
										</button>
									</Show>
									<Show when={campaign().status === "sending" || campaign().status === "paused"}>
										<button type="button" class={secondaryButtonClass} onClick={() => act(campaign().id, "cancel")}>
											Ακύρωση αποστολής
										</button>
									</Show>
									<Show when={campaign().failed > 0 && (campaign().status === "sent" || campaign().status === "paused")}>
										<button type="button" class={secondaryButtonClass} onClick={() => act(campaign().id, "retry")}>
											<Icon name="undo" />
											Νέα προσπάθεια για όσα απέτυχαν
										</button>
									</Show>
									<button type="button" class={secondaryButtonClass} onClick={() => copy(campaign())}>
										<Icon name="copy" />
										Αντίγραφο
									</button>
								</div>
								<Show when={campaign().problems.length}>
									<details>
										<summary class="cursor-pointer font-bold">Δεν το έλαβαν ({campaign().problems.length})</summary>
										<ul class="mt-2 grid gap-1 text-sm">
											<For each={campaign().problems}>
												{(row) => (
													<li class="wrap-anywhere">
														{row.email}: {PROBLEMS[row.error] ?? "η υπηρεσία email δεν το δέχτηκε"}
													</li>
												)}
											</For>
										</ul>
									</details>
								</Show>
								<div class="grid gap-2">
									<h3 class="font-bold">Το email όπως στάλθηκε</h3>
									<EmailPreview html={sentHtml(campaign())} />
								</div>
							</section>
							<ViberPost
								content={campaign()}
								channels={channels()}
								posts={campaign().viber}
								save={async () => campaign().id}
								onPosted={(rows) => setOpened({ ...campaign(), viber: [...rows, ...campaign().viber] })}
							/>
						</>
					)}
				</Show>

				<Show when={!params.id}>
					<MailLimits view={limits()} onChange={() => void loadLimits()} />
					<Show when={campaigns()} fallback={<p class={hintClass}>Φόρτωση…</p>}>
						<Show
							when={campaigns()!.length}
							fallback={
								<div class={`${cardClass} grid place-items-center gap-2 p-10 text-center`}>
									<Icon name="mail" class="text-3xl text-accent-ink" />
									<p class={hintClass}>Δεν υπάρχουν email ακόμη. Ξεκινήστε με «Νέο email».</p>
								</div>
							}>
							<ol class="grid gap-3">
								<For each={campaigns()}>
									{(campaign) => (
										<li class={`${cardClass} grid gap-3 p-4 sm:p-5`}>
											<div class="flex flex-wrap items-center gap-2">
												<button
													type="button"
													class="min-w-0 cursor-pointer text-left font-bold wrap-anywhere underline decoration-accent-ink/40 underline-offset-4 hover:text-accent-ink"
													onClick={() => setParams({ id: String(campaign.id) })}>
													{campaign.subject || "(χωρίς τίτλο)"}
												</button>
												<Badge tone={campaign.status === "sent" && !campaign.dry_run ? "success" : "neutral"}>
													{STATUS[campaign.status]}
												</Badge>
												<span class={`${hintClass} ml-auto`}>{dateTime(campaign.started_at ?? campaign.updated_at)}</span>
												<Show when={campaign.status === "draft"}>
													<button
														type="button"
														class="grid size-8 cursor-pointer place-items-center rounded-lg text-ink-muted hover:bg-accent-soft hover:text-accent-ink"
														aria-label={`Διαγραφή πρόχειρου: ${campaign.subject || "χωρίς τίτλο"}`}
														onClick={() => remove(campaign)}>
														<Icon name="trash" />
													</button>
												</Show>
											</div>
											<Show when={campaign.status !== "draft"}>
												<Progress campaign={campaign} />
											</Show>
										</li>
									)}
								</For>
							</ol>
						</Show>
					</Show>
					<ViberChannels channels={channels()} onChange={() => void loadChannels()} />
					<PanelCollapsible
						id="email-optouts"
						icon="user-minus"
						title="Δεν λαμβάνουν ποτέ"
						description="Όσοι ζήτησαν να μη λαμβάνουν μαζικά email, ακόμη και αν ξαναγραφτούν στη Σχολή."
						badge={<Badge>{optouts().length}</Badge>}>
						<form
							class="flex flex-wrap items-center gap-3"
							onSubmit={async (e) => {
								e.preventDefault();
								const form = e.currentTarget;
								const email = String(new FormData(form).get("email") ?? "").trim();
								if (email && (await changeOptouts("EmailCampaigns.optoutAdd", email))) form.reset();
							}}>
							<input class={inputClass} type="email" name="email" required aria-label="Διεύθυνση email" placeholder="email" />
							<button type="submit" class={secondaryButtonClass}>
								Προσθήκη
							</button>
						</form>
						<ul class="grid gap-1">
							<For each={optouts()}>
								{(email) => (
									<li class="flex items-center gap-2">
										<span class="min-w-0 wrap-anywhere">{email}</span>
										<button
											type="button"
											class="grid size-8 cursor-pointer place-items-center rounded-lg text-ink-muted hover:bg-accent-soft hover:text-accent-ink"
											aria-label={`Αφαίρεση: ${email}`}
											onClick={() =>
												window.confirm(`Το ${email} θα λαμβάνει ξανά μαζικά email;`) &&
												changeOptouts("EmailCampaigns.optoutDelete", email)
											}>
											<Icon name="close" />
										</button>
									</li>
								)}
							</For>
						</ul>
					</PanelCollapsible>
				</Show>
			</div>
		</div>
	);
}
