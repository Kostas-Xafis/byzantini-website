import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import type { MailLimitsView } from "@lib/campaigns/limits";
import { Show, createSignal } from "solid-js";
import { useCurrentUser } from "../currentUser";
import { cardClass, hintClass, inputClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import { DateField } from "../voithimata/CertificateEditor.solid";

/**
 * MailerSend's limits on the list of «Μαζικά email»: the day's requests and the 30 days' emails, as MailerSend counts
 * them, and the emails waiting in the queue. The owner and the sysadmin set the plan's numbers.
 */

const number = (n: number) => n.toLocaleString("el-GR");
const time = (ms: number) => new Date(ms).toLocaleString("el-GR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const date = (ms: number) => new Date(ms).toLocaleDateString("el-GR", { day: "numeric", month: "long" });

function Meter(props: { title: string; used: number; total: number; reserve: number; children: string }) {
	const share = (n: number) => `${Math.min(100, Math.max(0, (100 * n) / Math.max(1, props.total)))}%`;
	return (
		<div class="grid gap-1.5">
			<div class="flex flex-wrap items-baseline justify-between gap-2">
				<p class="font-bold">{props.title}</p>
				<p>
					<span class="font-anaktoria text-2xl text-accent-ink">{number(props.used)}</span> <span class={hintClass}>από {number(props.total)}</span>
				</p>
			</div>
			<div
				class="relative h-2.5 overflow-hidden rounded-full bg-surface-sunken"
				role="meter"
				aria-label={props.title}
				aria-valuenow={props.used}
				aria-valuemax={props.total}>
				{/* The end kept for the site's own emails. */}
				<div class="absolute inset-y-0 right-0 bg-amber-200 dark:bg-amber-900/60" style={{ width: share(props.reserve) }} />
				<div
					class="absolute inset-y-0 left-0 rounded-full transition-[width]"
					classList={{ "bg-brand": props.used < props.total - props.reserve, "bg-danger": props.used >= props.total - props.reserve }}
					style={{ width: share(props.used) }}
				/>
			</div>
			<p class={hintClass}>{props.children}</p>
		</div>
	);
}

export default function MailLimits(props: { view: MailLimitsView | undefined; onChange: () => void }) {
	const user = useCurrentUser();
	const [saving, setSaving] = createSignal(false);
	/** The renewal day as typed (yyyy-mm-dd); null = unchanged. */
	const [renewal, setRenewal] = createSignal<string | null>(null);
	const save = async (form: HTMLFormElement) => {
		const data = new FormData(form);
		const value = (name: string) => Number(data.get(name) ?? 0);
		setSaving(true);
		try {
			const res = await apiCall("EmailCampaigns.saveLimits", {
				RequestObject: {
					allowance: value("allowance"),
					period_start: renewal() ?? props.view?.settings.period_start ?? "",
					reserve: value("reserve"),
					daily_reserve: value("daily_reserve"),
				},
			});
			if ("message" in res) toast.success(res.message);
			props.onChange();
		} catch (error) {
			toast.error(error, { title: "Τα όρια δεν αποθηκεύτηκαν" });
		} finally {
			setSaving(false);
		}
	};

	return (
		<section class={`${cardClass} grid gap-4 p-5 sm:p-6`} aria-label="Όρια αποστολής">
			<div class="flex items-start gap-3">
				<span class="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-ink">
					<Icon name="send" />
				</span>
				<div class="grid gap-0.5">
					<h2 class="font-anaktoria text-2xl leading-tight">Όρια αποστολής</h2>
					<p class={hintClass}>
						Όσα επιτρέπει το MailerSend, μετρημένα από το ίδιο: μαζικά και αυτόματα email (εγγραφές, προσκλήσεις). Τα μαζικά email δεν τα ξεπερνούν
						ποτέ: όσα δεν χωρούν περιμένουν και φεύγουν μόνα τους.
					</p>
				</div>
			</div>
			<Show when={props.view} fallback={<p class={hintClass}>Φόρτωση…</p>}>
				{(view) => (
					<>
						<Show
							when={view().limits}
							fallback={<p class="text-danger">Το MailerSend δεν απάντησε. Η αποστολή συνεχίζει με τα ίδια όρια, μετρημένα από τη σελίδα.</p>}>
							{(limits) => (
								<div class="grid gap-5 sm:grid-cols-2">
									<Meter
										title="Σήμερα"
										used={limits().daily.quota - limits().daily.remaining}
										total={limits().daily.quota}
										reserve={view().settings.daily_reserve}>
										{`Για μαζικά email χωρούν ακόμη ${number(limits().daily.room)} (ανανεώνεται ${time(Date.parse(limits().daily.reset))}).`}
									</Meter>
									<Meter
										title={limits().period.end ? `Πακέτο έως ${date(limits().period.end! - 1)}` : "Τελευταίες 30 ημέρες"}
										used={limits().period.used}
										total={limits().period.allowance}
										reserve={limits().period.reserve}>
										{`Για μαζικά email χωρούν ακόμη ${number(limits().period.room)}. ` +
											(limits().period.end
												? `Ανανεώνεται ${date(limits().period.end!)}.`
												: "Κάθε μέρα ελευθερώνονται όσα στάλθηκαν πριν από 30 ημέρες.")}
									</Meter>
								</div>
							)}
						</Show>
						<Show when={view().pending}>
							<p>
								<b>{number(view().pending)}</b> email περιμένουν στην ουρά αποστολής.
							</p>
						</Show>
						<Show when={view().limits && (!view().limits!.daily.exact || !view().limits!.period.exact)}>
							<p class={hintClass}>Κάποιοι αριθμοί δεν ήρθαν από το MailerSend αυτή τη φορά: δείχνονται όσα μέτρησε η σελίδα.</p>
						</Show>
						<Show when={user()?.permissions.mailLimits}>
							<details>
								<summary class="cursor-pointer text-sm font-bold text-accent-ink">Το πακέτο του MailerSend</summary>
								<form
									class="mt-3 grid gap-3 sm:grid-cols-2"
									onSubmit={(e) => {
										e.preventDefault();
										void save(e.currentTarget);
									}}>
									<label class="grid gap-1 text-sm font-bold">
										Email ανά 30 ημέρες
										<input
											class={`${inputClass} font-normal`}
											type="number"
											name="allowance"
											min="100"
											required
											value={view().settings.allowance}
										/>
									</label>
									<DateField
										label="Ημέρα ανανέωσης (από το MailerSend)"
										name="period_start"
										value={view().settings.period_start}
										onChange={setRenewal}
									/>
									<label class="grid gap-1 text-sm font-bold">
										Κρατούνται για τα αυτόματα email, ανά 30 ημέρες
										<input
											class={`${inputClass} font-normal`}
											type="number"
											name="reserve"
											min="0"
											required
											value={view().settings.reserve}
										/>
									</label>
									<label class="grid gap-1 text-sm font-bold">
										Κρατούνται για τα αυτόματα email, ανά ημέρα
										<input
											class={`${inputClass} font-normal`}
											type="number"
											name="daily_reserve"
											min="0"
											max="1000"
											required
											value={view().settings.daily_reserve}
										/>
									</label>
									<p class={`${hintClass} sm:col-span-2`}>
										Το πακέτο Hobby δίνει 5.000 email ανά 30 ημέρες και 1.000 ανά ημέρα· πέρα από αυτά το MailerSend χρεώνει 1,50 $ ανά
										1.000. Χωρίς ημέρα ανανέωσης μετρούν οι τελευταίες 30 ημέρες, που δεν είναι ποτέ λιγότερες από όσα μετρά το MailerSend.
									</p>
									<button type="submit" class={`${secondaryButtonClass} justify-self-start`} disabled={saving()}>
										<Icon name={saving() ? "spinner" : "check"} spin={saving()} />
										Αποθήκευση
									</button>
								</form>
							</details>
						</Show>
					</>
				)}
			</Show>
		</section>
	);
}
