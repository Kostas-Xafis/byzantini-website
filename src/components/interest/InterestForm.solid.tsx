import { APIRequestError, apiCall, validationMessages } from "@hooks/apiCall";
import Icon from "@components/other/Icon.solid";
import { For, Show, createMemo, createSignal } from "solid-js";
import { INTEREST_DEPARTMENTS, interestDepartment, type InterestClassId } from "@lib/interest/departments";

/**
 * «Δήλωση Ενδιαφέροντος» — the short public form for families thinking about the school (contact page; the home page's hero links to it):
 * name, email, phone, the department (required) and, for Παραδοσιακή / Ευρωπαϊκή, the instrument or lesson (required),
 * and an optional question, posted to `InterestDeclarations.post`, which stores it and emails the secretariat. The
 * hidden `website` field is a honeypot (only bots fill it in).
 */

export type InterestInstrument = { id: number; name: string; type: "par" | "eur"; isInstrument: boolean };

/** `page`: where the form sits, stored with the declaration. `instruments`: every instrument / lesson (`Instruments.get`). */
type Props = { page: "home" | "contact"; instruments: InterestInstrument[] };

const inputClass =
	"w-full rounded-lg border border-red-900/30 bg-white px-3 py-2 text-base text-red-950 placeholder:text-red-950/40 transition-colors focus:border-red-900 focus:outline-hidden focus:ring-2 focus:ring-red-900/20";
const labelClass = "grid gap-1 text-sm font-semibold text-red-950";

function describeError(err: unknown): string {
	if (!(err instanceof APIRequestError)) return "Δεν ήταν δυνατή η σύνδεση. Ελέγξτε τη σύνδεσή σας στο διαδίκτυο και δοκιμάστε ξανά.";
	if (err.status === 429) return err.message;
	if (err.envelope && err.status < 500) {
		const issues = validationMessages(err.details);
		if (issues.length) return issues.join(" · ");
		return "Ορισμένα στοιχεία δεν είναι έγκυρα. Ελέγξτε τα πεδία της φόρμας.";
	}
	return "Παρουσιάστηκε σφάλμα. Δοκιμάστε ξανά σε λίγο ή καλέστε τη Γραμματεία της Σχολής.";
}

