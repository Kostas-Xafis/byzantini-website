import Icon from "@components/other/Icon.solid";
import { EMPTY_BLOCK, blockLines, insertBeforeSign, type BlockType, type Design, type DesignBlock, type Tone } from "@lib/campaigns/design";
import type { CampaignFile } from "@lib/campaigns/render";
import type { IconName } from "@lib/icons";
import { For, Index, Match, Show, Switch, createEffect, type JSX } from "solid-js";
import { hintClass, inputClass, secondaryButtonClass } from "../Panel.solid";
import { DateField } from "../voithimata/CertificateEditor.solid";

/**
 * The parts of a designed email, one row each: open one to change it, move it, delete it, add new ones. `edit` changes the
 * blocks inside the draft's store (so a field keeps its focus while typing).
 */

const KINDS: Record<BlockType, { label: string; icon: IconName }> = {
	p: { label: "Κείμενο", icon: "paragraph" },
	heading: { label: "Επικεφαλίδα", icon: "heading" },
	center: { label: "Φράση στο κέντρο", icon: "star" },
	hero: { label: "Μεγάλος τίτλος με χρώμα", icon: "megaphone" },
	event: { label: "Ημερομηνία και τόπος", icon: "calendar" },
	box: { label: "Πλαίσιο", icon: "list" },
	steps: { label: "Βήματα", icon: "list-ordered" },
	schedule: { label: "Πρόγραμμα με ώρες", icon: "clock" },
	quote: { label: "Ύμνος ή ρητό", icon: "quote" },
	image: { label: "Εικόνα", icon: "image" },
	button: { label: "Κουμπί", icon: "link" },
	note: { label: "Μικρά γράμματα", icon: "note" },
	divider: { label: "Διαχωριστικό", icon: "asterisk" },
	sign: { label: "Υπογραφή", icon: "pen" },
};
const TONES: Record<Tone, { label: string; class: string }> = {
	red: { label: "Κόκκινο", class: "bg-[#9c1006]" },
	gold: { label: "Χρυσό", class: "bg-[#8a6100]" },
	green: { label: "Πράσινο", class: "bg-[#1e6b40]" },
	blue: { label: "Μπλε", class: "bg-[#1f4e79]" },
	grey: { label: "Γκρι", class: "bg-[#5b534a]" },
};
const SIZES = { small: "Μικρή", medium: "Μεσαία", large: "Μεγάλη" } as const;

const fieldClass = `${inputClass} max-w-none! font-normal`;
const iconButtonClass =
	"grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-ink-muted hover:bg-accent-soft hover:text-accent-ink disabled:cursor-default disabled:opacity-30";

function Field(props: { label: string; value: string; long?: boolean; placeholder?: string; class?: string; onInput: (value: string) => void }) {
	return (
		<label class={`grid min-w-0 gap-1 text-sm font-bold ${props.class ?? ""}`}>
			{props.label}
			<Show
				when={props.long}
				fallback={
					<input
						class={fieldClass}
						maxLength={1000}
						placeholder={props.placeholder}
						value={props.value}
						onInput={(e) => props.onInput(e.currentTarget.value)}
					/>
				}>
				<textarea
					class={`${fieldClass} field-sizing-content max-h-80 min-h-20`}
					maxLength={5000}
					value={props.value}
					onInput={(e) => props.onInput(e.currentTarget.value)}
				/>
			</Show>
		</label>
	);
}

