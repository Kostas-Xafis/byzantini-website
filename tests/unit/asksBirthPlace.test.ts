import { describe, expect, test } from "bun:test";
import { classYearsForClassId } from "@lib/classYears";
import { asksBirthPlace } from "@lib/pupils/birthPlace";

const asked = (classId: number) => classYearsForClassId(classId).filter((year) => asksBirthPlace(classId, year));

describe("asksBirthPlace: the registration form asks the birth place only for the classes that lead to a title", () => {
	test("Βυζαντινή: Ε' Έτος and the diploma years", () => {
		expect(asked(0)).toEqual(["Ε' Έτος", "Α' Έτος Διπλώματος", "Β' Έτος Διπλώματος"]);
	});

	test("Παραδοσιακή: Β' Ανωτέρα and the diploma years", () => {
		expect(asked(1)).toEqual(["Β' Ανωτέρα", "Α' Διπλώματος", "Β' Διπλώματος"]);
	});

	test("never for Ευρωπαϊκή, «Υπό Κατάταξη», no class year or an unknown one", () => {
		expect(asked(2)).toEqual([]);
		expect(asksBirthPlace(0, "Υπό Κατάταξη")).toBe(false);
		expect(asksBirthPlace(1, "")).toBe(false);
		expect(asksBirthPlace(0, undefined)).toBe(false);
		expect(asksBirthPlace(0, "Ζ' Έτος")).toBe(false);
	});
});
