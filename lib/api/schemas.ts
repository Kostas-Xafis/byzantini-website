/**
 * Zod schemas — the single source of entity shapes: the entity types in
 * `types/entities.ts` are derived from them (`z.infer`).
 *
 * Greek validation messages preserved.
 */
import { z } from "astro/zod";
import { ROLES } from "@lib/auth/roles";
import { isSafeFileName, UPLOAD_IMAGE_TYPES } from "@lib/bucket/publicFiles";
import { BUTTON_STYLES, IMAGE_SIZES, MAX_BLOCKS, TONES } from "@lib/campaigns/design";
import { DOCUMENT_EMAIL_KINDS } from "@lib/documents/email";
import { EXAM_KINDS } from "@lib/examSheets/build";
import { AMKA_PATTERN } from "@lib/pupils/normalize";

const looseBoolean = (message = "Μη έγκυρο loose boolean") =>
	z.union([z.boolean(), z.literal(0), z.literal(1)], { message }).transform((v) => v === true || v === 1);
const positiveInt = (message = "Μη έγκυρος θετικός ακέραιος") => z.number().int().min(0, message);

export const z_Books = z.object({
	id: positiveInt("Μη έγκυρο id"),
	title: z.string().min(1, "Μη έγκυρος τίτλος βιβλίου"),
	wholesaler_id: positiveInt("Μη έγκυρο wholesaler_id"),
	wholesale_price: positiveInt("Μη έγκυρη τιμή χονδρικής"),
	price: positiveInt("Μη έγκυρη τιμή"),
	quantity: positiveInt("Μη έγκυρη ποσότητα"),
	sold: positiveInt("Μη έγκυρο πλήθος πωλήσεων"),
});

export const z_Payments = z.object({
	id: positiveInt("Μη έγκυρο id"),
	student_name: z.string().min(1, "Μη έγκυρο όνομα μαθητή"),
	book_id: positiveInt("Μη έγκυρο book_id"),
	amount: positiveInt("Μη έγκυρο ποσό"),
	book_amount: z.number().int().min(1, "Μη έγκυρο πλήθος βιβλίων"),
	date: positiveInt("Μη έγκυρη ημερομηνία"),
	payment_date: positiveInt("Μη έγκυρη ημερομηνία πληρωμής").optional(),
});

export const z_Payoffs = z.object({
	id: positiveInt("Μη έγκυρο id"),
	wholesaler_id: positiveInt("Μη έγκυρο wholesaler_id"),
	amount: positiveInt("Μη έγκυρο ποσό"),
});

export const z_Wholesalers = z.object({
	id: positiveInt("Μη έγκυρο id"),
	name: z.string().min(1, "Μη έγκυρο όνομα"),
});

export const z_SysUsers = z.object({
	id: positiveInt("Μη έγκυρο id"),
	email: z.email("Μη έγκυρο email"),
	/** PBKDF2 hash (`lib/auth/passwords.ts`); '' when the admin has no password (provider-only account). */
	password: z.string(),
	/** Pre-0008 admins: the first Google sign-in with their verified email adopts that Google account. */
	google_email_match: looseBoolean(),
	/** lib/auth/roles.ts (migration 0008). */
	role: z.enum(ROLES, "Μη έγκυρος ρόλος"),
});

/** Sign-in providers an admin can connect (`lib/auth/providers.ts`). */
export const z_AuthProviderId = z.enum(["google", "apple", "microsoft"], "Άγνωστος πάροχος σύνδεσης");

/** One signed-in device (migration 0008). `id` is the SHA-256 of the session cookie, never the cookie itself. */
export const z_SysUserSession = z.object({
	id: z.string().min(1),
	user_id: positiveInt("Μη έγκυρο id"),
	method: z.string(),
	created_at: positiveInt(),
	last_seen_at: positiveInt(),
	expires_at: positiveInt(),
	user_agent: z.string().nullable(),
});

/** An external account connected to an admin (migration 0008). Sign-in matches (provider, subject). */
export const z_SysUserIdentity = z.object({
	id: positiveInt("Μη έγκυρο id"),
	user_id: positiveInt("Μη έγκυρο id"),
	provider: z_AuthProviderId,
	subject: z.string().min(1),
	email: z.string().nullable(),
	avatar_url: z.string().nullable(),
	created_at: positiveInt(),
	last_used_at: positiveInt().nullable(),
});

/** «Σφάλματα» row (migration 0008): one distinct unexpected server error, counted. */
export const z_SysError = z.object({
	id: positiveInt(),
	source: z.string(),
	status: z.number().int(),
	error_name: z.string(),
	message: z.string(),
	host: z.string(),
	count: positiveInt(),
	first_seen_at: positiveInt(),
	last_seen_at: positiveInt(),
	notified_at: positiveInt().nullable(),
});

/** A pending admin invite (migration 0008). `id` is the SHA-256 of the emailed link — never the link itself. */
export const z_SysUserRegisterLink = z.object({
	id: z.string().min(1),
	/** The invited email — the account created from the link must use it. */
	email: z.email("Μη έγκυρο email"),
	/** Email of the admin who sent (or last resent) the invite. */
	invited_by: z.string().nullable(),
	created_at: positiveInt(),
	expires_at: positiveInt("Μη έγκυρη ημερομηνία λήξης"),
});

/** «Εκκρεμείς προσκλήσεις» row: everything but the hashed link. */
export const z_PendingInvite = z_SysUserRegisterLink.omit({ id: true });

export const z_LoginCredentials = z.object({
	email: z.email("Μη έγκυρο email"),
	password: z.string().min(1, "Μη έγκυρος κωδικός"),
});

/** A password an admin chooses (signup, change). The upper bound keeps PBKDF2 input sane. */
export const z_NewPassword = z.string().min(8, "Ο κωδικός πρέπει να έχει τουλάχιστον 8 χαρακτήρες").max(256, "Ο κωδικός είναι πολύ μεγάλος");

export const z_SignupCredentials = z.object({
	email: z.email("Μη έγκυρο email"),
	password: z_NewPassword,
});

export const z_Teachers = z.object({
	id: positiveInt("Μη έγκυρο id"),
	fullname: z.string().min(1, "Μη έγκυρο ονοματεπώνυμο"),
	picture: z.string("Μη έγκυρη εικόνα").nullable(),
	cv: z.string("Μη έγκυρο βιογραφικό").nullable(),
	email: z
		.union([z.email("Μη έγκυρο email"), z.literal("")])
		.nullable()
		.transform((v) => v ?? undefined)
		.optional(),
	telephone: z
		.string("Μη έγκυρο τηλέφωνο")
		.nullable()
		.transform((v) => v ?? undefined)
		.optional(),
	linktree: z
		.string("Μη έγκυρο linktree")
		.nullable()
		.transform((v) => v ?? undefined)
		.optional(),
	/** Short public biography (150-200 words of professional facts), shown on the teacher's page. */
	bio: z
		.string("Μη έγκυρο σύντομο βιογραφικό")
		.max(3000, "Το σύντομο βιογραφικό είναι πολύ μεγάλο")
		.nullable()
		.transform((v) => v || undefined)
		.optional(),
	gender: z.union([z.literal("M"), z.literal("F")], { message: "Μη έγκυρο φύλο" }),
	title: z.union([z.literal(0), z.literal(1), z.literal(2)], { message: "Μη έγκυρος τίτλος δασκάλου" }), // 0: Καθηγητής, 1: Δάσκαλος, 2: Επιμελητής
	visible: looseBoolean("Μη έγκυρη ορατότητα"),
	online: looseBoolean("Μη έγκυρη σύνδεση"),
	/** «Πρώην διδάσκων»: no longer teaches at the school; kept for the enrollment history (migration 0012). */
	former: looseBoolean("Μη έγκυρη τιμή «Πρώην διδάσκων»").default(false),
	amka: z.union([z.string().length(11), z.literal("")], { message: "Μη έγκυρο ΑΜΚΑ" }),
	/** «Δελτία Υποψηφίων» (migration 0015): the private R2 key of the scanned signature, and the name printed under it. Written only by `Teachers.signature*`. */
	signature: z.string().default(""),
	signature_name: z.string().default(""),
});
// Public shape: what the website and the registration form need — no ΑΜΚΑ, phone or email.
export const z_PublicTeacher = z_Teachers.pick({
	id: true,
	fullname: true,
	picture: true,
	cv: true,
	linktree: true,
	bio: true,
	gender: true,
	title: true,
	visible: true,
	online: true,
});

