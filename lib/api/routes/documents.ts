import { z_DocumentEmail, z_DocumentEmailSent, z_DocumentPdf, z_DocumentRecipient } from "@lib/api/schemas";
import { DOCUMENT_EMAILS, documentExamLabel, documentFileName, documentMessage } from "@lib/documents/email";
import { interestDepartmentLabel } from "@lib/interest/departments";
import { executeQuery } from "@lib/utils.server";
import { APIError } from "./APIError";
import { APIServer, HTTP, handlerResult } from "./APIServer";
import { sendAutomatedEmail } from "./emailService";
import { authenticateMiddleware } from "./middleware/authenticate";
import { pdfResponse, requestPdf } from "./pdfService";

/**
 * The PDF of the school's documents («Έγγραφα Σχολής»), every admin:
 * - `pdf`: «Λήψη PDF». The dashboard posts the pages exactly as previewed, as one self-contained HTML document
 *   (`src/components/admin/documents/documentPdf.client.ts`), and the PDF worker prints it with headless Chrome.
 * - `email`: «Αποστολή με email» of a document about one student. The same PDF, attached to the email template of its
 *   kind (lib/documents/email.ts); a reply goes to the department's inbox. The address is the admin's choice:
 *   `recipient` offers the one in the Μαθητολόγιο. Neither the PDF nor the HTML is stored.
 */

/** Who reads the answers: the inbox printed at the foot of the department's documents. */
const DEPARTMENT_INBOX = { byzantine: "byzscholemousikhs@gmail.com", other: "music@inmm.gr" } as const;

type PupilRow = { id: number; am: number | null; first_name: string; last_name: string; email: string | null };
const pupilOr404 = async (id: number) => {
	const [pupil] = await executeQuery<PupilRow>("SELECT id, am, first_name, last_name, email FROM pupils WHERE id = ?", [id]);
	if (!pupil) throw APIError.notFound("Ο μαθητής δεν βρέθηκε");
	return pupil;
};

export const documentsRoutes = {
	pdf: new APIServer({ method: "POST", path: "/documents/pdf", schema: z_DocumentPdf }, [authenticateMiddleware], async ({ body, env }) => {
		const result = await requestPdf(env, { type: "document", html: body.html });
		return "pdf" in result ? pdfResponse(result.pdf) : APIServer.jsonError(result.error, HTTP.BAD_GATEWAY);
	}),
	recipient: new APIServer(
		{ method: "GET", path: "/documents/recipient/[id:number]", responseSchema: z_DocumentRecipient },
		[authenticateMiddleware],
		({ params }) =>
			handlerResult(async () => {
				const pupil = await pupilOr404(params.id);
				return { name: `${pupil.last_name} ${pupil.first_name}`, email: pupil.email?.trim() ?? "" };
			}, "Σφάλμα κατά την ανάκτηση του μαθητή"),
	),
	email: new APIServer(
		{ method: "POST", path: "/documents/email", schema: z_DocumentEmail, responseSchema: z_DocumentEmailSent },
		[authenticateMiddleware],
		({ body, env }) =>
			handlerResult(async () => {
				const pupil = await pupilOr404(body.pupil_id);
				const [instrument] =
					body.class_id === 0 ? [] : await executeQuery<{ name: string }>("SELECT name FROM instruments WHERE id = ?", [body.instrument_id]);

				const result = await requestPdf(env, { type: "document", html: body.html });
				if (!("pdf" in result)) throw new APIError(HTTP.BAD_GATEWAY, `${result.error}. Το email δεν στάλθηκε.`);

				const { label, template } = DOCUMENT_EMAILS[body.kind];
				const response = await sendAutomatedEmail(env, {
					to: body.email,
					subject: `${label}: ${pupil.last_name} ${pupil.first_name}`.replace(/\s+/g, " "),
					htmlTemplateName: template,
					templateData: {
						student: `${pupil.last_name} ${pupil.first_name}`,
						am: pupil.am ?? "-",
						department: interestDepartmentLabel(body.class_id, instrument?.name),
						school_year: body.school_year || "-",
						exam: documentExamLabel(body.kind, body.exam_kind) || "-",
						message: documentMessage(body.message),
					},
					replyTo: { email: body.class_id === 0 ? DEPARTMENT_INBOX.byzantine : DEPARTMENT_INBOX.other, name: "Γραμματεία" },
					attachments: [{ filename: documentFileName(body.title), content: Buffer.from(result.pdf).toString("base64") }],
				}).catch((error) => {
					console.error("Document email failed:", error);
					return null;
				});
				// Unlike the automatic emails, someone is waiting to hear whether this one left.
				if (!response?.ok) throw new APIError(HTTP.BAD_GATEWAY, "Το email δεν στάλθηκε. Ελέγξτε τη διεύθυνση και δοκιμάστε ξανά.");
				return { dry_run: response.headers.get("X-Dry-Run") === "1" };
			}, "Σφάλμα κατά την αποστολή του email"),
	),
};
