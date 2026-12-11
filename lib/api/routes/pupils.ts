import type { EmailSubscriptions, JoinedEnrollments, PupilEnrollments, Pupils } from "@_types/entities";
import { z_IdArray, z_JoinedEnrollments, z_PupilRegistrationForm, z_Pupils, z_PupilSearchResponse, z_PupilWithEnrollments } from "@lib/api/schemas";
import { isPlaceholderAmka, normalizeKey, normalizeText } from "@lib/pupils/normalize";
import { checkProof, classifyProof, hasRealAmka, sameName } from "@lib/pupils/identify";
import { NO_TEACHER, registrationChoiceIssues, type RegistrationChoice } from "@lib/pupils/registrationChoice";
import { openPupilIdentity, sealPupilIdentity } from "@lib/pupils/identityToken.server";
import { getEnv } from "@env/env";
import { enrolledPupilIds, MUSIC_TYPE_NAMES, PUPIL_SEARCH_FIELDS, rankPupils } from "@lib/pupils/search";
import { classYearsByMusicType, isEvaluationClassYear, MusicTypeArr } from "@lib/classYears";
import { computeYearFees, orderForFees } from "@lib/fees";
import { catalogAfterEdit, enrollmentFeeAfterEdit, needsComputedPrice } from "@lib/fees/enrollmentEdit";
import {
	getActiveCatalog,
	loadCatalogs,
	loadPupilYear,
	pupilYearsOf,
	recalculatePupilYears,
	type FeeEnrollmentRow,
	type PupilYear,
} from "@lib/fees/recalculate.server";
import { ALL_YEARS, currentSchoolYearStart, sameDayCutoff, schoolWeekAndMonthStart, schoolYearOf } from "@lib/pupils/years";
import { getDb, logQuery, type Transaction } from "@lib/db";
import { Random as R } from "@lib/random";
import { executeBatch, executeQuery, questionMarks, type BatchResult, type BatchStatement } from "@lib/utils.server";
import { z } from "astro/zod";
import { APIError } from "./APIError";
import { APIServer, handlerResult, HTTP } from "./APIServer";
import { sendAutomatedEmailInBackground } from "./emailService";
import { normalizeSubscriptionEmail } from "./emailSubscriptions";
import { authenticateMiddleware } from "./middleware/authenticate";
import { rateLimitMiddleware } from "./middleware/rateLimit";

/**
 * Pupils — the Μαθητολόγιο domain. Replaces the `Registrations` group: the
 * legacy `registrations` table is split into `pupils` (identity) and
 * `pupil_enrollments` (history), see AGENTS.md, "Pupil register".
 *
 * class_type ids: 0 = Βυζαντινή Μουσική, 1 = Παραδοσιακή Μουσική,
 * 2 = Ευρωπαϊκή Μουσική — the UI's three music-type tabs.
 *
 * The enrollment listing routes return the JOINED row (`JoinedEnrollments`),
 * which is a superset of the old `registrations` row, so the admin table, the
 * Excel/PDF exports and the PDF worker keep working unchanged.
 */

const CLASS_TYPE_BYZANTINE = 0;
const CLASS_TYPE_TRADITIONAL = 1;
const CLASS_TYPE_EUROPEAN = 2;

// "Επιτυχής εγγραφή" email variants, one static HTML template per class level
// (built from email/render/emails/SuccessfulRegistration.tsx). The email is
// broken down at the 2nd (Βυζαντινή Μουσική) and 3rd (Παραδοσιακή & Ευρωπαϊκή)
// bullet groups so each student only receives the instructions that apply to
// their department / year.
const successfulRegistrationTemplates = {
	default: "epitixis/epitixis_eggrafi.html",
	byzantineDefault: "epitixis/epitixis_eggrafi_byzantine.html",
	byzantineE: "epitixis/epitixis_eggrafi_byzantine_e.html",
	byzantineBDiploma: "epitixis/epitixis_eggrafi_byzantine_b_diploma.html",
	traditionalDefault: "epitixis/epitixis_eggrafi_traditional.html",
	traditionalBAnotera: "epitixis/epitixis_eggrafi_traditional_b_anotera.html",
	traditionalBDiploma: "epitixis/epitixis_eggrafi_traditional_b_diploma.html",
} as const;

function successfulRegistrationTemplate(classId: number, classYear: string): string {
	if (classId === CLASS_TYPE_BYZANTINE) {
		if (classYear === "Ε' Έτος") return successfulRegistrationTemplates.byzantineE;
		if (classYear === "Β' Έτος Διπλώματος") return successfulRegistrationTemplates.byzantineBDiploma;
		return successfulRegistrationTemplates.byzantineDefault;
	}
	if (classId === CLASS_TYPE_TRADITIONAL || classId === CLASS_TYPE_EUROPEAN) {
		if (classYear === "Β' Ανωτέρα") return successfulRegistrationTemplates.traditionalBAnotera;
		if (classId === CLASS_TYPE_TRADITIONAL && classYear === "Β' Διπλώματος") return successfulRegistrationTemplates.traditionalBDiploma;
		return successfulRegistrationTemplates.traditionalDefault;
	}
	return successfulRegistrationTemplates.default;
}

// ---- Request schemas (group-local, as in the other route groups) ----

/** A school year as the register writes it: '2018-2019' (two consecutive years). */
const z_SchoolYear = z
	.string()
	.regex(/^\d{4}-\d{4}$/, "Μη έγκυρο σχολικό έτος")
	.refine((y) => Number(y.slice(5)) === Number(y.slice(0, 4)) + 1, "Μη έγκυρο σχολικό έτος");

const z_Search = z.object({
	query: z.string("Μη έγκυρο ερώτημα αναζήτησης").max(120, "Πολύ μεγάλο ερώτημα"),
	/** The field the query is matched against (the Μαθητολόγιο's field picker); ΑΜ or name by default. */
	field: z.enum(PUPIL_SEARCH_FIELDS, "Μη έγκυρο πεδίο αναζήτησης").optional(),
	/** Restrict to one music type (0/1/2) — the Μαθητολόγιο tabs. */
	class_id: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
	/** Only rows flagged for human review (the secretaries' worklist). */
	needs_review: z.boolean().optional(),
	/** Only pupils marked «Διέκοψε» / «Μετεγγραφή» (the Μαθητολόγιο's filters). */
	status: z.enum(["stopped", "transfer"], "Μη έγκυρο φίλτρο").optional(),
	page: z.number().int().min(0).optional(),
	pageSize: z.number().int().min(1).max(200).optional(),
});

/**
 * Fields the secretaries maintain on a pupil. Every field except `id` is
 * optional — the editor sends only what changed. (`z_Pupils.partial()` is not
 * used: its validators carry refinements that `.partial()` does not strip, so
 * omitted fields would still fail.)
 */
const z_PupilUpdate = z.object({
	id: z.number().int().min(1, "Μη έγκυρο id"),
	am: z.number().int().min(1, "Μη έγκυρο ΑΜ").max(9999, "Μη έγκυρο ΑΜ").nullable().optional(),
	orphan_code: z.string().optional(),
	split_from_am: z.number().int().min(1).max(9999).nullable().optional(),
	first_name: z.string("Μη έγκυρο όνομα").optional(),
	last_name: z.string("Μη έγκυρο επώνυμο").optional(),
	fathers_name: z.string("Μη έγκυρο όνομα πατέρα").optional(),
	birth_date: z.number().int("Μη έγκυρη ημερομηνία γέννησης").optional(),
	birth_place: z.string("Μη έγκυρος τόπος γέννησης").trim().max(80, "Πολύ μεγάλος τόπος γέννησης").optional(),
	road: z.string("Μη έγκυρος δρόμος").optional(),
	number: z.number().int().min(0, "Μη έγκυρος αριθμός").optional(),
	tk: z.number().int().min(0, "Μη έγκυρος ταχυδρομικός κώδικας").optional(),
	region: z.string("Μη έγκυρη περιοχή").optional(),
	telephone: z.string("Μη έγκυρο τηλέφωνο").optional(),
	cellphone: z.string("Μη έγκυρο κινητό τηλέφωνο").optional(),
	email: z.string("Μη έγκυρο email").optional(),
	amka: z.union([z.string().length(11), z.literal("")], { message: "Μη έγκυρο ΑΜΚΑ" }).optional(),
	registration_url: z.string("Μη έγκυρο registration_url").optional(),
	needs_review: z.union([z.boolean(), z.literal(0), z.literal(1)]).optional(),
	review_note: z.string("Μη έγκυρη σημείωση ελέγχου").optional(),
	/** The parent's photo/video answer, as the secretariat records a change (null = not asked). */
	media_consent: z
		.union([z.literal(0), z.literal(1)])
		.nullable()
		.optional(),
	stopped_year: z.union([z_SchoolYear, z.literal("")], { message: "Μη έγκυρο έτος διακοπής" }).optional(),
	transfer_year: z.union([z_SchoolYear, z.literal("")], { message: "Μη έγκυρο έτος μετεγγραφής" }).optional(),
	transfer_from: z.string("Μη έγκυρη σχολή προέλευσης").trim().max(200, "Πολύ μεγάλο όνομα σχολής").optional(),
});

/** A pupil added by hand in the Μαθητολόγιο: the edit form's fields, the names required. */
const z_PupilCreate = z_PupilUpdate.omit({ id: true, orphan_code: true, split_from_am: true, registration_url: true, needs_review: true }).extend({
	first_name: z.string("Μη έγκυρο όνομα").trim().min(1, "Συμπληρώστε το όνομα"),
	last_name: z.string("Μη έγκυρο επώνυμο").trim().min(1, "Συμπληρώστε το επώνυμο"),
});

/** A single history entry, as edited in the Μαθητολόγιο. */
const z_EnrollmentInput = z.object({
	pupil_id: z.number().int().min(1, "Μη έγκυρο pupil_id"),
	registration_year: z.string().min(1, "Μη έγκυρο έτος εγγραφής"),
	class_id: z.union([z.literal(0), z.literal(1), z.literal(2)], { message: "Μη έγκυρη μουσική" }),
	class_year: z.string("Μη έγκυρο έτος τάξης"),
	teacher_id: z.number().int().min(-1, "Μη έγκυρος καθηγητής"),
	instrument_id: z.number().int().min(0, "Μη έγκυρο μουσικό όργανο"),
	date: z.number().int().min(0, "Μη έγκυρη ημερομηνία"),
	payment_amount: z.number().int().min(0, "Μη έγκυρο ποσό πληρωμής").optional(),
	total_payment: z.number().int().min(0, "Μη έγκυρο συνολικό ποσό πληρωμής").optional(),
	payment_date: z.number().int().min(0).nullable().optional(),
	pass: z.union([z.boolean(), z.literal(0), z.literal(1)]).transform((v) => v === true || v === 1),
	/**
	 * «Υπό Κατάταξη» (docs/FEES.md §1). Omitted: kept as stored on update, 0 on enroll. A `class_year` of
	 * «Υπό Κατάταξη» (older clients) is read as `evaluation: true, class_year: ''`.
	 */
	evaluation: z
		.union([z.boolean(), z.literal(0), z.literal(1)])
		.transform((v) => v === true || v === 1)
		.optional(),
	/**
	 * «Ειδική τιμή»: `true` keeps `total_payment` as sent, `false` restores the catalog price («Επαναφορά τιμής
	 * καταλόγου»). Omitted: a `total_payment` that differs from the computed price (and, on update, from the
	 * stored one) becomes a manual price. Only meaningful on enrollments with a pinned catalog.
	 */
	fee_manual: z.boolean("Μη έγκυρη ειδική τιμή").optional(),
});