export const z_TeacherLocations = z.object({
	teacher_id: positiveInt("Μη έγκυρο teacher_id"),
	location_id: positiveInt("Μη έγκυρο location_id"),
});

export const z_ClassType = z.object({
	id: positiveInt("Μη έγκυρο id"),
	name: z.string().min(1, "Μη έγκυρο όνομα"),
});

export const z_Locations = z.object({
	id: positiveInt("Μη έγκυρο id"),
	name: z.string("Μη έγκυρο όνομα"),
	address: z.string("Μη έγκυρη διεύθυνση"),
	areacode: positiveInt("Μη έγκυρος ταχυδρομικός κώδικας"),
	municipality: z.string("Μη έγκυρος δήμος"),
	email: z.email("Μη έγκυρο email").optional(),
	manager: z.string("Μη έγκυρος διαχειριστής"),
	telephones: z.string("Μη έγκυρα τηλέφωνα"),
	priority: z.number().int().min(1, "Μη έγκυρη προτεραιότητα"),
	image: z.string("Μη έγκυρη εικόνα").optional(),
	map: z.string("Μη έγκυρος σύνδεσμος Google maps"),
	link: z.string("Μη έγκυρος σύνδεσμος").optional(),
	youtube: z.string("Μη έγκυρος σύνδεσμος Youtube").optional(),
	partner: looseBoolean("Μη έγκυρος συνεργάτης"),
});

export const z_Instruments = z.object({
	id: positiveInt("Μη έγκυρο id"),
	name: z.string().min(1, "Μη έγκυρο όνομα"),
	type: z.union([z.literal("par"), z.literal("eur")], { message: "Μη έγκυρος τύπος" }),
	isInstrument: looseBoolean("Μη έγκυρο μουσικό όργανο"),
});

export const z_TeacherInstruments = z.object({
	teacher_id: positiveInt("Μη έγκυρο teacher_id"),
	instrument_id: positiveInt("Μη έγκυρο instrument_id"),
});

const AMKA_MESSAGE = "Ο ΑΜΚΑ αποτελείται μόνο από 11 ψηφία";

/**
 * The public registration form's payload (`Pupils.post`): the pupil's identity
 * plus the enrollment applied for. Ids, payment fields and the registration link
 * are assigned server-side. (Was `z_Registrations`, after the table dropped in 0003.)
 */
export const z_PupilRegistrationForm = z.object({
	am: z.string("Μη έγκυρο ΑΜ"),
	// Exactly 11 digits: «12345678 90» would count as a real ΑΜΚΑ that the identification can never match. "" is still
	// accepted (the form never sends it; older clients and the API tests create a record without ΑΜΚΑ, as in 2023-24).
	amka: z.union([z.string().regex(AMKA_PATTERN, AMKA_MESSAGE), z.literal("")], { message: AMKA_MESSAGE }),
	first_name: z.string("Μη έγκυρο όνομα"),
	last_name: z.string("Μη έγκυρο επώνυμο"),
	fathers_name: z.string("Μη έγκυρο όνομα πατέρα"),
	birth_date: z.number().int("Μη έγκυρη ημερομηνία γέννησης"),
	/** «Τόπος γέννησης» as typed (nominative); left out by older clients ('' then). */
	birth_place: z.string("Μη έγκυρος τόπος γέννησης").optional(),
	telephone: z.string("Μη έγκυρο τηλέφωνο"),
	cellphone: z.string("Μη έγκυρο κινητό τηλέφωνο"),
	email: z.email("Μη έγκυρο email"),
	road: z.string("Μη έγκυρος δρόμος"),
	number: positiveInt("Μη έγκυρος αριθμός"),
	tk: positiveInt("Μη έγκυρος ταχυδρομικός κώδικας"),
	region: z.string("Μη έγκυρη περιοχή"),
	registration_year: z.string("Μη έγκυρο έτος εγγραφής"),
	class_year: z.string("Μη έγκυρο έτος τάξης"),
	class_id: positiveInt("Μη έγκυρο μάθημα"),
	teacher_id: z.number().int().min(-1, "Μη έγκυρος καθηγητής"),
	instrument_id: positiveInt("Μη έγκυρο μουσικό όργανο"),
	date: positiveInt("Μη έγκυρη ημερομηνία"),
	registration_url: z.string("Μη έγκυρο registration_url").optional(),
	pass: looseBoolean("Μη έγκυρη προαγωγή"),
	/** Pupil under 18: the parent's answer on photos/videos from events (`pupils.media_consent`); left out for adults. */
	media_consent: z.boolean("Μη έγκυρη απάντηση για φωτογραφίες").nullable().optional(),
});

export const z_EmailSubscriptions = z.object({
	email: z.email("Μη έγκυρο email"),
	unsubscribe_token: z.string("Μη έγκυρο unsubscribe_token"),
	unrelated: looseBoolean("Μη έγκυρο unrelated"),
});

// ---------------------------------------------------------------------------
// Pupil register (Μαθητολόγιο) — see AGENTS.md, "Pupil register"
// ---------------------------------------------------------------------------

/** ΑΜΚΑ is either a full 11-digit number or '' (not collected in early years). */
const z_Amka = z.union([z.string().length(11), z.literal("")], { message: "Μη έγκυρο ΑΜΚΑ" });

/** ΑΜ: null for orphans/splits, otherwise a 1–4 digit registry number. */
const z_Am = z.number().int().min(1, "Μη έγκυρο ΑΜ").max(9999, "Μη έγκυρο ΑΜ").nullable();

export const z_Pupils = z.object({
	id: positiveInt("Μη έγκυρο id"),
	am: z_Am,
	orphan_code: z.string("Μη έγκυρος κωδικός εκκρεμότητας"),
	split_from_am: z.number().int().min(1).max(9999).nullable(),
	first_name: z.string("Μη έγκυρο όνομα"),
	last_name: z.string("Μη έγκυρο επώνυμο"),
	fathers_name: z.string("Μη έγκυρο όνομα πατέρα"),
	birth_date: z.number().int("Μη έγκυρη ημερομηνία γέννησης"),
	road: z.string("Μη έγκυρος δρόμος"),
	number: positiveInt("Μη έγκυρος αριθμός"),
	tk: positiveInt("Μη έγκυρος ταχυδρομικός κώδικας"),
	region: z.string("Μη έγκυρη περιοχή"),
	telephone: z.string("Μη έγκυρο τηλέφωνο"),
	cellphone: z.string("Μη έγκυρο κινητό τηλέφωνο"),
	email: z.string("Μη έγκυρο email"),
	amka: z_Amka,
	registration_url: z.string("Μη έγκυρο registration_url"),
	needs_review: looseBoolean("Μη έγκυρη σήμανση ελέγχου"),
	review_note: z.string("Μη έγκυρη σημείωση ελέγχου"),
	created_at: positiveInt("Μη έγκυρη ημερομηνία δημιουργίας"),
	updated_at: positiveInt("Μη έγκυρη ημερομηνία ενημέρωσης"),
	/** Photos/videos from events, answered by the parent of a minor (migration 0010): null = not asked, 1 = allowed, 0 = not. */
	media_consent: z.number().int().min(0).max(1).nullable().optional(),
	media_consent_at: z.number().int().nullable().optional(),
	/** «Διέκοψε»: the last school year attended before stopping ('' = not stopped; migration 0014). */
	stopped_year: z.string().optional(),
	/** «Μετεγγραφή»: the school year the pupil came by transfer ('' = not a transfer), and from where. */
	transfer_year: z.string().optional(),
	transfer_from: z.string().optional(),
	/** «Τόπος γέννησης», as typed in the nominative ('' = not given; migration 0027). */
	birth_place: z.string().optional(),
});

