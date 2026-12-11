/**
 * «Αναδιαβάθμιση διδασκόντων» (tab `anavathmisi` of «Έγγραφα Σχολής»): a Δάσκαλος or Ἐπιμελητής who completes five
 * school years of teaching is upgraded to Καθηγητής by the ministry, on the school's letter. Client-safe, pure; shared
 * by the tab, the routes (`TeacherRanks.*`) and the unit test.
 *
 * - `departmentYears`: the school years a teacher had pupils in one department (the register, `pupil_enrollments`),
 *   which of them are completed (before the running school year), the running one and the years without pupils between.
 * - `upgradeStatus`: how far from the five years (`UPGRADE_YEARS`). Only a hint: the secretariat decides.
 * - `letterPeriods`: the completed years split by the rank the teacher taught in (`teacher_ranks`, migration 0024:
 *   Ἐπιμελητής / Δάσκαλος from a school year, approved by a ministry decision).
 * - Tracks (migration 0029): a teacher may hold one approval per degree in the same music type («είχε 3 πτυχία», the
 *   principal on his January 2026 letter, which names that teacher twice: Δάσκαλος from 2019-2020 by one decision and
 *   from 2020-2021 by another). Each track has its own ranks and is one mention in the letter; the register cannot
 *   tell the degrees' pupils apart, so every track counts the department's years from its own first rank.
 * - `buildUpgradeLetter`: the letter to the ministry as the principal writes it (his letters of January and September
 *   2026): one lettered paragraph (α., β., …) per mention, mentions with the same history in one paragraph, the
 *   singular for one teacher. `**…**` marks bold, as in the certificates.
 * - Only Βυζαντινή (`UPGRADE_DEPARTMENTS`): the teachers of Παραδοσιακή are «Καθηγητὲς Παραδοσιακῆς Μουσικῆς» (the
 *   principal, December 2026: neither the five-year rule nor the Δάσκαλος wording applies to them).
 */
import { BLANK } from "@lib/examSheets/text";
import { toPolytonic } from "@lib/examSheets/polytonic";
import { schoolYearOf } from "@lib/pupils/years";

/** As `teachers.title`: 0 Καθηγητής, 1 Δάσκαλος, 2 Επιμελητής. */
export type RankTitle = 0 | 1 | 2;
export type Gender = "M" | "F";
/** One stored rank (`teacher_ranks`); `track`: the approval (degree) it belongs to, `track_label` names it. */
export type RankRow = { class_id: number; track: number; track_label: string; title: RankTitle; from_year: string; decision: string };
/** The pupils a teacher had in one school year of one department (the register). */
export type YearRow = { class_id: number; year: string; pupils: number };
/** A current teacher with the register's years and the stored ranks (`TeacherRanks.list`). */
export type UpgradeTeacher = {
	id: number;
	fullname: string;
	gender: Gender;
	title: RankTitle;
	/** The music types of the teacher's classes (`teacher_classes`). */
	classes: number[];
	years: YearRow[];
	ranks: RankRow[];
};

/** Completed school years of teaching that bring the upgrade. */
export const UPGRADE_YEARS = 5;

/**
 * The departments the letter is written for (the rank names the music taught). Only Βυζαντινή: the teachers of
 * Παραδοσιακή are «Καθηγητὲς Παραδοσιακῆς Μουσικῆς», with no Δάσκαλος / Ἐπιμελητής rank to be upgraded from (the
 * principal's answer, December 2026).
 */
export const UPGRADE_DEPARTMENTS = [{ class_id: 0, label: "Βυζαντινή Μουσική" }] as const;

/** Approvals (degrees) one teacher may hold in one music type. */
export const MAX_TRACKS = 3;

/** The music in the letter, in the genitive («Δάσκαλος Βυζαντινῆς Μουσικῆς»). */
export const MUSIC_GENITIVE: Record<number, string> = { 0: "Βυζαντινῆς Μουσικῆς", 1: "Παραδοσιακῆς Μουσικῆς", 2: "Εὐρωπαϊκῆς Μουσικῆς" };

/** The ranks, lowest first (the order in which a teacher holds them). */
export const RANK_ORDER: readonly RankTitle[] = [2, 1, 0];
export const RANK_LABELS: Record<RankTitle, string> = { 0: "Καθηγητής", 1: "Δάσκαλος", 2: "Επιμελητής" };