const z_EnrollmentUpdate = z_EnrollmentInput.extend({ id: z.number().int().min(1, "Μη έγκυρο id") });

/** Public registration-form payload: pupil identity + one enrollment. */
const tooLong = (max: number) => `Πολύ μεγάλο κείμενο (έως ${max} χαρακτήρες)`;
const requiredText = (message: string, max: number) => z.string(message).trim().min(1, message).max(max, tooLong(max));
/**
 * "2026-2027": two consecutive years, the start year within one of the current school year
 * (`currentSchoolYearStart`, which the form also submits — it rolls over on 1 July). The ±1 tolerance keeps a
 * form opened just before the rollover (or a skewed client clock) valid. Accepted on every date: registrations
 * outside the official window (`REGISTRATION_WINDOW`) are still taken and reviewed by the secretariat.
 */
const z_PublicSchoolYear = z
	.string("Μη έγκυρο σχολικό έτος")
	.regex(/^\d{4}-\d{4}$/, "Μη έγκυρο σχολικό έτος")
	.refine((value) => {
		const [start, end] = value.split("-").map(Number);
		return end === start + 1 && Math.abs(start - currentSchoolYearStart()) <= 1;
	}, "Μη έγκυρο σχολικό έτος");
const z_PupilPost = z_PupilRegistrationForm
	.extend({
		// Ignored by the handler (the server issues the link) — kept so older clients still validate.
		registration_url: z.string("Μη έγκυρο registration_url").optional(),
		/** The token `Pupils.identify` (or the `?regid` link) gave: the enrollment goes to that pupil, no ΑΜ + ΑΜΚΑ check. */
		identity: z.string().max(400).optional(),
		// Ignored by the handler (a returning pupil is reached only through `identity`); the form sends the `000`
		// placeholder, kept so older clients still validate.
		am: z.string("Μη έγκυρο ΑΜ").trim().max(10, tooLong(10)),
		// The form's required fields must not arrive empty, and nothing may exceed its column.
		last_name: requiredText("Συμπληρώστε το επώνυμο", 80),
		first_name: requiredText("Συμπληρώστε το όνομα", 80),
		fathers_name: requiredText("Συμπληρώστε το πατρώνυμο", 80),
		// The form asks it only for the classes that lead to a title (`asksBirthPlace`); left out = the record keeps its own.
		birth_place: z.string("Μη έγκυρος τόπος γέννησης").trim().max(80, tooLong(80)).optional(),
		telephone: z.string("Μη έγκυρο τηλέφωνο").trim().max(20, tooLong(20)),
		cellphone: requiredText("Συμπληρώστε το κινητό τηλέφωνο", 20),
		email: z.email("Μη έγκυρο email").max(80, tooLong(80)),
		road: requiredText("Συμπληρώστε την οδό", 80),
		region: requiredText("Συμπληρώστε την περιοχή", 80),
		class_id: z.union([z.literal(0), z.literal(1), z.literal(2)], { message: "Μη έγκυρο τμήμα" }),
		class_year: requiredText("Επιλέξτε έτος φοίτησης", 40),
		registration_year: z_PublicSchoolYear,
	})
	// Only the class years the form offers for that department.
	.superRefine((value, ctx) => {
		if (!classYearsByMusicType[MusicTypeArr[value.class_id]].includes(value.class_year)) {
			ctx.addIssue({ code: "custom", path: ["class_year"], message: "Μη έγκυρο έτος φοίτησης για το τμήμα" });
		}
	});

const z_InsertResponse = z.object({ insertId: z.number().int().min(0, "Μη έγκυρο insertId") });

/** Fee preview of a pupil-year, optionally with one enrollment as it is being edited (or added). */
const z_FeePreview = z.object({
	pupil_id: z.number().int().min(1, "Μη έγκυρο pupil_id"),
	registration_year: z.string().min(1, "Μη έγκυρο έτος εγγραφής"),
	draft: z
		.object({
			/** The enrollment being edited; omitted for a new one. */
			id: z.number().int().min(1, "Μη έγκυρο id").optional(),
			class_id: z.union([z.literal(0), z.literal(1), z.literal(2)], { message: "Μη έγκυρη μουσική" }),
			class_year: z.string("Μη έγκυρο έτος τάξης"),
			teacher_id: z.number().int().min(-1, "Μη έγκυρος καθηγητής"),
			evaluation: z.union([z.boolean(), z.literal(0), z.literal(1)]).transform((v) => v === true || v === 1),
		})
		.optional(),
});

const z_FeePreviewRow = z.object({
	/** Enrollment id; 0 for a new (not yet saved) draft. */
	id: z.number().int().min(0),
	class_id: z.number().int(),
	class_year: z.string(),
	evaluation: z.boolean(),
	fee_catalog_id: z.number().int().nullable(),
	fee_manual: z.boolean(),
	/** 0-based position in the discount order (Byz → Trad → Eur, then id). */
	position: z.number().int().min(0),
	/** 1 for the first enrollment, else the pinned catalog's multi_enrollment_factor (null when unpinned). */
	factor: z.number().nullable(),
	fee_base: z.number().int().nullable(),
	evaluation_fee: z.number().int(),
	/** The catalog price (round(fee_base × factor) + evaluation_fee); null when no catalog is pinned. */
	catalog_total: z.number().int().nullable(),
	/** What the row owes: the manual / stored total when manual or unpinned, else `catalog_total`. */
	total_payment: z.number().int(),
});
/** «Εξόφληση όλων» of a pupil-year. */
const z_SettleYear = z.object({
	pupil_id: z.number().int().min(1, "Μη έγκυρο pupil_id"),
	registration_year: z.string().regex(/^\d{4}-\d{4}$/, "Μη έγκυρο σχολικό έτος"),
	payment_date: z.number().int().min(0, "Μη έγκυρη ημερομηνία πληρωμής"),
});
const z_SettleYearResponse = z.object({ updated: z.array(z.number().int()) });
const z_DashboardSummary = z.object({
	school_year: z.string(),
	needs_review: z.number().int(),
	owing: z.object({ enrollments: z.number().int(), pupils: z.number().int(), amount: z.number() }),
	new_online: z.number().int(),
	/** «Δηλώσεις ενδιαφέροντος» still stored (nobody has deleted them yet). */
	interest: z.number().int(),
});
const z_DashboardYears = z.object({
	/** The current school year ("2026-2027"), the last entry of `years`. */
	school_year: z.string(),
	/** Enrollments dated this week (from Monday) / this month, Greek time. */
	week: z.number().int(),
	month: z.number().int(),
	/** Every school year from the first one on record to the current one, oldest first. */
	years: z.array(
		z.object({
			school_year: z.string(),
			total: z.number().int(),
			/** Enrollments per music type, indexed by `class_id` (0 Βυζαντινή, 1 Παραδοσιακή, 2 Ευρωπαϊκή). */
			by_class: z.array(z.number().int()),
			/** Enrollments that year had by today's calendar date (`sameDayCutoff`); the whole year so far for the current one. */
			to_date: z.number().int(),
		}),
	),
});

/** Removes a pupil from the Μαθητολόγιο, with all their enrollments. */
const z_PupilDelete = z.object({
	id: z.number().int().min(1, "Μη έγκυρο id"),
	/** Also remove the pupil's email from the newsletter (kept when another pupil still uses it). */
	unsubscribe: z.boolean().optional(),
});
const z_PupilDeleteResponse = z.object({ enrollments: z.number().int(), unsubscribed: z.boolean() });
const z_FeePreviewResponse = z.object({
	/** The active catalog of the school year (what a new enrollment would pin), or null. */
	active_catalog_id: z.number().int().nullable(),
	rows: z.array(z_FeePreviewRow),
});

/** Maps the public form's / older clients' «Υπό Κατάταξη» class year onto the evaluation status. */
function evaluationOf(classYear: string, evaluation: boolean | undefined, fallback: boolean): { evaluation: boolean; class_year: string } {
	if (isEvaluationClassYear(classYear)) return { evaluation: true, class_year: "" };
	return { evaluation: evaluation ?? fallback, class_year: classYear };
}

/** Stand-in id of a not-yet-saved enrollment in a fee preview: sorts after every real one. */
const DRAFT_ID = Number.MAX_SAFE_INTEGER;

type EnrollmentDraft = { id: number } & Partial<Pick<FeeEnrollmentRow, "class_id" | "class_year" | "teacher_id" | "fee_catalog_id">> & { evaluation?: boolean };

/**
 * The catalog price enrollment `draft.id` would get in `pair`'s year with the `draft` fields applied (an
 * enrollment moving in from another school year included); undefined when it has no usable pinned catalog.
 */
async function computedTotal(pair: PupilYear, draft: EnrollmentDraft): Promise<number | undefined> {
	let rows = await loadPupilYear(pair);
	let target = rows.find((row) => row.id === draft.id);
	if (!target) {
		[target] = await executeQuery<FeeEnrollmentRow>(
			"SELECT id, pupil_id, registration_year, class_id, class_year, teacher_id, evaluation, fee_catalog_id, fee_manual, fee_base, evaluation_fee, total_payment FROM pupil_enrollments WHERE id = ?",
			[draft.id],
		);
		if (!target) return undefined;
	}
	const { id, evaluation, ...fields } = draft;
	const edited = { ...target, ...fields, ...(evaluation === undefined ? {} : { evaluation: evaluation ? 1 : 0 }), fee_manual: 0 };
	rows = [...rows.filter((row) => row.id !== id), edited];
	const catalogs = await loadCatalogs(rows.map((row) => row.fee_catalog_id));
	return computeYearFees(rows, catalogs).find((fee) => fee.id === id)?.total_payment;
}

/**
 * Recalculates after a write that already happened: a failure is logged, not thrown, so a retried request
 * cannot duplicate the enrollment and a delete still finishes its other steps (the next write of that
 * pupil-year recalculates again).
 */
async function recalculateAfterInsert(pairs: PupilYear[]) {
	try {
		await recalculatePupilYears(pairs);
	} catch (error) {
		console.error("[fees] recalculation failed:", error);
	}
}

/**
 * The public form's teacher and instrument must be the chosen department's (`lib/pupils/registrationChoice.ts`): a 400
 * whose `details` name the field, as the request validation's do.
 */
async function assertRegistrationChoice(choice: RegistrationChoice): Promise<void> {
	const [teacherRows, [instrument]] = await Promise.all([
		choice.teacher_id === NO_TEACHER
			? Promise.resolve([])
			: executeQuery<{ former: number; class_id: number | null }>(
					"SELECT t.former, c.class_id FROM teachers t LEFT JOIN teacher_classes c ON c.teacher_id = t.id WHERE t.id = ?",
					[choice.teacher_id],
				),
		choice.class_id === 0 ? Promise.resolve([]) : executeQuery<{ type: string }>("SELECT type FROM instruments WHERE id = ?", [choice.instrument_id]),
	]);
	const issues = registrationChoiceIssues(choice, {
		teacher: teacherRows.length
			? { former: !!teacherRows[0].former, classIds: teacherRows.flatMap((row) => (row.class_id === null ? [] : [row.class_id])) }
			: null,
		instrumentType: instrument?.type ?? null,
	});
	const messages = Object.values(issues);
	if (!messages.length) return;
	const properties = Object.fromEntries(Object.entries(issues).map(([field, message]) => [field, { errors: [message] }]));
	throw APIError.badRequest(messages.join(" "), { errors: [], properties });
}