export default function InterestForm(props: Props) {
	const [sending, setSending] = createSignal(false);
	const [sent, setSent] = createSignal(false);
	const [error, setError] = createSignal<string | null>(null);
	const ids = (name: string) => `interest-${props.page}-${name}`;
	const [classId, setClassId] = createSignal<InterestClassId | null>(null);
	const department = () => interestDepartment(classId());
	/** The chosen department's instruments first, then its singing / theory lessons, each by name. */
	const choices = createMemo(() => {
		const type = department()?.instrumentType;
		if (!type) return { instruments: [], lessons: [] };
		const own = props.instruments.filter((i) => i.type === type).sort((a, b) => a.name.localeCompare(b.name, "el"));
		return { instruments: own.filter((i) => i.isInstrument), lessons: own.filter((i) => !i.isInstrument) };
	});

	const submit = async (event: SubmitEvent) => {
		event.preventDefault();
		const form = event.currentTarget as HTMLFormElement;
		if (!form.reportValidity()) return;
		const data = new FormData(form);
		const text = (name: string) => String(data.get(name) ?? "").trim();
		setError(null);
		setSending(true);
		try {
			await apiCall("InterestDeclarations.post", {
				RequestObject: {
					first_name: text("first_name"),
					last_name: text("last_name"),
					email: text("email"),
					phone: text("phone"),
					message: text("message"),
					page: props.page,
					website: text("website") || undefined,
					class_id: classId()!,
					instrument_id: department()?.instrumentType ? Number(text("instrument_id")) : undefined,
				},
			});
			form.reset();
			setClassId(null);
			setSent(true);
		} catch (err) {
			setError(describeError(err));
		} finally {
			setSending(false);
		}
	};

	return (
		<div class="w-full rounded-xl border-2 border-red-900 bg-white p-6 shadow-md shadow-gray-400 max-sm:p-4 font-didact">
			<Show
				when={!sent()}
				fallback={
					<div class="grid place-items-center gap-3 py-8 text-center" role="status">
						<Icon name="check-circle" class="text-4xl text-green-700" />
						<p class="text-xl font-bold font-anaktoria text-red-900">Ευχαριστούμε!</p>
						<p class="max-w-[48ch] text-base text-red-950/85">
							Η δήλωσή σας καταχωρήθηκε. Η Γραμματεία θα επικοινωνήσει μαζί σας σύντομα, στο τηλέφωνο ή στο email που δηλώσατε.
						</p>
						<button
							type="button"
							class="mt-2 text-sm font-semibold text-red-900 underline decoration-red-900/30 underline-offset-[3px] hover:decoration-red-900"
							onClick={() => setSent(false)}>
							Νέα δήλωση
						</button>
					</div>
				}>
				<form class="grid gap-4" onSubmit={submit} aria-label="Δήλωση ενδιαφέροντος">
					<div class="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
						<label class={labelClass} for={ids("first_name")}>
							Όνομα
							<input id={ids("first_name")} name="first_name" class={inputClass} required maxlength={80} autocomplete="given-name" />
						</label>
						<label class={labelClass} for={ids("last_name")}>
							Επώνυμο
							<input id={ids("last_name")} name="last_name" class={inputClass} required maxlength={80} autocomplete="family-name" />
						</label>
						<label class={labelClass} for={ids("email")}>
							Email
							<input id={ids("email")} name="email" type="email" class={inputClass} required maxlength={254} autocomplete="email" />
						</label>
						<label class={labelClass} for={ids("phone")}>
							Τηλέφωνο
							<input
								id={ids("phone")}
								name="phone"
								type="tel"
								class={inputClass}
								required
								minlength={10}
								maxlength={20}
								autocomplete="tel"
								inputmode="tel"
							/>
						</label>
					</div>
					<fieldset class="grid gap-2">
						<legend class="mb-1 text-sm font-semibold text-red-950">Τμήμα που σας ενδιαφέρει</legend>
						<div class="grid grid-cols-3 gap-2 max-sm:grid-cols-1">
							<For each={INTEREST_DEPARTMENTS}>
								{(option) => (
									<label class="flex cursor-pointer items-center gap-2.5 rounded-lg border border-red-900/30 px-3 py-2.5 text-base text-red-950 transition-colors hover:border-red-900/60 has-checked:border-red-900 has-checked:bg-red-900/6 has-checked:font-semibold has-focus-visible:ring-2 has-focus-visible:ring-red-900/20">
										<input
											type="radio"
											name="class_id"
											value={option.class_id}
											required
											checked={classId() === option.class_id}
											onChange={() => setClassId(option.class_id)}
											class="size-4 shrink-0 accent-red-900"
										/>
										{option.label}
									</label>
								)}
							</For>
						</div>
					</fieldset>
					<Show when={department()?.instrumentType} keyed>
						{/* keyed: a new department starts with no instrument chosen. */}
						<label class={labelClass} for={ids("instrument_id")}>
							Όργανο ή μάθημα
							<select id={ids("instrument_id")} name="instrument_id" class={inputClass} required>
								<option value="" disabled selected>
									Επιλέξτε…
								</option>
								<Show when={choices().instruments.length > 0}>
									<optgroup label="Όργανα">
										<For each={choices().instruments}>{(instrument) => <option value={instrument.id}>{instrument.name}</option>}</For>
									</optgroup>
								</Show>
								<Show when={choices().lessons.length > 0}>
									<optgroup label="Τραγούδι και θεωρία">
										<For each={choices().lessons}>{(lesson) => <option value={lesson.id}>{lesson.name}</option>}</For>
									</optgroup>
								</Show>
							</select>
						</label>
					</Show>
					<label class={labelClass} for={ids("message")}>
						<span>
							Η ερώτησή σας <span class="font-normal text-red-950/60">(προαιρετικό)</span>
						</span>
						<textarea
							id={ids("message")}
							name="message"
							rows={4}
							maxlength={2000}
							class={`${inputClass} resize-y`}
							placeholder="Π.χ. ποιο τμήμα ταιριάζει σε ένα παιδί 8 ετών, ημέρες και ώρες μαθημάτων, δίδακτρα…"
						/>
					</label>
					{/* Honeypot: hidden from people and screen readers; bots fill in every field. */}
					<div class="sr-only" aria-hidden="true">
						<label>
							Ιστοσελίδα
							<input name="website" tabindex="-1" autocomplete="off" />
						</label>
					</div>
					<Show when={error()}>
						<p class="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
							<Icon name="alert-circle" class="mt-0.5 shrink-0" />
							{error()}
						</p>
					</Show>
					<div class="flex flex-wrap items-center justify-between gap-3">
						<p class="text-xs text-red-950/70 max-w-[52ch]">
							Τα στοιχεία σας χρησιμοποιούνται μόνο για να επικοινωνήσουμε μαζί σας.{" "}
							<a href="/politiki-aporritou/#dilosi-endiaferontos" class="underline underline-offset-2 hover:text-red-900">
								Πολιτική Απορρήτου
							</a>
						</p>
						<button
							type="submit"
							disabled={sending()}
							class="inline-flex items-center gap-2 rounded-full bg-red-900 px-6 py-2.5 font-semibold text-red-50 shadow-md transition-colors hover:bg-red-950 disabled:opacity-60">
							<Icon name={sending() ? "spinner" : "send"} spin={sending()} />
							{sending() ? "Αποστολή…" : "Αποστολή"}
						</button>
					</div>
				</form>
			</Show>
		</div>
	);
}
