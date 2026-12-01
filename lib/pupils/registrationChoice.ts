/**
 * The teacher and instrument the public registration form sends must belong to the chosen department, as the form
 * offers them (`RegistrationForm.solid.tsx`: teachers with a `teacher_classes` row of that department, instruments of
 * that department's `instruments.type`; Βυζαντινή has no instrument and sends 0). Otherwise a crafted request could
 * pick any teacher, and a teacher-specific price rule of another department would apply.
 *
 * Pure (no DB): the route looks the facts up and asks `registrationChoiceIssues`; the unit test covers the rules.
 */
import { MusicTypeArr } from "@lib/classYears";

/** What the database says about the chosen teacher (null: no such teacher) and instrument (null: no such instrument). */
export type RegistrationChoiceFacts = {
	teacher: { former: boolean; classIds: number[] } | null;
	instrumentType: string | null;
};

export type RegistrationChoice = { class_id: number; teacher_id: number; instrument_id: number };

/** `teacher_id` -1 is «no teacher» (Α' Προκαταρκτική, «Υπό Κατάταξη»). */
export const NO_TEACHER = -1;

export const CHOICE_MESSAGES = {
	teacher: "Ο καθηγητής που επιλέξατε δεν διδάσκει στο τμήμα της εγγραφής. Επιλέξτε καθηγητή από τη λίστα.",
	byzantineInstrument: "Η Βυζαντινή Μουσική δεν έχει επιλογή οργάνου.",
	instrument: "Επιλέξτε όργανο / μάθημα του τμήματος από τη λίστα.",
} as const;

/** The field messages for a choice that does not belong to the department; empty when it does. */
export function registrationChoiceIssues(choice: RegistrationChoice, facts: RegistrationChoiceFacts): Partial<Record<"teacher_id" | "instrument_id", string>> {
	const issues: Partial<Record<"teacher_id" | "instrument_id", string>> = {};
	if (choice.teacher_id !== NO_TEACHER) {
		const { teacher } = facts;
		if (!teacher || teacher.former || !teacher.classIds.includes(choice.class_id)) issues.teacher_id = CHOICE_MESSAGES.teacher;
	}
	if (choice.class_id === 0) {
		if (choice.instrument_id !== 0) issues.instrument_id = CHOICE_MESSAGES.byzantineInstrument;
	} else if (facts.instrumentType === null || facts.instrumentType !== MusicTypeArr[choice.class_id]) {
		issues.instrument_id = CHOICE_MESSAGES.instrument;
	}
	return issues;
}