export default function EmailBlocks(props: {
	design: Design;
	images: CampaignFile[];
	opened: number | null;
	onOpen: (index: number | null) => void;
	edit: (change: (blocks: DesignBlock[]) => void) => void;
	onBadge: (badge: string) => void;
}) {
	/** Changes one block; the type says which fields it has. */
	const set = <T extends DesignBlock>(index: number, _block: T, change: (block: T) => void) => props.edit((blocks) => change(blocks[index] as T));
	const move = (index: number, by: number) => {
		props.edit((blocks) => blocks.splice(index + by, 0, ...blocks.splice(index, 1)));
		if (props.opened === index) props.onOpen(index + by);
		else props.onOpen(null);
	};
	const add = (type: BlockType) => {
		const { blocks } = props.design;
		const at = type === "sign" || blocks.at(-1)?.t !== "sign" ? blocks.length : blocks.length - 1;
		const block: DesignBlock = EMPTY_BLOCK[type]();
		if (block.t === "image")
			block.key = props.images.find((image) => !blocks.some((b) => b.t === "image" && b.key === image.key))?.key ?? props.images[0]?.key ?? "";
		props.edit((all) => (type === "sign" ? void all.push(block) : insertBeforeSign(all, block)));
		props.onOpen(at);
	};
	const snippet = (block: DesignBlock) =>
		block.t === "image"
			? block.caption || props.images.find((image) => image.key === block.key)?.name || "Η εικόνα αφαιρέθηκε"
			: block.t === "button"
				? block.label
				: blockLines(block)
						.filter(Boolean)
						.join(" · ")
						.replace(/\*\*|\[([^\]]+)\]\([^)]+\)/g, "$1");

	/** Rows of a list block: one line each, with an «add» button. */
	const rows = (count: number, row: (i: number) => JSX.Element, remove: (i: number) => void, addRow: () => void) => (
		<div class="grid gap-2">
			<For each={Array.from({ length: count }, (_, i) => i)}>
				{(i) => (
					<div class="flex items-end gap-2">
						{row(i)}
						<button type="button" class={iconButtonClass} aria-label="Αφαίρεση γραμμής" disabled={count === 1} onClick={() => remove(i)}>
							<Icon name="close" />
						</button>
					</div>
				)}
			</For>
			<button type="button" class={`${secondaryButtonClass} justify-self-start text-sm`} onClick={addRow}>
				<Icon name="plus" />
				Γραμμή
			</button>
		</div>
	);
	const tones = (tone: Tone, onPick: (tone: Tone) => void) => (
		<div class="flex items-center gap-2" role="group" aria-label="Χρώμα">
			<For each={Object.entries(TONES) as [Tone, (typeof TONES)[Tone]][]}>
				{([value, { label, class: color }]) => (
					<button
						type="button"
						title={label}
						aria-label={label}
						aria-pressed={tone === value}
						class={`size-8 cursor-pointer rounded-full outline-offset-2 ${color}`}
						classList={{ "outline-2 outline-ink": tone === value }}
						onClick={() => onPick(value)}
					/>
				)}
			</For>
		</div>
	);

	const form = (block: () => DesignBlock, index: number) => {
		const as = <T extends BlockType>(...types: T[]) => (types.includes(block().t as T) ? (block() as Extract<DesignBlock, { t: T }>) : undefined);
		return (
			<Switch>
				<Match when={as("p", "heading", "center", "note")}>
					{(b) => <Field label="Κείμενο (**έντονα**, *πλάγια*)" long value={b().text} onInput={(v) => set(index, b(), (x) => (x.text = v))} />}
				</Match>
				<Match when={as("hero")}>
					{(b) => (
						<>
							{tones(b().tone, (v) => set(index, b(), (x) => (x.tone = v)))}
							<Field label="Τίτλος" value={b().title} onInput={(v) => set(index, b(), (x) => (x.title = v))} />
							<Field label="Μικρά γράμματα από πάνω" value={b().kicker} onInput={(v) => set(index, b(), (x) => (x.kicker = v))} />
							<Field label="Γραμμή από κάτω" value={b().subtitle} onInput={(v) => set(index, b(), (x) => (x.subtitle = v))} />
						</>
					)}
				</Match>
				<Match when={as("event")}>
					{(b) => (
						<>
							{tones(b().tone, (v) => set(index, b(), (x) => (x.tone = v)))}
							<div class="grid gap-3 sm:grid-cols-2">
								<DateField
									label="Ημερομηνία"
									name={`event-${index}`}
									value={b().date}
									onChange={(v) => set(index, b(), (x) => (x.date = v))}
									class="font-normal"
								/>
								<Field label="Ώρα" value={b().time} onInput={(v) => set(index, b(), (x) => (x.time = v))} />
							</div>
							<Field label="Τόπος" value={b().place} onInput={(v) => set(index, b(), (x) => (x.place = v))} />
							<Field label="Κάτι ακόμη" placeholder="Είσοδος ελεύθερη" value={b().extra} onInput={(v) => set(index, b(), (x) => (x.extra = v))} />
						</>
					)}
				</Match>
				<Match when={as("box")}>
					{(b) => (
						<>
							{tones(b().tone, (v) => set(index, b(), (x) => (x.tone = v)))}
							<Field label="Τίτλος (προαιρετικός)" value={b().title} onInput={(v) => set(index, b(), (x) => (x.title = v))} />
							{rows(
								b().items.length,
								(i) => (
									<>
										<Field
											label="Σύμβολο"
											class="w-18"
											value={b().items[i]?.icon ?? ""}
											onInput={(v) => set(index, b(), (x) => (x.items[i]!.icon = v.slice(0, 8)))}
										/>
										<Field
											label="Κείμενο"
											class="flex-1"
											value={b().items[i]?.text ?? ""}
											onInput={(v) => set(index, b(), (x) => (x.items[i]!.text = v))}
										/>
									</>
								),
								(i) => set(index, b(), (x) => x.items.splice(i, 1)),
								() => set(index, b(), (x) => x.items.push({ icon: "", text: "" })),
							)}
						</>
					)}
				</Match>
				<Match when={as("steps")}>
					{(b) => (
						<>
							<Field label="Τίτλος (προαιρετικός)" value={b().title} onInput={(v) => set(index, b(), (x) => (x.title = v))} />
							{rows(
								b().items.length,
								(i) => (
									<Field
										label={`Βήμα ${i + 1}`}
										class="flex-1"
										value={b().items[i] ?? ""}
										onInput={(v) => set(index, b(), (x) => (x.items[i] = v))}
									/>
								),
								(i) => set(index, b(), (x) => x.items.splice(i, 1)),
								() => set(index, b(), (x) => x.items.push("")),
							)}
						</>
					)}
				</Match>
				<Match when={as("schedule")}>
					{(b) => (
						<>
							<Field label="Τίτλος (προαιρετικός)" value={b().title} onInput={(v) => set(index, b(), (x) => (x.title = v))} />
							{rows(
								b().rows.length,
								(i) => (
									<>
										<Field
											label="Ώρα ή ημέρα"
											class="w-32"
											value={b().rows[i]?.time ?? ""}
											onInput={(v) => set(index, b(), (x) => (x.rows[i]!.time = v))}
										/>
										<Field
											label="Τι γίνεται"
											class="flex-1"
											value={b().rows[i]?.text ?? ""}
											onInput={(v) => set(index, b(), (x) => (x.rows[i]!.text = v))}
										/>
									</>
								),
								(i) => set(index, b(), (x) => x.rows.splice(i, 1)),
								() => set(index, b(), (x) => x.rows.push({ time: "", text: "" })),
							)}
						</>
					)}
				</Match>
				<Match when={as("quote")}>
					{(b) => (
						<>
							<Field label="Κείμενο" long value={b().text} onInput={(v) => set(index, b(), (x) => (x.text = v))} />
							<Field label="Πηγή (προαιρετική)" value={b().source} onInput={(v) => set(index, b(), (x) => (x.source = v))} />
						</>
					)}
				</Match>
				<Match when={as("image")}>
					{(b) => (
						<>
							<Show when={props.images.length} fallback={<p class={hintClass}>Ανεβάστε πρώτα την εικόνα, πιο κάτω.</p>}>
								<div class="flex flex-wrap gap-2" role="group" aria-label="Ποια εικόνα">
									<For each={props.images}>
										{(image) => (
											<button
												type="button"
												aria-label={image.name}
												aria-pressed={b().key === image.key}
												class="cursor-pointer rounded-lg outline-offset-2"
												classList={{ "outline-2 outline-accent-ink": b().key === image.key }}
												onClick={() => set(index, b(), (x) => (x.key = image.key))}>
												<img src={`/${image.key}`} alt="" class="size-16 rounded-lg object-cover" />
											</button>
										)}
									</For>
								</div>
							</Show>
							<div class="flex flex-wrap gap-2" role="group" aria-label="Μέγεθος">
								<For each={Object.entries(SIZES) as [keyof typeof SIZES, string][]}>
									{([size, label]) => (
										<button
											type="button"
											class={`${secondaryButtonClass} text-sm`}
											aria-pressed={b().size === size}
											classList={{ "outline-2 outline-accent-ink": b().size === size }}
											onClick={() => set(index, b(), (x) => (x.size = size))}>
											{label}
										</button>
									)}
								</For>
							</div>
							<Field label="Λεζάντα (προαιρετική)" value={b().caption} onInput={(v) => set(index, b(), (x) => (x.caption = v))} />
						</>
					)}
				</Match>
				<Match when={as("button")}>
					{(b) => (
						<>
							<Field label="Τι γράφει" placeholder="Δήλωση συμμετοχής" value={b().label} onInput={(v) => set(index, b(), (x) => (x.label = v))} />
							<Field label="Σύνδεσμος" placeholder="https://" value={b().url} onInput={(v) => set(index, b(), (x) => (x.url = v.trim()))} />
							<label class="flex items-center gap-2">
								<input
									type="checkbox"
									class="size-5"
									checked={b().style === "outline"}
									onChange={(e) => {
										const style = e.currentTarget.checked ? "outline" : "primary";
										set(index, b(), (x) => (x.style = style));
									}}
								/>
								Διακριτικό (μόνο περίγραμμα)
							</label>
						</>
					)}
				</Match>
				<Match when={as("sign")}>
					{(b) => (
						<>
							<Field label="Χαιρετισμός" value={b().greeting} onInput={(v) => set(index, b(), (x) => (x.greeting = v))} />
							<Field label="Όνομα" placeholder="Η Διεύθυνση της Σχολής" value={b().name} onInput={(v) => set(index, b(), (x) => (x.name = v))} />
						</>
					)}
				</Match>
				<Match when={as("divider")}>
					<p class={hintClass}>Ένα μικρό στολίδι ανάμεσα σε δύο μέρη.</p>
				</Match>
			</Switch>
		);
	};

	return (
		<div class="grid grid-cols-1 gap-3">
			<Field label="Ετικέτα στην κορυφή (προαιρετική)" placeholder="Χριστούγεννα 2026" value={props.design.badge} onInput={(v) => props.onBadge(v)} />
			<ol class="grid grid-cols-1 gap-2">
				<Index each={props.design.blocks}>
					{(block, index) => {
						let item!: HTMLLIElement;
						const open = () => props.opened === index;
						// Opened from the preview, its row may be out of sight.
						createEffect(() => open() && queueMicrotask(() => item.scrollIntoView({ block: "nearest", behavior: "smooth" })));
						return (
							<li ref={item} class="rounded-xl border border-line bg-surface" classList={{ "border-accent-ink!": open() }}>
								<div class="flex items-center gap-1 p-1">
									<button
										type="button"
										class="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-surface-muted"
										aria-expanded={open()}
										onClick={() => props.onOpen(open() ? null : index)}>
										<Icon name={KINDS[block().t].icon} class="shrink-0 text-accent-ink" />
										<span class="min-w-0">
											<span class={`${hintClass} block`}>{KINDS[block().t].label}</span>
											<span class="block truncate">{snippet(block())}</span>
										</span>
									</button>
									<button type="button" class={iconButtonClass} aria-label="Πιο πάνω" disabled={index === 0} onClick={() => move(index, -1)}>
										<Icon name="chevron-up" />
									</button>
									<button
										type="button"
										class={iconButtonClass}
										aria-label="Πιο κάτω"
										disabled={index === props.design.blocks.length - 1}
										onClick={() => move(index, 1)}>
										<Icon name="chevron-down" />
									</button>
									<button
										type="button"
										class={iconButtonClass}
										aria-label={`Διαγραφή: ${KINDS[block().t].label}`}
										onClick={() => {
											props.onOpen(null);
											props.edit((blocks) => blocks.splice(index, 1));
										}}>
										<Icon name="trash" />
									</button>
								</div>
								<Show when={open()}>
									<div class="grid grid-cols-1 gap-3 border-t border-line p-3">{form(block, index)}</div>
								</Show>
							</li>
						);
					}}
				</Index>
			</ol>
			<label class="flex flex-wrap items-center gap-2 text-sm font-bold">
				Προσθήκη
				<select
					class={`${inputClass} font-normal`}
					onChange={(e) => {
						const type = e.currentTarget.value as BlockType;
						e.currentTarget.value = "";
						if (type) add(type);
					}}>
					<option value="">Διαλέξτε στοιχείο…</option>
					<For each={Object.entries(KINDS)}>{([type, { label }]) => <option value={type}>{label}</option>}</For>
				</select>
			</label>
		</div>
	);
}
