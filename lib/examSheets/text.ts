/**
 * The fixed text of the «Δελτίον Υποψηφίου», copied from the principal's 2026 sheets (polytonic as he writes it).
 * Client-safe, pure.
 */

export const SCHOOL_HEADER = {
	title: "ΣΧΟΛΗ ΒΥΖΑΝΤΙΝΗΣ ΚΑΙ ΠΑΡΑΔΟΣΙΑΚΗΣ ΜΟΥΣΙΚΗΣ",
	church: "ΙΕΡΟΥ ΝΑΟΥ ΜΕΤΑΜΟΡΦΩΣΕΩΣ ΤΟΥ ΣΩΤΗΡΟΣ",
	municipality: "ΔΗΜΟΥ ΜΕΤΑΜΟΡΦΩΣΗΣ",
	recognised: "ΑΝΕΓΝΩΡΙΣΜΕΝΗ ΥΠΟ ΤΟΥ ΚΡΑΤΟΥΣ",
	legal: [
		"ΑΡ. ΙΔΡΥΤ. ΠΡΑΞΕΩΣ: 344/20-4-2016/Δ. ΜΕΤ/ΣΗΣ",
		"& ΑΡ. ΤΡΟΠ. ΠΡΑΞΕΩΣ: 433/20/06/2022/ Δ. ΜΕΤ/ΣΗΣ",
		"ΦΕΚ: τ.Β΄/1427/20.05.2016 & τ.Β΄/3730/14.07.2022",
	],
} as const;

/** Footer per music type (each department's own address line, as on its sheets). */
export const FOOTERS: Record<0 | 1, string> = {
	0: "Χλόης & Ὀδυσσέως 28 * τ.κ. 14452 * τηλ. 6983380631 & 210-2850060 * site: musicschool-metamorfosi.gr * e-mail: byzscholemousikhs@gmail.com",
	1: "Χλόης & Ὀδυσσέως 28 * τ.κ. 14452 * τηλ. 6983380631 * site: musicschool-metamorfosi.gr * e-mail: music@inmm.gr",
};

export const SHEET_TITLE = "ΔΕΛΤΙΟΝ ΥΠΟΨΗΦΙΟΥ";

export const DEFAULT_INSTITUTION = "Σχολὴ Βυζαντινῆς Μουσικῆς Ἱεροῦ Ναοῦ Μετ/σεως Σωτῆρος Δ. Μετ/σης";

export const DEFAULT_GRADE = "Ἄριστα 10";

/** «Βαθμολογία …» heading and subjects per music type. */
export const GRADES: Record<0 | 1, { title: string; subjects: string[] }> = {
	0: { title: "Βαθμολογία στὰ Εἰδικὰ Μαθήματα:", subjects: ["Θεωρία Εὐρωπαϊκῆς Μουσικῆς", "Σολφέζ"] },
	1: {
		title: "Βαθμολογία στὰ Γενικὰ Ὑποχρεωτικὰ Μαθήματα:",
		subjects: [
			"Θεωρία ευρωπαϊκής Μουσικής",
			"Θεωρία ελληνικής Μουσικής",
			"Ειδικά θέματα θεωρίας ελληνικής μουσικής",
			"Θεωρία ρυθμών / Στοιχειώδης συνοδεία με κρουστά",
			"Αρμονική συνοδεία",
			"Βυζαντινή μουσική",
			"Ιστορία ελληνικής μουσικής",
			"Οργανολογία",
			"Μορφολογία ελληνικής μουσικής",
			"Μουσικά σύνολα",
			"Όργανο αναφοράς",
			"Πολυφωνικό όργανο συνοδείας",
			"Πρακτικό διδασκαλείο",
		],
	},
};

/** «Τμῆμα …»: the department of a traditional instrument, in the genitive (instruments.id → text). */
export const DEPARTMENT_GENITIVE: Record<number, string> = {
	1: "Οὐτιοῦ",
	2: "Λαούτου",
	3: "Πολίτικου Λαούτου",
	4: "Ταμπούρ",
	5: "Ταμπουρά",
	6: "Μαντολίνου",
	7: "Σαντουριοῦ",
	8: "Τσιμπάλου",
	9: "Κανονακίου",
	10: "Πολίτικης Λύρας",
	11: "Βιολοντσέλου",
	12: "Βιολιοῦ",
	13: "Νέι",
	14: "Κλαρίνου",
	15: "Φλογέρας",
	16: "Σύριγγας Πανός",
	17: "Τρομπέτας",
	18: "Σαξοφώνου",
	19: "Τρομπονιοῦ",
	20: "Παραδοσιακῶν Μεμβρανοφώνων Κρουστῶν",
	21: "Κρητικῆς Λύρας",
	22: "Ποντιακῆς Λύρας",
	23: "Λύρας Ἀνατολικοῦ Αἰγαίου",
	24: "Λύρας Θράκης καὶ Μακεδονίας",
	26: "Ζουρνᾶ",
	27: "Μπουζουκιοῦ",
	28: "Λαϊκῆς Κιθάρας",
	44: "Ἑλληνικοῦ Παραδοσιακοῦ Τραγουδιοῦ",
	49: "Ἀκκορντεόν",
	50: "Ἀσκαύλου",
};

export const MONTHS_GENITIVE = [
	"Ἰανουαρίου",
	"Φεβρουαρίου",
	"Μαρτίου",
	"Ἀπριλίου",
	"Μαΐου",
	"Ἰουνίου",
	"Ἰουλίου",
	"Αὐγούστου",
	"Σεπτεμβρίου",
	"Ὀκτωβρίου",
	"Νοεμβρίου",
	"Δεκεμβρίου",
];

export const TEACHER_LABEL = { M: "Ὁ Εἰδικὸς Καθηγητής", F: "Ἡ Εἰδικὸς Καθηγήτρια" } as const;
export const DIRECTOR_LABEL = "Ὁ Διευθυντής τῆς Σχολῆς";
export const TEACHER_AND_DIRECTOR_LABEL = "Ὁ Εἰδικὸς Καθηγητὴς καὶ Διευθυντὴς τῆς Σχολῆς";

/** A value the sheet needs but nobody has given yet: printed as a blank to fill in. */
export const BLANK = "……………";