/** "2019-2020" → "2020-2021". */
export const nextSchoolYear = (year: string) => schoolYearOf(Number(year.slice(0, 4)) + 1);

/** Whether the teacher belongs on the department's list: a class there, pupils there, or a rank there. */
export const teachesIn = (teacher: Pick<UpgradeTeacher, "classes" | "years" | "ranks">, classId: number) =>
	teacher.classes.includes(classId) || teacher.years.some((y) => y.class_id === classId) || teacher.ranks.some((r) => r.class_id === classId);

export type DepartmentYears = {
	/** Every school year with pupils in the department, oldest first. */
	years: YearRow[];
	/** The years before the running school year: the ones that count. */
	completed: string[];
	/** The running school year (and any later one), when it has pupils: it counts once it ends. */
	running: string[];
	/** School years between the first and the last without a pupil of the teacher in the register. */
	gaps: string[];
};

/** The register's years of one teacher in one department (`currentYear`: the running school year, "2026-2027"). */
export function departmentYears(rows: YearRow[], classId: number, currentYear: string): DepartmentYears {
	const byYear = new Map<string, number>();
	for (const row of rows) if (row.class_id === classId && row.pupils > 0) byYear.set(row.year, (byYear.get(row.year) ?? 0) + row.pupils);
	const years = [...byYear].map(([year, pupils]) => ({ class_id: classId, year, pupils })).sort((a, b) => a.year.localeCompare(b.year));
	const names = years.map((y) => y.year);
	const gaps: string[] = [];
	if (names.length > 1) {
		for (let year = nextSchoolYear(names[0]!); year < names.at(-1)!; year = nextSchoolYear(year)) if (!byYear.has(year)) gaps.push(year);
	}
	return { years, completed: names.filter((y) => y < currentYear), running: names.filter((y) => y >= currentYear), gaps };
}

/**
 * `eligible`: five completed years or more; `soon`: four, and pupils in the running year (the fifth ends with it);
 * `not_yet`: the rest.
 */
export type UpgradeStatus = "eligible" | "soon" | "not_yet";
export function upgradeStatus(years: DepartmentYears, currentYear: string): UpgradeStatus {
	if (years.completed.length >= UPGRADE_YEARS) return "eligible";
	if (years.completed.length === UPGRADE_YEARS - 1 && years.running.includes(currentYear)) return "soon";
	return "not_yet";
}

/** The ranks of one department in the order they were held (by school year, the lower rank first on the same year). */
export const departmentRanks = (ranks: RankRow[], classId: number) =>
	ranks
		.filter((r) => r.class_id === classId)
		.sort((a, b) => a.from_year.localeCompare(b.from_year) || RANK_ORDER.indexOf(a.title) - RANK_ORDER.indexOf(b.title));

/** One approval (degree) of a teacher in one department, with its ranks in the order held. */
export type RankTrack = { track: number; label: string; ranks: RankRow[] };

/** The approvals of one department, by track number. */
export function departmentTracks(ranks: RankRow[], classId: number): RankTrack[] {
	const byTrack = new Map<number, RankRow[]>();
	for (const rank of departmentRanks(ranks, classId)) byTrack.set(rank.track, [...(byTrack.get(rank.track) ?? []), rank]);
	return [...byTrack]
		.sort((a, b) => a[0] - b[0])
		.map(([track, rows]) => ({ track, label: rows.find((r) => r.track_label.trim())?.track_label.trim() ?? "", ranks: rows }));
}

/** «Πτυχίο 2», or the label the secretariat gave it. */
export const trackName = (track: Pick<RankTrack, "track" | "label">) => track.label || `Πτυχίο ${track.track + 1}`;

/**
 * Why a teacher's ranks cannot be saved (a rank twice in one approval, a higher rank starting before a lower one);
 * null when they can. Each track (approval) is checked on its own.
 */
export function rankOrderError(ranks: (Pick<RankRow, "title" | "from_year"> & { track?: number })[]): string | null {
	const tracks = [...new Set(ranks.map((r) => r.track ?? 0))];
	for (const track of tracks) {
		const of = ranks.filter((r) => (r.track ?? 0) === track);
		const prefix = tracks.length > 1 ? `Πτυχίο ${track + 1}: ` : "";
		const titles = of.map((r) => r.title);
		if (new Set(titles).size !== titles.length) return `${prefix}Κάθε βαθμίδα δηλώνεται μία φορά`;
		const held = RANK_ORDER.map((title) => of.find((r) => r.title === title)).filter((r) => !!r);
		for (let i = 1; i < held.length; i++) {
			if (held[i]!.from_year < held[i - 1]!.from_year) {
				return `${prefix}Η βαθμίδα «${RANK_LABELS[held[i]!.title]}» δεν μπορεί να αρχίζει πριν από τη βαθμίδα «${RANK_LABELS[held[i - 1]!.title]}»`;
			}
		}
	}
	return null;
}

