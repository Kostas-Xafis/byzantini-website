/**
 * A designed email (client-safe, no imports): the blocks it is made of, and what turns the model's answer into them.
 *
 * The model (services/emailWorker/src/design.ts) proposes blocks as JSON and the secretariat edits them in the panel. Nothing
 * of it is HTML: `renderDesign` (designHtml.ts) draws every block, so a design can only look like the school's emails. Text
 * fields take **έντονα**, *πλάγια* and [κείμενο](σύνδεσμος), like the announcements.
 */

export const TONES = ["red", "gold", "green", "blue", "grey"] as const;
export type Tone = (typeof TONES)[number];
export const IMAGE_SIZES = ["small", "medium", "large"] as const;
export type ImageSize = (typeof IMAGE_SIZES)[number];
export const BUTTON_STYLES = ["primary", "outline"] as const;

export type BoxItem = { icon: string; text: string };
export type ScheduleRow = { time: string; text: string };
export type DesignBlock =
	/** A coloured banner: what the email is about, in a few words. */
	| { t: "hero"; tone: Tone; kicker: string; title: string; subtitle: string }
	| { t: "p"; text: string }
	| { t: "heading"; text: string }
	/** One centred phrase that stands out: an event's title, a wish. */
	| { t: "center"; text: string }
	/** A calendar tile with the when and where. The weekday is computed, so it is always right. `date`: yyyy-mm-dd. */
	| { t: "event"; tone: Tone; date: string; time: string; place: string; extra: string }
	| { t: "box"; tone: Tone; title: string; items: BoxItem[] }
	| { t: "steps"; title: string; items: string[] }
	| { t: "schedule"; title: string; rows: ScheduleRow[] }
	| { t: "quote"; text: string; source: string }
	/** `key`: the uploaded image (CampaignFile.key). */
	| { t: "image"; key: string; size: ImageSize; caption: string }
	| { t: "button"; label: string; url: string; style: (typeof BUTTON_STYLES)[number] }
	| { t: "divider" }
	| { t: "note"; text: string }
	| { t: "sign"; greeting: string; name: string };
export type BlockType = DesignBlock["t"];
export type Design = { badge: string; blocks: DesignBlock[] };

export const MAX_BLOCKS = 60;

/** A new, empty block of a kind (the panel's «Προσθήκη»). */
export const EMPTY_BLOCK: { [T in BlockType]: () => Extract<DesignBlock, { t: T }> } = {
	hero: () => ({ t: "hero", tone: "red", kicker: "", title: "", subtitle: "" }),
	p: () => ({ t: "p", text: "" }),
	heading: () => ({ t: "heading", text: "" }),
	center: () => ({ t: "center", text: "" }),
	event: () => ({ t: "event", tone: "red", date: "", time: "", place: "", extra: "" }),
	box: () => ({ t: "box", tone: "gold", title: "", items: [{ icon: "", text: "" }] }),
	steps: () => ({ t: "steps", title: "", items: [""] }),
	schedule: () => ({ t: "schedule", title: "", rows: [{ time: "", text: "" }] }),
	quote: () => ({ t: "quote", text: "", source: "" }),
	image: () => ({ t: "image", key: "", size: "medium", caption: "" }),
	button: () => ({ t: "button", label: "", url: "", style: "primary" }),
	divider: () => ({ t: "divider" }),
	note: () => ({ t: "note", text: "" }),
	sign: () => ({ t: "sign", greeting: "Με εκτίμηση,", name: "" }),
};

// ---- the model's answer → a design ----------------------------------------------------------------------------------

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
/** Text without the long dash (owner's rule) or a blank line inside it; one code per polytonic letter (NFC). */
const text = (value: unknown, max = 3000): string =>
	typeof value === "string" || typeof value === "number"
		? String(value)
				.normalize("NFC")
				.replace(/\s*—\s*/g, ", ")
				.replace(/[ \t]+/g, " ")
				.replace(/\s*\n\s*/g, "\n")
				.trim()
				.slice(0, max)
		: "";
const line = (value: unknown, max = 300) => text(value, max).replace(/\n/g, " ");
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export function isRealDate(date: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
	const parsed = new Date(`${date}T00:00:00Z`);
	return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date);
}

