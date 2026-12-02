/**
 * The fixed text of the «Πρακτικό απολυτηρίων εξετάσεων», copied from the principal's 2026 Word files (monotonic, as he
 * writes the minutes; the «Δελτία Υποψηφίων» are polytonic). Client-safe, pure. Assembled by lib/documents/minutes.ts.
 */

export const MINUTES_HEADING = {
	minutes: "ΠΡΑΚΤΙΚΟ",
	ptyxio: "ΠΤΥΧΙΑΚΩΝ",
	diploma: "ΔΙΠΛΩΜΑΤΙΚΩΝ",
	/** Between the two kinds when one exam day has both («ΠΡΑΚΤΙΚΟ ΠΤΥΧΙΑΚΩΝ – ΔΙΠΛΩΜΑΤΙΚΩΝ»). */
	both: " – ",
	exams: "ΑΠΟΛΥΤΗΡΙΩΝ ΕΞΕΤΑΣΕΩΝ",
	schoolYear: "ΣΧΟΛΙΚΟΥ ΕΤΟΥΣ:",
	month: "ΜΗΝΟΣ:",
} as const;

/** The opening paragraph, around the date, the time, the department and the decision. */
export const MINUTES_OPENING = {
	/** «Στην Μεταμόρφωση σήμερα 18η Ιουνίου 2026 …» */
	today: "Στην Μεταμόρφωση σήμερα",
	/** «… και ώρα 18:00 …» */
	time: "και ώρα",
	venue: "στην αίθουσα της Σχολής Βυζαντινής Μουσικής του Ιερού Καθεδρικού Ναού Μεταμορφώσεως του Σωτήρος Δήμου Μεταμορφώσεως Αττικής που βρίσκεται επί των οδών Χλόης και Οδυσσέως, συγκεντρώθηκε η Επιτροπή των Απολυτηρίων Εξετάσεων",
	/** Βυζαντινή: the committee is the school's («… Εξετάσεων για την ως άνω Σχολή …»); a traditional instrument names its department instead. */
	forTheSchool: "για την ως άνω Σχολή",
	appointed: "που ορίστηκε με την υπ’ αριθμ. πρωτ.",
	decisionOf: "απόφαση του Υπουργείου Πολιτισμού από τους:",
} as const;

/** The committee: the principal presides; every other member is «…, ως μέλος». */
export const PRESIDENT_ROLE = "Διευθυντή της Σχολής, ως Πρόεδρο";
export const AS_MEMBER = "ως μέλος";
/** «Καθηγητή Βυζαντινής Μουσικής, ως μέλος» (the role line is in the accusative, like the name before it). */
export const TEACHER_ACCUSATIVE = { M: "Καθηγητή", F: "Καθηγήτρια" } as const;

/** «Ως εκπρόσωπος του ΥΠ.ΠΟ. παρέστη η <Επώνυμο Όνομα>, Υπάλληλος του Υπουργείου.» */
export const REPRESENTATIVE_LINE = {
	before: { M: "Ως εκπρόσωπος του ΥΠ.ΠΟ. παρέστη ο", F: "Ως εκπρόσωπος του ΥΠ.ΠΟ. παρέστη η" },
	after: ", Υπάλληλος του Υπουργείου.",
} as const;

/**
 * «Η ανωτέρω Επιτροπή …»: the law the exams follow differs per music type (0 Βυζαντινή, 1 Παραδοσιακή). `law` is the
 * title in «», printed in italics in the Βυζαντινή file.
 */
export const MINUTES_LEGAL: Record<0 | 1, { before: string; law: string; italic: boolean }> = {
	0: {
		before: "Η ανωτέρω Επιτροπή αφού εξέτασε τους υποψηφίους σπουδαστές σύμφωνα με τις διατάξεις του Β.Δ. της 11.11.1957 (ΦΕΚ 229/τΑ/11.11.1957)",
		law: "«Περί κυρώσεως του εσωτερικού κανονισμού του Ωδείου Θεσσαλονίκης»",
		italic: true,
	},
	1: {
		before: "Η ανωτέρω Επιτροπή αφού εξέτασε τους υποψηφίους σπουδαστές σύμφωνα με τις διατάξεις του άρθρου 10 της υπ' αριθμ. 7275/10-1-2022 (ΦΕΚ 77/Β/17-1-2022) Υπουργικής Απόφασης",
		law: "«Προϋποθέσεις λειτουργίας Σχολών Παραδοσιακής Μουσικής»",
		italic: false,
	},
};
export const MINUTES_LEGAL_AFTER = "έκρινε ικανούς τους παρακάτω σπουδαστές για χορήγηση του έναντι του καθενός αναγραφομένου τίτλου σπουδών:";

export const MINUTES_COLUMNS = ["Α/Α", "ΟΝΟΜΑΤΕΠΩΝΥΜΟ", "ΟΝΟΜΑ ΠΑΤΡΟΣ", "ΤΙΤΛΟΣ", "ΒΑΘΜΟΣ"] as const;

/** The ΤΙΤΛΟΣ column: the title each candidate is granted. */
export const DEGREE_TITLES = { ptyxio: "ΠΤΥΧΙΟ", diploma: "ΔΙΠΛΩΜΑ" } as const;

export const MINUTES_SIGNATURES = {
	president: "Ο Πρόεδρος της Επιτροπής",
	members: "Τα μέλη:",
	representative: { M: "Ο Εκπρόσωπος του ΥΠ.ΠΟ", F: "Η Εκπρόσωπος του ΥΠ.ΠΟ" },
} as const;

/** The department in the minutes' text: Βυζαντινή, or «Παραδοσιακού <instrument>». */
export const BYZANTINE_TITLE = "Βυζαντινής Μουσικής";
export const TRADITIONAL_PREFIX = "Παραδοσιακού";

