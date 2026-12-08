/** What a campaign may carry (client-safe). */

/** Shown inside the email: big pictures make it slow to open. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/**
 * All the attachments together: they travel with every single email. MailerSend takes 25 MB, but mail grows by a third on
 * the way and many inboxes refuse more than 20 to 25.
 */
export const MAX_ATTACHMENTS_BYTES = 15 * 1024 * 1024;

/** Accepted attachment types and their file extension. */
export const ATTACHMENT_TYPES: Record<string, string | undefined> = {
	"application/pdf": "pdf",
	"application/msword": "doc",
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
	"application/vnd.ms-excel": "xls",
	"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
	"application/vnd.ms-powerpoint": "ppt",
	"application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
	"image/jpeg": "jpg",
	"image/png": "png",
	"image/webp": "webp",
};