/** A fresh identity token for the pupil the form just wrote (`Pupils.post`); null if it cannot be signed (no SECRET). */
async function identityTokenOf(pupilId: number): Promise<string | null> {
	try {
		return await sealPupilIdentity(pupilId, getEnv().SECRET ?? "");
	} catch (error) {
		console.error("[pupils] identity token not issued:", error);
		return null;
	}
}

/**
 * Returning-student identification on the public registration form (`Pupils.identify`): the ΑΜ, or the first name +
 * surname for a family that does not remember it, plus ONE proof — the ΑΜΚΑ, or a phone number on file for a pupil who
 * has no ΑΜΚΑ (rules in `lib/pupils/identify.ts`).
 */
const proofField = z.string("Συμπληρώστε τον ΑΜΚΑ ή το τηλέφωνο").trim().min(1, "Συμπληρώστε τον ΑΜΚΑ ή το τηλέφωνο").max(20, "Μη έγκυρος ΑΜΚΑ ή τηλέφωνο");
const z_PupilIdentify = z.discriminatedUnion("by", [
	z.object({
		by: z.literal("am"),
		am: z.number("Μη έγκυρος Αριθμός Μητρώου Μαθητού").int().min(1, "Μη έγκυρος Αριθμός Μητρώου Μαθητού").max(9999, "Μη έγκυρος Αριθμός Μητρώου Μαθητού"),
		proof: proofField,
	}),
	z.object({
		by: z.literal("name"),
		first_name: z.string().trim().min(1, "Συμπληρώστε το όνομα").max(80),
		last_name: z.string().trim().min(1, "Συμπληρώστε το επώνυμο").max(80),
		proof: proofField,
	}),
]);

/**
 * What the form gets back for an identified pupil — only what it pre-fills (never review notes, fees or the permanent
 * link). `token` is the proof `Pupils.post` takes instead of ΑΜ + ΑΜΚΑ (`lib/pupils/identityToken.server.ts`). `amka`
 * is the ΑΜΚΑ the family gave (or the `?regid` link holds), "" when the form must ask for it.
 */
const z_PupilIdentity = z.object({
	token: z.string(),
	am: z.string(),
	amka: z.string(),
	last_class_id: z.number().int().nullable(),
	pupil: z_Pupils.pick({
		first_name: true,
		last_name: true,
		fathers_name: true,
		birth_date: true,
		birth_place: true,
		road: true,
		number: true,
		tk: true,
		region: true,
		telephone: true,
		cellphone: true,
		email: true,
		media_consent: true,
	}),
});
type PupilIdentity = z.infer<typeof z_PupilIdentity>;

/** The answer for an identified pupil: their pre-fill fields, the latest department they enrolled in, a fresh token. */
async function identityOf(pupil: Pupils, amka: string): Promise<PupilIdentity> {
	const [latest] = await executeQuery<{ class_id: number }>(
		"SELECT class_id FROM pupil_enrollments WHERE pupil_id = ? ORDER BY registration_year DESC, date DESC LIMIT 1",
		[pupil.id],
	);
	const { first_name, last_name, fathers_name, birth_date, road, number, tk, region, telephone, cellphone, email, media_consent } = pupil;
	return {
		token: await sealPupilIdentity(pupil.id, getEnv().SECRET ?? ""),
		am: pupil.am === null ? "" : String(pupil.am),
		amka,
		last_class_id: latest?.class_id ?? null,
		pupil: {
			first_name,
			last_name,
			fathers_name,
			birth_date,
			birth_place: pupil.birth_place ?? "",
			road,
			number,
			tk,
			region,
			telephone,
			cellphone,
			email,
			media_consent,
		},
	};
}

const SECRETARIAT_HINT = "Αν δεν τα θυμάστε, επικοινωνήστε με τη Γραμματεία της Σχολής.";

/** A failed identification by ΑΜ: what to try next, the same for every reason (see `Pupils.identify`). */
const AM_LOOKUP_MISS = {
	amka: `Ο Αριθμός Μητρώου Μαθητού και ο ΑΜΚΑ δεν αντιστοιχούν σε μαθητή της Σχολής. Αν δεν είχατε δηλώσει ΑΜΚΑ σε προηγούμενη εγγραφή, συμπληρώστε το τηλέφωνο που είχατε δηλώσει. ${SECRETARIAT_HINT}`,
	phone: `Ο Αριθμός Μητρώου Μαθητού και το τηλέφωνο δεν αντιστοιχούν σε μαθητή της Σχολής. Αν έχετε δηλώσει ΑΜΚΑ σε προηγούμενη εγγραφή, ο μαθητής βρίσκεται με τον ΑΜΚΑ: συμπληρώστε τον αντί για το τηλέφωνο. ${SECRETARIAT_HINT}`,
} as const;

/** «Μαθητής ΑΜ 706» / «μαθητής 000-Ο12»: how a review note names another pupil. */
const pupilLabel = (pupil: Pick<Pupils, "am" | "orphan_code" | "id">) =>
	pupil.am !== null ? `ΑΜ ${pupil.am}` : pupil.orphan_code ? pupil.orphan_code : `#${pupil.id}`;
const appendNote = (note: string, line: string) => (note ? `${note}; ${line}` : line);

// ---- Helpers ----

type PupilProof = Pick<Pupils, "amka" | "last_name" | "birth_date">;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whether a public form submission may update an existing pupil: the ΑΜΚΑ must match.
 * Records kept without an ΑΜΚΑ (2023-24 did not require one) are matched on surname +
 * birth date instead; that submission stores the ΑΜΚΑ, so later ones need it too.
 * (Birth dates are compared within a day and a half to absorb timezone offsets.)
 */
function canUpdatePupil(pupil: PupilProof, body: Pick<Pupils, "amka" | "last_name" | "birth_date">): boolean {
	if (pupil.amka) return pupil.amka === body.amka;
	const sameSurname = normalizeKey(pupil.last_name) === normalizeKey(body.last_name);
	const sameBirthDate = Math.abs(Number(pupil.birth_date) - Number(body.birth_date)) < 1.5 * DAY_MS;
	return sameSurname && sameBirthDate;
}

/**
 * ΑΜ from here up are test fixtures (`tests/localDb.ts` hands out 9000-9999): a real pupil never gets one, and the next
 * real ΑΜ is counted below them.
 */
const TEST_AM_FLOOR = 9000;

/**
 * The next ΑΜ: the lowest free one, so a number a new pupil gave back (`releaseAmOfUnfinished`) goes to the next new
 * pupil and the register has no gaps; with none free, one above the highest. One parameter: `TEST_AM_FLOOR`. Uses the
 * unique index on `am` (each candidate is the ΑΜ after an existing one).
 */
const NEXT_AM_SQL = `CASE WHEN NOT EXISTS (SELECT 1 FROM pupils WHERE am = 1) THEN 1
	ELSE (SELECT MIN(p.am) + 1 FROM pupils p WHERE p.am < ?1 AND NOT EXISTS (SELECT 1 FROM pupils q WHERE q.am = p.am + 1)) END`;

/** A new pupil's row (`values` of `insertWithNextAm`, or `Pupils.create` with a typed ΑΜ). */
const INSERT_PUPIL = `INSERT INTO pupils (am, orphan_code, first_name, last_name, fathers_name, birth_date, road, number, tk, region, telephone, cellphone, email, amka, registration_url, needs_review, review_note, created_at, updated_at, media_consent, media_consent_at, stopped_year, transfer_year, transfer_from, birth_place) VALUES (???)`;

/**
 * Runs `write`, a batch that numbers a pupil with `NEXT_AM_SQL`, again when two registrations at the same moment picked
 * the same ΑΜ: the unique index refuses the second batch as a whole (nothing of it is written), which then tries again.
 */
async function retryOnTakenAm<T>(write: () => Promise<T>): Promise<T> {
	for (let attempt = 0; ; attempt++) {
		try {
			return await write();
		} catch (error) {
			if (attempt >= 2 || !/UNIQUE/i.test(String(error))) throw error;
		}
	}
}

/**
 * Inserts a new pupil under the next ΑΜ (`NEXT_AM_SQL`): every new pupil, from the public form or «Νέος μαθητής», is
 * numbered at once (owner's decision, 2026-11), never by the secretariat. `values` gets the ΑΜ; `after` (the form's
 * enrollment) goes into the same batch and finds the pupil by that ΑΜ, so a pupil is never written without it.
 */
async function insertWithNextAm(
	values: (am: number) => Record<string, unknown>,
	after: (am: number) => BatchStatement[] = () => [],
): Promise<{ insertId: number; am: number; results: BatchResult[] }> {
	return retryOnTakenAm(async () => {
		const [{ next }] = await executeQuery<{ next: number }>(`SELECT ${NEXT_AM_SQL} AS next`, [TEST_AM_FLOOR]);
		const results = await executeBatch([[INSERT_PUPIL, values(next)], ...after(next)]);
		return { insertId: results[0].insertId, am: next, results };
	});
}

/**
 * A pupil marked «Διέκοψε» who enrolls in a later year came back: the mark goes. (An enrollment added for an earlier
 * year, e.g. filling in history, leaves it.) A statement for the enrollment's batch.
 */
const clearStoppedOnReturn = (pupilId: number, year: string): BatchStatement => [
	"UPDATE pupils SET stopped_year = '' WHERE id = ? AND stopped_year <> '' AND stopped_year < ?",
	[pupilId, year],
];

/**
 * Gives an existing pupil without ΑΜ the next ΑΜ when they enroll (the form or «Νέα εγγραφή»): a record from before
 * automatic numbering, or a pupil whose ΑΜ was given back. Clears the «000-Ο…» code. One statement, so the number is
 * read and written together; it goes into the enrollment's batch, run through `retryOnTakenAm`.
 */
const assignNextAm = (pupilId: number): BatchStatement => [
	`UPDATE pupils SET am = (${NEXT_AM_SQL}), orphan_code = '', split_from_am = NULL WHERE id = ?2 AND am IS NULL`,
	[TEST_AM_FLOOR, pupilId],
];

/** Keeps the `total_enrollments` counter equal to the rows, inside the batch that adds or removes enrollments. */
const RECOUNT_ENROLLMENTS: BatchStatement = ["UPDATE total_enrollments SET amount = (SELECT COUNT(*) FROM pupil_enrollments)"];

/**
 * A new pupil who did not complete the registration gives the ΑΜ back: when the secretariat deletes a pupil's
 * enrollments and none is left, and all the deleted ones were of the current school year or later (a pupil with any
 * history keeps the ΑΜ, which the school's register already lists), the ΑΜ is freed for the next new pupil
 * (`NEXT_AM_SQL`) and the pupil is flagged with a note. Deleting the pupil frees it too.
 */