/** Months in the genitive (the date of the opening paragraph and «ΜΗΝΟΣ:»). */
export const MONTHS_GENITIVE_MONOTONIC = [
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

/** α) β) γ) … of the committee list. */
export const LIST_LETTERS = ["α", "β", "γ", "δ", "ε", "στ", "ζ", "η", "θ", "ι", "ια", "ιβ", "ιγ", "ιδ", "ιε", "ιστ", "ιζ", "ιη", "ιθ", "κ"];

/*
 * ---- «Πρακτικό κατατακτηρίων εξετάσεων» (kind 'placement'), from the principal's October 2026 files ----
 */

export const PLACEMENT_HEADING = "ΠΡΑΚΤΙΚΟ ΚΑΤΑΤΑΚΤΗΡΙΩΝ ΕΞΕΤΑΣΕΩΝ";

/** The opening paragraph (the date in bold, the time not; the decision in bold). */
export const PLACEMENT_OPENING = {
	today: "Στην Μεταμόρφωση σήμερα",
	time: "και ώρα",
	venue: "στην αίθουσα της “Σχολής Βυζαντινής και Παραδοσιακής Μουσικής του Ιερού Ναού Μεταμορφώσεως του Σωτήρος” Δήμου Μεταμορφώσεως Αττικής που βρίσκεται επί των οδών Χλόης 28 και Οδυσσέως, συγκεντρώθηκε η Επιτροπή των Κατατακτηρίων Εξετάσεων για την",
	appointed: "που ορίστηκε με την υπ’ αριθμ. πρωτ.",
	decisionOf: "απόφαση του Υπουργείου Πολιτισμού από τους:",
} as const;

/** The school (and department) the committee examines for, as the opening and the committee block name it. */
export const PLACEMENT_SCHOOLS = {
	byzantine: "Σχολή Βυζαντινής Μουσικής",
	traditional: "Σχολή Παραδοσιακής Μουσικής",
	singing: "Τμήμα Τραγουδιού",
	instruments: "Τμήμα Οργάνων πανελληνίου και ευρύτερου ανατολικού ρεπερτορίου",
	/** «– Τμήμα …» */
	dash: " – ",
} as const;

/** «(Χορδόφωνα: Βιολί)»: the instrument's family (instruments.id → family; the rest are strings). */
export const INSTRUMENT_FAMILIES = { strings: "Χορδόφωνα", winds: "Αερόφωνα", drums: "Μεμβρανόφωνα" } as const;
export const WIND_INSTRUMENTS = [13, 14, 15, 16, 17, 18, 19, 26, 49, 50];
export const DRUM_INSTRUMENTS = [20];
/**
 * A member's subject in the committee list where it is not the department's genitive («Καθηγητή Ουτίου», «Καθηγητή
 * Παραδοσιακού Βιολιού», «Καθηγητή Παραδοσιακού Τραγουδιού»), as the October 2026 files write it (instruments.id → text).
 */
export const PLACEMENT_ROLE_SUBJECTS: Record<number, string> = {
	1: "Ουτίου",
	12: "Παραδοσιακού Βιολιού",
	44: "Παραδοσιακού Τραγουδιού",
};

/** The traditional singing (Τμήμα Τραγουδιού: no ΟΡΓΑΝΟ column). */
export const SINGING_INSTRUMENT = 44;

/** How the files name an instrument where the register's name is longer (instruments.id → name). */
export const INSTRUMENT_SHORT_NAMES: Record<number, string> = {
	4: "Ταμπούρ",
	5: "Ταμπουράς",
	15: "Φλογέρα",
	16: "Σύριγγα Πανός",
	20: "Κρουστά",
};

/** «Η ανωτέρω επιτροπή …»: Βυζαντινή names the two parts of the exam, Παραδοσιακή does not. */
export const PLACEMENT_VERDICT: Record<0 | 1, string> = {
	0: "Η ανωτέρω επιτροπή, αφού εξέτασε τους υποψηφίους σπουδαστές στο Πρακτικό και Θεωρητικό μέρος της Βυζαντινής Μουσικής έκρινε την κατάταξή τους ως ακολούθως:",
	1: "Η ανωτέρω επιτροπή, αφού εξέτασε τους υποψηφίους σπουδαστές έκρινε την κατάταξή τους ως ακολούθως:",
};

/** The table: «ΟΡΓΑΝΟ» only for the instruments' Πρακτικά. */
export const PLACEMENT_COLUMNS = { n: "α.α.", surname: "ΕΠΙΘΕΤΟ", name: "ΟΝΟΜΑ", father: "ΠΑΤΡΩΝΥΜΟ", instrument: "ΟΡΓΑΝΟ", year: "ΕΤΟΣ ΚΑΤΑΤΑΞΗΣ" } as const;

/** The letters of the committee blocks («Α. Σχολή Βυζαντινής Μουσικής»), one per group of the year's Πρακτικά. */
export const SECTION_LETTERS = ["Α", "Β", "Γ", "Δ", "Ε", "ΣΤ", "Ζ", "Η", "Θ", "Ι", "ΙΑ", "ΙΒ", "ΙΓ", "ΙΔ", "ΙΕ"];

/** The members' role lines have no «ως μέλος» here; the signatures' titles end with a full stop. */
export const PLACEMENT_SIGNATURES = {
	president: "Ο Πρόεδρος της Επιτροπής",
	members: "Τα μέλη:",
	representative: { M: "Ο Εκπρόσωπος του ΥΠ.ΠΟ.", F: "Η Εκπρόσωπος του ΥΠ.ΠΟ." },
} as const;
