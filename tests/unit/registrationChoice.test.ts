import { describe, expect, test } from "bun:test";
import { CHOICE_MESSAGES, registrationChoiceIssues } from "@lib/pupils/registrationChoice";
import { AMKA_PATTERN } from "@lib/pupils/normalize";

const teacher = (classIds: number[], former = false) => ({ former, classIds });

describe("registrationChoiceIssues (public form: teacher and instrument of the chosen department)", () => {
	test("no teacher (-1) is always allowed", () => {
		expect(registrationChoiceIssues({ class_id: 0, teacher_id: -1, instrument_id: 0 }, { teacher: null, instrumentType: null })).toEqual({});
		expect(registrationChoiceIssues({ class_id: 1, teacher_id: -1, instrument_id: 5 }, { teacher: null, instrumentType: "par" })).toEqual({});
	});

	test("a teacher of the department is accepted; one of another department, a former or an unknown one is not", () => {
		const byz = { class_id: 0, teacher_id: 7, instrument_id: 0 };
		expect(registrationChoiceIssues(byz, { teacher: teacher([0, 1]), instrumentType: null })).toEqual({});
		expect(registrationChoiceIssues(byz, { teacher: teacher([1]), instrumentType: null })).toEqual({ teacher_id: CHOICE_MESSAGES.teacher });
		expect(registrationChoiceIssues(byz, { teacher: teacher([0], true), instrumentType: null })).toEqual({ teacher_id: CHOICE_MESSAGES.teacher });
		expect(registrationChoiceIssues(byz, { teacher: null, instrumentType: null })).toEqual({ teacher_id: CHOICE_MESSAGES.teacher });
	});

	test("Βυζαντινή has no instrument: only 0", () => {
		expect(registrationChoiceIssues({ class_id: 0, teacher_id: -1, instrument_id: 3 }, { teacher: null, instrumentType: "par" })).toEqual({
			instrument_id: CHOICE_MESSAGES.byzantineInstrument,
		});
	});

	test("Παραδοσιακή / Ευρωπαϊκή need an instrument of their own type", () => {
		const par = { class_id: 1, teacher_id: -1, instrument_id: 4 };
		expect(registrationChoiceIssues(par, { teacher: null, instrumentType: "par" })).toEqual({});
		expect(registrationChoiceIssues(par, { teacher: null, instrumentType: "eur" })).toEqual({ instrument_id: CHOICE_MESSAGES.instrument });
		expect(registrationChoiceIssues({ ...par, instrument_id: 0 }, { teacher: null, instrumentType: null })).toEqual({
			instrument_id: CHOICE_MESSAGES.instrument,
		});
		expect(registrationChoiceIssues({ class_id: 2, teacher_id: -1, instrument_id: 9 }, { teacher: null, instrumentType: "eur" })).toEqual({});
	});

	test("both fields are reported together", () => {
		expect(registrationChoiceIssues({ class_id: 2, teacher_id: 3, instrument_id: 9 }, { teacher: teacher([1]), instrumentType: "par" })).toEqual({
			teacher_id: CHOICE_MESSAGES.teacher,
			instrument_id: CHOICE_MESSAGES.instrument,
		});
	});
});

describe("AMKA_PATTERN (public form)", () => {
	test("exactly 11 digits", () => {
		expect(AMKA_PATTERN.test("01019012345")).toBe(true);
		expect(AMKA_PATTERN.test("12345678 90")).toBe(false);
		expect(AMKA_PATTERN.test("1234567890")).toBe(false);
		expect(AMKA_PATTERN.test("123456789012")).toBe(false);
		expect(AMKA_PATTERN.test("1234567890a")).toBe(false);
		expect(AMKA_PATTERN.test("")).toBe(false);
	});
});
