import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import type { CampaignContent } from "@lib/campaigns/render";
import { viberPost, VIBER_TEXT_MAX } from "@lib/campaigns/viber";
import type { APIResponse } from "@routes/index.client";
import { For, Show, createMemo, createSignal, type JSX } from "solid-js";
import { PanelCard, hintClass, primaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import type { ViberChannel } from "./ViberChannels.solid";

/**
 * «Viber» in an email: the post as the channels will show it, the channels to post to, and what was posted before. A post
 * goes out at once and is not taken back from here (only from inside Viber).
 */

export type ViberPostRow = APIResponse["EmailCampaigns.viberPost"][number];

const dateTime = (ms: number) => new Date(ms).toLocaleString("el-GR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const STATUS = { sent: "Δημοσιεύτηκε", partial: "Δημοσιεύτηκε μέρος", failed: "Δεν δημοσιεύτηκε" } as const;

/** Viber's *έντονα* and _πλάγια_, as the app shows them. */
function viberText(text: string): JSX.Element[] {
	return text
		.split(/(\*[^*\n]+\*|_[^_\n]+_)/)
		.map((part) => (/^\*.+\*$/.test(part) ? <b>{part.slice(1, -1)}</b> : /^_.+_$/.test(part) ? <i>{part.slice(1, -1)}</i> : <>{part}</>));
}

export default function ViberPost(props: {
	content: CampaignContent;
	channels: ViberChannel[];
	posts: ViberPostRow[];
	/** Saves what is not saved yet and gives the email's id. */
	save: () => Promise<number>;
	onPosted: (rows: ViberPostRow[]) => void;
}) {
	const [chosen, setChosen] = createSignal<number[]>([]);
	const [busy, setBusy] = createSignal(false);
	const post = createMemo(() => viberPost(props.content));
	const tooLong = () => post().text.length > VIBER_TEXT_MAX;

	const publish = async () => {
		const channels = props.channels.filter((channel) => chosen().includes(channel.id));
		const lines = channels.map((channel) => `• ${channel.name} (${channel.subscribers} μέλη)`).join("\n");
		const again = props.posts.some((row) => row.status !== "failed" && channels.some((channel) => channel.name === row.channel_name));
		if (
			!window.confirm(
				`Δημοσίευση στο Viber τώρα;\n\n${lines}${again ? "\n\nΠροσοχή: έχει ήδη δημοσιευτεί σε κάποιο από αυτά." : ""}\n\nΑπό εδώ δεν παίρνεται πίσω.`,
			)
		)
			return;
		setBusy(true);
		try {
			const id = await props.save();
			const res = await apiCall("EmailCampaigns.viberPost", { RequestObject: { id, channel_ids: chosen() } });
			if (!("data" in res)) return;
			props.onPosted(res.data);
			const failed = res.data.filter((row) => row.status !== "sent");
			if (failed.length) toast.error(failed.map((row) => `«${row.channel_name}»: ${row.error}`).join("\n"), { title: "Το Viber δεν τα δέχτηκε όλα" });
			else toast.success("Δημοσιεύτηκε στο Viber");
			setChosen([]);
		} catch (error) {
			toast.error(error, { title: "Η δημοσίευση δεν έγινε" });
		} finally {
			setBusy(false);
		}
	};

	return (
		<PanelCard icon="smartphone" title="Viber" description="Το ίδιο μήνυμα στα κανάλια Viber της Σχολής, με το όνομα του καναλιού.">
			<Show
				when={props.channels.length}
				fallback={<p class={hintClass}>Δεν έχει συνδεθεί κανένα κανάλι. Συνδέστε τα από τη λίστα των email, στα «Κανάλια Viber».</p>}>
				<fieldset class="grid gap-2">
					<legend class="mb-1 text-sm font-bold">Κανάλια</legend>
					<For each={props.channels}>
						{(channel) => (
							<label class="flex items-center gap-3">
								<input
									type="checkbox"
									class="size-5"
									checked={chosen().includes(channel.id)}
									onChange={(e) => {
										const on = e.currentTarget.checked;
										setChosen((list) => (on ? [...list, channel.id] : list.filter((id) => id !== channel.id)));
									}}
								/>
								<span>
									{channel.name} <span class={hintClass}>({channel.subscribers} μέλη)</span>
								</span>
							</label>
						)}
					</For>
				</fieldset>
			</Show>

			<div class="grid gap-2">
				<p class="text-sm font-bold">Έτσι θα φανεί</p>
				<div class="grid max-h-96 gap-2 overflow-y-auto rounded-xl bg-[#f1effe] p-3 dark:bg-[#2b2650]">
					<For each={post().images}>
						{(image) => (
							<img src={`/${image.key}`} alt={image.name} class="max-h-56 w-fit max-w-full justify-self-start rounded-xl object-contain" />
						)}
					</For>
					<p class="max-w-md justify-self-start rounded-2xl rounded-tl-sm bg-surface px-3 py-2 text-[15px] leading-snug whitespace-pre-wrap wrap-anywhere shadow-sm">
						{viberText(post().text)}
					</p>
					<For each={post().files}>
						{(file) => (
							<p class="flex w-fit items-center gap-2 rounded-xl bg-surface px-3 py-2 text-sm shadow-sm">
								<Icon name="file-text" class="text-accent-ink" />
								{file.name}
							</p>
						)}
					</For>
				</div>
				<p class={hintClass} classList={{ "text-danger!": tooLong() }}>
					{post().text.length.toLocaleString("el-GR")} από {VIBER_TEXT_MAX.toLocaleString("el-GR")} χαρακτήρες
				</p>
			</div>

			<Show when={props.channels.length}>
				<button type="button" class={primaryButtonClass} disabled={busy() || !chosen().length || tooLong()} onClick={publish}>
					<Icon name={busy() ? "spinner" : "send"} spin={busy()} />
					{busy() ? "Δημοσίευση…" : "Δημοσίευση στο Viber"}
				</button>
			</Show>

			<Show when={props.posts.length}>
				<ul class="grid gap-1 text-sm">
					<For each={props.posts}>
						{(row) => (
							<li class="flex gap-2" classList={{ "text-danger": row.status !== "sent" }}>
								<Icon name={row.status === "sent" ? "check-circle" : "warning"} class="mt-0.5 shrink-0" />
								<span class="wrap-anywhere">
									{STATUS[row.status]} στο «{row.channel_name}», {dateTime(row.posted_at)}, από {row.posted_by}
									{row.error ? `: ${row.error}` : ""}
								</span>
							</li>
						)}
					</For>
				</ul>
			</Show>
		</PanelCard>
	);
}
