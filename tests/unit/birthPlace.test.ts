import { describe, expect, test } from "bun:test";
import { birthPlaceAccusative } from "@lib/documents/birthPlace";

describe("birthPlaceAccusative: the Μαθητολόγιο's birth place as a title prints it after «ἐγεννήθη εἰς»", () => {
	test("the principal's examples", () => {
		expect(birthPlaceAccusative("Λάρισα")).toBe("Λάρισαν");
		expect(birthPlaceAccusative("Αμαρούσιο Αττικής")).toBe("Ἀμαρούσιον Ἀττικῆς");
	});

	test("the usual endings", () => {
		expect(birthPlaceAccusative("Θεσσαλονίκη")).toBe("Θεσσαλονίκην");
		expect(birthPlaceAccusative("Κηφισιά")).toBe("Κηφισιάν");
		expect(birthPlaceAccusative("Βόλος")).toBe("Βόλον");
		expect(birthPlaceAccusative("Ηράκλειο Κρήτης")).toBe("Ἡράκλειον Κρήτης");
		expect(birthPlaceAccusative("Μαρούσι")).toBe("Μαρούσιον");
		expect(birthPlaceAccusative("Αλεξανδρούπολη")).toBe("Ἀλεξανδρούπολιν");
		expect(birthPlaceAccusative("Γέρακας")).toBe("Γέρακα");
		expect(birthPlaceAccusative("Καρυές")).toBe("Καρυάς");
	});

	test("names already in the accusative, plurals and neuter names", () => {
		expect(birthPlaceAccusative("Χαλκίδα")).toBe("Χαλκίδα");
		expect(birthPlaceAccusative("Ελλάδα")).toBe("Ἑλλάδα");
		expect(birthPlaceAccusative("Αθήνα")).toBe("Ἀθήνας");
		expect(birthPlaceAccusative("Πάτρα")).toBe("Πάτρας");
		expect(birthPlaceAccusative("Πειραιάς")).toBe("Πειραιᾶ");
		expect(birthPlaceAccusative("Σέρρες")).toBe("Σέρρας");
		expect(birthPlaceAccusative("Ιωάννινα")).toBe("Ἰωάννινα");
		expect(birthPlaceAccusative("Τρίκαλα")).toBe("Τρίκαλα");
	});

	test("a name with an adjective declines both words; a region after it stays in the genitive", () => {
		expect(birthPlaceAccusative("Νέα Σμύρνη")).toBe("Νέαν Σμύρνην");
		expect(birthPlaceAccusative("Αγία Παρασκευή")).toBe("Ἁγίαν Παρασκευήν");
		expect(birthPlaceAccusative("Άγιος Δημήτριος")).toBe("Ἅγιον Δημήτριον");
		expect(birthPlaceAccusative("Άνω Λιόσια")).toBe("Ἄνω Λιόσια");
		expect(birthPlaceAccusative("Πύργος Ηλείας")).toBe("Πύργον Ἠλείας");
	});

	test("polytonic, already declined, foreign or empty values", () => {
		expect(birthPlaceAccusative("Ἀμαρούσιον Ἀττικῆς")).toBe("Ἀμαρούσιον Ἀττικῆς");
		expect(birthPlaceAccusative("Λάρισαν")).toBe("Λάρισαν");
		expect(birthPlaceAccusative("  Λάρισα  ")).toBe("Λάρισαν");
		expect(birthPlaceAccusative("London")).toBe("London");
		expect(birthPlaceAccusative("")).toBe("");
		expect(birthPlaceAccusative(null)).toBe("");
	});
});
