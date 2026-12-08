/**
 * Checks on a campaign's text that need no model (client-safe): what is certainly or probably wrong, shown before
 * sending, and `changedFacts`, which guards the design model's answer.
 */

export type CheckInput = { subject: string; body: string; button_label: string; button_url: string; images: number; attachments: number };

const DAYS = ["κυριακη", "δευτερα", "τριτη", "τεταρτη", "πεμπτη", "παρασκευη", "σαββατο"];
const DAY_LABELS = ["Κυριακή", "Δευτέρα", "Τρίτη", "Τετάρτη", "Πέμπτη", "Παρασκευή", "Σάββατο"];
const MONTHS = ["ιανουαρ", "φεβρουαρ", "μαρτ", "απριλ", "μα", "ιουν", "ιουλ", "αυγουστ", "σεπτεμβρ", "οκτωβρ", "νοεμβρ", "δεκεμβρ"];

/** Lower case without accents, so «Δεκεμβρίου» and «ΔΕΚΕΜΒΡΙΟΥ» read the same. */
const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const WRITTEN_DATE = new RegExp(
	`(${DAYS.join("|")})[\\s,*]+(\\d{1,2})(?:η|ης|ας|α)?[\\s*]*(?:(${MONTHS.join("|")})(?:ι?ου|ι?ος|η)(?![α-ω])|[/.-](\\d{1,2})(?!\\d))[\\s*,/.-]*(\\d{4})?`,
	"g",
);

/** «Τετάρτη 3 Δεκεμβρίου» when the 3rd is a Thursday. Without a year: the next such date (or one of the last 60 days). */
export function wrongWeekdays(text: string, now = new Date()): string[] {
	const problems: string[] = [];
	for (const match of plain(text).matchAll(WRITTEN_DATE)) {
		const day = Number(match[2]);
		const month = match[3] ? MONTHS.indexOf(match[3]) + 1 : Number(match[4]);
		if (month < 1 || month > 12) continue;
		let year = match[5] ? Number(match[5]) : now.getFullYear();
		if (!match[5] && Date.UTC(year, month - 1, day) < now.getTime() - 60 * 24 * 60 * 60 * 1000) year++;
		const date = new Date(Date.UTC(year, month - 1, day));
		if (date.getUTCMonth() !== month - 1) problems.push(`Η ημερομηνία ${day}/${month} δεν υπάρχει.`);
		else if (date.getUTCDay() !== DAYS.indexOf(match[1]!))
			problems.push(`Η ${day}/${month}/${year} είναι ${DAY_LABELS[date.getUTCDay()]}, όχι ${DAY_LABELS[DAYS.indexOf(match[1]!)]}.`);
	}
	return [...new Set(problems)];
}

const WEEKDAY = new RegExp(`(?<![α-ω])(?:${DAYS.join("|")})(?![α-ω])`, "g");

/** Everything worth a second look before sending. */
export function checkCampaign(input: CheckInput, now = new Date()): string[] {
	const all = `${input.subject}\n${input.body}`;
	const text = plain(all);
	const problems = wrongWeekdays(all, now);
	if (/συνημμεν|επισυναπτ/.test(text) && input.attachments === 0) problems.push("Το κείμενο αναφέρει συνημμένο, αλλά δεν έχει επισυναφθεί αρχείο.");
	if (/(πατηστε|κλικ) (εδω|στον συνδεσμο)|στον παρακατω συνδεσμο/.test(text) && !/https?:\/\/|\]\(/.test(input.body) && !input.button_url)
		problems.push("Το κείμενο παραπέμπει σε σύνδεσμο, αλλά δεν υπάρχει κανένας.");
	if (input.subject.length > 90) problems.push("Ο τίτλος είναι μεγάλος: στα κινητά θα κοπεί.");
	if (/\p{Lu}{4}/u.test(input.subject) && input.subject === input.subject.toLocaleUpperCase("el"))
		problems.push("Ο τίτλος είναι όλος με κεφαλαία: συχνά καταλήγει στα ανεπιθύμητα.");
	if (all.includes("—")) problems.push("Υπάρχει μεγάλη παύλα (—): βάλτε κόμμα, άνω-κάτω τελεία ή παρένθεση.");
	if (/\{\{|\}\}/.test(all)) problems.push("Υπάρχουν διπλές αγκύλες {{ }} στο κείμενο.");
	return problems;
}

/** The facts of a text: links, emails, weekdays and every number (dates, times, amounts, phones; «06:30» is «6:30»). */
function facts(text: string): string[] {
	const links = text.match(/https?:\/\/[^\s<>"'«»()\[\]]*[^\s<>"'«»()\[\].,;:!?]/g) ?? [];
	let rest = text;
	for (const link of links) rest = rest.replace(link, " ");
	const emails = rest.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? [];
	for (const email of emails) rest = rest.replace(email, " ");
	// The numbers of a list («1. ») are layout.
	const numbers = rest.replace(/^\s*\d{1,3}[.)]\s/gm, "").match(/\d+/g) ?? [];
	const days = plain(rest).match(WEEKDAY) ?? [];
	return [...new Set([...links, ...emails, ...days.map((day) => DAY_LABELS[DAYS.indexOf(day)]!), ...numbers.map((n) => n.replace(/^0+(?=\d)/, ""))])];
}

/** A number as it stands in the text: the «18» of «18:30» reads «18:30». */
const shown = (fact: string, text: string) =>
	/^\d{1,2}$/.test(fact) ? (text.match(new RegExp(`(?<!\\d)0?${fact}:\\d{2}(?!\\d)|(?<!\\d)\\d{1,2}:0?${fact}(?!\\d)`))?.[0] ?? fact) : fact;

/** What the model's version lost or made up: a non-empty answer means its text needs a careful look. */
export function changedFacts(before: string, after: string): { lost: string[]; added: string[] } {
	const a = facts(before);
	const b = facts(after);
	const missing = (from: string[], other: string[], text: string) => [
		...new Set(from.filter((fact) => !other.includes(fact)).map((fact) => shown(fact, text))),
	];
	return { lost: missing(a, b, before), added: missing(b, a, after) };
}
