/**
 * The birth place of the Μαθητολόγιο (`pupils.birth_place`, typed in the nominative: «Λάρισα», «Αμαρούσιο Αττικής»)
 * as the degree titles print it after «ἐγεννήθη εἰς»: in the accusative and in polytonic («Λάρισαν», «Ἀμαρούσιον
 * Ἀττικῆς»), the principal's wording. Client-safe, pure.
 *
 * A best effort, not a grammar: the place stays editable on the title. Only the place's own name is declined: its first
 * word, and the word after a declinable adjective («Νέα Σμύρνη» → «Νέαν Σμύρνην», «Άγιος Δημήτριος» → «Ἅγιον Δημήτριον»);
 * what follows (a region in the genitive, «Αττικής») is kept. A value already in polytonic is kept as typed.
 */
import { toPolytonic } from "@lib/examSheets/polytonic";

const plain = (word: string) =>
	word
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase();

/** Places the endings get wrong (plural names, neuter names in -α, …), as they print (polytonic). */
const EXCEPTIONS: Record<string, string> = {
	αθηνα: "Ἀθήνας",
	αθηναι: "Ἀθήνας",
	πατρα: "Πάτρας",
	θηβα: "Θήβας",
	πειραιας: "Πειραιᾶ",
	πειραια: "Πειραιᾶ",
	δραμα: "Δρᾶμα",
	σερρες: "Σέρρας",
	χανια: "Χανιά",
	γρεβενα: "Γρεβενά",
	τρικαλα: "Τρίκαλα",
	ιωαννινα: "Ἰωάννινα",
	γιαννενα: "Γιάννενα",
	γιαννιτσα: "Γιαννιτσά",
	μεγαρα: "Μέγαρα",
	φαρσαλα: "Φάρσαλα",
	καλαβρυτα: "Καλάβρυτα",
	σπατα: "Σπάτα",
	μεθανα: "Μέθανα",
	λιοσια: "Λιόσια",
	φιλιατρα: "Φιλιατρά",
	αγιοι: "Ἁγίους",
	αναργυροι: "Ἀναργύρους",
};

/** Words kept as they are before the name («Άνω Λιόσια», «Κάτω Πατήσια»). */
const INDECLINABLE = new Set(["ανω", "κατω", "πανω", "μεσα", "εξω"]);

/** Adjectives that are part of the name, so the next word is declined too. */
const ADJECTIVES = new Set(["νεα", "νεο", "νεος", "αγιος", "αγια", "αγιοι", "παλαια", "παλαιο", "παλαιος", "μεγαλη", "μεγαλο", "μικρη", "μικρο", "αρχαια"]);

/** One word in the accusative (still monotonic, unless it is an exception). */
function declineWord(word: string): string {
	const key = plain(word);
	if (EXCEPTIONS[key]) return EXCEPTIONS[key];
	const caps = word.length > 1 && word === word.toUpperCase();
	const suffix = (text: string) => (caps ? text.toUpperCase() : text);
	const cut = (n: number, add: string) => word.slice(0, word.length - n) + suffix(add);
	if (/πολη$/.test(key)) return cut(1, "ιν"); // Αλεξανδρούπολη → Αλεξανδρούπολιν
	if (/(ιδα|αδα)$/.test(key)) return word; // Χαλκίδα, Ελλάδα, Φιλιππιάδα: the accusative already
	if (/[αη]$/.test(key)) return word + suffix("ν"); // Λάρισα → Λάρισαν, Κοζάνη → Κοζάνην
	if (/ος$/.test(key)) return cut(1, "ν"); // Βόλος → Βόλον
	if (/ο$/.test(key)) return word + suffix("ν"); // Αμαρούσιο → Αμαρούσιον
	if (/ι$/.test(key)) return word + suffix("ον"); // Μαρούσι → Μαρούσιον
	// Καρυές → Καρυάς: a long ending, so an acute (written in polytonic here, or the polytonic pass would make it ῶ/ᾶ).
	if (/ες$/.test(key)) return cut(2, /έ/i.test(word.slice(-2)) ? "\u1f71ς" : "ας");
	if (/[αη]ς$/.test(key)) return cut(1, ""); // Γέρακας → Γέρακα
	return word;
}

/**
 * A region after the name in the genitive (Αττικής, Ηλείας, Κρήτης): the ending is long, so an accent on the syllable
 * before it is an acute («Ἠλείας», where the generic polytonic rules write a circumflex on a diphthong).
 */
function genitiveAcute(word: string): string {
	if (!/[αη]ς$/.test(plain(word))) return word;
	const letters = word.normalize("NFD");
	const at = letters.indexOf("\u0342");
	// On the ending itself (Ἀττικῆς) the circumflex is right.
	if (at < 0 || at >= letters.length - 2) return word;
	return (letters.slice(0, at) + "\u0301" + letters.slice(at + 1)).normalize("NFC");
}

/** `pupils.birth_place` as the title prints it after «ἐγεννήθη εἰς»; '' for none. */
export function birthPlaceAccusative(place: string | null | undefined): string {
	const text = (place ?? "").trim().replace(/\s+/g, " ");
	if (!text) return "";
	// Typed in polytonic already (by hand, for print): as it is.
	if (/[\u1f00-\u1fff]/.test(text)) return text;
	const words = text.split(" ");
	let i = 0;
	while (i < words.length - 1 && INDECLINABLE.has(plain(words[i]))) i++;
	for (; i < words.length; i++) {
		if (!/^[\p{Script=Greek}\u0300-\u036f]+$/u.test(words[i])) break;
		const adjective = ADJECTIVES.has(plain(words[i]));
		words[i] = declineWord(words[i]);
		if (!adjective) break;
	}
	const rest = i + 1;
	return words
		.map((word, n) => (n < rest ? toPolytonic(word) : genitiveAcute(toPolytonic(word))))
		.join(" ")
		.normalize("NFC");
}
