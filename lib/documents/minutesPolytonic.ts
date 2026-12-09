import { toPolytonic } from "@lib/examSheets/polytonic";
import type { Run } from "./minutes";

/**
 * The «Πρακτικά» in polytonic, when a Πρακτικό is set to it (`exam_minutes.polytonic`, the principal's request: «στα
 * πρακτικά δεν έχει επιλογή για πολυτονικό κείμενο»). The text is assembled in monotonic (lib/documents/minutes.ts,
 * minutesText.ts) and converted here as it is drawn. Client-safe, pure (tests/unit/examMinutes.test.ts).
 *
 * - The fixed text of the principal's files has a hand-written polytonic version (`FIXED`): every fragment of it is
 *   replaced whole, so it is exact.
 * - Everything else (names, the department, the roles, the grades) goes word by word through `toPolytonic` (the
 *   names' converter of the «Δελτία Υποψηφίων»), plus the endings it leaves alone in these texts (the genitives -οῦ,
 *   -ῶν) and the short words of a role line («ὡς», «τῆς»). Capitals stay as they are (polytonic capitals carry no
 *   accents), and a value already typed in polytonic stays as typed.
 * - An accent on the last syllable before another word becomes the grave («Καθηγητὴ Βυζαντινῆς»).
 */

/** Monotonic fragment of minutesText.ts → its polytonic form (the longest fragments are matched first). */
const FIXED: Record<string, string> = {
	// «Πρακτικό απολυτηρίων»: the opening.
	"Στην Μεταμόρφωση σήμερα": "Στὴν Μεταμόρφωση σήμερα",
	"και ώρα": "καὶ ὥρα",
	"στην αίθουσα της Σχολής Βυζαντινής Μουσικής του Ιερού Καθεδρικού Ναού Μεταμορφώσεως του Σωτήρος Δήμου Μεταμορφώσεως Αττικής που βρίσκεται επί των οδών Χλόης και Οδυσσέως, συγκεντρώθηκε η Επιτροπή των Απολυτηρίων Εξετάσεων":
		"στὴν αἴθουσα τῆς Σχολῆς Βυζαντινῆς Μουσικῆς τοῦ Ἱεροῦ Καθεδρικοῦ Ναοῦ Μεταμορφώσεως τοῦ Σωτῆρος Δήμου Μεταμορφώσεως Ἀττικῆς ποὺ βρίσκεται ἐπὶ τῶν ὁδῶν Χλόης καὶ Ὀδυσσέως, συγκεντρώθηκε ἡ Ἐπιτροπὴ τῶν Ἀπολυτηρίων Ἐξετάσεων",
	"για την ως άνω Σχολή": "γιὰ τὴν ὡς ἄνω Σχολὴ",
	"που ορίστηκε με την υπ’ αριθμ. πρωτ.": "ποὺ ὁρίστηκε μὲ τὴν ὑπ’ ἀριθμ. πρωτ.",
	"απόφαση του Υπουργείου Πολιτισμού από τους:": "ἀπόφαση τοῦ Ὑπουργείου Πολιτισμοῦ ἀπὸ τούς:",
	// The committee and the representative.
	"Διευθυντή της Σχολής, ως Πρόεδρο": "Διευθυντὴ τῆς Σχολῆς, ὡς Πρόεδρο",
	"ως μέλος": "ὡς μέλος",
	"Ως εκπρόσωπος του ΥΠ.ΠΟ. παρέστη ο": "Ὡς ἐκπρόσωπος τοῦ ΥΠ.ΠΟ. παρέστη ὁ",
	"Ως εκπρόσωπος του ΥΠ.ΠΟ. παρέστη η": "Ὡς ἐκπρόσωπος τοῦ ΥΠ.ΠΟ. παρέστη ἡ",
	", Υπάλληλος του Υπουργείου.": ", Ὑπάλληλος τοῦ Ὑπουργείου.",
	// The law.
	"Η ανωτέρω Επιτροπή αφού εξέτασε τους υποψηφίους σπουδαστές σύμφωνα με τις διατάξεις του Β.Δ. της 11.11.1957 (ΦΕΚ 229/τΑ/11.11.1957)":
		"Ἡ ἀνωτέρω Ἐπιτροπὴ ἀφοῦ ἐξέτασε τοὺς ὑποψηφίους σπουδαστὲς σύμφωνα μὲ τὶς διατάξεις τοῦ Β.Δ. τῆς 11.11.1957 (ΦΕΚ 229/τΑ/11.11.1957)",
	"«Περί κυρώσεως του εσωτερικού κανονισμού του Ωδείου Θεσσαλονίκης»": "«Περὶ κυρώσεως τοῦ ἐσωτερικοῦ κανονισμοῦ τοῦ Ὠδείου Θεσσαλονίκης»",
	"Η ανωτέρω Επιτροπή αφού εξέτασε τους υποψηφίους σπουδαστές σύμφωνα με τις διατάξεις του άρθρου 10 της υπ' αριθμ. 7275/10-1-2022 (ΦΕΚ 77/Β/17-1-2022) Υπουργικής Απόφασης":
		"Ἡ ἀνωτέρω Ἐπιτροπὴ ἀφοῦ ἐξέτασε τοὺς ὑποψηφίους σπουδαστὲς σύμφωνα μὲ τὶς διατάξεις τοῦ ἄρθρου 10 τῆς ὑπ' ἀριθμ. 7275/10-1-2022 (ΦΕΚ 77/Β/17-1-2022) Ὑπουργικῆς Ἀπόφασης",
	"«Προϋποθέσεις λειτουργίας Σχολών Παραδοσιακής Μουσικής»": "«Προϋποθέσεις λειτουργίας Σχολῶν Παραδοσιακῆς Μουσικῆς»",
	"έκρινε ικανούς τους παρακάτω σπουδαστές για χορήγηση του έναντι του καθενός αναγραφομένου τίτλου σπουδών:":
		"ἔκρινε ἱκανοὺς τοὺς παρακάτω σπουδαστὲς γιὰ χορήγηση τοῦ ἔναντι τοῦ καθενὸς ἀναγραφομένου τίτλου σπουδῶν:",
	// The signatures (the κατατακτήριες' titles end with a full stop, which stays).
	"Ο Πρόεδρος της Επιτροπής": "Ὁ Πρόεδρος τῆς Ἐπιτροπῆς",
	"Τα μέλη:": "Τὰ μέλη:",
	"Ο Εκπρόσωπος του ΥΠ.ΠΟ": "Ὁ Ἐκπρόσωπος τοῦ ΥΠ.ΠΟ",
	"Η Εκπρόσωπος του ΥΠ.ΠΟ": "Ἡ Ἐκπρόσωπος τοῦ ΥΠ.ΠΟ",
	// «Πρακτικό κατατακτηρίων».
	"στην αίθουσα της “Σχολής Βυζαντινής και Παραδοσιακής Μουσικής του Ιερού Ναού Μεταμορφώσεως του Σωτήρος” Δήμου Μεταμορφώσεως Αττικής που βρίσκεται επί των οδών Χλόης 28 και Οδυσσέως, συγκεντρώθηκε η Επιτροπή των Κατατακτηρίων Εξετάσεων για την":
		"στὴν αἴθουσα τῆς “Σχολῆς Βυζαντινῆς καὶ Παραδοσιακῆς Μουσικῆς τοῦ Ἱεροῦ Ναοῦ Μεταμορφώσεως τοῦ Σωτῆρος” Δήμου Μεταμορφώσεως Ἀττικῆς ποὺ βρίσκεται ἐπὶ τῶν ὁδῶν Χλόης 28 καὶ Ὀδυσσέως, συγκεντρώθηκε ἡ Ἐπιτροπὴ τῶν Κατατακτηρίων Ἐξετάσεων γιὰ τὴν",
	"Σχολή Βυζαντινής Μουσικής": "Σχολὴ Βυζαντινῆς Μουσικῆς",
	"Σχολή Παραδοσιακής Μουσικής": "Σχολὴ Παραδοσιακῆς Μουσικῆς",
	"Τμήμα Τραγουδιού": "Τμῆμα Τραγουδιοῦ",
	"Τμήμα Οργάνων πανελληνίου και ευρύτερου ανατολικού ρεπερτορίου": "Τμῆμα Ὀργάνων πανελληνίου καὶ εὐρύτερου ἀνατολικοῦ ρεπερτορίου",
	"Η ανωτέρω επιτροπή, αφού εξέτασε τους υποψηφίους σπουδαστές στο Πρακτικό και Θεωρητικό μέρος της Βυζαντινής Μουσικής έκρινε την κατάταξή τους ως ακολούθως:":
		"Ἡ ἀνωτέρω ἐπιτροπή, ἀφοῦ ἐξέτασε τοὺς ὑποψηφίους σπουδαστὲς στὸ Πρακτικὸ καὶ Θεωρητικὸ μέρος τῆς Βυζαντινῆς Μουσικῆς ἔκρινε τὴν κατάταξή τους ὡς ἀκολούθως:",
	"Η ανωτέρω επιτροπή, αφού εξέτασε τους υποψηφίους σπουδαστές έκρινε την κατάταξή τους ως ακολούθως:":
		"Ἡ ἀνωτέρω ἐπιτροπή, ἀφοῦ ἐξέτασε τοὺς ὑποψηφίους σπουδαστὲς ἔκρινε τὴν κατάταξή τους ὡς ἀκολούθως:",
};

