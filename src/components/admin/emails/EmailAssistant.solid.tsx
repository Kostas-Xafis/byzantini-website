import Icon from "@components/other/Icon.solid";
import type { APIResponse } from "@routes/index.client";
import { For, Show, createEffect, createSignal, on } from "solid-js";
import { hintClass, inputClass, primaryButtonClass, secondaryButtonClass } from "../Panel.solid";

/**
 * The assistant of «Μαζικά email»: one button designs the draft, then a chat makes small edits. Every answer lists what it
 * changed (numbers and links in amber, corrected words, lost and new ones), because the model makes mistakes.
 */

export type AssistantAnswer = APIResponse["EmailCampaigns.design"];
export type ChatMessage = { from: "me"; text: string } | { from: "assistant"; text: string; answer: AssistantAnswer };

const SUGGESTIONS = ["Πιο σύντομο", "Πιο εορταστικό", "Γράψε το σε πολυτονικό"];

function Answer(props: { answer: AssistantAnswer }) {
	const { facts, words, notes } = props.answer;
	const changed = words.fixed.length + words.lost.length + words.added.length;
	return (
		<>
			<Show when={facts.lost.length || facts.added.length}>
				<div class="rounded-lg bg-amber-100 px-3 py-2 text-amber-950 dark:bg-amber-900/50 dark:text-amber-100">
					<p class="font-bold">Ελέγξτε αριθμούς, ημέρες και συνδέσμους</p>
					<Show when={facts.lost.length}>
						<p class="wrap-anywhere">Δεν υπάρχουν πια: {facts.lost.join(", ")}</p>
					</Show>
					<Show when={facts.added.length}>
						<p class="wrap-anywhere">Είναι νέα: {facts.added.join(", ")}</p>
					</Show>
				</div>
			</Show>
			<Show when={notes.length}>
				<ul class="list-disc pl-5">
					<For each={notes}>{(note) => <li>{note}</li>}</For>
				</ul>
			</Show>
			<Show when={changed}>
				<details>
					<summary class="cursor-pointer text-accent-ink">Τι άλλαξε στις λέξεις ({changed})</summary>
					<div class="mt-2 grid max-h-64 gap-2 overflow-y-auto">
						<Show when={words.lost.length}>
							<p>
								<b>Έφυγαν:</b> {words.lost.join(", ")}
							</p>
						</Show>
						<Show when={words.added.length}>
							<p>
								<b>Μπήκαν:</b> {words.added.join(", ")}
							</p>
						</Show>
						<Show when={words.fixed.length}>
							<p>
								<b>Διορθώθηκαν:</b>
							</p>
							<ul class="flex flex-wrap gap-x-4 gap-y-1">
								<For each={words.fixed}>
									{([from, to]) => (
										<li>
											<del class="text-ink-muted">{from}</del> {to}
										</li>
									)}
								</For>
							</ul>
						</Show>
					</div>
				</details>
			</Show>
		</>
	);
}

export default function EmailAssistant(props: {
	messages: ChatMessage[];
	designed: boolean;
	working: boolean;
	disabled: boolean;
	canUndo: boolean;
	/** "" with `again` or before a design: design the whole email. */
	onAsk: (message: string, again: boolean) => Promise<boolean>;
	onUndo: () => void;
}) {
	const [text, setText] = createSignal("");
	let log: HTMLDivElement | undefined;
	createEffect(
		on(
			() => [props.messages.length, props.working],
			() => queueMicrotask(() => log?.scrollTo({ top: log.scrollHeight })),
		),
	);
	const say = async (message: string) => {
		if (!message.trim() || props.disabled) return;
		setText("");
		// Nothing typed is lost when the assistant does not answer.
		if (!(await props.onAsk(message.trim(), false)) && !text()) setText(message);
	};

	return (
		<div class="grid grid-cols-1 gap-3">
			<Show when={!props.designed}>
				<button type="button" class={primaryButtonClass} disabled={props.disabled} onClick={() => props.onAsk("", false)}>
					<Icon name={props.working ? "spinner" : "palette"} spin={props.working} />
					{props.working ? "Σχεδιάζεται, έως ένα λεπτό…" : "Διόρθωση και σχεδίαση"}
				</button>
				<p class={hintClass}>
					Διορθώνει το κείμενο (και πολυτονικό) και το στήνει με πλαίσια, κουμπιά και εικόνες. Στον βοηθό πηγαίνει μόνο το email, ποτέ οι παραλήπτες.
				</p>
			</Show>
			<Show when={props.messages.length}>
				<div
					ref={log}
					class="grid max-h-96 grid-cols-1 gap-3 overflow-y-auto rounded-xl bg-surface-muted p-3"
					role="log"
					aria-label="Συνομιλία με τον βοηθό">
					<For each={props.messages}>
						{(message) =>
							message.from === "me" ? (
								<p class="ml-8 justify-self-end rounded-2xl rounded-br-sm bg-brand px-3 py-2 wrap-anywhere whitespace-pre-wrap text-brand-ink">
									{message.text}
								</p>
							) : (
								<div class="mr-8 grid gap-2 justify-self-start rounded-2xl rounded-bl-sm border border-line bg-surface px-3 py-2">
									<p>{message.text}</p>
									<Answer answer={message.answer} />
								</div>
							)
						}
					</For>
					<Show when={props.working}>
						<p class={`${hintClass} flex items-center gap-2`}>
							<Icon name="spinner" spin />Ο βοηθός δουλεύει…
						</p>
					</Show>
				</div>
			</Show>
			<Show when={props.designed}>
				<form
					class="flex items-end gap-2"
					onSubmit={(e) => {
						e.preventDefault();
						void say(text());
					}}>
					<label class="grid min-w-0 flex-1 gap-1 text-sm font-bold">
						Πείτε τι να αλλάξει
						<textarea
							class={`${inputClass} field-sizing-content max-h-40 min-h-11 max-w-none! resize-none font-normal`}
							rows={1}
							maxLength={1500}
							placeholder="Η ώρα είναι 19:00. Βάλε την αφίσα πιο πάνω."
							value={text()}
							onInput={(e) => setText(e.currentTarget.value)}
							onKeyDown={(e) => {
								if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
								e.preventDefault();
								void say(text());
							}}
						/>
					</label>
					<button type="submit" class={primaryButtonClass} disabled={props.disabled || !text().trim()} aria-label="Αποστολή στον βοηθό">
						<Icon name="send" />
					</button>
				</form>
				<div class="flex flex-wrap gap-2">
					<For each={SUGGESTIONS}>
						{(suggestion) => (
							<button type="button" class={`${secondaryButtonClass} text-sm`} disabled={props.disabled} onClick={() => say(suggestion)}>
								{suggestion}
							</button>
						)}
					</For>
					<button type="button" class={`${secondaryButtonClass} text-sm`} disabled={props.disabled} onClick={() => props.onAsk("", true)}>
						<Icon name="palette" />
						Άλλη διάταξη
					</button>
					<Show when={props.canUndo}>
						<button type="button" class={`${secondaryButtonClass} text-sm`} disabled={props.disabled} onClick={() => props.onUndo()}>
							<Icon name="undo" />
							Αναίρεση
						</button>
					</Show>
				</div>
			</Show>
		</div>
	);
}