export const z_PupilEnrollments = z.object({
	id: positiveInt("Μη έγκυρο id"),
	pupil_id: positiveInt("Μη έγκυρο pupil_id"),
	registration_year: z.string("Μη έγκυρο έτος εγγραφής"),
	class_id: positiveInt("Μη έγκυρο μάθημα"),
	class_year: z.string("Μη έγκυρο έτος τάξης"),
	teacher_id: z.number().int().min(-1, "Μη έγκυρος καθηγητής"),
	instrument_id: positiveInt("Μη έγκυρο μουσικό όργανο"),
	date: positiveInt("Μη έγκυρη ημερομηνία"),
	payment_amount: positiveInt("Μη έγκυρο ποσό πληρωμής"),
	total_payment: positiveInt("Μη έγκυρο συνολικό ποσό πληρωμής"),
	payment_date: positiveInt("Μη έγκυρη ημερομηνία πληρωμής").nullable().optional(),
	pass: looseBoolean("Μη έγκυρη προαγωγή"),
	source: z.string("Μη έγκυρη πηγή εγγραφής"),
	created_at:
		positiveInt(
			"Μη έγκυρη ημερομηνία δημιουργίας",
		) /** «Υπό Κατάταξη»: took (or awaits) the evaluation exam — permanent; class_year is '' until placement (docs/FEES.md §1). */,
	evaluation: looseBoolean("Μη έγκυρη κατάταξη"),
	/** Catalog version pinned at registration; null = no automatic fees (docs/FEES.md §3). */
	fee_catalog_id: z.number().int().min(1).nullable(),
	/** Class price from the pinned catalog before the discount; null while unknown (Traditional awaiting placement). */
	fee_base: z.number().int().min(0).nullable(),
	/** Evaluation fee from the pinned catalog (0 unless evaluation). */
	evaluation_fee: positiveInt("Μη έγκυρο τέλος κατάταξης"),
	/** «Ειδική τιμή»: total_payment was set by hand; recalculation never touches it. */
	fee_manual: looseBoolean("Μη έγκυρη ειδική τιμή"),
});

/**
 * Joined enrollment row — the shape the admin table, the Excel/PDF exports and
 * the PDF worker consume (a superset of the old `registrations` row).
 *
 * `am` is a STRING to stay wire-compatible with the legacy contract ('706');
 * orphans carry their `orphan_code` instead.
 */
export const z_JoinedEnrollments = z.object({
	id: positiveInt("Μη έγκυρο id"),
	pupil_id: positiveInt("Μη έγκυρο pupil_id"),
	am: z.string("Μη έγκυρο ΑΜ"),
	orphan_code: z.string("Μη έγκυρος κωδικός εκκρεμότητας"),
	split_from_am: z.number().int().min(1).max(9999).nullable(),
	last_name: z.string("Μη έγκυρο επώνυμο"),
	first_name: z.string("Μη έγκυρο όνομα"),
	fathers_name: z.string("Μη έγκυρο όνομα πατέρα"),
	birth_date: z.number().int("Μη έγκυρη ημερομηνία γέννησης"),
	road: z.string("Μη έγκυρος δρόμος"),
	number: positiveInt("Μη έγκυρος αριθμός"),
	tk: positiveInt("Μη έγκυρος ταχυδρομικός κώδικας"),
	region: z.string("Μη έγκυρη περιοχή"),
	telephone: z.string("Μη έγκυρο τηλέφωνο"),
	cellphone: z.string("Μη έγκυρο κινητό τηλέφωνο"),
	email: z.string("Μη έγκυρο email"),
	amka: z_Amka,
	registration_url: z.string("Μη έγκυρο registration_url"),
	needs_review: looseBoolean("Μη έγκυρη σήμανση ελέγχου"),
	registration_year: z.string("Μη έγκυρο έτος εγγραφής"),
	class_year: z.string("Μη έγκυρο έτος τάξης"),
	class_id: positiveInt("Μη έγκυρο μάθημα"),
	teacher_id: z.number().int().min(-1, "Μη έγκυρος καθηγητής"),
	instrument_id: positiveInt("Μη έγκυρο μουσικό όργανο"),
	date: positiveInt("Μη έγκυρη ημερομηνία"),
	payment_amount: positiveInt("Μη έγκυρο ποσό πληρωμής"),
	total_payment: positiveInt("Μη έγκυρο συνολικό ποσό πληρωμής"),
	payment_date: positiveInt("Μη έγκυρη ημερομηνία πληρωμής").nullable().optional(),
	pass: looseBoolean("Μη έγκυρη προαγωγή"),
	/** «Υπό Κατάταξη»: took (or awaits) the evaluation exam — permanent; class_year is '' until placement (docs/FEES.md §1). */
	evaluation: looseBoolean("Μη έγκυρη κατάταξη"),
	/** Catalog version pinned at registration; null = no automatic fees (docs/FEES.md §3). */
	fee_catalog_id: z.number().int().min(1).nullable(),
	/** Class price from the pinned catalog before the discount; null while unknown (Traditional awaiting placement). */
	fee_base: z.number().int().min(0).nullable(),
	/** Evaluation fee from the pinned catalog (0 unless evaluation). */
	evaluation_fee: positiveInt("Μη έγκυρο τέλος κατάταξης"),
	/** «Ειδική τιμή»: total_payment was set by hand; recalculation never touches it. */
	fee_manual: looseBoolean("Μη έγκυρη ειδική τιμή"),
});

/** Μαθητολόγιο search result — one row per pupil, with history summary. */
export const z_PupilSearchResult = z.object({
	id: positiveInt("Μη έγκυρο id"),
	am: z_Am,
	orphan_code: z.string(),
	split_from_am: z.number().int().min(1).max(9999).nullable(),
	first_name: z.string(),
	last_name: z.string(),
	fathers_name: z.string(),
	birth_date: z.number().int("Μη έγκυρη ημερομηνία γέννησης"),
	telephone: z.string(),
	cellphone: z.string(),
	email: z.string(),
	amka: z.string(),
	needs_review: looseBoolean(),
	stopped_year: z.string(),
	transfer_year: z.string(),
	enrollment_count: positiveInt("Μη έγκυρο πλήθος εγγραφών"),
	last_registration_year: z.string(),
	/** Comma-separated class_ids the pupil has ever enrolled in ('0,1'). */
	music_types: z.string(),
});

export const z_PupilSearchResponse = z.object({
	rows: z.array(z_PupilSearchResult),
	total: positiveInt("Μη έγκυρο σύνολο"),
	page: positiveInt("Μη έγκυρη σελίδα"),
	pageSize: positiveInt("Μη έγκυρο μέγεθος σελίδας"),
});