const FRAGMENTS = Object.entries(FIXED).sort((a, b) => b[0].length - a[0].length);

/** Short words of the values (role lines, the department) that `toPolytonic`, made for names, would get wrong. */
const WORDS: Record<string, string> = {
	ο: "ὁ",
	η: "ἡ",
	οι: "οἱ",
	ως: "ὡς",
	και: "καὶ",
	του: "τοῦ",
	της: "τῆς",
	των: "τῶν",
	τον: "τὸν",
	την: "τὴν",
	το: "τὸ",
	τα: "τὰ",
	στο: "στὸ",
	στην: "στὴν",
	για: "γιὰ",
	με: "μὲ",
	από: "ἀπὸ",
	εκ: "ἐκ",
	έτος: "ἔτος",
	άριστα: "ἄριστα",
};

const GREEK_WORD = /[\p{Script=Greek}̀-ͯ]+/gu;
const VOWEL = /[αεηιουωΑΕΗΙΟΥΩ]/;

/** «Ἐπιτροπή» → «Ἐπιτροπὴ»: an acute on the last syllable becomes the grave (the caller knows another word follows). */
function withGrave(word: string): string {
	const decomposed = word.normalize("NFD");
	const at = decomposed.lastIndexOf("́");
	if (at === -1 || VOWEL.test(decomposed.slice(at + 1))) return word;
	return `${decomposed.slice(0, at)}̀${decomposed.slice(at + 1)}`.normalize("NFC");
}