async function releaseAmOfUnfinished(T: Transaction, deleted: { pupil_id: number; registration_year: string }[]) {
	const current = schoolYearOf(currentSchoolYearStart());
	const byPupil = new Map<number, string[]>();
	for (const { pupil_id, registration_year } of deleted) (byPupil.get(pupil_id) ?? byPupil.set(pupil_id, []).get(pupil_id)!).push(registration_year);
	for (const [pupilId, years] of byPupil) {
		if (years.some((year) => year < current)) continue;
		const [pupil] = await T.executeQuery<Pick<Pupils, "am" | "review_note"> & { remaining: number }>(
			"SELECT am, review_note, (SELECT COUNT(*) FROM pupil_enrollments WHERE pupil_id = pupils.id) AS remaining FROM pupils WHERE id = ?",
			[pupilId],
		);
		if (!pupil || pupil.am === null || pupil.remaining > 0) continue;
		await T.executeQuery("UPDATE pupils SET am = NULL, needs_review = 1, review_note = ? WHERE id = ?", [
			appendNote(pupil.review_note, `Το ΑΜ ${pupil.am} δόθηκε πίσω: η εγγραφή δεν ολοκληρώθηκε (θα πάρει νέο ΑΜ αν εγγραφεί ξανά)`),
			pupilId,
		]);
	}
}

/** Whether a public "new student" submission is the pupil who already holds that ΑΜΚΑ: same surname and birth date too. */
function sameSurnameAndBirth(pupil: Pick<Pupils, "last_name" | "birth_date">, body: Pick<Pupils, "last_name" | "birth_date">): boolean {
	return normalizeKey(pupil.last_name) === normalizeKey(body.last_name) && Math.abs(Number(pupil.birth_date) - Number(body.birth_date)) < 1.5 * DAY_MS;
}

type PupilRow = Pupils & { needs_review: 0 | 1 | boolean };
type EnrollmentRow = PupilEnrollments & { pass: 0 | 1 | boolean; evaluation: 0 | 1 | boolean; fee_manual: 0 | 1 | boolean; payment_date: number | null };

/**
 * The wire shape the admin table / exports / PDF worker expect: the legacy
 * `registrations` row, now assembled from the pupil + its enrollment.
 */
function toJoined(enrollment: EnrollmentRow, pupil: PupilRow): JoinedEnrollments {
	const am = pupil.am === null || pupil.am === undefined ? normalizeText(pupil.orphan_code) : String(pupil.am);
	return {
		id: enrollment.id,
		pupil_id: pupil.id,
		am,
		orphan_code: normalizeText(pupil.orphan_code),
		split_from_am: pupil.split_from_am ?? null,
		last_name: pupil.last_name,
		first_name: pupil.first_name,
		fathers_name: pupil.fathers_name,
		birth_date: pupil.birth_date,
		road: pupil.road,
		number: pupil.number,
		tk: pupil.tk,
		region: pupil.region,
		telephone: pupil.telephone,
		cellphone: pupil.cellphone,
		email: pupil.email,
		amka: pupil.amka,
		registration_url: pupil.registration_url,
		needs_review: pupil.needs_review ? true : false,
		registration_year: enrollment.registration_year,
		class_year: enrollment.class_year,
		class_id: enrollment.class_id,
		teacher_id: enrollment.teacher_id,
		instrument_id: enrollment.instrument_id,
		date: enrollment.date,
		payment_amount: enrollment.payment_amount,
		total_payment: enrollment.total_payment,
		payment_date: enrollment.payment_date ?? undefined,
		pass: enrollment.pass ? true : false,
		evaluation: enrollment.evaluation ? true : false,
		fee_catalog_id: enrollment.fee_catalog_id ?? null,
		fee_base: enrollment.fee_base ?? null,
		evaluation_fee: enrollment.evaluation_fee ?? 0,
		fee_manual: enrollment.fee_manual ? true : false,
	};
}

const JOINED_SELECT = `SELECT e.id AS id, e.pupil_id AS pupil_id, e.registration_year AS registration_year,
	e.class_year AS class_year, e.class_id AS class_id, e.teacher_id AS teacher_id, e.instrument_id AS instrument_id,
	e.date AS date, e.payment_amount AS payment_amount, e.total_payment AS total_payment, e.payment_date AS payment_date,
	e.pass AS pass, e.evaluation AS evaluation, e.fee_catalog_id AS fee_catalog_id, e.fee_base AS fee_base,
	e.evaluation_fee AS evaluation_fee, e.fee_manual AS fee_manual,
	p.am AS am, p.orphan_code AS orphan_code, p.split_from_am AS split_from_am, p.last_name AS last_name,
	p.first_name AS first_name, p.fathers_name AS fathers_name, p.birth_date AS birth_date, p.road AS road,
	p.number AS number, p.tk AS tk, p.region AS region, p.telephone AS telephone, p.cellphone AS cellphone,
	p.email AS email, p.amka AS amka, p.registration_url AS registration_url, p.needs_review AS needs_review
	FROM pupil_enrollments e JOIN pupils p ON p.id = e.pupil_id`;

/**
 * One JOINED_SELECT row viewed as its enrollment and its pupil. The row's `id` is the ENROLLMENT id
 * (`e.id AS id`), so the pupil view takes its id from `pupil_id` — reading `pupil.id` off the raw row
 * handed the enrollment id to the admin editor, which then updated whichever pupil had that id.
 */
function splitJoined(row: Record<string, unknown>): { enrollment: EnrollmentRow; pupil: PupilRow } {
	return { enrollment: row as unknown as EnrollmentRow, pupil: { ...row, id: row.pupil_id } as unknown as PupilRow };
}

