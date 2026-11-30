/**
 * The departments of the «Δήλωση Ενδιαφέροντος» form (client-safe: the public form, the admin page and the route
 * share it). `class_id` is the music type as on pupil_enrollments; Παραδοσιακή / Ευρωπαϊκή also need an instrument
 * or lesson of the matching `instruments.type`.
 */
export const INTEREST_DEPARTMENTS = [
	{ class_id: 0, label: "Βυζαντινή Μουσική", instrumentType: null },
	{ class_id: 1, label: "Παραδοσιακή Μουσική", instrumentType: "par" },
	{ class_id: 2, label: "Ευρωπαϊκή Μουσική", instrumentType: "eur" },
] as const;

export type InterestClassId = (typeof INTEREST_DEPARTMENTS)[number]["class_id"];

export const interestDepartment = (classId: number | null | undefined) => INTEREST_DEPARTMENTS.find((d) => d.class_id === classId);

/** «Παραδοσιακή Μουσική · Λαούτο», «Βυζαντινή Μουσική», or "" for a declaration made before the department was asked. */
export function interestDepartmentLabel(classId: number | null | undefined, instrument?: string | null): string {
	const department = interestDepartment(classId);
	if (!department) return "";
	return instrument ? `${department.label} · ${instrument}` : department.label;
}
