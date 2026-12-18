import { EXAM_KIND_LABELS, type ExamKind } from "@lib/examSheets/build";
import { DEGREE_KIND_LABELS } from "./degrees";

/**
 * The documents of «Έγγραφα Σχολής» that are about one student and can be emailed as a PDF (`Documents.email`): what
 * each is called and its email template (`services/emailWorker/render/emails/StudentDocument.tsx`, published under
 * `html_templates/`). Client-safe: the dashboard's send dialog and the route share it.
 */
export const DOCUMENT_EMAIL_KINDS = ["study", "placement", "degree_certificate", "degree", "exam_sheet"] as const;
export type DocumentEmailKind = (typeof DOCUMENT_EMAIL_KINDS)[number];

export const DOCUMENT_EMAILS: Record<DocumentEmailKind, { label: string; template: string }> = {
	study: { label: "Βεβαίωση σπουδών", template: "documents/vevaiosi_spoudon.html" },
	placement: { label: "Βεβαίωση κατάταξης", template: "documents/vevaiosi_kataxis.html" },
	degree_certificate: { label: "Βεβαίωση πτυχίου", template: "documents/vevaiosi_ptychiou.html" },
	degree: { label: "Τίτλος σπουδών", template: "documents/titlos_spoudon.html" },
	exam_sheet: { label: "Δελτίο Υποψηφίου", template: "documents/deltio_ypopsifiou.html" },
};

/** Which student a previewed document is about, and the facts its email names. Set by every tab that can email one. */
export type DocumentEmailTarget = {
	kind: DocumentEmailKind;
	pupil_id: number;
	/** The music type (0 Βυζαντινή, 1 Παραδοσιακή, 2 Ευρωπαϊκή) and instrument of the department. */
	class_id: number;
	instrument_id: number;
	/** "" when the document is not about one school year (the study certificate). */
	school_year: string;
	/** The exams of a title or candidate sheet. */
	exam_kind?: ExamKind;
};

/** The template's «Τίτλος» / «Εξετάσεις» line. */
export function documentExamLabel(kind: DocumentEmailKind, examKind: ExamKind | undefined): string {
	if (!examKind) return "";
	return kind === "exam_sheet" ? EXAM_KIND_LABELS[examKind].label : DEGREE_KIND_LABELS[examKind];
}

/** One line without the characters Windows refuses in a file name: «Βεβαίωση σπουδών, Παπαδόπουλος Γεώργιος». */
export const documentFileName = (title: string) =>
	`${
		title
			.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
			.replace(/\s+/g, " ")
			.trim()
			.slice(0, 150) || "Έγγραφο"
	}.pdf`;

/** The secretariat's message as the template continues its first paragraph with it ("" = nothing is printed). */
export const documentMessage = (message: string) => (message.trim() ? `\n\n${message.trim()}` : "");