export type DesignContext = {
	/** Keys of the uploaded images, in the order the model was told (1, 2, …). */
	images: string[];
	/** Everything people wrote: a link may lead only to an address that is in it. */
	source: string;
	/** A first design: every uploaded image goes in, also one the model forgot. */
	first: boolean;
};

const known = (url: string, context: DesignContext) => context.source.includes(url.replace(/^(mailto|tel):/i, ""));
/** Takes the address out of the links the model made up, in every text of the answer. */
function dropUnknownLinks(raw: unknown, context: DesignContext): unknown {
	if (typeof raw === "string") return raw.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (link, label, url) => (known(url, context) ? link : label));
	if (Array.isArray(raw)) return raw.map((item) => dropUnknownLinks(item, context));
	return isObject(raw) ? Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, dropUnknownLinks(value, context)])) : raw;
}

/** One block of the answer, or null when nothing usable is in it. */
function readBlock(raw: unknown, context: DesignContext): DesignBlock | null {
	if (!isObject(raw)) return null;
	switch (raw.t ?? raw.type) {
		case "hero": {
			const title = line(raw.title);
			return title ? { t: "hero", tone: oneOf(raw.tone, TONES, "red"), kicker: line(raw.kicker, 80), title, subtitle: line(raw.subtitle) } : null;
		}
		case "p":
		case "heading":
		case "center":
		case "note": {
			const value = text(raw.text);
			return value ? { t: (raw.t ?? raw.type) as "p", text: value } : null;
		}
		case "event": {
			const date = line(raw.date, 10);
			const event = {
				t: "event" as const,
				tone: oneOf(raw.tone, TONES, "red"),
				date,
				time: line(raw.time, 40),
				place: line(raw.place),
				extra: line(raw.extra),
			};
			return isRealDate(date) ? event : null;
		}
		case "box": {
			const items = list(raw.items)
				.map((item) => (isObject(item) ? { icon: line(item.icon, 8), text: text(item.text) } : { icon: "", text: text(item) }))
				.filter((item) => item.text);
			return items.length ? { t: "box", tone: oneOf(raw.tone, TONES, "grey"), title: line(raw.title, 120), items } : null;
		}
		case "steps": {
			const items = list(raw.items)
				.map((item) => text(isObject(item) ? item.text : item))
				.filter(Boolean);
			return items.length ? { t: "steps", title: line(raw.title, 120), items } : null;
		}
		case "schedule": {
			const rows = list(raw.rows ?? raw.items)
				.map((row) => (isObject(row) ? { time: line(row.time, 40), text: text(row.text) } : { time: "", text: "" }))
				.filter((row) => row.text);
			return rows.length ? { t: "schedule", title: line(raw.title, 120), rows } : null;
		}
		case "quote": {
			const value = text(raw.text);
			return value ? { t: "quote", text: value, source: line(raw.source) } : null;
		}
		case "image": {
			const key = context.images[Number(raw.n) - 1] ?? (context.images.includes(raw.key as string) ? (raw.key as string) : undefined);
			return key ? { t: "image", key, size: oneOf(raw.size, IMAGE_SIZES, "medium"), caption: line(raw.caption) } : null;
		}
		case "button": {
			const url = line(raw.url, 1000);
			const label = line(raw.label, 80);
			return label && /^https?:\/\/./i.test(url) && known(url, context)
				? { t: "button", label, url, style: oneOf(raw.style, BUTTON_STYLES, "primary") }
				: null;
		}
		case "divider":
			return { t: "divider" };
		case "sign": {
			const name = line(raw.name);
			return name ? { t: "sign", greeting: line(raw.greeting, 120), name } : null;
		}
		default:
			return null;
	}
}

/** A valid design out of whatever the model answered; an image is in it at most once. Null when there is no text. */
export function readDesign(answer: unknown, context: DesignContext): Design | null {
	const raw = dropUnknownLinks(answer, context);
	if (!isObject(raw)) return null;
	const placed = new Set<string>();
	const blocks: DesignBlock[] = [];
	for (const item of list(raw.blocks).slice(0, MAX_BLOCKS)) {
		const block = readBlock(item, context);
		if (!block) continue;
		if (block.t === "image") {
			if (placed.has(block.key)) continue;
			placed.add(block.key);
		}
		blocks.push(block);
	}
	if (!blocks.some((block) => "text" in block || "items" in block)) return null;
	if (context.first) for (const key of context.images) if (!placed.has(key)) insertBeforeSign(blocks, { ...EMPTY_BLOCK.image(), key });
	return { badge: line(raw.badge, 60), blocks };
}