export const pupilsRoutes = {
	// ---------------------------------------------------------------------
	// Μαθητολόγιο search (server-side, paginated): one chosen field (ΑΜ or name by default), ranked — see lib/pupils/search.ts
	// ---------------------------------------------------------------------
	search: new APIServer(
		{ method: "POST", path: "/pupils/search", schema: z_Search, responseSchema: z_PupilSearchResponse },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async () => {
				const { query, field = "am_name", needs_review, status, page = 0, pageSize = 50 } = body;
				let { class_id } = body;
				const text = query.trim();
				// «Τμήμα»: the query is the music type's class_id ('0' | '1' | '2'); anything else finds nobody
				if (field === "music_type" && text) {
					if (!/^[012]$/.test(text)) return { rows: [], total: 0, page, pageSize };
					class_id = Number(text) as 0 | 1 | 2;
				}

				let pupils = await executeQuery<Pupils>(`SELECT * FROM pupils`);
				// Pupils matched through an enrollment: a filter for «Καθηγητής» / «Όργανο», a lower-ranked match for «Όλα τα πεδία».
				let enrolled: Set<number> | undefined;
				if ((field === "teacher" || field === "instrument" || field === "all") && text) {
					const enrollments = await executeQuery<{ pupil_id: number; teacher_id: number; instrument_id: number; class_id: number }>(
						`SELECT DISTINCT pupil_id, teacher_id, instrument_id, class_id FROM pupil_enrollments`,
					);
					const teachers = () => executeQuery<{ id: number; name: string }>(`SELECT id, fullname AS name FROM teachers`);
					const instruments = () => executeQuery<{ id: number; name: string }>(`SELECT id, name FROM instruments`);
					if (field === "all") {
						enrolled = new Set([
							...(enrolledPupilIds("teacher", text, enrollments, await teachers()) ?? []),
							...(enrolledPupilIds("instrument", text, enrollments, await instruments()) ?? []),
							...(enrolledPupilIds("music_type", text, enrollments, MUSIC_TYPE_NAMES) ?? []),
						]);
					} else {
						const ids = enrolledPupilIds(field, text, enrollments, field === "teacher" ? await teachers() : await instruments());
						if (ids) pupils = pupils.filter((pupil) => ids.has(pupil.id));
					}
				}
				const summary = await executeQuery<{ pupil_id: number; enrollment_count: number; last_year: string; music_types: string }>(
					`SELECT pupil_id, COUNT(*) AS enrollment_count, MAX(registration_year) AS last_year,
					GROUP_CONCAT(DISTINCT class_id) AS music_types
				 FROM pupil_enrollments GROUP BY pupil_id`,
				);
				const byPupil = new Map(summary.map((row) => [row.pupil_id, row]));

				let rows = rankPupils(pupils, field === "music_type" ? "" : query, field, enrolled).map((pupil) => {
					const stats = byPupil.get(pupil.id);
					return {
						id: pupil.id,
						am: pupil.am,
						orphan_code: pupil.orphan_code,
						split_from_am: pupil.split_from_am,
						first_name: pupil.first_name,
						last_name: pupil.last_name,
						fathers_name: pupil.fathers_name,
						birth_date: pupil.birth_date,
						telephone: pupil.telephone,
						cellphone: pupil.cellphone,
						email: pupil.email,
						amka: pupil.amka,
						needs_review: pupil.needs_review ? true : false,
						stopped_year: pupil.stopped_year ?? "",
						transfer_year: pupil.transfer_year ?? "",
						enrollment_count: stats?.enrollment_count ?? 0,
						last_registration_year: stats?.last_year ?? "",
						music_types: stats?.music_types ?? "",
					};
				});

				if (class_id !== undefined) {
					rows = rows.filter((row) => row.music_types.split(",").includes(String(class_id)));
				}
				if (needs_review) rows = rows.filter((row) => row.needs_review);
				if (status === "stopped") rows = rows.filter((row) => row.stopped_year);
				if (status === "transfer") rows = rows.filter((row) => row.transfer_year);

				const total = rows.length;
				const start = page * pageSize;
				const pageRows = rows.slice(start, start + pageSize);
				return { rows: pageRows, total, page, pageSize };
			}, "Σφάλμα κατά την αναζήτηση μαθητών"),
	),

	// ---------------------------------------------------------------------
	// One pupil + full history
	// ---------------------------------------------------------------------
	get: new APIServer({ method: "POST", path: "/pupils/[id:number]", responseSchema: z_PupilWithEnrollments }, [authenticateMiddleware], ({ params }) =>
		handlerResult(async () => {
			const { id } = params;
			const [pupil] = await executeQuery<Pupils>("SELECT * FROM pupils WHERE id = ?", [id]);
			if (!pupil) throw APIError.notFound("Ο μαθητής δεν βρέθηκε");
			const enrollments = await executeQuery<PupilEnrollments>(
				`SELECT * FROM pupil_enrollments WHERE pupil_id = ? ORDER BY registration_year DESC, class_id ASC, instrument_id ASC`,
				[id],
			);
			return { pupil, enrollments };
		}, "Σφάλμα κατά την ανάκτηση του μαθητή"),
	),

	// ---------------------------------------------------------------------
	// Pupil writes
	// ---------------------------------------------------------------------
	update: new APIServer({ method: "PUT", path: "/pupils", schema: z_PupilUpdate }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async (T) => {
			const { id, ...fields } = body;
			const [pupil] = await executeQuery<{ id: number }>("SELECT id FROM pupils WHERE id = ?", [id]);
			if (!pupil) throw APIError.notFound("Ο μαθητής δεν βρέθηκε");
			const columns = Object.keys(fields);
			if (columns.length === 0) return "Δεν υπάρχουν αλλαγές";
			// The unique indexes (am, registration_url) would otherwise surface as a raw 500.
			if (fields.am != null) {
				const [holder] = await executeQuery<Pick<Pupils, "id" | "last_name" | "first_name">>(
					"SELECT id, last_name, first_name FROM pupils WHERE am = ? AND id <> ?",
					[fields.am, id],
				);
				if (holder) {
					throw APIError.conflict(`Ο ΑΜ ${fields.am} ανήκει ήδη σε άλλον μαθητή: ${holder.last_name} ${holder.first_name} (id ${holder.id})`);
				}
			}
			if (fields.registration_url) {
				const [holder] = await executeQuery<{ id: number }>("SELECT id FROM pupils WHERE registration_url = ? AND id <> ?", [
					fields.registration_url,
					id,
				]);
				if (holder) throw APIError.conflict(`Ο σύνδεσμος εγγραφής χρησιμοποιείται ήδη από άλλον μαθητή (id ${holder.id})`);
			}
			const values = columns.map((column) => (fields as Record<string, unknown>)[column]);
			// The edit form sends no needs_review: re-derive it from the new ΑΜ and note, so a
			// pupil who got a ΑΜ and an emptied «Σημείωση ελέγχου» leaves the review list.
			const assignments = columns.map((column) => `${column} = ?`);
			// A changed photo/video answer is dated (the old value is what the SET expressions read).
			if (fields.media_consent !== undefined) {
				assignments.push("media_consent_at = CASE WHEN media_consent IS ? THEN media_consent_at WHEN ? IS NULL THEN NULL ELSE ? END");
				values.push(fields.media_consent, fields.media_consent, Date.now());
			}
			if (fields.needs_review === undefined && (fields.am !== undefined || fields.review_note !== undefined)) {
				const am = fields.am !== undefined ? "?" : "am";
				const note = fields.review_note !== undefined ? "?" : "review_note";
				assignments.push(`needs_review = CASE WHEN ${am} IS NULL OR ${note} <> '' THEN 1 ELSE 0 END`);
				if (fields.am !== undefined) values.push(fields.am);
				if (fields.review_note !== undefined) values.push(fields.review_note);
			}
			await T.executeQuery(`UPDATE pupils SET ${assignments.join(", ")}, updated_at = CAST(strftime('%s','now') AS INTEGER) * 1000 WHERE id = ?`, [
				...values,
				id,
			]);
			return "Επιτυχής ενημέρωση μαθητή";
		}, "Σφάλμα κατά την ενημέρωση του μαθητή"),
	),

	/**
	 * A pupil added by hand in the Μαθητολόγιο — by the secretariat, also to fill in the years before the online
	 * register (their enrollments are then added with `enroll`). Without an ΑΜ the pupil gets the next one
	 * (`insertWithNextAm`), like a new pupil from the public form. An ΑΜ or ΑΜΚΑ that another pupil already has is
	 * refused (409), so the register gets no duplicates.
	 */
	create: new APIServer(
		{ method: "POST", path: "/pupils/create", schema: z_PupilCreate, responseSchema: z.object({ id: z.number().int(), am: z.number().int() }) },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async (T) => {
				const am = body.am ?? null;
				if (am !== null) {
					const [holder] = await executeQuery<Pick<Pupils, "id" | "last_name" | "first_name">>(
						"SELECT id, last_name, first_name FROM pupils WHERE am = ?",
						[am],
					);
					if (holder) throw APIError.conflict(`Ο ΑΜ ${am} ανήκει ήδη στον μαθητή ${holder.last_name} ${holder.first_name}`);
				}
				const amka = body.amka ?? "";
				if (amka) {
					const [holder] = await executeQuery<Pick<Pupils, "am" | "orphan_code" | "last_name" | "first_name">>(
						"SELECT am, orphan_code, last_name, first_name FROM pupils WHERE amka = ? LIMIT 1",
						[amka],
					);
					if (holder) {
						const code = holder.am ?? holder.orphan_code;
						throw APIError.conflict(`Ο ΑΜΚΑ ανήκει ήδη στον μαθητή ${holder.last_name} ${holder.first_name}${code ? ` (ΑΜ ${code})` : ""}`);
					}
				}
				const now = Date.now();
				const note = (body.review_note ?? "").trim();
				const row = (number: number) => ({
					am: number,
					orphan_code: "",
					first_name: body.first_name,
					last_name: body.last_name,
					fathers_name: body.fathers_name ?? "",
					birth_date: body.birth_date ?? 0,
					road: body.road ?? "",
					number: body.number ?? 0,
					tk: body.tk ?? 0,
					region: body.region ?? "",
					telephone: body.telephone || "-",
					cellphone: body.cellphone ?? "",
					email: body.email ?? "",
					amka,
					registration_url: R.string(32),
					// Same rule as `update`: in the review list while it has a note.
					needs_review: note ? 1 : 0,
					review_note: note,
					created_at: now,
					updated_at: now,
					media_consent: body.media_consent ?? null,
					media_consent_at: body.media_consent == null ? null : now,
					// «Διέκοψε» / «Μετεγγραφή» in the same row: never a pupil saved without them.
					stopped_year: body.stopped_year ?? "",
					transfer_year: body.transfer_year ?? "",
					transfer_from: body.transfer_from ?? "",
					// Last: INSERT_PUPIL's column order.
					birth_place: body.birth_place ?? "",
				});
				const { insertId, am: given } =
					am !== null ? { insertId: (await T.executeQuery(INSERT_PUPIL, row(am))).insertId, am } : await insertWithNextAm(row);
				return { id: insertId, am: given };
			}, "Σφάλμα κατά την προσθήκη του μαθητή"),
	),

	/**
	 * Deletes a pupil and everything that hangs off them: the enrollment history (fees and payments
	 * live on those rows), the `total_enrollments` counter share and — with `unsubscribe` — the
	 * newsletter subscription of their email, unless another pupil still uses that address. One
	 * `db.batch`, so a failure leaves the pupil untouched (D1 has no rollback). Their permanent
	 * re-registration link stops working.
	 */
	delete: new APIServer(
		{ method: "DELETE", path: "/pupils", schema: z_PupilDelete, responseSchema: z_PupilDeleteResponse },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async () => {
				const { id, unsubscribe = false } = body;
				const [pupil] = await executeQuery<Pick<Pupils, "id" | "email">>("SELECT id, email FROM pupils WHERE id = ?", [id]);
				if (!pupil) throw APIError.notFound("Ο μαθητής δεν βρέθηκε");

				const statements: [string, unknown[]][] = [
					// Before the enrollments go, so the subquery still counts them.
					["UPDATE total_enrollments SET amount = amount - (SELECT COUNT(*) FROM pupil_enrollments WHERE pupil_id = ?)", [id]],
					["DELETE FROM pupil_enrollments WHERE pupil_id = ?", [id]],
					["DELETE FROM pupils WHERE id = ?", [id]],
				];
				const email = pupil.email.trim();
				if (unsubscribe && email) {
					// After the pupil row is gone: any pupil left with this address keeps the subscription.
					statements.push([
						// Every spelling of the address (some are stored twice with different capitals).
						"DELETE FROM email_subscriptions WHERE LOWER(TRIM(email)) = LOWER(?) AND NOT EXISTS (SELECT 1 FROM pupils WHERE LOWER(TRIM(email)) = LOWER(?))",
						[email, email],
					]);
				}

				const db = getDb();
				const results = await db.batch(statements.map(([sql, args]) => db.prepare(sql).bind(...args)));
				for (const [sql, args] of statements) await logQuery(sql, args);
				return { enrollments: results[1].meta.changes ?? 0, unsubscribed: (results[3]?.meta.changes ?? 0) > 0 };
			}, "Σφάλμα κατά τη διαγραφή του μαθητή"),
	),

	/**
	 * Public registration form (NO auth). Finds the pupil through the identity token (or, for a new
	 * student, by ΑΜΚΑ) — or creates one with the next ΑΜ — then appends the enrollment. This is the only
	 * unauthenticated write in the group, mirroring the old Registrations.post.
	 */
	post: new APIServer(
		{
			method: "POST",
			path: "/pupils",
			schema: z_PupilPost,
			// `am`: the pupil's ΑΜ (a new pupil's is given here), which the form shows; null only for a pupil from before
			// automatic numbering who still has none. `token`: a fresh identity token (as `identify` gives) for that pupil,
			// so the form can register them in another department without a second pupil; null if it cannot be signed.
			// `insertId` is the enrollment: an existing one when this pupil already has it (a second press, a retry).
			responseSchema: z.object({
				insertId: z.number().int(),
				pupilId: z.number().int(),
				am: z.number().int().nullable(),
				token: z.string().nullable(),
			}),
		},
		[rateLimitMiddleware("registration")],
		async ({ body, env }) => {
			// This route is public: a returning pupil is reached ONLY through the identification (Pupils.identify or the
			// ?regid link), whose token is the proof. The `am` field is ignored: a typed ΑΜ used to pick the pupil with a
			// weaker check (a placeholder ΑΜΚΑ, or surname + birth date for records without one) and could take any free
			// number, including register numbers kept for people not yet in the database.
			let identifiedId: number | null = null;
			if (body.identity !== undefined) {
				identifiedId = await openPupilIdentity(body.identity, getEnv().SECRET ?? "");
				if (identifiedId === null) {
					throw APIError.gone("Η ταυτοποίηση του μαθητή έληξε. Ξεκινήστε ξανά από τα στοιχεία του μαθητή.");
				}
			}
			await assertRegistrationChoice(body);
			return handlerResult(async (T) => {
				const now = Date.now();
				const year = body.registration_year;
				// «Υπό Κατάταξη» is a status: the form still offers it as a class year (docs/FEES.md §1).
				const { evaluation, class_year } = evaluationOf(body.class_year, undefined, false);
				// The catalog active NOW is pinned on the enrollment (a later catalog edit never changes it).
				const catalog = await getActiveCatalog(year);

				// The photo/video answer the form asks a minor's parent (adults are not asked: null).
				const mediaConsent = typeof body.media_consent === "boolean" ? (body.media_consent ? 1 : 0) : null;

				// 1. Find or create the pupil.
				let pupil: Pupils | undefined;
				// The ΑΜΚΑ written on the pupil: an identified pupil's ΑΜΚΑ on file is never replaced from the form.
				let amka = body.amka;
				if (identifiedId !== null) {
					[pupil] = await T.executeQuery<Pupils>("SELECT * FROM pupils WHERE id = ?", [identifiedId]);
					if (!pupil) throw APIError.gone("Η ταυτοποίηση του μαθητή έληξε. Ξεκινήστε ξανά από τα στοιχεία του μαθητή.");
					if (hasRealAmka(pupil)) amka = pupil.amka;
					else if (amka && !isPlaceholderAmka(amka)) {
						// A pupil from before ΑΜΚΑ was required gives one now. If another pupil already holds it, that is
						// most likely the same person registered twice: accept, and flag both for the secretaries.
						const holders = await T.executeQuery<Pick<Pupils, "id" | "am" | "orphan_code" | "review_note">>(
							"SELECT id, am, orphan_code, review_note FROM pupils WHERE amka = ? AND id <> ?",
							[amka, pupil.id],
						);
						if (holders.length) {
							const identified = pupil;
							await T.executeQuery("UPDATE pupils SET needs_review = 1, review_note = ? WHERE id = ?", [
								appendNote(
									identified.review_note,
									`ο ΑΜΚΑ που δηλώθηκε στη φόρμα ανήκει και στον μαθητή ${holders.map(pupilLabel).join(", ")} (πιθανό διπλότυπο)`,
								),
								identified.id,
							]);
							for (const holder of holders) {
								await T.executeQuery("UPDATE pupils SET needs_review = 1, review_note = ? WHERE id = ?", [
									appendNote(holder.review_note, `τον ίδιο ΑΜΚΑ δήλωσε στη φόρμα ο μαθητής ${pupilLabel(identified)} (πιθανό διπλότυπο)`),
									holder.id,
								]);
							}
						}
					}
				} else if (body.amka && !isPlaceholderAmka(body.amka)) {
					// Not identified: reuse this person's existing pupil without ΑΜ instead of creating a
					// duplicate — a new pupil enrolling in a second class, or again next year. Found by
					// ΑΜΚΑ, what the form identifies them by. Never by a placeholder ΑΜΚΑ (`00000000000`,
					// held by several pupils): anyone can type it, and it would overwrite that pupil's details.
					[pupil] = await T.executeQuery<Pupils>("SELECT * FROM pupils WHERE am IS NULL AND amka = ? ORDER BY updated_at DESC LIMIT 1", [body.amka]);
				}
				// Nobody matched, yet the ΑΜΚΑ is in the register: a pupil who has an ΑΜ, enrolling as new. The same surname and
				// birth date make it that pupil (a second department the same year, or a family who chose «Νέος μαθητής» again):
				// the enrollment goes there. Anyone else is refused, or they would get a second slot. The answer names no one:
				// this route is public.
				if (!pupil && identifiedId === null && body.amka && !isPlaceholderAmka(body.amka)) {
					const [holder] = await T.executeQuery<Pupils>("SELECT * FROM pupils WHERE amka = ? ORDER BY updated_at DESC LIMIT 1", [body.amka]);
					if (holder && sameSurnameAndBirth(holder, body)) pupil = holder;
					else if (holder) {
						throw APIError.conflict(
							"Ο ΑΜΚΑ που δηλώσατε είναι ήδη καταχωρημένος στο μητρώο της Σχολής, οπότε η εγγραφή δεν μπορεί να γίνει ως νέος μαθητής. Ελέγξτε τον ΑΜΚΑ ή συνεχίστε με τον Αριθμό Μητρώου Μαθητού. Αν δεν τον θυμάστε, επιλέξτε «Δεν θυμάμαι τον Αριθμό Μητρώου Μαθητού» ή επικοινωνήστε με τη Γραμματεία της Σχολής.",
						);
					}
				}
				// Records kept without an ΑΜΚΑ: by name + surname/birth date, never on the name alone (anyone can type a name).
				if (!pupil) {
					const candidates = await T.executeQuery<Pupils>("SELECT * FROM pupils WHERE am IS NULL AND orphan_code <> '' AND amka = ''");
					const nameKey = normalizeKey(`${body.last_name} ${body.first_name}`);
					pupil = candidates.find((row) => normalizeKey(`${row.last_name} ${row.first_name}`) === nameKey && canUpdatePupil(row, body));
				}
				// 2. The enrollment, unless this pupil already has it: a second press of «Εγγραφή» or a retry after a timeout
				// answers the enrollment already written (no second row, no fee recalculation that would price it as a second
				// enrollment, no second confirmation email). The INSERT repeats that check, so two presses at the same moment
				// still write one row. `match` finds the pupil: `p.id = ?`, or `p.am = ?` for the pupil the same batch inserts.
				const enrollmentOf = (match: "id" | "am", key: number): BatchStatement => [
					`INSERT INTO pupil_enrollments (pupil_id, registration_year, class_id, class_year, teacher_id, instrument_id, date, payment_amount, total_payment, payment_date, pass, source, created_at, evaluation, fee_catalog_id, fee_manual)
					 SELECT p.id, ?, ?, ?, ?, ?, ?, 0, 0, NULL, 0, 'form', ?, ?, ?, 0 FROM pupils p WHERE p.${match} = ?
					 AND NOT EXISTS (SELECT 1 FROM pupil_enrollments e WHERE e.pupil_id = p.id AND e.registration_year = ? AND e.class_id = ? AND e.instrument_id = ?)`,
					// pass 0: promotion is decided by the school, never by the public form.
					[
						year,
						body.class_id,
						class_year,
						body.teacher_id,
						body.instrument_id,
						now,
						now,
						evaluation ? 1 : 0,
						catalog?.id ?? null,
						key,
						year,
						body.class_id,
						body.instrument_id,
					],
				];
				const existingEnrollment = async (id: number) => {
					const [row] = await T.executeQuery<Pick<PupilEnrollments, "id">>(
						"SELECT id FROM pupil_enrollments WHERE pupil_id = ? AND registration_year = ? AND class_id = ? AND instrument_id = ? ORDER BY id LIMIT 1",
						[id, year, body.class_id, body.instrument_id],
					);
					return row;
				};

				// The pupil's row and the enrollment are written in ONE batch: a failure never leaves a pupil (or a new ΑΜ)
				// without the enrollment, or the counter off by one.
				let pupilId: number;
				let pupilAm: number | null;
				let enrolled: BatchResult | undefined;
				if (pupil) {
					const found = pupil;
					pupilId = found.id;
					const existing = await existingEnrollment(pupilId);
					const statements: BatchStatement[] = [
						// Re-registration: refresh the contact details from this year's form.
						[
							// The birth place only when given (older clients send none; an empty one never erases the record's).
							`UPDATE pupils SET fathers_name=?, telephone=?, cellphone=?, email=?, road=?, number=?, tk=?, region=?, amka=?,
							 birth_place = COALESCE(NULLIF(?, ''), birth_place), updated_at=? WHERE id=?`,
							[
								body.fathers_name,
								body.telephone,
								body.cellphone,
								body.email,
								body.road,
								body.number,
								body.tk,
								body.region,
								amka,
								body.birth_place ?? "",
								now,
								pupilId,
							],
						],
					];
					// A minor's parent answered the photo/video question again: this year's answer replaces the last one.
					if (mediaConsent !== null)
						statements.push(["UPDATE pupils SET media_consent = ?, media_consent_at = ? WHERE id = ?", [mediaConsent, now, pupilId]]);
					// An old record still without ΑΜ is numbered now, like a new pupil.
					if (found.am === null) statements.push(assignNextAm(pupilId));
					const enrollmentAt = statements.length;
					if (!existing) statements.push(enrollmentOf("id", pupilId), RECOUNT_ENROLLMENTS, clearStoppedOnReturn(pupilId, year));
					statements.push(["SELECT am FROM pupils WHERE id = ?", [pupilId]]);
					const results = await retryOnTakenAm(() => executeBatch(statements));
					pupilAm = (results[results.length - 1].rows[0]?.am as number | null | undefined) ?? null;
					if (existing) return { insertId: existing.id, pupilId, am: pupilAm, token: await identityTokenOf(pupilId) };
					enrolled = results[enrollmentAt];
				} else {
					// A new pupil gets the next ΑΜ at once (`insertWithNextAm`).
					const row = (am: number) => ({
						am,
						orphan_code: "",
						first_name: body.first_name,
						last_name: body.last_name,
						fathers_name: body.fathers_name,
						birth_date: body.birth_date,
						road: body.road,
						number: body.number,
						tk: body.tk,
						region: body.region,
						telephone: body.telephone,
						cellphone: body.cellphone,
						email: body.email,
						amka: body.amka,
						registration_url: R.string(32),
						needs_review: 0,
						review_note: "",
						created_at: now,
						updated_at: now,
						media_consent: mediaConsent,
						media_consent_at: mediaConsent === null ? null : now,
						stopped_year: "",
						transfer_year: "",
						transfer_from: "",
						// Last: INSERT_PUPIL's column order.
						birth_place: body.birth_place ?? "",
					});
					const { insertId, am, results } = await insertWithNextAm(row, (am) => [enrollmentOf("am", am), RECOUNT_ENROLLMENTS]);
					pupilAm = am;
					pupilId = insertId;
					enrolled = results[1];
				}
				// Another press of the same form got there between the check and the batch: answer its enrollment.
				if (enrolled.changes === 0) {
					const existing = await existingEnrollment(pupilId);
					if (!existing) throw new Error("the form's enrollment was neither written nor found");
					return { insertId: existing.id, pupilId, am: pupilAm, token: await identityTokenOf(pupilId) };
				}
				const insertId = enrolled.insertId;
				// 2b. Fees of the pupil's whole year (a second enrollment may re-order the discount).
				await recalculateAfterInsert([{ pupil_id: pupilId, registration_year: year }]);

				// 3. Newsletter: the family's address is subscribed by the registration itself (confirmed: the column default).
				// Addresses are stored trimmed + lower-case; the lookup also finds older rows with other capitals.
				const subscriptionEmail = normalizeSubscriptionEmail(body.email);
				let subscription = await T.executeQuery<EmailSubscriptions>("SELECT * FROM email_subscriptions WHERE LOWER(TRIM(email)) = ? LIMIT 1", [
					subscriptionEmail,
				]);
				if (subscription.length === 0) {
					const unsubscribe_token = R.link(16);
					subscription = [{ email: subscriptionEmail, unsubscribe_token, unrelated: false }];
					await T.executeQuery("INSERT INTO email_subscriptions (email, unsubscribe_token) VALUES (?, ?)", [
						subscription[0].email,
						subscription[0].unsubscribe_token,
					]);
				} else {
					// A sign-up from the newsletter page still waiting for its link: registering with that address subscribes it
					// like any registration (otherwise it would be pruned after 7 days). The pending link stops working.
					await T.executeQuery(
						"UPDATE email_subscriptions SET confirmed = 1, confirm_token = NULL, confirm_requested_at = NULL WHERE LOWER(TRIM(email)) = ? AND confirmed = 0",
						[subscriptionEmail],
					);
				}
				// The confirmation email is sent in EVERY environment: the email
				// worker decides whether to really send or only render + log
				// (`decideDryRun` — a local `wrangler dev` request never sends), so
				// local dev exercises this exact path instead of skipping it.
				// Sent after the answer (`waitUntil`), never into the failure path: a
				// mail outage must not fail a registration that is already written.
				sendAutomatedEmailInBackground(
					env,
					{
						to: subscription[0].email,
						subject: "Επιτυχής εγγραφή",
						// «Υπό Κατάταξη» falls through to the department's default template.
						htmlTemplateName: successfulRegistrationTemplate(body.class_id, body.class_year),
						templateData: {
							token: subscription[0].unsubscribe_token,
							class_year: body.class_year,
							class_type: (body.class_id === 0 ? "Βυζαντινής" : body.class_id === 1 ? "Παραδοσιακής" : "Ευρωπαϊκής") + " Μουσικής",
							registration_year: body.registration_year,
							am: pupilAm === null ? "" : String(pupilAm),
						},
					},
					"registration confirmation email",
				);

				return { insertId, pupilId, am: pupilAm, token: await identityTokenOf(pupilId) };
			}, "Σφάλμα κατά την προσθήκη της εγγραφής");
		},
	),

	// ---------------------------------------------------------------------
	// Enrollment history
	// ---------------------------------------------------------------------
	enroll: new APIServer(
		{ method: "POST", path: "/pupils/enroll", schema: z_EnrollmentInput, responseSchema: z_InsertResponse },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async (T) => {
				const { evaluation, class_year } = evaluationOf(body.class_year, body.evaluation, false);
				// The active catalog of the enrollment's year is pinned now, re-pinned only by a school-year move (docs/FEES.md §3).
				const catalog = await getActiveCatalog(body.registration_year);
				const manualTotal =
					catalog && body.total_payment !== undefined && (body.fee_manual === true || (body.fee_manual === undefined && body.total_payment > 0));
				// The enrollment, the counter, the «Διέκοψε» mark and the ΑΜ in one batch: a failure writes none of them (a
				// retried request cannot add the enrollment twice).
				const [{ insertId }] = await retryOnTakenAm(() =>
					executeBatch([
						[
							`INSERT INTO pupil_enrollments (pupil_id, registration_year, class_id, class_year, teacher_id, instrument_id, date, payment_amount, total_payment, payment_date, pass, source, created_at, evaluation, fee_catalog_id, fee_manual) VALUES (???)`,
							{
								pupil_id: body.pupil_id,
								registration_year: body.registration_year,
								class_id: body.class_id,
								class_year,
								teacher_id: body.teacher_id,
								instrument_id: body.instrument_id,
								date: body.date,
								payment_amount: body.payment_amount ?? 0,
								total_payment: body.total_payment ?? 0,
								payment_date: body.payment_date ?? null,
								pass: body.pass ? 1 : 0,
								source: "admin",
								created_at: Date.now(),
								evaluation: evaluation ? 1 : 0,
								fee_catalog_id: catalog?.id ?? null,
								// Provisionally manual when a price was typed; settled against the computed price below.
								fee_manual: manualTotal ? 1 : 0,
							},
						],
						RECOUNT_ENROLLMENTS,
						clearStoppedOnReturn(body.pupil_id, body.registration_year),
						// A pupil without ΑΜ (given back, or from before automatic numbering) is numbered when enrolled again.
						assignNextAm(body.pupil_id),
					]),
				);
				const pair = { pupil_id: body.pupil_id, registration_year: body.registration_year };
				// A typed price equal to the catalog price is not a manual price. Like the recalculation, a failure here is
				// logged, not thrown: the enrollment is written (it then keeps the typed price as manual).
				if (manualTotal && body.fee_manual === undefined) {
					try {
						const computed = await computedTotal(pair, { id: insertId });
						if (computed === body.total_payment) await T.executeQuery("UPDATE pupil_enrollments SET fee_manual = 0 WHERE id = ?", [insertId]);
					} catch (error) {
						console.error("[fees] manual price check failed:", error);
					}
				}
				await recalculateAfterInsert([pair]);
				return { insertId };
			}, "Σφάλμα κατά την προσθήκη της εγγραφής"),
	),

	/**
	 * Edits an enrollment and recalculates the fees of its pupil-year (both years on a school-year move). Within its
	 * school year the pinned catalog never changes; a school-year move pins the target year's active catalog, or
	 * unpins the row when that year has none (docs/FEES.md §3). Manual price rules (`enrollmentFeeAfterEdit`):
	 * `fee_manual: false` → catalog price; `fee_manual: true` → `total_payment` as sent; omitted → a
	 * `total_payment` different from both the stored and the computed price becomes manual (an already
	 * manual row stays manual unless the sent total equals the computed price). Moved into a year without a
	 * catalog, only a manual price keeps its total.
	 */
	updateEnrollment: new APIServer({ method: "PUT", path: "/pupils/enrollments", schema: z_EnrollmentUpdate }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async (T) => {
			const [existing] = await executeQuery<FeeEnrollmentRow>(
				"SELECT id, pupil_id, registration_year, evaluation, fee_catalog_id, fee_manual, total_payment FROM pupil_enrollments WHERE id = ?",
				[body.id],
			);
			if (!existing) throw APIError.notFound("Η εγγραφή δεν βρέθηκε");
			const { evaluation, class_year } = evaluationOf(body.class_year, body.evaluation, !!existing.evaluation);

			const moved = existing.registration_year !== body.registration_year;
			const target = moved ? await getActiveCatalog(body.registration_year) : null;
			const catalogId = catalogAfterEdit(existing, body.registration_year, target?.id ?? null);
			const computed = needsComputedPrice(catalogId, body)
				? await computedTotal(
						{ pupil_id: existing.pupil_id, registration_year: body.registration_year },
						{ id: body.id, class_id: body.class_id, class_year, teacher_id: body.teacher_id, evaluation, fee_catalog_id: catalogId },
					)
				: undefined;
			const fee = enrollmentFeeAfterEdit(existing, body, catalogId, computed);

			// A move clears the fees of the old catalog; the recalculation below prices the row from the new one.
			await T.executeQuery(
				`UPDATE pupil_enrollments SET registration_year=?, class_id=?, class_year=?, teacher_id=?, instrument_id=?, date=?, payment_amount=?, total_payment=?, payment_date=?, pass=?, evaluation=?, fee_manual=?, fee_catalog_id=?${fee.moved ? ", fee_base=NULL, evaluation_fee=0" : ""} WHERE id=?`,
				[
					body.registration_year,
					body.class_id,
					class_year,
					body.teacher_id,
					body.instrument_id,
					body.date,
					body.payment_amount ?? 0,
					fee.total_payment,
					body.payment_date ?? null,
					body.pass ? 1 : 0,
					evaluation ? 1 : 0,
					fee.fee_manual ? 1 : 0,
					fee.fee_catalog_id,
					body.id,
				],
			);
			await recalculatePupilYears([
				{ pupil_id: existing.pupil_id, registration_year: existing.registration_year },
				{ pupil_id: existing.pupil_id, registration_year: body.registration_year },
			]);
			return "Επιτυχής ενημέρωση εγγραφής";
		}, "Σφάλμα κατά την ενημέρωση της εγγραφής"),
	),

	/**
	 * Deletes enrollments, re-derives the `total_enrollments` counter from the table (a retried request cannot
	 * decrease it twice), recalculates the pupil-years they leave (a failure is logged, like after an insert, so the
	 * ΑΜ release still runs) and gives back the ΑΜ of a pupil whose registration was not completed.
	 */
	deleteEnrollments: new APIServer({ method: "DELETE", path: "/pupils/enrollments", schema: z_IdArray }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async (T) => {
			const ids = body;
			// The pupil-years whose discount order changes once these rows are gone.
			const affected = await pupilYearsOf(ids);
			await executeBatch([[`DELETE FROM pupil_enrollments WHERE id IN (${questionMarks(ids)})`, ids], RECOUNT_ENROLLMENTS]);
			await recalculateAfterInsert(affected);
			await releaseAmOfUnfinished(T, affected);
			return "Επιτυχής διαγραφή εγγραφών";
		}, "Σφάλμα κατά τη διαγραφή των εγγραφών"),
	),

	/**
	 * Fee breakdown of a pupil-year, as stored or — with `draft` — as it would be after saving that enrollment
	 * (an edit when `draft.id` is set, otherwise a new enrollment pinning the year's active catalog). Read-only.
	 */
	previewFees: new APIServer(
		{ method: "POST", path: "/pupils/fees/preview", schema: z_FeePreview, responseSchema: z_FeePreviewResponse },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async () => {
				const pair = { pupil_id: body.pupil_id, registration_year: body.registration_year };
				const active = await getActiveCatalog(body.registration_year);
				let rows = await loadPupilYear(pair);
				if (body.draft) {
					const { id, ...fields } = body.draft;
					const { evaluation, class_year } = evaluationOf(fields.class_year, fields.evaluation, false);
					const draftFields = { ...fields, class_year, evaluation: evaluation ? 1 : 0 };
					if (id !== undefined) {
						// The edited row — possibly moving in from another school year (then it pins this year's active catalog).
						const [stored] = rows.some((row) => row.id === id)
							? rows.filter((row) => row.id === id)
							: await executeQuery<FeeEnrollmentRow>(
									"SELECT id, pupil_id, registration_year, class_id, class_year, teacher_id, evaluation, fee_catalog_id, fee_manual, fee_base, evaluation_fee, total_payment FROM pupil_enrollments WHERE id = ? AND pupil_id = ?",
									[id, body.pupil_id],
								);
						if (!stored) throw APIError.notFound("Η εγγραφή δεν βρέθηκε");
						const fee_catalog_id = catalogAfterEdit(stored, body.registration_year, active?.id ?? null);
						rows = [
							...rows.filter((row) => row.id !== id),
							{ ...stored, ...draftFields, registration_year: body.registration_year, fee_catalog_id },
						];
					} else {
						rows = [
							...rows,
							{
								...pair,
								...draftFields,
								id: DRAFT_ID,
								fee_catalog_id: active?.id ?? null,
								fee_manual: 0,
								fee_base: null,
								evaluation_fee: 0,
								total_payment: 0,
							},
						];
					}
				}
				const catalogs = await loadCatalogs(rows.map((row) => row.fee_catalog_id));
				// Every pinned row priced from its catalog, manual ones included (what «Επαναφορά» would give).
				const priced = new Map(
					computeYearFees(
						rows.map((row) => ({ ...row, fee_manual: 0 })),
						catalogs,
					).map((fee) => [fee.id, fee]),
				);
				return {
					active_catalog_id: active?.id ?? null,
					rows: orderForFees(rows).map((row, position) => {
						const fee = priced.get(row.id);
						const manual = !!row.fee_manual;
						return {
							id: row.id === DRAFT_ID ? 0 : row.id,
							class_id: row.class_id,
							class_year: row.class_year,
							evaluation: !!row.evaluation,
							fee_catalog_id: row.fee_catalog_id ?? null,
							fee_manual: manual,
							position,
							factor: fee?.factor ?? null,
							fee_base: fee ? fee.fee_base : (row.fee_base ?? null),
							evaluation_fee: fee ? fee.evaluation_fee : row.evaluation_fee,
							catalog_total: fee?.total_payment ?? null,
							total_payment: fee && !manual ? fee.total_payment : row.total_payment,
						};
					}),
				};
			}, "Σφάλμα κατά τον υπολογισμό των διδάκτρων"),
	),

	/**
	 * «Εξόφληση όλων»: every enrollment of a pupil-year with a balance gets `payment_amount = total_payment` and
	 * the given payment date — one UPDATE statement, so it applies to all of them or none. Fees are untouched.
	 */
	settleYear: new APIServer(
		{ method: "POST", path: "/pupils/fees/settle", schema: z_SettleYear, responseSchema: z_SettleYearResponse },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async () => {
				const owing = await executeQuery<{ id: number }>(
					"SELECT id FROM pupil_enrollments WHERE pupil_id = ? AND registration_year = ? AND total_payment > payment_amount",
					[body.pupil_id, body.registration_year],
				);
				if (owing.length === 0) return { updated: [] };
				const ids = owing.map((row) => row.id);
				await executeQuery(`UPDATE pupil_enrollments SET payment_amount = total_payment, payment_date = ? WHERE id IN (${questionMarks(ids)})`, [
					body.payment_date,
					...ids,
				]);
				return { updated: ids };
			}, "Σφάλμα κατά την εξόφληση των εγγραφών"),
	),

	// ---------------------------------------------------------------------
	// Reads used by the existing admin table / exports / dashboard
	// ---------------------------------------------------------------------
	/**
	 * Enrollment listing behind the admin registrations table. `year` is either
	 * the START year of a school year ("2025") or `ALL_YEARS` ("all"), which
	 * lists every enrollment without any year constraint.
	 */
	getEnrollmentsByYear: new APIServer(
		{ method: "GET", path: "/pupils/enrollments/[year:string]", responseSchema: z.array(z_JoinedEnrollments) },
		[authenticateMiddleware],
		({ params }) =>
			handlerResult(async () => {
				const orderBy = "ORDER BY p.last_name ASC, p.first_name ASC";
				const rows =
					params.year === ALL_YEARS
						? await executeQuery<Record<string, unknown>>(`${JOINED_SELECT} ${orderBy}`)
						: await executeQuery<Record<string, unknown>>(`${JOINED_SELECT} WHERE e.registration_year = ? ${orderBy}`, [schoolYearOf(params.year)]);
				return rows.map((row) => {
					const { enrollment, pupil } = splitJoined(row);
					return toJoined(enrollment, pupil);
				});
			}, "Σφάλμα κατά την ανάκτηση των εγγραφών"),
	),

	getEnrollmentById: new APIServer(
		{ method: "POST", path: "/pupils/enrollments/[id:number]", responseSchema: z_JoinedEnrollments },
		[authenticateMiddleware],
		({ params }) =>
			handlerResult(async () => {
				const { id } = params;
				const [row] = await executeQuery<Record<string, unknown>>(`${JOINED_SELECT} WHERE e.id = ?`, [id]);
				if (!row) throw APIError.notFound("Η εγγραφή δεν βρέθηκε");
				const { enrollment, pupil } = splitJoined(row);
				return toJoined(enrollment, pupil);
			}, "Σφάλμα κατά την ανάκτηση της εγγραφής"),
	),

	getYears: new APIServer({ method: "GET", path: "/pupils/years", responseSchema: z.array(z.string()) }, [authenticateMiddleware], () =>
		handlerResult(async () => {
			const result = await executeQuery<{ registration_year: string }>(
				"SELECT DISTINCT registration_year FROM pupil_enrollments ORDER BY registration_year DESC",
			);
			return result.map((row) => row.registration_year);
		}, "Σφάλμα κατά την ανάκτηση των διαθέσιμων σχολικών ετών"),
	),

	getTotalByYear: new APIServer(
		{ method: "GET", path: "/pupils/totalByYear", responseSchema: z.record(z.number(), z.number()) },
		[authenticateMiddleware],
		() =>
			handlerResult(async () => {
				const firstYear = 2023;
				const currentYear = new Date().getFullYear();
				const result = await executeQuery<{ registration_year: string; total: number }>(
					"SELECT registration_year, COUNT(*) AS total FROM pupil_enrollments GROUP BY registration_year ORDER BY registration_year",
				);
				const returnObj = {} as Record<number, number>;
				for (let year = firstYear; year <= currentYear; year++) {
					returnObj[year] = result.find((row) => row.registration_year.startsWith(String(year)))?.total ?? 0;
				}
				return returnObj;
			}, "Σφάλμα κατά την ανάκτηση των συνόλων ανά έτος"),
	),

	getTotal: new APIServer({ method: "GET", path: "/pupils/total", responseSchema: z.object({ total: z.number() }) }, [authenticateMiddleware], () =>
		handlerResult(async () => {
			const [row] = await executeQuery<{ total: number }>("SELECT amount AS total FROM total_enrollments");
			return row ?? { total: 0 };
		}),
	),

	/**
	 * «Αρχική» dashboard: what needs the secretariat's attention, in one statement.
	 * `since` (epoch ms) is the admin's previous visit — the client remembers it per device;
	 * `new_online` counts public-form enrollments after it. `owing` covers the current school
	 * year (`currentSchoolYearStart`) only.
	 */
	dashboardSummary: new APIServer(
		{ method: "GET", path: "/pupils/dashboard/[since:number]", responseSchema: z_DashboardSummary },
		[authenticateMiddleware],
		({ params }) =>
			handlerResult(async () => {
				const schoolYear = schoolYearOf(currentSchoolYearStart());
				const [row] = await executeQuery<{
					needs_review: number;
					owing_enrollments: number;
					owing_pupils: number;
					owing_amount: number | null;
					new_online: number;
					interest: number;
				}>(
					`SELECT
						(SELECT COUNT(*) FROM pupils WHERE needs_review = 1) AS needs_review,
						COUNT(*) AS owing_enrollments,
						COUNT(DISTINCT pupil_id) AS owing_pupils,
						SUM(total_payment - payment_amount) AS owing_amount,
						(SELECT COUNT(*) FROM pupil_enrollments WHERE source = 'form' AND date > ?) AS new_online,
						(SELECT COUNT(*) FROM interest_declarations) AS interest
					FROM pupil_enrollments WHERE registration_year = ? AND payment_amount < total_payment`,
					[params.since, schoolYear],
				);
				return {
					school_year: schoolYear,
					needs_review: row?.needs_review ?? 0,
					owing: { enrollments: row?.owing_enrollments ?? 0, pupils: row?.owing_pupils ?? 0, amount: row?.owing_amount ?? 0 },
					new_online: row?.new_online ?? 0,
					interest: row?.interest ?? 0,
				};
			}, "Σφάλμα κατά την ανάκτηση της σύνοψης"),
	),

	/**
	 * «Αρχική» dashboard: enrollments per school year and music type, each year's count on today's date
	 * (so a running year is compared with the same point of the previous ones, not with their final
	 * totals), and this week's / month's new enrollments.
	 */
	dashboardYears: new APIServer({ method: "GET", path: "/pupils/dashboard/years", responseSchema: z_DashboardYears }, [authenticateMiddleware], () =>
		handlerResult(async () => {
			const now = new Date();
			const current = currentSchoolYearStart(now);
			const [first] = await executeQuery<{ start: number | null }>(
				"SELECT MIN(CAST(substr(registration_year, 1, 4) AS INTEGER)) AS start FROM pupil_enrollments",
			);
			const firstStart = Math.min(first?.start ?? current, current);
			const starts = Array.from({ length: current - firstStart + 1 }, (_, i) => firstStart + i);
			const cutoffs = starts.flatMap((start) => [schoolYearOf(start), sameDayCutoff(current - start, now)]);
			const { week, month } = schoolWeekAndMonthStart(now);
			const rows = await executeQuery<{
				registration_year: string;
				class_id: number | null;
				total: number;
				to_date: number;
				week: number;
				month: number;
			}>(
				`WITH cutoffs(registration_year, cutoff) AS (VALUES ${starts.map(() => "(?, ?)").join(", ")})
					SELECT c.registration_year, e.class_id, COUNT(e.id) AS total, COALESCE(SUM(e.date < c.cutoff), 0) AS to_date,
						(SELECT COUNT(*) FROM pupil_enrollments WHERE date >= ?) AS week,
						(SELECT COUNT(*) FROM pupil_enrollments WHERE date >= ?) AS month
					FROM cutoffs c LEFT JOIN pupil_enrollments e ON e.registration_year = c.registration_year
					GROUP BY c.registration_year, e.class_id`,
				[...cutoffs, week, month],
			);
			const years = starts.map((start) => {
				const schoolYear = schoolYearOf(start);
				const byClass = [0, 0, 0];
				let total = 0;
				let toDate = 0;
				for (const row of rows) {
					if (row.registration_year !== schoolYear || row.class_id === null) continue;
					byClass[row.class_id] = (byClass[row.class_id] ?? 0) + row.total;
					total += row.total;
					toDate += row.to_date;
				}
				return { school_year: schoolYear, total, by_class: byClass, to_date: toDate };
			});
			return { school_year: schoolYearOf(current), week: rows[0]?.week ?? 0, month: rows[0]?.month ?? 0, years };
		}, "Σφάλμα κατά την ανάκτηση των στατιστικών εγγραφών"),
	),

	/**
	 * Returning-student identification for the public form (NO auth, rate-limited): ΑΜ + proof, or first name +
	 * surname + proof (`z_PupilIdentify`, rules in `lib/pupils/identify.ts`). Answers only what the form pre-fills,
	 * plus the token `Pupils.post` takes. Every miss is a 404 that names nobody; the name path never says whether
	 * the name exists.
	 */
	identify: new APIServer(
		{ method: "POST", path: "/pupils/lookup", schema: z_PupilIdentify, responseSchema: z_PupilIdentity },
		[rateLimitMiddleware("lookup")],
		async ({ body }) => {
			const proof = classifyProof(body.proof);
			if (proof.kind === "invalid") throw APIError.badRequest("Ο ΑΜΚΑ έχει 11 ψηφία και το τηλέφωνο τουλάχιστον 10.");
			const typedAmka = proof.kind === "amka" ? proof.amka : "";
			if (body.by === "am") {
				const [pupil] = await executeQuery<Pupils>("SELECT * FROM pupils WHERE am = ?", [body.am]);
				// One answer per kind of proof, whatever the reason (no such ΑΜ, another ΑΜΚΑ or phone, a phone for a pupil who
				// has an ΑΜΚΑ on file): a different message would tell anyone whether ΑΜ N has an ΑΜΚΑ.
				if (!pupil || checkProof(pupil, proof) !== "match") throw APIError.notFound(AM_LOOKUP_MISS[proof.kind]);
				return APIServer.jsonData(await identityOf(pupil!, typedAmka));
			}
			// By name: every pupil with that name whose proof matches; exactly one, or nobody is named.
			const candidates =
				proof.kind === "amka"
					? await executeQuery<Pupils>("SELECT * FROM pupils WHERE amka = ?", [proof.amka])
					: await executeQuery<Pupils>("SELECT * FROM pupils"); // phone numbers are stored as typed: compared in code
			const matches = candidates.filter((p) => sameName(p, body.first_name, body.last_name) && checkProof(p, proof) === "match");
			if (matches.length !== 1) {
				throw APIError.notFound(
					proof.kind === "amka"
						? `Δεν βρέθηκε μαθητής με αυτό το ονοματεπώνυμο και ΑΜΚΑ. Ελέγξτε ότι γράψατε το όνομα όπως στην εγγραφή σας. ${SECRETARIAT_HINT}`
						: `Δεν βρέθηκε μαθητής με αυτό το ονοματεπώνυμο και τηλέφωνο. Αν έχετε δηλώσει ΑΜΚΑ σε προηγούμενη εγγραφή, συμπληρώστε τον ΑΜΚΑ αντί για το τηλέφωνο. ${SECRETARIAT_HINT}`,
				);
			}
			return APIServer.jsonData(await identityOf(matches[0], typedAmka));
		},
	),

	/** Re-registration deep link (`?regid=`): the pupil behind a permanent `registration_url`, already identified. */
	getByReregistrationUrl: new APIServer(
		{ method: "GET", path: "/pupils/reregistration/[url:string]", responseSchema: z_PupilIdentity },
		[rateLimitMiddleware("lookup")],
		async ({ params }) => {
			const [pupil] = await executeQuery<Pupils>("SELECT * FROM pupils WHERE registration_url = ?", [params.url]);
			if (!pupil) return APIServer.jsonError("Ο μαθητής δεν βρέθηκε", HTTP.NOT_FOUND);
			// The link is the pupil's own (it was emailed to them): their ΑΜΚΑ on file is shown, locked.
			return APIServer.jsonData(await identityOf(pupil, hasRealAmka(pupil) ? pupil.amka : ""));
		},
	),
};