/** The completed years taught in one rank below Καθηγητής, and the ministry decision of that rank ('' = not given). */
export type Period = { title: 1 | 2; years: string[]; decision: string };

/**
 * The completed years split by rank, in one approval (`track`; every track when left out, for a teacher with one).
 * Every year belongs to the latest rank that had started by then; years before the first stored rank, and years as
 * Καθηγητής, stay out of the letter (`unranked`). Without stored ranks the teacher's rank today covers every year,
 * with no decision (the secretariat fills it in).
 */
export function letterPeriods(input: { title: RankTitle; ranks: RankRow[]; classId: number; completed: string[]; track?: number }): {
	periods: Period[];
	unranked: string[];
	notes: string[];
} {
	const ranks = departmentRanks(input.ranks, input.classId).filter((r) => input.track === undefined || r.track === input.track);
	const notes: string[] = [];
	if (ranks.length === 0) {
		notes.push("δεν έχουν καταχωριστεί βαθμίδες (από ποιο έτος, με ποια απόφαση)");
		const title = input.title === 0 ? 1 : input.title;
		return { periods: input.completed.length ? [{ title, years: [...input.completed], decision: "" }] : [], unranked: [], notes };
	}
	const unranked: string[] = [];
	const byTitle = new Map<RankTitle, Period>();
	for (const year of input.completed) {
		const rank = ranks.filter((r) => r.from_year <= year).at(-1);
		if (!rank || rank.title === 0) {
			if (!rank) unranked.push(year);
			continue;
		}
		const period = byTitle.get(rank.title) ?? { title: rank.title, years: [], decision: rank.decision.trim() };
		period.years.push(year);
		byTitle.set(rank.title, period);
	}
	const periods = RANK_ORDER.map((title) => byTitle.get(title)).filter((p): p is Period => !!p);
	if (unranked.length) notes.push(`τα έτη ${joinAnd(unranked, " και ")} είναι πριν από την πρώτη καταχωρισμένη βαθμίδα και δεν γράφονται`);
	for (const period of periods) if (!period.decision) notes.push(`λείπει η απόφαση της βαθμίδας «${RANK_LABELS[period.title]}»`);
	for (const rank of ranks) {
		if (rank.title !== 0 && !byTitle.has(rank.title)) notes.push(`κανένα ολοκληρωμένο έτος με μαθητές ως «${RANK_LABELS[rank.title]}»`);
	}
	return { periods, unranked, notes };
}

/*
 * ---- The letter ----
 */

export const MINISTRY_RECIPIENT = [
	"Πρὸς",
	"Τὸ ΥΠ.ΠΟ.",
	"Γεν. Δ/νση Σύγχρονου Πολιτισμοῦ",
	"Δ/νση Καλλιτεχνικῆς Ἐκπαίδευσης",
	"Τμῆμα Μουσικῆς Ἐκπαίδευσης",
	"Ρεθύμνου 1, Τ.Κ. 106 82 Αθήνα",
].join("\n");

export const LETTER_OPENING = "Διὰ τοῦ παρόντος σᾶς γνωρίζουμε ὅτι";

/** What the secretariat may correct before printing (nothing of it is stored). */
export type UpgradeLetter = {
	/** Ἀριθμ. Πρωτ. */
	protocol: string;
	/** yyyy-mm-dd */
	date: string;
	/** The address block, one line per line. */
	recipient: string;
	/** «Διὰ τοῦ παρόντος σᾶς γνωρίζουμε ὅτι:» on a line of its own; '' for one teacher (the paragraph opens with it). */
	intro: string;
	paragraphs: string[];
	closing: string;
};

/** One mention of a teacher in the letter: one approval (`track`) and its periods. */
export type LetterTeacher = { id: number; name: string; surname: string; gender: Gender; track?: number; periods: Period[] };