/** Pupil + full history, grouped by music type. */
export const z_PupilWithEnrollments = z.object({
	pupil: z_Pupils,
	enrollments: z.array(z_PupilEnrollments),
});

export const z_Announcements = z.object({
	id: positiveInt("Μη έγκυρο id"),
	title: z.string().min(1, "Μη έγκυρος τίτλος"),
	content: z.string("Μη έγκυρο περιεχόμενο"),
	date: z.number().int("Μη έγκυρη ημερομηνία"),
	views: positiveInt("Μη έγκυρες προβολές"),
	links: z.string("Μη έγκυροι σύνδεσμοι"),
});

export const z_AnnouncementImages = z.object({
	id: positiveInt("Μη έγκυρο id"),
	announcement_id: positiveInt("Μη έγκυρο announcement_id"),
	name: z.string("Μη έγκυρο όνομα"),
	is_main: looseBoolean("Μη έγκυρη κύρια εικόνα"),
});

export const z_QueryLogs = z.object({
	id: z.string(),
	query: z.string(),
	args: z.string(),
	date: positiveInt(),
	error: looseBoolean(),
});

/** Cross-realm safe Blob check (workerd Blob is not `instanceof` the module realm's Blob). */
export const z_BlobUpload = z.custom<Blob>((v) => typeof (v as any)?.arrayBuffer === "function", {
	error: "Μη έγκυρο αρχείο",
});

/** File/blob fields used by multipart image uploads.*/
export const z_AnnouncementImageUpload = z.object({
	// Part of the bucket key and the public URL: one path segment.
	name: z.string("Μη έγκυρο όνομα").refine(isSafeFileName, "Μη έγκυρο όνομα αρχείου"),
	announcement_id: positiveInt("Μη έγκυρο announcement_id"),
	is_main: looseBoolean("Μη έγκυρη κύρια εικόνα"),
	id: positiveInt("Μη έγκυρο id").optional(),
	fileData: z_BlobUpload,
	fileType: z.enum(UPLOAD_IMAGE_TYPES, "Μη υποστηριζόμενος τύπος αρχείου"),
});

/**
 * Response (DB row) schemas — outputs match the entity interfaces exactly
 * (stricter outputs than the request schemas: booleans, non-optional payment
 * fields, nullable strings normalized per the interfaces).
 */
export const z_LocationsResponse = z.object({
	id: positiveInt("Μη έγκυρο id"),
	name: z.string("Μη έγκυρο όνομα"),
	address: z.string("Μη έγκυρη διεύθυνση"),
	areacode: positiveInt("Μη έγκυρος ταχυδρομικός κώδικας"),
	municipality: z.string("Μη έγκυρος δήμος"),
	email: z
		.string()
		.nullable()
		.transform((v) => v ?? undefined)
		.optional(),
	manager: z
		.string()
		.nullable()
		.transform((v) => v ?? ""),
	telephones: z.string("Μη έγκυρα τηλέφωνα"),
	priority: z.number().int().min(1, "Μη έγκυρη προτεραιότητα"),
	image: z
		.string()
		.nullable()
		.transform((v) => v ?? undefined)
		.optional(),
	map: z.string("Μη έγκυρος σύνδεσμος Google maps"),
	link: z
		.string()
		.nullable()
		.transform((v) => v ?? undefined)
		.optional(),
	youtube: z
		.string()
		.nullable()
		.transform((v) => v ?? undefined)
		.optional(),
	partner: looseBoolean(),
});

// `z_RegistrationsResponse` was removed with the `Registrations` route group:
// enrollment reads now return the joined row (`z_JoinedEnrollments`).

export const z_TeacherClassesResponse = z.object({
	teacher_id: positiveInt("Μη έγκυρο teacher_id"),
	class_id: positiveInt("Μη έγκυρο class_id"),
	priority: z.number().int().min(1, "Μη έγκυρη προτεραιότητα"),
	registration_number: z
		.string("Μη έγκυρος αριθμός έγκρισης")
		.nullable()
		.transform((v) => v ?? undefined)
		.optional(),
});

/** A row id. */
export const z_Id = z.number("Μη έγκυρο id").int("Μη έγκυρο id").min(0, "Μη έγκυρο id");

/**
 * Body of the id-list routes (`[id, …]`; the get-by-id routes read the first).
 * Never empty: an empty list would reach SQL as `IN ()` (a silent no-op or a
 * misleading "not found"), so it is rejected with a 400 instead.
 */
export const z_IdArray = z.array(z_Id, "Μη έγκυρη λίστα id").min(1, "Δεν επιλέχθηκε καμία εγγραφή");

/** Where a «Δήλωση Ενδιαφέροντος» was filled in (migration 0013). */
export const INTEREST_PAGES = ["home", "contact"] as const;

/** A greek or international phone number: 10–15 digits, spaces, dashes, dots, brackets and a leading + allowed. */
const z_InterestPhone = z
	.string("Μη έγκυρο τηλέφωνο")
	.trim()
	.regex(/^\+?[\d\s\-.()]+$/, "Μη έγκυρο τηλέφωνο")
	.refine((value) => {
		const digits = value.replace(/\D/g, "").length;
		return digits >= 10 && digits <= 15;
	}, "Το τηλέφωνο πρέπει να έχει 10 έως 15 ψηφία");

/**
 * Public «Δήλωση Ενδιαφέροντος» form (InterestDeclarations.post): the bare minimum to call or write back.
 * `website` is a honeypot — hidden from people, filled in only by bots (the route then stores nothing).
 */
export const z_InterestDeclarationInput = z
	.object({
		first_name: z.string("Μη έγκυρο όνομα").trim().min(1, "Συμπληρώστε το όνομα").max(80, "Το όνομα είναι πολύ μεγάλο"),
		last_name: z.string("Μη έγκυρο επώνυμο").trim().min(1, "Συμπληρώστε το επώνυμο").max(80, "Το επώνυμο είναι πολύ μεγάλο"),
		email: z.string().trim().pipe(z.email("Μη έγκυρο email").max(254, "Το email είναι πολύ μεγάλο")),
		phone: z_InterestPhone,
		message: z.string("Μη έγκυρο μήνυμα").trim().max(2000, "Το μήνυμα είναι πολύ μεγάλο (έως 2000 χαρακτήρες)").default(""),
		page: z.enum(INTEREST_PAGES).optional(),
		website: z.string().optional(),
		/** The department (0 Βυζαντινή, 1 Παραδοσιακή, 2 Ευρωπαϊκή), required. */
		class_id: z.literal([0, 1, 2], { error: "Επιλέξτε τμήμα" }),
		/** Instrument or lesson, required for Παραδοσιακή / Ευρωπαϊκή (the route checks it belongs to that department). */
		instrument_id: positiveInt("Επιλέξτε όργανο").optional(),
	})
	.superRefine((value, ctx) => {
		if (value.class_id !== 0 && value.instrument_id === undefined) ctx.addIssue({ code: "custom", path: ["instrument_id"], message: "Επιλέξτε όργανο" });
	});

/** A stored «Δήλωση Ενδιαφέροντος» as the admin page lists it. */
export const z_InterestDeclaration = z.object({
	id: positiveInt(),
	first_name: z.string(),
	last_name: z.string(),
	email: z.string(),
	phone: z.string(),
	message: z.string(),
	page: z.string(),
	created_at: positiveInt(),
	/** NULL on declarations made before the form asked for the department (migration 0016). */
	class_id: z.number().int().nullable(),
	/** The instrument's name (joined), NULL for Βυζαντινή, older declarations or a deleted instrument. */
	instrument: z.string().nullable(),
});

