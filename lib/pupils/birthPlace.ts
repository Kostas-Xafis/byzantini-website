/**
 * When the public registration form asks «Τόπος γέννησης» (owner's rule, December 2026): only for the class years that
 * lead to a degree title, where it is printed. Βυζαντινή from the Πτυχίο's final class (Ε' Έτος) up, the diploma years
 * included; Παραδοσιακή from Β' Ανωτέρα up. Ευρωπαϊκή grants no titles here: never. Client-safe, pure.
 */
import { classYearsForClassId } from "@lib/classYears";
import { FINAL_CLASS } from "@lib/examSheets/build";

export function asksBirthPlace(classId: number, classYear: string | null | undefined): boolean {
	if (classId !== 0 && classId !== 1) return false;
	const years = classYearsForClassId(classId);
	const from = years.indexOf(FINAL_CLASS.ptyxio[classId]);
	const at = years.indexOf(classYear ?? "");
	return from >= 0 && at >= from;
}
