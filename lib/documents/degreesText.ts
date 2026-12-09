/**
 * The fixed text of the school's titles («Πτυχίον» / «Δίπλωμα»), copied from the principal's June 2026 titles (the
 * printed and ministry-stamped scans) and his 2025 Word files, polytonic as he writes them. Client-safe, pure.
 * Assembled by lib/documents/degrees.ts.
 */

/** «Ἀρ. τίτλου 191», top right. */
export const NUMBER_LABEL = "Ἀρ. τίτλου";

/** The letterhead of the titles: the emblem, the school's name in the uncial (the red/brown lines), the legal line. */
export const DEGREE_HEADER = {
	/** «και» in small letters, as the titles print it in the uncial. */
	title: ["ΣΧΟΛΗ ΒΥΖΑΝΤΙΝΗΣ και ΠΑΡΑΔΟΣΙΑΚΗΣ ΜΟΥΣΙΚΗΣ", "ΙΕΡΟΥ ΝΑΟΥ ΜΕΤΑΜΟΡΦΩΣΕΩΣ ΤΟΥ ΣΩΤΗΡΟΣ"],
	municipality: "ΔΗΜΟΥ ΜΕΤΑΜΟΡΦΩΣΕΩΣ",
	legal: "ΑΝΕΓΝΩΡΙΣΜΕΝΗ ΥΠΟ ΤΟΥ ΚΡΑΤΟΥΣ ΑΡ. ΙΔΡΥΤ. ΠΡΑΞΕΩΣ: 344/20-4-2016/Δ. ΜΕΤ/ΣΕΩΣ ΦΕΚ: τ.Β/1427/20.05.2016 & τ.Β΄/3730/14.07.2022",
} as const;

/** «Ὁ» / «Ἡ» before the name. */
export const NAME_ARTICLE = { M: "Ὁ", F: "Ἡ" } as const;
/** «ἐγεννήθη εἰς Ἀθήνας τὸ ἔτος 1976.» */
export const BORN = "ἐγεννήθη εἰς";
export const BORN_YEAR = "τὸ ἔτος";

/** «ΠΤΥΧΙΟΝ ΒΥΖΑΝΤΙΝΗΣ ΜΟΥΣΙΚΗΣ» / «ΔΙΠΛΩΜΑ …». */
export const TITLE_WORD = { ptyxio: "ΠΤΥΧΙΟΝ", diploma: "ΔΙΠΛΩΜΑ" } as const;
/** The same in the certificate's text («ἔλαβε Πτυχίο Σαντουρίου»). */
export const TITLE_WORD_TEXT = { ptyxio: "Πτυχίο", diploma: "Δίπλωμα" } as const;

/**
 * What the title is of, where it is not the department's genitive of the «Δελτία» (instruments.id → polytonic): the
 * titles name the violin and the clarinet «Παραδοσιακοῦ», the flute with its other name (scans of June 2026).
 */
export const TITLE_SUBJECTS: Record<number, string> = {
	0: "Βυζαντινῆς Μουσικῆς",
	12: "Παραδοσιακοῦ Βιολιοῦ",
	14: "Παραδοσιακοῦ Κλαρίνου",
	15: "Φλογέρας-Σουραυλιοῦ",
};

/** Capitals the plain rule cannot give (a diaeresis the lower case does not write). */
export const TITLE_CAPITALS: Record<number, string> = { 13: "ΝΕΪ" };

/** A title longer than this breaks after its first word («ΠΤΥΧΙΟΝ» / «ΕΛΛΗΝΙΚΟΥ ΠΑΡΑΔΟΣΙΑΚΟΥ ΤΡΑΓΟΥΔΙΟΥ»), as the scans do. */
export const TITLE_ONE_LINE = 32;

export const GRADE_LINE = "ΜΕ ΤΟΝ ΒΑΘΜΟ";

/** Βυζαντινή: the two parts of the exam, then the general subjects. */
export const BYZANTINE_PARTS = ["Πρακτικό", "Θεωρητικό"] as const;
export const BYZANTINE_GRADES_INTRO = "Στὰ γενικὰ ὑποχρεωτικὰ μαθήματα ἔλαβε τοὺς ἑξῆς βαθμούς:";

/**
 * The subjects as the titles name them, in the order of the «Δελτίο»'s grades (lib/examSheets/text.ts `GRADES`), per
 * music type: Βυζαντινή abbreviates the theory, Παραδοσιακή writes the 13 subjects in polytonic.
 */