/*
 * ---- «Βοηθήματα»: βεβαιώσεις σπουδών / κατάταξης (Certificates.*, lib/documents/certificates) ----
 */

const z_CertificateYear = z.string().regex(/^\d{4}-\d{4}$/, "Μη έγκυρο σχολικό έτος");

/** What a certificate needs of a pupil (the shape lib/documents/certificates takes). */
export const z_CertificatePupil = z.object({
	id: positiveInt(),
	first_name: z.string(),
	last_name: z.string(),
	fathers_name: z.string(),
	birth_date: z.number().int(),
	am: z.number().int().nullable(),
	orphan_code: z.string(),
	transfer_year: z.string(),
	transfer_from: z.string(),
	stopped_year: z.string(),
});

export const z_CertificateEnrollment = z.object({
	registration_year: z.string(),
	class_id: z.number().int(),
	class_year: z.string(),
	instrument_id: z.number().int(),
	teacher_id: z.number().int(),
	evaluation: z.number().int(),
	/** «Προήχθη» marked on that year (1); the certificate's last line offers «Προήχθη στὸ …» by it. */
	pass: z.number().int(),
});

/** The principal who signs (the shape of `ExamSheets.list`'s signers). */
export const z_CertificateSigner = z.object({
	id: positiveInt(),
	fullname: z.string(),
	gender: z.enum(["M", "F"]),
	signature_name: z.string(),
	signature: z.string(),
	former: z.boolean(),
});

/** One pupil's register, for the «Βεβαίωση σπουδών» (and the «Βεβαίωση κατάταξης» of a pupil picked by name). */
export const z_CertificatePupilData = z.object({
	pupil: z_CertificatePupil,
	enrollments: z.array(z_CertificateEnrollment),
	/** instrument id → name, for the pupil's instruments. */
	instruments: z.record(z.string(), z.string()),
	/** Ministry decision of each year's κατατακτήριες (`decision:<year>`), by school year. */
	decisions: z.record(z.string(), z.string()),
	/** Day of each year's κατατακτήριες (`placement_date:<year>`, yyyy-mm-dd), by school year. */
	placement_dates: z.record(z.string(), z.string()),
	director: z_CertificateSigner.nullable(),
	/** The school stamp's file (`ExamSheets.stamp` streams it), or "". */
	stamp: z.string(),
});

/** The pupils placed by one school year's κατατακτήριες. */
export const z_CertificatePlacements = z.object({
	year: z_CertificateYear,
	exam_date: z.string(),
	decision: z.string(),
	rows: z.array(
		z.object({
			pupil: z_CertificatePupil,
			class_id: z.number().int(),
			instrument_id: z.number().int(),
			instrument_name: z.string(),
			class_year: z.string(),
			/** Marked «Κατάταξη» in the Μαθητολόγιο (false: a first enrollment above the starting class, without the mark). */
			flagged: z.boolean(),
		}),
	),
	/** Enrollments of that year still awaiting placement (no class yet): no certificate until they have one. */
	pending: positiveInt(),
	director: z_CertificateSigner.nullable(),
	stamp: z.string(),
});

export const z_PlacementDateSave = z.object({
	school_year: z_CertificateYear,
	/** yyyy-mm-dd, or '' to clear it. */
	date: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Μη έγκυρη ημερομηνία")]),
});

/*
 * ---- The documents' PDF and email (Documents.*, lib/documents/email.ts) ----
 */

/** The previewed pages as one self-contained HTML document (documentPdf.client.ts). */
const z_DocumentHtml = z.string().min(1, "Το έγγραφο είναι κενό").max(30_000_000, "Το έγγραφο είναι πολύ μεγάλο");

export const z_DocumentPdf = z.object({ html: z_DocumentHtml });

/** Who a document about one student is sent to: the Μαθητολόγιο's name and address ("" = none on file). */
export const z_DocumentRecipient = z.object({ name: z.string(), email: z.string() });

export const z_DocumentEmail = z.object({
	kind: z.enum(DOCUMENT_EMAIL_KINDS, { message: "Μη έγκυρο είδος εγγράφου" }),
	pupil_id: positiveInt(),
	class_id: z.number().int().min(0).max(2),
	instrument_id: z.number().int().min(0),
	/** "" when the document is not about one school year. */
	school_year: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{4}$/, "Μη έγκυρο σχολικό έτος")]),
	exam_kind: z.enum(EXAM_KINDS).optional(),
	/** «Βεβαίωση σπουδών, Παπαδόπουλος Γεώργιος»: the attachment's name, and the activity log's line. */
	title: z.string().trim().min(1).max(200),
	email: z.string().trim().pipe(z.email("Μη έγκυρο email").max(254, "Το email είναι πολύ μεγάλο")),
	message: z.string().trim().max(2000, "Το μήνυμα είναι πολύ μεγάλο"),
	html: z_DocumentHtml,
});

/** `dry_run`: nothing left (preview, a local run), only rendered and logged. */
export const z_DocumentEmailSent = z.object({ dry_run: z.boolean() });

/*
 * ---- «Δελτία Υποψηφίων» (ExamSheets.*, lib/examSheets) ----
 */

export const z_ExamKind = z.enum(["ptyxio", "diploma"], { message: "Μη έγκυρο είδος εξετάσεων" });
const z_SchoolYear = z.string().regex(/^\d{4}-\d{4}$/, "Μη έγκυρο σχολικό έτος");
const sheetText = (max = 200) => z.string().max(max, "Το κείμενο είναι πολύ μεγάλο");

export const z_ExamSheet = z.object({
	included: z.boolean(),
	name: sheetText(),
	father: sheetText(),
	birth_date: sheetText(20),
	gender: z.enum(["M", "F"]),
	department: sheetText(),
	institution: sheetText(300),
	rows: z.array(z.object({ year: sheetText(20), level: sheetText(60) })).max(30),
	am: sheetText(20),
	narrative: sheetText(3000),
	grades_title: sheetText(),
	grades: z.array(z.object({ subject: sheetText(), grade: sheetText(60) })).max(30),
	teacher_id: z.number().int().nullable(),
});

export const z_ExamSheetBatch = z.object({
	protocol: sheetText(40),
	/** yyyy-mm-dd, or '' */
	date: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Μη έγκυρη ημερομηνία")]),
	exam_month: sheetText(60),
});

export const z_ExamSheetEntry = z.object({
	key: z.string(),
	pupil_id: positiveInt(),
	instrument_id: z.number().int(),
	class_id: z.number().int(),
	department: z.string(),
	department_label: z.string(),
	defaults: z_ExamSheet,
	overrides: z_ExamSheet.partial(),
	warnings: z.array(z.string()),
});

export const z_ExamSheetSigner = z.object({
	id: positiveInt(),
	fullname: z.string(),
	gender: z.enum(["M", "F"]),
	signature_name: z.string(),
	/** The stored signature's key (a cache-buster for the image URL), '' without one. */
	signature: z.string(),
	former: z.boolean(),
});

export const z_ExamSheetsList = z.object({
	sheets: z.array(z_ExamSheetEntry),
	batches: z.record(z.string(), z_ExamSheetBatch),
	signers: z.array(z_ExamSheetSigner),
	director_id: z.number().int().nullable(),
	/** The school stamp's file (`ExamSheets.stamp` streams it), or "" when none was uploaded. */
	stamp: z.string(),
});

