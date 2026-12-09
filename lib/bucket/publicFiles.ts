/**
 * What the site's catch-all (`src/pages/[...slug].ts`) may serve from the R2 bucket, and how.
 *
 * The bucket also holds private files — email templates (`html_templates/`, read by the emails worker through
 * its own binding) and the PDF form templates (`pdf_templates/`, bundled in the PDF worker) — so only the
 * public areas below are served: files at the bucket root (posters, ΦΕΚ, the font) and the folders the site and
 * its emails link to. Anything else answers 404.
 *
 * Files are served with their stored Content-Type and `nosniff`. Only raster images, PDFs and fonts are shown
 * inline; any other type (HTML, SVG, XML, unknown) is a sandboxed download, so an uploaded file can never run
 * script on the site's origin. The one exception is `forms/` (see `isFormPage`): HTML pages put there by hand open in
 * the browser, inside a sandbox that cuts them off from the site.
 */

/** Folders whose files are public (keys at the bucket root are public too). */
export const PUBLIC_BUCKET_PREFIXES = [
	"anakoinoseis/images/",
	"kathigites/picture/",
	"kathigites/cv/",
	"spoudastiria/",
	"choir/",
	"emails/files/",
	"forms/",
] as const;

/**
 * Pages put in the bucket by hand (`wrangler r2 object put`, e.g. a questionnaire for the principal, shared as a link
 * because Viber refuses .html files): `forms/<name>.html`, stored as `text/html`. No route writes there. They open in
 * the browser, but sandboxed WITHOUT `allow-same-origin`: the page gets an opaque origin, so its script reaches nothing
 * of the site (no cookies, no storage, no API call with an admin's session). Its own inline script and styles, data:
 * images and Google Fonts load, downloads work; nothing else. Never cached or indexed. Delete the file once it is done.
 */
export const FORMS_PREFIX = "forms/";
export const FORM_PAGE_CSP = [
	"sandbox allow-scripts allow-downloads allow-modals",
	"default-src 'none'",
	"script-src 'unsafe-inline'",
	"style-src 'unsafe-inline' https://fonts.googleapis.com",
	"font-src https://fonts.gstatic.com",
	"img-src data:",
	"base-uri 'none'",
	"form-action 'none'",
	"frame-ancestors 'none'",
].join("; ");

/** Whether a stored file is a hand-placed page of `forms/` (shown inline in the sandbox above). */
export function isFormPage(key: string, contentType: string | undefined): boolean {
	const type = (contentType ?? "").split(";")[0].trim().toLowerCase();
	const name = key.slice(FORMS_PREFIX.length);
	return key.startsWith(FORMS_PREFIX) && name.length > 0 && !name.includes("/") && type === "text/html" && isPublicBucketKey(key);
}

/** Types served inline. */
const INLINE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "application/pdf"]);

export function isPublicBucketKey(key: string): boolean {
	if (!key || key.length > 1024 || key.startsWith("/") || key.includes("\\")) return false;
	if (/[\u0000-\u001f\u007f]/.test(key)) return false;
	const segments = key.split("/");
	if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) return false;
	return segments.length === 1 || PUBLIC_BUCKET_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/** Whether a stored Content-Type may be displayed inline (otherwise: sandboxed attachment). */
export function isInlineType(contentType: string | undefined): boolean {
	const type = (contentType ?? "").split(";")[0].trim().toLowerCase();
	return INLINE_TYPES.has(type) || type.startsWith("font/");
}

/**
 * Resized teacher photos (`/kathigites/picture/<file>?w=<width>`): the catch-all serves a WebP variant generated
 * once on the Images binding and stored under `kathigites/thumbs/w<width>/<file>`. That folder is NOT public — its
 * files are reachable only through the `?w=` URL of a picture that still exists. A new upload gets a new file name,
 * so a thumbnail is never stale.
 */
export const THUMB_SOURCE_PREFIX = "kathigites/picture/";
/** The only widths generated (any other request is rounded up to the next one, capped at the largest). */
export const THUMB_WIDTHS = [320, 480, 640] as const;
/** Source types that are resized (GIF stays the original: it may be animated). */
const THUMB_SOURCE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);

/** The allowed width for a `?w=` value, or `null` when it is not a positive integer. */
export function thumbnailWidth(raw: string | null): number | null {
	if (!raw || !/^\d{1,5}$/.test(raw)) return null;
	const width = Number(raw);
	if (width <= 0) return null;
	return THUMB_WIDTHS.find((w) => w >= width) ?? THUMB_WIDTHS[THUMB_WIDTHS.length - 1];
}

/** The bucket key of a public picture's thumbnail, or `null` when the key has no thumbnails. */
export function thumbnailKey(key: string, width: number): string | null {
	if (!key.startsWith(THUMB_SOURCE_PREFIX) || !isPublicBucketKey(key)) return null;
	const name = key.slice(THUMB_SOURCE_PREFIX.length);
	if (name.includes("/") || !(THUMB_WIDTHS as readonly number[]).includes(width)) return null;
	return `kathigites/thumbs/w${width}/${name}`;
}

/** Whether a stored picture of this type is resized (otherwise the original is served). */
export function isThumbSourceType(contentType: string | undefined): boolean {
	return THUMB_SOURCE_TYPES.has((contentType ?? "").split(";")[0].trim().toLowerCase());
}

/** Raster image types accepted by the admin uploads (SVG is not: it can carry script). */
export const UPLOAD_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
/** Largest accepted upload (images, CVs). */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export type UploadImageType = (typeof UPLOAD_IMAGE_TYPES)[number];
export const isUploadImageType = (type: string): type is UploadImageType => (UPLOAD_IMAGE_TYPES as readonly string[]).includes(type);

/** A file name that is safe as the last segment of a bucket key and a URL. */
export const isSafeFileName = (name: string): boolean =>
	name.length > 0 && name.length <= 200 && name !== "." && name !== ".." && !/[\/\\\u0000-\u001f\u007f]/.test(name);