const RANK_FORMS: Record<1 | 2, Record<Gender, [one: string, many: string]>> = {
	1: { M: ["Δάσκαλος", "Δάσκαλοι"], F: ["Δασκάλα", "Δασκάλες"] },
	2: { M: ["Ἐπιμελητὴς", "Ἐπιμελητὲς"], F: ["Ἐπιμελήτρια", "Ἐπιμελήτριες"] },
};
/** «σὲ Καθηγητὲς …», the accusative. */
const PROFESSOR_FORMS: Record<Gender, [one: string, many: string]> = { M: ["Καθηγητὴ", "Καθηγητὲς"], F: ["Καθηγήτρια", "Καθηγήτριες"] };

const UNITS = ["", "α", "β", "γ", "δ", "ε", "στ", "ζ", "η", "θ"];
const TENS = ["", "ι", "κ", "λ", "μ", "ν", "ξ", "ο", "π", "ϙ"];
/** 1 → "α", 6 → "στ", 11 → "ια": the labels of the letter's paragraphs. */
export const greekNumeral = (n: number) => (Number.isInteger(n) && n >= 1 && n < 100 ? TENS[Math.floor(n / 10)]! + UNITS[n % 10]! : String(n));

/** "α, β καὶ γ" (`and` for monotonic text: " και "). */
export function joinAnd(items: string[], and = " καὶ "): string {
	if (items.length <= 1) return items.join("");
	return `${items.slice(0, -1).join(", ")}${and}${items.at(-1)}`;
}

/** «τὸ σχολικὸ ἔτος 2024-2025» / «τὰ σχολικὰ ἔτη 2023-2024 καὶ 2024-2025». */
export const yearsPhrase = (years: string[]) => (years.length === 1 ? `τὸ σχολικὸ ἔτος ${years[0]}` : `τὰ σχολικὰ ἔτη ${joinAnd(years)}`);

const article = (gender: Gender) => (gender === "F" ? "ἡ" : "ὁ");
/** Several people: feminine only when all are women. */
const genderOf = (teachers: Pick<LetterTeacher, "gender">[]): Gender => (teachers.every((t) => t.gender === "F") ? "F" : "M");
const surnameOf = (fullname: string) => fullname.trim().split(/\s+/).at(-1) ?? "";

/**
 * A teacher as the letter names them: one mention per approval (track), each with the years by rank; `notes` say
 * what to check (prefixed with the approval's name when there are several).
 */
export function letterTeacher(teacher: UpgradeTeacher, classId: number, currentYear: string): { teachers: LetterTeacher[]; notes: string[] } {
	const { completed } = departmentYears(teacher.years, classId, currentYear);
	const tracks = departmentTracks(teacher.ranks, classId);
	const notes: string[] = [];
	const name = toPolytonic(teacher.fullname.trim());
	const teachers = (tracks.length ? tracks : [null]).map((track): LetterTeacher => {
		const result = letterPeriods({ title: teacher.title, ranks: track?.ranks ?? [], classId, completed });
		notes.push(...result.notes.map((note) => (track && tracks.length > 1 ? `${trackName(track)}: ${note}` : note)));
		return { id: teacher.id, name, surname: surnameOf(teacher.fullname), gender: teacher.gender, track: track?.track ?? 0, periods: result.periods };
	});
	if (completed.length === 0) notes.push("δεν έχει ολοκληρωμένο σχολικό έτος με μαθητές και δεν μπαίνει στην επιστολή");
	else if (completed.length < UPGRADE_YEARS) notes.push(`έχει ${completed.length} ολοκληρωμένα έτη (λιγότερα από ${UPGRADE_YEARS})`);
	return { teachers, notes };
}

/** One paragraph's text: «β. ὁ **…** καὶ γ. ὁ **…** ἔχουν διδάξει ὡς Δάσκαλοι … ἀποφάσεώς σας.» */
function paragraphText(group: LetterTeacher[], periods: Period[], classId: number, firstLabel: number | null): string {
	const many = group.length > 1;
	const gender = genderOf(group);
	const named = group.map((t, i) =>
		firstLabel === null ? `${article(t.gender)} **${t.name}**` : `${greekNumeral(firstLabel + i)}. ${article(t.gender)} ${t.name}`,
	);
	const who = firstLabel === null ? joinAnd(named) : `**${joinAnd(named)}**`;
	const music = MUSIC_GENITIVE[classId] ?? MUSIC_GENITIVE[0]!;
	const taught = periods
		.map(
			(p, i) =>
				`ὡς ${RANK_FORMS[p.title][gender][many ? 1 : 0]} ${music}${i === 0 ? " στὴ Σχολή μας" : ""} ${yearsPhrase(p.years)} βάσει τῆς ὑπ’ ἀριθμ. πρωτ. ${p.decision || BLANK} ἀποφάσεώς σας`,
		)
		.join(" καὶ ");
	return `${who} ${many ? "ἔχουν" : "ἔχει"} διδάξει ${taught}.`;
}