export const z_ExamSheetSave = z.object({
	school_year: z_SchoolYear,
	kind: z_ExamKind,
	pupil_id: positiveInt(),
	instrument_id: z.number().int().min(0),
	overrides: z_ExamSheet.partial(),
});

export const z_ExamSheetBatchSave = z_ExamSheetBatch.extend({
	school_year: z_SchoolYear,
	kind: z_ExamKind,
	department: z.string().regex(/^(byz|par-\d+)$/, "Μη έγκυρο τμήμα"),
});

/** Tick / untick candidates in one go (one, or a whole department). */
export const z_ExamSheetsIncluded = z.object({
	school_year: z_SchoolYear,
	kind: z_ExamKind,
	sheets: z
		.array(z.object({ pupil_id: positiveInt(), instrument_id: z.number().int().min(0) }))
		.min(1)
		.max(500),
	included: z.boolean(),
});

/**
 * Each school year's κατατακτήριες: the ministry decision and the exam day (yyyy-mm-dd; '' clears it), and the day of
 * the απολυτήριες (`final_date`, the default day of a new «Πρακτικό απολυτηρίων»). A row without `exam_date` /
 * `final_date` leaves that stored day as it is (older callers send only the decisions).
 */
export const z_ExamDecisions = z
	.array(
		z.object({
			year: z_SchoolYear,
			decision: sheetText(60),
			exam_date: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Μη έγκυρη ημερομηνία")]).optional(),
			final_date: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Μη έγκυρη ημερομηνία")]).optional(),
		}),
	)
	.max(40);

/*
 * ---- «Πρακτικά» of the exams (ExamMinutes.*, lib/documents/minutes.ts, the «Βοηθήματα» page) ----
 */

export const z_MinutesKind = z.enum(["final", "placement"], { message: "Μη έγκυρο είδος πρακτικού" });
const minutesText = (max = 200) => z.string().trim().max(max, "Το κείμενο είναι πολύ μεγάλο");
const z_Gender = z.enum(["M", "F"], { message: "Μη έγκυρο φύλο" });
const z_EntryExam = z.enum(["ptyxio", "diploma", ""], { message: "Μη έγκυρο είδος εξετάσεων" });

export const z_MinutesMember = z.object({
	teacher_id: z.number().int().positive().nullable(),
	/** «Επώνυμο Όνομα», nominative (the signatures). */
	name: minutesText(120),
	/** The accusative of the committee list; '' = guessed from `name`. */
	name_acc: minutesText(120),
	role: minutesText(200),
});

export const z_MinutesEntry = z.object({
	pupil_id: z.number().int().positive().nullable(),
	exam: z_EntryExam,
	first_name: minutesText(80),
	last_name: minutesText(80),
	father: minutesText(80),
	title: minutesText(60),
	grade: minutesText(40),
});

/** One Πρακτικό as the editor sends it (`id` null = a new one). */
export const z_MinutesSave = z.object({
	id: z.number().int().positive().nullable(),
	kind: z_MinutesKind,
	school_year: z
		.string()
		.regex(/^\d{4}-\d{4}$/, "Μη έγκυρο σχολικό έτος")
		.refine((y) => Number(y.slice(5)) === Number(y.slice(0, 4)) + 1, "Μη έγκυρο σχολικό έτος"),
	department: z.string().regex(/^(byz|par-\d+)$/, "Μη έγκυρο τμήμα"),
	department_title: minutesText(240),
	exam_date: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Μη έγκυρη ημερομηνία")]),
	exam_time: z.union([z.literal(""), z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/, "Μη έγκυρη ώρα (π.χ. 18:00)")]),
	decision: minutesText(80),
	name_order: z.enum(["first_last", "last_first"]),
	committee: z.array(z_MinutesMember).min(1, "Η επιτροπή χρειάζεται τουλάχιστον τον Πρόεδρο").max(15, "Έως 15 μέλη επιτροπής"),
	representative: z.object({ name: minutesText(120), gender: z_Gender }),
	entries: z.array(z_MinutesEntry).max(200, "Έως 200 υποψήφιοι"),
	/** Placement: the committee block's letter («Α»), '' = none. */
	section: minutesText(4),
	/** Placement: the ΟΡΓΑΝΟ column («Βιολί»), '' = no such column. */
	instrument: minutesText(60),
	/** Printed in polytonic (lib/documents/minutesPolytonic.ts); older clients send nothing: monotonic. */
	polytonic: z.boolean().default(false),
});

export const z_Minutes = z_MinutesSave.extend({
	id: z.number().int().positive(),
	created_at: z.number().int(),
	updated_at: z.number().int(),
});

export const z_MinutesCandidate = z.object({
	pupil_id: z.number().int().positive(),
	department: z.string(),
	exam: z_EntryExam,
	first_name: z.string(),
	last_name: z.string(),
	father: z.string(),
	title: z.string(),
	/** Placement: marked «Κατάταξη» in the register (false: a first enrollment above the starting class, offered only). */
	flagged: z.boolean(),
});

export const z_MinutesList = z.object({
	minutes: z.array(z_Minutes),
	candidates: z.array(z_MinutesCandidate),
	/** Every department with candidates or a Πρακτικό this year: its label (Βυζαντινή Μουσική / the instrument). */
	departments: z.array(z.object({ key: z.string(), label: z.string(), class_id: z.number().int() })),
	/** The teachers who can sit on a committee (former ones last). */
	teachers: z.array(z.object({ id: z.number().int(), fullname: z.string(), gender: z_Gender, former: z.boolean() })),
	/** The principal («Δελτία Υποψηφίων» → «Διευθυντής και αποφάσεις»), who presides. */
	director_id: z.number().int().nullable(),
	/**
	 * The year's exam day (yyyy-mm-dd) from «Υπογραφές και αποφάσεις» (`placement_date:` / `final_date:`), and for the
	 * κατατακτήριες the ministry decision, as stored for the certificates; '' when not set.
	 */
	exam_date: z.string(),
	decision: z.string(),
});

/* ---- «Μαζικά email» (migration 0020, lib/campaigns) ---- */

const z_OptionalSchoolYear = z.union([z.literal(""), z_SchoolYear]);
const z_ClassId = z.number().int().min(0).max(2, "Μη έγκυρο τμήμα");
const idList = (max: number) => z.array(z.number().int().positive()).max(max, `Έως ${max} επιλογές`);

/** The limits keep a group's query under D1's 100 bound values. */
export const z_AudienceGroup = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("students"),
		years: z.array(z_SchoolYear).max(15, "Έως 15 σχολικά έτη (ή κανένα, για όλα)"),
		departments: z.array(z.object({ class_id: z_ClassId, class_years: z.array(z.string().max(40)).max(11) })).max(3),
		teacher_ids: idList(30),
		instrument_ids: idList(20),
		not_enrolled_in: z_OptionalSchoolYear,
	}),
	z.object({ type: z.literal("teachers"), class_ids: z.array(z_ClassId).max(3), teacher_ids: idList(90) }),
	z.object({ type: z.literal("newsletter"), not_enrolled_since: z_OptionalSchoolYear }),
]);
export const z_Audience = z.array(z_AudienceGroup).max(10, "Έως 10 ομάδες παραληπτών");

export const z_CampaignFile = z.object({
	key: z.string().regex(/^emails\/(files|attachments)\/[\w.-]+$/, "Μη έγκυρο αρχείο"),
	name: z.string().min(1).max(200),
	type: z.string().max(120),
	size: z.number().int().min(0),
	kind: z.enum(["image", "attachment"]),
});

