import Icon from "@components/other/Icon.solid";
import type { GuideBlock, GuideNoteTone } from "@lib/content/adminGuides";
import type { IconName } from "@lib/icons";
import { For, type JSX } from "solid-js";

/**
 * The blocks of a guide (lib/content/adminGuides.ts), drawn with the dashboard's tokens. The content is static, so each
 * block reads its data once. Print styles live in GuidesPage (`.guide-*` classes).
 */

/* ---- inline text: **bold**, [label](/path), «…» in semibold. Built as nodes, never as HTML. ---- */

const MARKS = /\*\*(.+?)\*\*|\[([^\]]+)\]\((\/[^)\s]*)\)/g;

/** «…» (the outermost pair: a label may quote another) in semibold, so the screen's labels stand out. */
function quoted(text: string): JSX.Element[] {
	const out: JSX.Element[] = [];
	let depth = 0;
	let start = 0;
	for (let i = 0; i < text.length; i++) {
		if (text[i] === "«") {
			if (depth === 0 && i > start) out.push(text.slice(start, i));
			if (depth === 0) start = i;
			depth++;
		} else if (text[i] === "»" && depth > 0) {
			depth--;
			if (depth === 0) {
				out.push(<span class="font-semibold">{text.slice(start, i + 1)}</span>);
				start = i + 1;
			}
		}
	}
	if (start < text.length) out.push(text.slice(start));
	return out;
}

export function Inline(props: { text: string }) {
	const out: JSX.Element[] = [];
	let last = 0;
	for (const match of props.text.matchAll(MARKS)) {
		if (match.index > last) out.push(...quoted(props.text.slice(last, match.index)));
		if (match[1] !== undefined) out.push(<strong class="font-bold">{quoted(match[1])}</strong>);
		else
			out.push(
				<a class="font-semibold text-accent-ink underline decoration-accent-ink/40 underline-offset-4 hover:decoration-accent-ink" href={match[3]}>
					{quoted(match[2]!)}
				</a>,
			);
		last = match.index + match[0].length;
	}
	if (last < props.text.length) out.push(...quoted(props.text.slice(last)));
	return <>{out}</>;
}

/* ---- blocks ---- */

const NOTES: Record<GuideNoteTone, { label: string; icon: IconName; class: string; iconClass: string }> = {
	tip: {
		label: "Συμβουλή",
		icon: "info",
		class: "border-sky-300 bg-sky-50 dark:border-sky-800 dark:bg-sky-950/40",
		iconClass: "text-sky-700 dark:text-sky-300",
	},
	check: {
		label: "Τι ελέγχετε",
		icon: "check-circle",
		class: "border-green-300 bg-green-50 dark:border-green-800 dark:bg-green-950/40",
		iconClass: "text-green-700 dark:text-green-300",
	},
	warning: {
		label: "Προσοχή",
		icon: "warning",
		class: "border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/40",
		iconClass: "text-amber-700 dark:text-amber-300",
	},
	undo: {
		label: "Αν κάνατε λάθος",
		icon: "undo",
		class: "border-violet-300 bg-violet-50 dark:border-violet-800 dark:bg-violet-950/40",
		iconClass: "text-violet-700 dark:text-violet-300",
	},
};

function Block(props: { block: GuideBlock }) {
	const block = props.block;
	switch (block.type) {
		case "p":
			return (
				<p class="leading-relaxed text-ink">
					<Inline text={block.text} />
				</p>
			);
		case "h3":
			return <h4 class="guide-subheading pt-1 text-lg font-bold text-ink">{block.text}</h4>;
		case "steps":
			return (
				<ol class="grid gap-2.5">
					<For each={block.items}>
						{(item, i) => (
							<li class="guide-keep grid grid-cols-[1.75rem_minmax(0,1fr)] items-start gap-3 leading-relaxed text-ink">
								<span
									class="guide-step-number grid size-7 place-items-center rounded-full bg-brand text-sm font-bold text-brand-ink tabular-nums"
									aria-hidden="true">
									{i() + 1}
								</span>
								<span class="pt-0.5">
									<span class="sr-only">Βήμα {i() + 1}: </span>
									<Inline text={item} />
								</span>
							</li>
						)}
					</For>
				</ol>
			);
		case "list":
			return (
				<ul class="grid list-disc gap-1.5 pl-6 leading-relaxed text-ink marker:text-accent-ink">
					<For each={block.items}>
						{(item) => (
							<li class="guide-keep">
								<Inline text={item} />
							</li>
						)}
					</For>
				</ul>
			);
		case "note": {
			const tone = NOTES[block.tone];
			return (
				<aside class={`guide-note guide-keep grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-xl border px-4 py-3 ${tone.class}`}>
					<Icon name={tone.icon} class={`mt-0.5 text-lg ${tone.iconClass}`} />
					<div class="grid gap-0.5 text-ink">
						<p class="font-bold">{block.title ?? tone.label}</p>
						<p class="leading-relaxed">
							<Inline text={block.text} />
						</p>
					</div>
				</aside>
			);
		}
		case "timeline":
			return (
				<ol class="grid gap-0 border-l-2 border-accent-ink/30 pl-5">
					<For each={block.items}>
						{(item) => (
							<li class="guide-keep relative grid gap-0.5 pb-3 text-ink last:pb-0">
								<span class="guide-dot absolute top-1.5 -left-6.75 size-3 rounded-full bg-accent-ink" aria-hidden="true" />
								<span class="font-bold">{item.when}</span>
								<span class="leading-relaxed">
									<Inline text={item.what} />
								</span>
							</li>
						)}
					</For>
				</ol>
			);
		case "checklist":
			return (
				<ul class="grid gap-2" aria-label="Λίστα ελέγχου">
					<For each={block.items}>
						{(item) => (
							<li class="guide-keep grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-3 leading-relaxed text-ink">
								<span class="guide-box mt-1 size-4 rounded-sm border-2 border-accent-ink/60" aria-hidden="true" />
								<span>
									<Inline text={item} />
								</span>
							</li>
						)}
					</For>
				</ul>
			);
		case "faq":
			return (
				<dl class="grid gap-4">
					<For each={block.items}>
						{(item) => (
							<div class="guide-keep grid gap-1">
								<dt class="font-bold text-ink">
									<Inline text={item.q} />
								</dt>
								<dd class="leading-relaxed text-ink">
									<Inline text={item.a} />
								</dd>
							</div>
						)}
					</For>
				</dl>
			);
		case "draft":
			return (
				<aside class="guide-note guide-keep grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-xl border-2 border-dashed border-amber-400 px-4 py-3 dark:border-amber-600">
					<Icon name="clock" class="mt-0.5 text-lg text-amber-700 dark:text-amber-300" />
					<div class="grid gap-0.5 text-ink">
						<p class="font-bold">Υπό συμπλήρωση</p>
						<p class="leading-relaxed">
							<Inline text={block.text} />
						</p>
					</div>
				</aside>
			);
	}
}

export default function GuideBlocks(props: { blocks: GuideBlock[] }) {
	return <For each={props.blocks}>{(block) => <Block block={block} />}</For>;
}