/**
 * The letter for the mentions picked (only those with completed years go in). Mentions with the same years, ranks and
 * decisions share a paragraph; paragraphs go by the first year taught (the lower rank first), names by surname. A
 * teacher with two approvals is named twice, as in the principal's January 2026 letter.
 */
export function buildUpgradeLetter(input: { classId: number; teachers: LetterTeacher[]; date: string; protocol?: string }): UpgradeLetter {
	const mentions = input.teachers.filter((t) => t.periods.length > 0);
	const groups = new Map<string, { periods: Period[]; teachers: LetterTeacher[] }>();
	for (const teacher of mentions) {
		const key = JSON.stringify(teacher.periods);
		const group = groups.get(key) ?? { periods: teacher.periods, teachers: [] };
		// Two approvals with the very same history are one mention.
		if (!group.teachers.some((t) => t.id === teacher.id)) group.teachers.push(teacher);
		groups.set(key, group);
	}
	/** The people (a teacher with two approvals is one person). */
	const teachers = [...new Map(mentions.map((t) => [t.id, t])).values()];
	const bySurname = (a: LetterTeacher, b: LetterTeacher) => a.surname.localeCompare(b.surname, "el") || a.name.localeCompare(b.name, "el");
	const ordered = [...groups.values()]
		.map((g) => ({ ...g, teachers: [...g.teachers].sort(bySurname) }))
		.sort(
			(a, b) =>
				a.periods[0]!.years[0]!.localeCompare(b.periods[0]!.years[0]!) ||
				RANK_ORDER.indexOf(a.periods[0]!.title) - RANK_ORDER.indexOf(b.periods[0]!.title) ||
				bySurname(a.teachers[0]!, b.teachers[0]!),
		);

	// One mention: the opening and the paragraph are one sentence, without a label.
	const oneMention = ordered.length === 1 && ordered[0]!.teachers.length === 1;
	const single = teachers.length === 1;
	let label = 1;
	const paragraphs = ordered.map((group) => {
		const text = paragraphText(group.teachers, group.periods, input.classId, oneMention ? null : label);
		label += group.teachers.length;
		return oneMention ? `${LETTER_OPENING} ${text}` : text;
	});

	const gender = genderOf(teachers);
	const pronoun = single ? (gender === "F" ? "της" : "του") : "τους";
	const music = MUSIC_GENITIVE[input.classId] ?? MUSIC_GENITIVE[0]!;
	const closing =
		teachers.length === 0
			? ""
			: `Πρὸς τοῦτο παρακαλοῦμε γιὰ τὴν ἀναβάθμισή ${pronoun} σὲ **${PROFESSOR_FORMS[gender][single ? 0 : 1]}** ${music}, ἐπὶ τῇ συμπληρώσει **πενταετοῦς** διδακτικῆς προϋπηρεσίας.`;

	return {
		protocol: input.protocol ?? "",
		date: input.date,
		recipient: MINISTRY_RECIPIENT,
		intro: oneMention || teachers.length === 0 ? "" : `${LETTER_OPENING}:`,
		paragraphs,
		closing,
	};
}

/** The letter for the picked teachers of one department, and what to check before printing («Name: …»). */
export function upgradeLetter(input: { classId: number; teachers: UpgradeTeacher[]; currentYear: string; date: string; protocol?: string }): {
	letter: UpgradeLetter;
	warnings: string[];
} {
	const built = input.teachers.map((t) => letterTeacher(t, input.classId, input.currentYear));
	const warnings = built.flatMap(({ notes }, i) => notes.map((note) => `${input.teachers[i]!.fullname}: ${note}`));
	return {
		letter: buildUpgradeLetter({ classId: input.classId, teachers: built.flatMap((b) => b.teachers), date: input.date, protocol: input.protocol }),
		warnings,
	};
}