export const TITLE_GRADE_SUBJECTS: Record<0 | 1, string[]> = {
	0: ["Θεωρία Εὐρωπ. Μουσικῆς", "Σολφέζ"],
	1: [
		"Θεωρία εὐρωπαϊκῆς μουσικῆς",
		"Θεωρία ἑλληνικῆς μουσικῆς",
		"Εἰδικὰ θέματα θεωρίας ἑλληνικῆς μουσικῆς",
		"Θεωρία ρυθμῶν / Στοιχειώδης συνοδεία μὲ κρουστά",
		"Ἁρμονικὴ συνοδεία",
		"Βυζαντινὴ μουσική",
		"Ἱστορία ἑλληνικῆς μουσικῆς",
		"Ὀργανολογία",
		"Μορφολογία ἑλληνικῆς μουσικῆς",
		"Μουσικὰ σύνολα",
		"Ὄργανο ἀναφορᾶς",
		"Πολυφωνικὸ ὄργανο συνοδείας",
		"Πρακτικὸ διδασκαλεῖο",
	],
};

export const COMMITTEE = {
	heading: "Η ΕΞΕΤΑΣΤΙΚΗ ΕΠΙΤΡΟΠΗ",
	president: "Ὁ Διευθυντὴς τῆς Σχολῆς καὶ Πρόεδρος τῆς Ἐπιτροπῆς",
	teacher: { M: "Ὁ Εἰδικὸς Καθηγητής", F: "Ἡ Εἰδικὴ Καθηγήτρια" },
	members: "ΤΑ ΜΕΛΗ",
} as const;

/**
 * The school as the narrative names it: «Σχολὴν Βυζαντινῆς Μουσικῆς …» for pupils who came in before its renaming
 * (amending act 433/20.06.2022: from the school year 2022-2023 it is «… Βυζαντινῆς καὶ Παραδοσιακῆς Μουσικῆς …»).
 */
export const RENAMED_FROM = "2022-2023";
export const SCHOOL_NAMES = {
	old: {
		acc: "Σχολὴν Βυζαντινῆς Μουσικῆς τοῦ Ἱεροῦ Ναοῦ Μεταμορφώσεως τοῦ Σωτῆρος ὁμωνύμου Δήμου",
		gen: "Σχολῆς Βυζαντινῆς Μουσικῆς τοῦ Ἱεροῦ Ναοῦ Μεταμορφώσεως τοῦ Σωτῆρος ὁμωνύμου Δήμου",
	},
	new: {
		acc: "Σχολὴν Βυζαντινῆς καὶ Παραδοσιακῆς Μουσικῆς τοῦ Ἱεροῦ Ναοῦ Μεταμορφώσεως τοῦ Σωτῆρος ὁμωνύμου Δήμου",
		gen: "Σχολῆς Βυζαντινῆς καὶ Παραδοσιακῆς Μουσικῆς τοῦ Ἱεροῦ Ναοῦ Μεταμορφώσεως τοῦ Σωτῆρος ὁμωνύμου Δήμου",
	},
} as const;

/** The words of the narrative that follow the pupil's gender. */
export const GENDERED = {
	attended: { M: "φοιτήσας", F: "φοιτήσασα" },
	finished: { M: "περατώσας", F: "περατώσασα" },
	Finished: { M: "Περατώσας", F: "Περατώσασα" },
	worthy: { M: "ἄξιος", F: "ἀξία" },
	toWhom: { M: "τοῦ", F: "τῆς" },
	representative: { M: "τοῦ ἐκπροσώπου", F: "τῆς ἐκπροσώπου" },
	/** «κ.» / «κας» before the representative's name. */
	mister: { M: "κ.", F: "κας" },
} as const;

/** The ministry as the representative's line names it: Βυζαντινή «ΥΠΠΟ», Παραδοσιακή in full (both in bold). */
export const REPRESENTATIVE_MINISTRY: Record<0 | 1, string> = { 0: "ΥΠΠΟ", 1: "Ὑπουργείου Πολιτισμοῦ" };

/** The exams the pupil sat («ἀπολυτηρίους» for a Πτυχίο, «διπλωματικὰς» for a Δίπλωμα). */
export const EXAMS_WORD = { ptyxio: "ἀπολυτηρίους", diploma: "διπλωματικὰς" } as const;

/*
 * ---- «Βεβαίωση πτυχίου» (the principal's «ΒΕΒΑΙΩΣΗ ΠΤΥΧΙΟΥ», July 2026) ----
 */

export const DEGREE_CERTIFICATE_TITLE = "ΒΕΒΑΙΩΣΙΣ";