const z_Tone = z.enum(TONES);
const designLine = z.string().max(1000);
const designText = z.string().max(5000);
const z_DesignBlock = z.discriminatedUnion("t", [
	z.object({ t: z.literal("hero"), tone: z_Tone, kicker: designLine, title: designLine, subtitle: designLine }),
	z.object({ t: z.literal("p"), text: designText }),
	z.object({ t: z.literal("heading"), text: designText }),
	z.object({ t: z.literal("center"), text: designText }),
	z.object({ t: z.literal("event"), tone: z_Tone, date: z.string().max(10), time: designLine, place: designLine, extra: designLine }),
	z.object({ t: z.literal("box"), tone: z_Tone, title: designLine, items: z.array(z.object({ icon: z.string().max(16), text: designText })).max(60) }),
	z.object({ t: z.literal("steps"), title: designLine, items: z.array(designText).max(60) }),
	z.object({ t: z.literal("schedule"), title: designLine, rows: z.array(z.object({ time: designLine, text: designText })).max(60) }),
	z.object({ t: z.literal("quote"), text: designText, source: designLine }),
	z.object({ t: z.literal("image"), key: z.string().max(200), size: z.enum(IMAGE_SIZES), caption: designLine }),
	z.object({ t: z.literal("button"), label: designLine, url: designLine, style: z.enum(BUTTON_STYLES) }),
	z.object({ t: z.literal("divider") }),
	z.object({ t: z.literal("note"), text: designText }),
	z.object({ t: z.literal("sign"), greeting: designLine, name: designLine }),
]);
/** A designed email (lib/campaigns/design.ts); the secretariat may save a block half filled in. */
export const z_Design = z.object({ badge: designLine, blocks: z.array(z_DesignBlock).max(MAX_BLOCKS + 20, "Πολλά στοιχεία στο email") });