/** New content goes above the closing signature. */
export function insertBeforeSign(blocks: DesignBlock[], block: DesignBlock): void {
	const end = blocks.at(-1)?.t === "sign" ? blocks.length - 1 : blocks.length;
	blocks.splice(end, 0, block);
}

// ---- dates ------------------------------------------------------------------------------------------------------------

const WEEKDAYS = ["Κυριακή", "Δευτέρα", "Τρίτη", "Τετάρτη", "Πέμπτη", "Παρασκευή", "Σάββατο"];
const MONTHS = [
	"Ιανουαρίου",
	"Φεβρουαρίου",
	"Μαρτίου",
	"Απριλίου",
	"Μαΐου",
	"Ιουνίου",
	"Ιουλίου",
	"Αυγούστου",
	"Σεπτεμβρίου",
	"Οκτωβρίου",
	"Νοεμβρίου",
	"Δεκεμβρίου",
];
const POLYTONIC_MONTHS = MONTHS.map((month) =>
	month.replace("Ια", "Ἰα").replace("Απ", "Ἀπ").replace("Ιο", "Ἰο").replace("Αύ", "Αὔ").replace("Αυ", "Αὐ").replace("Οκ", "Ὀκ"),
);

/** Is the text as a whole polytonic? One hymn inside a monotonic email does not count. */
export function isPolytonic(value: string): boolean {
	const greek = value.normalize("NFC").match(/[\u0370-\u03ff\u1f00-\u1fff]+/g) ?? [];
	return greek.filter((word) => /[\u1f00-\u1fff]/.test(word)).length > greek.length * 0.35;
}

/** The parts of an event's date, in Greek. */
export function eventDate(date: string, polytonic = false): { weekday: string; day: number; month: string } | null {
	if (!isRealDate(date)) return null;
	const parsed = new Date(`${date}T00:00:00Z`);
	return { weekday: WEEKDAYS[parsed.getUTCDay()]!, day: parsed.getUTCDate(), month: (polytonic ? POLYTONIC_MONTHS : MONTHS)[parsed.getUTCMonth()]! };
}

// ---- the design as text -------------------------------------------------------------------------------------------------

/** One block as lines of text (marks kept), for the plain-text part and the checks. */
export function blockLines(block: DesignBlock, polytonic = false): string[] {
	switch (block.t) {
		case "hero":
			return [block.kicker, block.title, block.subtitle];
		case "event": {
			const when = eventDate(block.date, polytonic);
			return [[when && `${when.weekday} ${when.day} ${when.month}`, block.time].filter(Boolean).join(", "), block.place, block.extra];
		}
		case "box":
			return [block.title, ...block.items.map((item) => `- ${item.text}`)];
		case "steps":
			return [block.title, ...block.items.map((item, i) => `${i + 1}. ${item}`)];
		case "schedule":
			return [block.title, ...block.rows.map((row) => `${row.time} ${row.text}`.trim())];
		case "quote":
			return [block.text, block.source];
		case "image":
			return [block.caption];
		case "button":
			return [`[${block.label}](${block.url})`];
		case "divider":
			return [];
		case "sign":
			return [block.greeting, block.name];
		default:
			return [block.text];
	}
}

const joined = (blocks: DesignBlock[], polytonic: boolean) =>
	blocks
		.map((block) => blockLines(block, polytonic).filter(Boolean).join("\n"))
		.filter(Boolean)
		.join("\n\n");
export const designText = (design: Design): string => joined(design.blocks, designIsPolytonic(design));
export const designIsPolytonic = (design: Design): boolean => isPolytonic(joined(design.blocks, false));

/** The order and colours of a design («hero:gold p event:red»), so that the next email can look different. */
export const layoutOf = (design: Design): string => design.blocks.map((block) => ("tone" in block ? `${block.t}:${block.tone}` : block.t)).join(" ");

