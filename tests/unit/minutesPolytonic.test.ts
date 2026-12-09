import { describe, expect, test } from "bun:test";
import { committeeLines, legalRuns, newMinutes, openingRuns, placementOpeningRuns, plainText, representativeRuns } from "@lib/documents/minutes";
import { polytonicMinutes, polytonicRuns } from "@lib/documents/minutesPolytonic";
import { MINUTES_SIGNATURES, PLACEMENT_SIGNATURES, PLACEMENT_VERDICT } from "@lib/documents/minutesText";

// Made-up names; the fixed text is the principal's.

/** No word of a polytonic text starts with a vowel without a breathing (words in capitals aside, «ΥΠ.ΠΟ»). */
const breathed = (text: string) => text.split(/[\s«»“”(),.:;]+/).every((word) => !/^[αεηιουωάέήίόύώΑΕΗΙΟΥΩΆΈΉΊΌΎΏ]/.test(word) || word === word.toUpperCase());

describe("«Πρακτικά» in polytonic", () => {
	test("the opening, the law and the representative of the απολυτήριες", () => {
		const doc = {
			...newMinutes({ kind: "final", schoolYear: "2025-2026", department: "byz" }),
			exam_date: "2026-06-18",
			exam_time: "18:00",
			decision: "123456/11.06.2026",
			representative: { name: "Δοκιμαστική Ελένη", gender: "F" as const },
		};
		expect(plainText(polytonicRuns(openingRuns(doc)))).toBe(
			"Στὴν Μεταμόρφωση σήμερα 18ῃ Ἰουνίου 2026 καὶ ὥρα 18:00 στὴν αἴθουσα τῆς Σχολῆς Βυζαντινῆς Μουσικῆς τοῦ Ἱεροῦ Καθεδρικοῦ Ναοῦ Μεταμορφώσεως τοῦ Σωτῆρος Δήμου Μεταμορφώσεως Ἀττικῆς ποὺ βρίσκεται ἐπὶ τῶν ὁδῶν Χλόης καὶ Ὀδυσσέως, συγκεντρώθηκε ἡ Ἐπιτροπὴ τῶν Ἀπολυτηρίων Ἐξετάσεων γιὰ τὴν ὡς ἄνω Σχολὴ ποὺ ὁρίστηκε μὲ τὴν ὑπ’ ἀριθμ. πρωτ. 123456/11.06.2026 ἀπόφαση τοῦ Ὑπουργείου Πολιτισμοῦ ἀπὸ τούς:",
		);
		expect(plainText(polytonicRuns(representativeRuns(doc.representative)))).toBe(
			"Ὡς ἐκπρόσωπος τοῦ ΥΠ.ΠΟ. παρέστη ἡ Δοκιμαστικὴ Ἑλένη, Ὑπάλληλος τοῦ Ὑπουργείου.",
		);
		expect(plainText(polytonicRuns(legalRuns("byz")))).toBe(
			"Ἡ ἀνωτέρω Ἐπιτροπὴ ἀφοῦ ἐξέτασε τοὺς ὑποψηφίους σπουδαστὲς σύμφωνα μὲ τὶς διατάξεις τοῦ Β.Δ. τῆς 11.11.1957 (ΦΕΚ 229/τΑ/11.11.1957) «Περὶ κυρώσεως τοῦ ἐσωτερικοῦ κανονισμοῦ τοῦ Ὠδείου Θεσσαλονίκης» ἔκρινε ἱκανοὺς τοὺς παρακάτω σπουδαστὲς γιὰ χορήγηση τοῦ ἔναντι τοῦ καθενὸς ἀναγραφομένου τίτλου σπουδῶν:",
		);
		expect(breathed(plainText(polytonicRuns(legalRuns("par-14"))))).toBe(true);
	});

	test("the committee: list letters stay, the roles and the department take breathings, circumflexes and graves", () => {
		const lines = committeeLines([
			{ teacher_id: 1, name: "Δοκιμαστικός Παύλος", name_acc: "", role: "Διευθυντή της Σχολής, ως Πρόεδρο" },
			{ teacher_id: 2, name: "Ιωαννίδης Οδυσσέας", name_acc: "", role: "Καθηγητή Παραδοσιακού Κλαρίνου, ως μέλος" },
		]).map((line) => plainText(polytonicRuns(line)));
		expect(lines).toEqual(["α) Δοκιμαστικὸ Παῦλο: Διευθυντὴ τῆς Σχολῆς, ὡς Πρόεδρο", "β) Ἰωαννίδη Ὀδυσσέα: Καθηγητὴ Παραδοσιακοῦ Κλαρίνου, ὡς μέλος"]);
	});

	test("the κατατακτήριες: opening, verdicts, signatures, the placed class", () => {
		const doc = {
			...newMinutes({ kind: "placement", schoolYear: "2026-2027", department: "byz", examDate: "2026-10-15" }),
			exam_time: "16:00",
			decision: "1/01.10.2026",
		};
		const opening = plainText(polytonicRuns(placementOpeningRuns(doc)));
		expect(opening.startsWith("Στὴν Μεταμόρφωση σήμερα 15ῃ Ὀκτωβρίου 2026 καὶ ὥρα 16:00 στὴν αἴθουσα τῆς “Σχολῆς")).toBe(true);
		expect(opening).toContain("γιὰ τὴν Σχολὴ Βυζαντινῆς Μουσικῆς");
		for (const verdict of Object.values(PLACEMENT_VERDICT)) expect(breathed(polytonicMinutes(verdict))).toBe(true);
		expect(polytonicMinutes(PLACEMENT_VERDICT[1])).toBe(
			"Ἡ ἀνωτέρω ἐπιτροπή, ἀφοῦ ἐξέτασε τοὺς ὑποψηφίους σπουδαστὲς ἔκρινε τὴν κατάταξή τους ὡς ἀκολούθως:",
		);
		expect(polytonicMinutes(PLACEMENT_SIGNATURES.representative.F)).toBe("Ἡ Ἐκπρόσωπος τοῦ ΥΠ.ΠΟ.");
		expect(polytonicMinutes(MINUTES_SIGNATURES.president)).toBe("Ὁ Πρόεδρος τῆς Ἐπιτροπῆς");
		expect(polytonicMinutes("Ε έτος")).toBe("Ε ἔτος");
		expect(polytonicMinutes("Α΄ Ανωτέρα")).toBe("Α΄ Ἀνωτέρα");
	});

	test("capitals, numbers and text already in polytonic stay as they are", () => {
		expect(polytonicMinutes("ΠΤΥΧΙΟ")).toBe("ΠΤΥΧΙΟ");
		expect(polytonicMinutes("123456/11.06.2026")).toBe("123456/11.06.2026");
		expect(polytonicMinutes("Χρῖστος Δοκιμαστικός")).toBe("Χρῖστος Δοκιμαστικός");
		expect(polytonicMinutes("Ἄριστα")).toBe("Ἄριστα");
		expect(polytonicMinutes("Άριστα")).toBe("Ἄριστα");
	});

	test("a new Πρακτικό is written like the year's last one", () => {
		const previous = { decision: "1/2026", exam_time: "18:00", representative: { name: "", gender: "F" as const }, polytonic: true };
		expect(newMinutes({ kind: "final", schoolYear: "2025-2026", department: "byz", previous }).polytonic).toBe(true);
		expect(newMinutes({ kind: "final", schoolYear: "2025-2026", department: "byz" }).polytonic).toBe(false);
	});
});