const campaignFields = {
	subject: z.string().trim().max(200, "Ο τίτλος είναι πολύ μεγάλος (έως 200 χαρακτήρες)"),
	body: z.string().max(20000, "Το κείμενο είναι πολύ μεγάλο (έως 20.000 χαρακτήρες)"),
	button_label: z.string().trim().max(80, "Το κείμενο του κουμπιού είναι πολύ μεγάλο (έως 80 χαρακτήρες)"),
	button_url: z.union([
		z.literal(""),
		z
			.string()
			.trim()
			.max(1000)
			.regex(/^https?:\/\/[^\s"<>]+$/i, "Ο σύνδεσμος του κουμπιού πρέπει να ξεκινά με https://"),
	]),
	audience: z_Audience,
	files: z.array(z_CampaignFile).max(12, "Έως 12 αρχεία"),
	design: z_Design.nullable(),
};
export const z_CampaignSave = z.object({ id: z.number().int().positive().optional(), ...campaignFields });

export const CAMPAIGN_STATUSES = ["draft", "sending", "paused", "sent", "cancelled"] as const;
export const z_CampaignSummary = z.object({
	id: z.number().int(),
	status: z.enum(CAMPAIGN_STATUSES),
	subject: z.string(),
	dry_run: z.number().int(),
	pause_reason: z.string(),
	not_before: z.number().int(),
	created_by: z.string(),
	sent_by: z.string(),
	updated_at: z.number().int(),
	started_at: z.number().int().nullable(),
	finished_at: z.number().int().nullable(),
	total: z.number().int(),
	sent: z.number().int(),
	failed: z.number().int(),
	skipped: z.number().int(),
});
export const z_ViberPostRow = z.object({
	channel_name: z.string(),
	status: z.enum(["sent", "partial", "failed"]),
	error: z.string(),
	posted_by: z.string(),
	posted_at: z.number().int(),
});
export const z_Campaign = z_CampaignSummary.extend({
	body: z.string(),
	button_label: z.string(),
	button_url: z.string(),
	audience: z_Audience,
	files: z.array(z_CampaignFile),
	design: z_Design.nullable(),
	/** The email as it was sent, frozen by `send` ('' for a draft): the sent email's preview shows it. */
	html: z.string(),
	/** Every post of it to a Viber channel, newest first. */
	viber: z.array(z_ViberPostRow),
	/** The addresses that did not get it, with the reason. */
	problems: z.array(z.object({ email: z.string(), status: z.string(), error: z.string() })),
});
export const z_CampaignOptions = z.object({
	years: z.array(z.string()),
	teachers: z.array(z.object({ id: z.number().int(), fullname: z.string(), former: z.boolean() })),
	instruments: z.array(z.object({ id: z.number().int(), name: z.string(), type: z.string() })),
});
export const z_CampaignAudienceCount = z.object({
	total: z.number().int(),
	teachers: z.number().int(),
	/** How many each group holds by itself (the total counts an address once). */
	counts: z.array(z.number().int()),
});
/** `total`: the number the admin confirmed. If the audience has changed since, nothing is sent. */
export const z_CampaignSend = z.object({ id: z.number().int().positive(), total: z.number().int().positive("Δεν υπάρχουν παραλήπτες") });
export const z_CampaignAction = z.object({ id: z.number().int().positive(), action: z.enum(["pause", "resume", "cancel", "retry"]) });
/** A draft for the assistant: `design` null = the first design, otherwise `message` says what to change in it. */
export const z_CampaignDesignInput = z.object({
	id: z.number().int().positive().optional(),
	...campaignFields,
	body: z.string().max(8000, "Ο βοηθός δέχεται έως 8.000 χαρακτήρες"),
	message: z.string().trim().max(1500, "Το μήνυμα είναι πολύ μεγάλο (έως 1.500 χαρακτήρες)"),
	/** What was said before, oldest first. */
	chat: z.array(z.string().max(1500)).max(12),
	/** Lay the present text out from the beginning. */
	again: z.boolean(),
});
export const z_CampaignDesign = z.object({
	subject: z.string(),
	/** Null: the assistant only answered. */
	design: z_Design.nullable(),
	reply: z.string(),
	/** What the secretariat should look at. */
	notes: z.array(z.string()),
	/** Links, emails, weekdays and numbers that were lost or made up. */
	facts: z.object({ lost: z.array(z.string()), added: z.array(z.string()) }),
	words: z.object({ fixed: z.array(z.tuple([z.string(), z.string()])), lost: z.array(z.string()), added: z.array(z.string()) }),
});
export const z_CampaignFileUpload = z.object({
	name: z.string().min(1, "Μη έγκυρο όνομα αρχείου").max(200, "Μη έγκυρο όνομα αρχείου"),
	kind: z.enum(["image", "attachment"]),
	fileType: z.string().max(120),
	fileData: z_BlobUpload,
});
export const z_ViberChannel = z.object({
	id: z.number().int(),
	name: z.string(),
	uri: z.string(),
	icon: z.string(),
	subscribers: z.number().int(),
	connected_by: z.string(),
	connected_at: z.number().int(),
});
/** A channel's token, as Viber shows it in «Developer Tools». */
export const z_ViberConnect = z.object({
	token: z
		.string()
		.trim()
		.min(20, "Επικολλήστε ολόκληρο τον κωδικό του καναλιού")
		.max(200, "Ο κωδικός δεν μοιάζει με κωδικό καναλιού Viber")
		.regex(/^[A-Za-z0-9-]+$/, "Ο κωδικός δεν μοιάζει με κωδικό καναλιού Viber"),
});
export const z_ViberPost = z.object({
	id: z.number().int().positive(),
	channel_ids: z.array(z.number().int().positive()).min(1, "Διαλέξτε τουλάχιστον ένα κανάλι").max(20),
});
/** MailerSend's plan as the school has it (migration 0026, services/emailWorker/src/mailLimits.ts). */
export const z_MailLimitSettings = z.object({
	allowance: z.number().int().min(100, "Τουλάχιστον 100 email").max(1_000_000),
	period_start: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Μη έγκυρη ημερομηνία")]),
	reserve: z.number().int().min(0).max(100_000),
	daily_reserve: z.number().int().min(0).max(1000),
});
export const z_MailLimitsView = z.object({
	/** MailerSend's numbers now; null when the emails worker did not answer. */
	limits: z
		.object({
			daily: z.object({ quota: z.number(), remaining: z.number(), reset: z.string(), room: z.number(), exact: z.boolean() }),
			period: z.object({
				allowance: z.number(),
				reserve: z.number(),
				used: z.number(),
				room: z.number(),
				start: z.number(),
				end: z.number().nullable(),
				exact: z.boolean(),
			}),
			days: z.array(z.object({ date: z.string(), sent: z.number() })),
		})
		.nullable(),
	settings: z_MailLimitSettings,
	/** Campaign emails waiting in the queue. */
	pending: z.number().int(),
});
export const z_EmailOptout = z.object({ email: z.string().trim().pipe(z.email("Μη έγκυρο email").max(254)) });

/*
 * ---- «Πτυχία και Διπλώματα» (Degrees.*, lib/documents/degrees.ts, migration 0023) ----
 */

const z_DegreeSigner = z.object({ name: sheetText(120), teacher_id: z.number().int().nullable() });
const z_DegreeGrade = z.object({ subject: sheetText(), grade: sheetText(60) });

export const z_Degree = z.object({
	title: sheetText(120),
	gender: z.enum(["M", "F"]),
	name: sheetText(),
	father: sheetText(),
	birth_place: sheetText(),
	birth_when: sheetText(60),
	narrative: sheetText(4000),
	grade: sheetText(60),
	parts: z.array(z_DegreeGrade).max(6),
	grades_intro: sheetText(),
	grades: z.array(z_DegreeGrade).max(30),
	president: z_DegreeSigner,
	teacher: z_DegreeSigner,
	teacher_label: sheetText(80),
	members: z.array(z_DegreeSigner).max(15),
});

/** A title's edits (lib/documents/degrees.ts `DegreeOverrides`): a part left `null` follows the computed one. */
export const z_DegreeOverrides = z_Degree
	.omit({ parts: true })
	.partial()
	.extend({ parts: z.array(z_DegreeGrade.nullable()).max(6).optional() });

/** One title of the year: who, from which Πρακτικό, its number, the computed title and the secretariat's edits. */
export const z_DegreeEntry = z.object({
	key: z.string(),
	kind: z_ExamKind,
	pupil_id: positiveInt(),
	instrument_id: z.number().int(),
	class_id: z.number().int(),
	/** «Βυζαντινή Μουσική» or the instrument. */
	department_label: z.string(),
	/** The Πρακτικό the title comes from, and its day and decision (the «Βεβαίωση πτυχίου» prints them). */
	minutes_id: positiveInt(),
	exam_date: z.string(),
	decision: z.string(),
	number: z.number().int().nullable(),
	defaults: z_Degree,
	overrides: z_DegreeOverrides,
	warnings: z.array(z.string()),
});

export const z_DegreesList = z.object({
	degrees: z.array(z_DegreeEntry),
	/** The year's Πρακτικά απολυτηρίων, in exam order: one group of titles each. */
	minutes: z.array(z.object({ id: positiveInt(), department: z.string(), department_label: z.string(), exam_date: z.string(), titles: positiveInt() })),
	/** Candidates of the Πρακτικά not linked to a pupil of the register (typed by hand): no title for them. */
	unlinked: positiveInt(),
	/** One above the highest «Ἀρ. τίτλου» given so far (any year), null before the first. */
	next_number: z.number().int().nullable(),
	signers: z.array(z_ExamSheetSigner),
	director: z_CertificateSigner.nullable(),
	stamp: z.string(),
});

const z_DegreeTitle = z.object({ kind: z_ExamKind, pupil_id: positiveInt(), instrument_id: z.number().int().min(0) });
const z_DegreeNumber = z.number().int().min(1, "Μη έγκυρος αριθμός τίτλου").max(999999, "Μη έγκυρος αριθμός τίτλου");

export const z_DegreeSave = z_DegreeTitle.extend({
	school_year: z_SchoolYear,
	number: z_DegreeNumber.nullable(),
	overrides: z_DegreeOverrides,
});

/** Numbers the titles in the given order from `start` (null: takes their numbers away). */
export const z_DegreesNumber = z.object({
	school_year: z_SchoolYear,
	start: z_DegreeNumber.nullable(),
	titles: z.array(z_DegreeTitle).min(1).max(300),
});

/*
 * ---- «Αναδιαβάθμιση διδασκόντων» (TeacherRanks.*, lib/teachers/upgrade.ts, migrations 0024 and 0029) ----
 */

export const z_RankTitle = z.union([z.literal(0), z.literal(1), z.literal(2)], { message: "Μη έγκυρη βαθμίδα" }); // as teachers.title
const z_RankClass = z.number().int().min(0, "Μη έγκυρο τμήμα").max(2, "Μη έγκυρο τμήμα");
const z_RankDecision = z.string().trim().max(120, "Η απόφαση είναι πολύ μεγάλη (έως 120 χαρακτήρες)");

/** The teacher's approvals in one music type, one per degree (`MAX_TRACKS`, lib/teachers/upgrade.ts). */
const z_RankTrack = z.number().int().min(0, "Μη έγκυρο πτυχίο").max(2, "Έως 3 πτυχία");
const z_RankTrackLabel = z.string().trim().max(80, "Η περιγραφή του πτυχίου είναι πολύ μεγάλη (έως 80 χαρακτήρες)");

/**
 * One rank of a teacher in one music type and approval (`track`, one per degree; `track_label` names it for the
 * secretariat): from which school year, approved by which ministry decision.
 */
export const z_TeacherRank = z.object({
	class_id: z_RankClass,
	track: z_RankTrack,
	track_label: z_RankTrackLabel,
	title: z_RankTitle,
	from_year: z_SchoolYear,
	decision: z_RankDecision,
});

/** The current teachers with their register years (pupils per year and music type) and stored ranks. */
export const z_TeacherRanksList = z.object({
	teachers: z.array(
		z.object({
			id: positiveInt(),
			fullname: z.string(),
			gender: z.enum(["M", "F"]),
			title: z_RankTitle,
			classes: z.array(z.number().int()),
			years: z.array(z.object({ class_id: z.number().int(), year: z.string(), pupils: z.number().int() })),
			ranks: z.array(z_TeacherRank),
		}),
	),
	director: z_CertificateSigner.nullable(),
	/** The school stamp's file (`ExamSheets.stamp` streams it), or "". */
	stamp: z.string(),
});

/** A teacher's rank today and the ranks of one music type (they replace the stored ones of that music type). */
export const z_TeacherRanksSave = z.object({
	teacher_id: positiveInt(),
	class_id: z_RankClass,
	title: z_RankTitle,
	ranks: z.array(z_TeacherRank.omit({ class_id: true })).max(9),
});

/** «Ορισμός ως Καθηγητές»: the ministry approved the upgrade of these teachers from a school year, by a decision. */
export const z_TeacherPromote = z.object({
	ids: z.array(positiveInt()).min(1, "Δεν επιλέχθηκε διδάσκων").max(100),
	class_id: z_RankClass,
	school_year: z_SchoolYear,
	decision: z_RankDecision,
});