/** The plain fields of a campaign as blocks, for whoever lays an email out by hand. */
export function plainDesign(content: { body: string; button_label: string; button_url: string; files: { key: string; kind: string }[] }): Design {
	const blocks: DesignBlock[] = [];
	for (const raw of content.body.split("\n")) {
		const value = raw.trim();
		const last = blocks.at(-1);
		const [, mark = "", rest = ""] = /^(#{1,4}|[-•]|\d{1,3}[.)])\s+(.+)$/.exec(value) ?? [];
		if (!value) continue;
		if (mark.startsWith("#")) blocks.push({ t: "heading", text: rest });
		else if (/^[-•]/.test(mark)) {
			if (last?.t === "box") last.items.push({ icon: "", text: rest });
			else blocks.push({ t: "box", tone: "grey", title: "", items: [{ icon: "", text: rest }] });
		} else if (mark) {
			if (last?.t === "steps") last.items.push(rest);
			else blocks.push({ t: "steps", title: "", items: [rest] });
		} else blocks.push({ t: "p", text: value });
	}
	if (content.button_url) blocks.push({ ...EMPTY_BLOCK.button(), label: content.button_label || "Περισσότερα", url: content.button_url });
	for (const file of content.files) if (file.kind === "image") blocks.push({ ...EMPTY_BLOCK.image(), key: file.key });
	return { badge: "", blocks };
}

// ---- what changed in the words --------------------------------------------------------------------------------------------

/** A word's letters, without accents or case. */
const keyOf = (word: string) =>
	word
		.normalize("NFD")
		.replace(/[^\p{L}]/gu, "")
		.toLowerCase()
		.replace(/ς/g, "σ");
/** With its accents; a grave counts as an acute, since it depends on the next word. */
const formOf = (word: string) =>
	word
		.normalize("NFD")
		.replace(/\u0300/g, "\u0301")
		.normalize("NFC")
		.toLowerCase();
const wordsOf = (value: string): string[] => value.replace(/https?:\/\/[^\s)]+|[\w.+-]+@[\w.-]+/g, " ").match(/\p{L}[\p{L}\p{M}]*/gu) ?? [];

/** Typed letters apart, up to `max` (a few letters at most, so the simple table is enough). */
function closeEnough(a: string, b: string): boolean {
	const max = Math.min(3, Math.floor(Math.max(a.length, b.length) / 3));
	if (Math.abs(a.length - b.length) > max) return false;
	let row = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 1; i <= a.length; i++) {
		const next = [i];
		for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
		row = next;
	}
	return row[b.length]! <= max;
}

export type WordChanges = {
	/** [before, after]: the same word with other accents or a letter or two changed. */
	fixed: [string, string][];
	/** Words that are nowhere in the new text, and new ones. Articles and particles come and go with the layout. */
	lost: string[];
	added: string[];
};

/** What happened to the words, wherever the layout moved them. */
export function wordChanges(before: string, after: string): WordChanges {
	const unique = (value: string) => [...new Map(wordsOf(value).map((word) => [formOf(word), word])).values()];
	const a = unique(before);
	const b = unique(after);
	const formsAfter = new Set(b.map(formOf));
	const formsBefore = new Set(a.map(formOf));
	const keysBefore = new Set(a.map(keyOf));
	const byKey = new Map(b.map((word) => [keyOf(word), word]));
	// A new accent on a known word first: those that were not in the text before.
	for (const word of b) if (!formsBefore.has(formOf(word))) byKey.set(keyOf(word), word);
	const fixed: [string, string][] = [];
	const added = new Map(b.filter((word) => !keysBefore.has(keyOf(word))).map((word) => [keyOf(word), word]));
	const gone = new Map<string, string>();
	for (const word of a) {
		if (formsAfter.has(formOf(word))) continue;
		const same = byKey.get(keyOf(word));
		if (same) fixed.push([word, same]);
		else gone.set(keyOf(word), word);
	}
	for (const [key, word] of gone) {
		const match = [...added].find(([other]) => closeEnough(key, other));
		if (!match) continue;
		fixed.push([word, match[1]]);
		gone.delete(key);
		added.delete(match[0]);
	}
	const long = (words: Map<string, string>) => [...words].filter(([key]) => key.length > 3).map(([, word]) => word);
	return { fixed, lost: long(gone), added: long(added) };
}
