/**
 * Monotonic → polytonic Greek for the names on the «Δελτίον Υποψηφίου» (the register stores names in monotonic,
 * the principal's sheets print them in polytonic). Client-safe, pure.
 *
 * It is a best effort, not a grammar: every converted value stays editable on the sheet.
 *
 * - Breathing: a word that starts with a vowel (or a diphthong: on its second vowel) gets the smooth breathing,
 *   the rough one for the stems in `ROUGH_STARTS` (Ἑλένη, Ἑρμῆς, Ὑπατία …); an initial ρ is Ῥ.
 * - Accent: the monotonic accent becomes an acute, except where polytonic writes a circumflex:
 *   - on the penult, when that vowel is long (η, ω, a diphthong, or a word in `LONG_PENULT`) and the last syllable
 *     is short (Χρῆστος, Σταῦρος, Δῆμος, Γιῶργος);
 *   - on the last syllable of names in -ής and -άς (Γαρουφαλῆς, Ἑρμῆς, Θωμᾶς).
 * - Words in capitals only (an abbreviation, a stored «ΩΔΕΙΟ …») are left as they are: polytonic capitals carry no
 *   accents.
 */

const PSILI = "̓";
const DASIA = "̔";
const ACUTE = "́";
const CIRCUMFLEX = "͂";
const DIAERESIS = "̈";
const COMBINING = /[̀-ͯ]/;

const VOWELS = new Set("αεηιουω");
const DIPHTHONGS = new Set(["αι", "ει", "οι", "υι", "ου", "αυ", "ευ", "ηυ"]);
const LONG_VOWELS = new Set("ηω");

/** Stems (lower case, no accents) that take the rough breathing. Everything else starting with a vowel is smooth. */
const ROUGH_STARTS = ["υ", "ελεν", "ερμ", "ιερ", "ιππ", "ομηρ", "ηρακλ", "ηρω", "ελλ", "αγι", "αγν", "αρμον", "ιστορ", "ημερ", "αιμ", "ενωσ", "εσπερ", "εκατ"];

/** Words whose accented penult is a long ι/α/υ (the rules cannot tell), as polytonic in lower case. */
const LONG_PENULT: Record<string, string> = {
	χρίστος: "χρῖστος",
	κωνσταντίνος: "κωνσταντῖνος",
	μαρίνος: "μαρῖνος",
};

type Letter = { base: string; marks: string[] };

const strip = (word: string) => word.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const isUpper = (ch: string) => ch !== ch.toLowerCase();

function lettersOf(word: string): Letter[] {
	const letters: Letter[] = [];
	for (const ch of word.normalize("NFD")) {
		if (COMBINING.test(ch) && letters.length > 0) letters[letters.length - 1]!.marks.push(ch);
		else letters.push({ base: ch, marks: [] });
	}
	return letters;
}

const lower = (letter: Letter) => letter.base.toLowerCase();
const isVowel = (letter: Letter | undefined) => !!letter && VOWELS.has(lower(letter));
const has = (letter: Letter, mark: string) => letter.marks.includes(mark);

/** Vowel groups of the word, as [first, last] letter indexes (a diphthong is one group). */
function nucleiOf(letters: Letter[]): [number, number][] {
	const nuclei: [number, number][] = [];
	for (let i = 0; i < letters.length; i++) {
		const letter = letters[i]!;
		if (!isVowel(letter)) continue;
		const next = letters[i + 1];
		if (next && isVowel(next) && DIPHTHONGS.has(lower(letter) + lower(next)) && !has(next, DIAERESIS) && !has(letter, ACUTE) && !has(letter, DIAERESIS)) {
			nuclei.push([i, i + 1]);
			i++;
		} else nuclei.push([i, i]);
	}
	return nuclei;
}

const nucleusText = (letters: Letter[], [from, to]: [number, number]) =>
	letters
		.slice(from, to + 1)
		.map(lower)
		.join("");

function isLong(letters: Letter[], nucleus: [number, number], last: boolean): boolean {
	const text = nucleusText(letters, nucleus);
	if (text.length === 2) {
		// Final -αι / -οι count as short for the accent.
		if (last && (text === "αι" || text === "οι") && nucleus[1] === letters.length - 1) return false;
		return true;
	}
	return LONG_VOWELS.has(text);
}

function convertWord(word: string): string {
	if (word.length > 1 && [...word].every((ch) => !/\p{L}/u.test(ch) || isUpper(ch))) return word;
	const plain = strip(word);
	const exception = LONG_PENULT[word.normalize("NFC").toLowerCase()];
	if (exception) return withBreathing(lettersOf(matchCase(exception, word)), plain).normalize("NFC");

	let letters = lettersOf(word);
	const nuclei = nucleiOf(letters);
	const accented = nuclei.findIndex(([from, to]) => letters.slice(from, to + 1).some((l) => has(l, ACUTE)));
	if (accented >= 0) {
		const [from, to] = nuclei[accented]!;
		for (let i = from; i <= to; i++) letters[i]!.marks = letters[i]!.marks.filter((m) => m !== ACUTE);
		const fromEnd = nuclei.length - 1 - accented;
		let accent = ACUTE;
		if (fromEnd === 0) {
			if (/(ής|άς)$/.test(word.normalize("NFC").toLowerCase())) accent = CIRCUMFLEX;
		} else if (fromEnd === 1) {
			if (isLong(letters, nuclei[accented]!, false) && !isLong(letters, nuclei[nuclei.length - 1]!, true)) accent = CIRCUMFLEX;
		}
		letters[to]!.marks.push(accent);
	}
	letters = withBreathingLetters(letters, nuclei, plain);
	return render(letters).normalize("NFC");
}

function matchCase(polytonicLower: string, original: string): string {
	return isUpper(original[0] ?? "") ? polytonicLower.charAt(0).toUpperCase() + polytonicLower.slice(1) : polytonicLower;
}

function withBreathing(letters: Letter[], plain: string): string {
	return render(withBreathingLetters(letters, nucleiOf(letters), plain));
}

function withBreathingLetters(letters: Letter[], nuclei: [number, number][], plain: string): Letter[] {
	const first = letters[0];
	if (!first) return letters;
	if (lower(first) === "ρ" && letters.length > 1) {
		first.marks.unshift(DASIA);
		return letters;
	}
	if (!isVowel(first)) return letters;
	const target = letters[nuclei[0]?.[1] ?? 0]!;
	const rough = ROUGH_STARTS.some((stem) => plain.startsWith(stem));
	target.marks.unshift(rough ? DASIA : PSILI);
	return letters;
}

/** Breathing first, then the diaeresis, then the accent: the order Unicode composes. */
const MARK_ORDER = [PSILI, DASIA, DIAERESIS, ACUTE, CIRCUMFLEX];
function render(letters: Letter[]): string {
	return letters.map(({ base, marks }) => base + [...marks].sort((a, b) => MARK_ORDER.indexOf(a) - MARK_ORDER.indexOf(b)).join("")).join("");
}

/** Converts every Greek word of `text`; anything else (spaces, dots, «π.», Latin letters) is kept as it is. */
export function toPolytonic(text: string): string {
	return text.replace(/[\p{Script=Greek}̀-ͯ]+/gu, (word) => (/[ἀ-῿]/.test(word) ? word : convertWord(word)));
}
