import { teacherPath, teacherSlugs } from "@utilities/slug";

/**
 * The teachers' CV PDFs (`kathigites/cv/<file>`) are served with a `Link: <page>; rel="canonical"` header that
 * points at the teacher's own page (/kathigites/<slug>/), so search engines credit the page, not the PDF. The
 * page is chosen by the `teachers.cv` file name; the slug is computed over every visible teacher exactly like the
 * page does (`teacherSlugs`), so a `-<id>` suffix on a duplicate name matches.
 */

export const CV_PREFIX = "kathigites/cv/";

export type CvTeacher = { id: number; fullname: string; cv: string | null };

/** The page path (`/kathigites/<slug>/`) of the visible teacher whose CV is bucket key `key`, or null. */
export function cvCanonicalPath(key: string, visibleTeachers: CvTeacher[]): string | null {
	if (!key.startsWith(CV_PREFIX)) return null;
	const file = key.slice(CV_PREFIX.length).normalize("NFC");
	if (!file) return null;
	const owner = visibleTeachers.find((t) => t.cv && t.cv.normalize("NFC") === file);
	if (!owner) return null;
	const slug = teacherSlugs(visibleTeachers).get(owner.id);
	return slug ? teacherPath(slug) : null;
}

export const PICTURE_PREFIX = "kathigites/picture/";

/**
 * Whether a teacher file key (`kathigites/cv/<file>` or `kathigites/picture/<file>`) may be served: only when it is the CV
 * or picture of a visible, non-former teacher. Hidden and former teachers are not on any public page, so their files are not
 * public either. Keys outside those two folders are not decided here (`true`).
 */
export function isServableTeacherFile(key: string, shownTeachers: { cv: string | null; picture?: string | null }[]): boolean {
	const field = key.startsWith(CV_PREFIX) ? "cv" : key.startsWith(PICTURE_PREFIX) ? "picture" : null;
	if (!field) return true;
	const file = key.slice((field === "cv" ? CV_PREFIX : PICTURE_PREFIX).length).normalize("NFC");
	return !!file && shownTeachers.some((t) => t[field] && t[field]!.normalize("NFC") === file);
}

/** The `Link` header value for a canonical page path on `origin` (percent-encoding is a no-op for the ASCII slugs). */
export function canonicalLinkHeader(path: string, origin: string): string {
	return `<${new URL(path, origin).href}>; rel="canonical"`;
}