/** One word of a value in polytonic. */
function polytonicWord(word: string): string {
	const letters = word.replace(/[̀-ͯ]/g, "");
	// Capitals («ΥΠ.ΠΟ», «Ε έτος») and a lone letter («π.», the date's «ῃ») stay as they are.
	if (letters === letters.toUpperCase() && letters !== letters.toLowerCase()) return word;
	const known = WORDS[word.toLowerCase()];
	if (known === undefined && [...letters].length === 1) return word;
	if (known) return word[0] === word[0]!.toUpperCase() && word[0] !== word[0]!.toLowerCase() ? known[0]!.toUpperCase() + known.slice(1) : known;
	// The genitives' long last syllable takes the circumflex: «Παραδοσιακού» → «Παραδοσιακοῦ», «Σχολών» → «Σχολῶν».
	return toPolytonic(word).replace(/ού$/u, "οῦ").replace(/ών$/u, "ῶν");
}

/** A value's words in polytonic, the grave on an oxytone that another word follows. */
function polytonicWords(text: string): string {
	const converted = text.replace(GREEK_WORD, polytonicWord);
	return converted.replace(/([\p{L}̀-ͯ]+)(?=\s+[\p{L}])/gu, (word) => withGrave(word));
}

/** A text of a Πρακτικό in polytonic: the fixed fragments exactly, the rest word by word. */
export function polytonicMinutes(text: string): string {
	// The committee list's letters («α) », «η) ») are not words.
	if (/^\s*\p{L}{1,3}\)\s*$/u.test(text)) return text;
	// The date's «18η» → «18ῃ».
	let parts: { text: string; fixed: boolean }[] = [{ text: text.replace(/(\d)η(?!\p{L})/gu, "$1ῃ"), fixed: false }];
	for (const [mono, poly] of FRAGMENTS) {
		parts = parts.flatMap((part) => {
			if (part.fixed || !part.text.includes(mono)) return [part];
			return part.text
				.split(mono)
				.flatMap((piece, i) =>
					i === 0
						? [{ text: piece, fixed: false }]
						: [
								{ text: poly, fixed: true },
								{ text: piece, fixed: false },
							],
				)
				.filter((p) => p.text !== "");
		});
	}
	return parts.map((part) => (part.fixed ? part.text : polytonicWords(part.text))).join("");
}

/** The runs of a paragraph in polytonic; the date's superscript «η» is «ῃ». */
export const polytonicRuns = (runs: Run[]): Run[] =>
	runs.map((run) => (run.blank ? run : { ...run, text: run.sup && run.text === "η" ? "ῃ" : polytonicMinutes(run.text) }));
