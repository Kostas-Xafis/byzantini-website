import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import type { APIResponse } from "@routes/index.client";
import { For, Show, createSignal } from "solid-js";
import { Badge, PanelCollapsible, hintClass, inputClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";

/**
 * «Κανάλια Viber» on the list of «Μαζικά email»: connect a channel with the token its super admin copies from Viber, or
 * disconnect it. The token goes to the server once and is never shown again.
 */

export type ViberChannel = APIResponse["ViberChannels.list"][number];

export default function ViberChannels(props: { channels: ViberChannel[]; onChange: () => void }) {
	const [busy, setBusy] = createSignal(false);
	const connect = async (form: HTMLFormElement) => {
		const token = String(new FormData(form).get("token") ?? "").trim();
		if (!token) return;
		setBusy(true);
		try {
			const res = await apiCall("ViberChannels.connect", { RequestObject: { token } });
			if ("data" in res) toast.success(`Το κανάλι «${res.data.name}» συνδέθηκε`);
			form.reset();
			props.onChange();
		} catch (error) {
			toast.error(error, { title: "Το κανάλι δεν συνδέθηκε" });
		} finally {
			setBusy(false);
		}
	};
	const disconnect = async (channel: ViberChannel) => {
		if (!window.confirm(`Αποσύνδεση του καναλιού «${channel.name}»; Δεν θα γίνονται πια δημοσιεύσεις σε αυτό από εδώ. Στο Viber δεν αλλάζει τίποτα.`))
			return;
		try {
			const res = await apiCall("ViberChannels.disconnect", { RequestObject: { id: channel.id } });
			if ("message" in res) toast.success(res.message);
		} catch (error) {
			toast.error(error);
		}
		props.onChange();
	};

	return (
		<PanelCollapsible
			id="viber-channels"
			icon="smartphone"
			title="Κανάλια Viber"
			description="Τα κανάλια της Σχολής, όπου δημοσιεύεται ένα email με ένα κουμπί."
			badge={<Badge>{props.channels.length}</Badge>}>
			<Show when={props.channels.length}>
				<ul class="grid gap-2">
					<For each={props.channels}>
						{(channel) => (
							<li class="flex items-center gap-3 rounded-lg border border-line bg-surface-muted px-3 py-2">
								<Show when={channel.icon} fallback={<Icon name="smartphone" class="text-xl text-accent-ink" />}>
									<img src={channel.icon} alt="" class="size-10 rounded-full object-cover" />
								</Show>
								<span class="min-w-0 flex-1">
									<span class="block font-bold wrap-anywhere">{channel.name}</span>
									<span class={`${hintClass} block`}>
										{channel.subscribers} μέλη · συνδέθηκε από {channel.connected_by}
									</span>
								</span>
								<button
									type="button"
									class="grid size-8 cursor-pointer place-items-center rounded-lg text-ink-muted hover:bg-accent-soft hover:text-accent-ink"
									aria-label={`Αποσύνδεση: ${channel.name}`}
									onClick={() => disconnect(channel)}>
									<Icon name="close" />
								</button>
							</li>
						)}
					</For>
				</ul>
			</Show>
			<form
				class="grid gap-2"
				onSubmit={(e) => {
					e.preventDefault();
					void connect(e.currentTarget);
				}}>
				<label class="grid gap-1 text-sm font-bold">
					Σύνδεση καναλιού: ο κωδικός του
					<span class="flex flex-wrap gap-2">
						<input
							class={`${inputClass} font-normal`}
							name="token"
							type="password"
							autocomplete="off"
							spellcheck={false}
							required
							placeholder="π.χ. 4a5b6c7d8e9f0a1b-…"
						/>
						<button type="submit" class={secondaryButtonClass} disabled={busy()}>
							<Icon name={busy() ? "spinner" : "link"} spin={busy()} />
							Σύνδεση
						</button>
					</span>
				</label>
				<p class={hintClass}>
					Τον κωδικό τον βλέπει μόνο ένας super admin του καναλιού: στο Viber (έκδοση 17.7 ή νεότερη) ανοίγει το κανάλι, πατά το όνομά του για τις
					πληροφορίες και στο τέλος «Developer Tools», αντιγραφή. Όποιος έχει τον κωδικό δημοσιεύει στο κανάλι: να μη στέλνεται σε ομάδες ή με email,
					και ας επικολληθεί εδώ μία φορά.
				</p>
			</form>
		</PanelCollapsible>
	);
}
