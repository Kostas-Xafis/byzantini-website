import { EXAM_KIND_LABELS, issueDateParts, type ExamKind, type Sheet, type SheetBatch } from "@lib/examSheets/build";
import { toPolytonic } from "@lib/examSheets/polytonic";
import { BLANK, DIRECTOR_LABEL, FOOTERS, SCHOOL_HEADER, SHEET_TITLE, TEACHER_AND_DIRECTOR_LABEL, TEACHER_LABEL } from "@lib/examSheets/text";
import type { APIResponse } from "@routes/index.client";
import { For, Show, createEffect, onCleanup, onMount, type JSX } from "solid-js";
import "./examSheet.css";

/**
 * One «Δελτίον Υποψηφίου» as an A4 page (210 × 297 mm): the layout of the principal's Word sheets. Used by the
 * editor's live preview (scaled down) and by the print page (one per printed page).
 */

export type Signer = APIResponse["ExamSheets.list"]["signers"][number];

/** The signature image of a teacher (signed-in admins only; `v` changes with every new upload, so a cached old one is never shown). */
export const signatureUrl = (signer: Pick<Signer, "id" | "signature">) => `/api/teachers/signature/${signer.id}?v=${encodeURIComponent(signer.signature)}`;

/** The school's stamp (signed-in admins only; `v` is the stored file's name, so a replaced stamp is never served from cache). */
export const stampUrl = (file: string) => `/api/exam-sheets/stamp?v=${encodeURIComponent(file)}`;

/** The name printed under a signature: the one set with the signature, else the register's name in polytonic. */
export const signerName = (signer: Signer | undefined) => (signer ? signer.signature_name || toPolytonic(signer.fullname) : "");

let fontRequested = false;
/** Noto Serif (polytonic Greek) from Google Fonts, which the dashboard's CSP allows. */
function requestFont() {
	if (fontRequested || typeof document === "undefined") return;
	fontRequested = true;
	const link = document.createElement("link");
	link.rel = "stylesheet";
	link.href = "https://fonts.googleapis.com/css2?family=Noto+Serif:ital,wght@0,400;0,700;1,400&display=swap";
	document.head.appendChild(link);
}

type Props = {
	sheet: Sheet;
	batch: SheetBatch;
	kind: ExamKind;
	schoolYear: string;
	classId: number;
	signers: Signer[];
	directorId: number | null;
	/** The stamp's stored file ("" = none): printed between the two signatures. */
	stamp: string;
};

/** A value nobody gave yet: highlighted on screen, a dotted blank on paper. */
const orBlank = (value: string): JSX.Element => (value.trim() ? value : <span class="blank">{BLANK}</span>);

/** Body text sizes tried, largest first, until the page fits on one A4 (the 13 subjects of Παραδοσιακή need it). */
const FONT_STEPS = [11.5, 11.25, 11, 10.75, 10.5, 10.25, 10, 9.75, 9.5, 9.25, 9];

/** Lowers the body text size until nothing overflows the page; leaves the smallest size when even that does not fit. */
export function fitToPage(paper: HTMLElement) {
	for (const size of FONT_STEPS) {
		paper.style.setProperty("--sheet-font", `${size}pt`);
		if (paper.scrollHeight <= paper.clientHeight + 1) return true;
	}
	return false;
}

export default function ExamSheetPaper(props: Props) {
	requestFont();
	let paper!: HTMLElement;
	// Re-fit whenever what the page shows changes, and once the web font has arrived (it changes the line widths).
	createEffect(() => {
		JSON.stringify([props.sheet, props.batch, props.signers, props.directorId, props.stamp]);
		const frame = requestAnimationFrame(() => fitToPage(paper));
		onCleanup(() => cancelAnimationFrame(frame));
	});
	onMount(() => void document.fonts?.ready.then(() => paper && fitToPage(paper)));
	const teacher = () => props.signers.find((s) => s.id === props.sheet.teacher_id);
	const director = () => props.signers.find((s) => s.id === props.directorId);
	const teacherIsDirector = () => props.directorId !== null && props.sheet.teacher_id === props.directorId;
	const date = () => issueDateParts(props.batch.date);
	const byz = () => props.classId === 0;

	const Signature = (p: { label: string; signer: Signer | undefined }) => (
		<div class="exam-sheet__signature">
			<div>{p.label}</div>
			<Show when={p.signer?.signature} fallback={<span />}>
				<img src={signatureUrl(p.signer!)} alt="" />
			</Show>
			<div>{signerName(p.signer) || BLANK}</div>
		</div>
	);

	// No line break inside «Μετ/σεως»: a word joiner after each slash.
	const institutionCell = () => <td>{props.sheet.institution.replace(/\//g, "/\u2060")}</td>;
	const yearsCell = () => (
		<td class="stack">
			<For each={props.sheet.rows}>{(row) => <div>{row.year}</div>}</For>
		</td>
	);
	const levelsCell = () => (
		<td class="stack strong">
			<For each={props.sheet.rows}>{(row) => <div>{row.level}</div>}</For>
		</td>
	);

	return (
		<article class="exam-sheet" ref={paper}>
			<header class="exam-sheet__header">
				<img class="exam-sheet__logo" src="/logo.svg" alt="" />
				<div class="exam-sheet__school">
					<div class="red big">{SCHOOL_HEADER.title}</div>
					<div class="red mid">{SCHOOL_HEADER.church}</div>
					<div class="red mid">{SCHOOL_HEADER.municipality}</div>
					<div class="mid">{SCHOOL_HEADER.recognised}</div>
					<For each={SCHOOL_HEADER.legal}>{(line) => <div class="small">{line}</div>}</For>
				</div>
			</header>

			<div class="exam-sheet__meta">
				<div>
					<span class="label">Ἀριθμ. Πρωτ. </span>
					<b>{orBlank(props.batch.protocol)}</b>
				</div>
				<div>
					<span class="label">Ἐν Μεταμορφώσει </span>
					<Show when={date()} fallback={<span class="blank">{BLANK}</span>}>
						<span class="label">τῇ </span>
						<b>
							{date()!.day}
							<sup>ῃ</sup> {date()!.month} {date()!.year}
						</b>
					</Show>
				</div>
			</div>

			<div class="exam-sheet__titles">
				<div>
					{EXAM_KIND_LABELS[props.kind].title} ΣΧΟΛΙΚΟΥ ΕΤΟΥΣ {props.schoolYear}
				</div>
				<div>ΜΗΝΟΣ {orBlank(props.batch.exam_month)}</div>
				<Show when={props.sheet.department}>
					<div>Τμῆμα {props.sheet.department}</div>
				</Show>
				<div class="sheet-title">{SHEET_TITLE}</div>
			</div>

			<div class="exam-sheet__person">
				<div>
					ΟΝΟΜΑΤΕΠΩΝΥΜΟ: <b class="dotted">{orBlank(props.sheet.name)}</b>
				</div>
				<div>
					ΟΝΟΜΑ ΠΑΤΡΟΣ: <b class="dotted">{orBlank(props.sheet.father)}</b>
				</div>
				<div>
					ΗΜ/ΝΙΑ ΓΕΝΝΗΣΕΩΣ: <b>{orBlank(props.sheet.birth_date)}</b>
				</div>
			</div>

			<table class="exam-sheet__table">
				<thead>
					<tr>
						<Show
							when={byz()}
							fallback={
								<>
									<th>Σχολικὸ Ἔτος</th>
									<th>Ἐκπαιδευτικὸ Ἵδρυμα Φοίτησης</th>
								</>
							}>
							<th>Ἐκπαιδευτικὸ Ἵδρυμα Φοίτησης</th>
							<th>Σχολικὸ Ἔτος</th>
						</Show>
						<th>Ἔτος Σπουδῆς</th>
						<th>ΑΡΙΘ. ΜΑΘΗΤΟΛΟΓΙΟΥ</th>
					</tr>
				</thead>
				<tbody>
					<tr>
						<Show
							when={byz()}
							fallback={
								<>
									{yearsCell()}
									{institutionCell()}
								</>
							}>
							{institutionCell()}
							{yearsCell()}
						</Show>
						{levelsCell()}
						<td class="strong">{orBlank(props.sheet.am)}</td>
					</tr>
				</tbody>
			</table>

			<p class="exam-sheet__narrative">{orBlank(props.sheet.narrative)}</p>

			<Show when={props.sheet.grades.length > 0}>
				<div class="exam-sheet__grades">
					<div class="title">{props.sheet.grades_title}</div>
					<For each={props.sheet.grades}>
						{(grade) => (
							<div>
								{grade.subject}: <b>{grade.grade}</b>
							</div>
						)}
					</For>
				</div>
			</Show>

			<div class="exam-sheet__signatures" classList={{ single: teacherIsDirector(), stamped: !!props.stamp }}>
				<Show when={props.stamp}>
					<img class="exam-sheet__stamp" src={stampUrl(props.stamp)} alt="" />
				</Show>
				<Show
					when={teacherIsDirector()}
					fallback={
						<>
							<Signature label={TEACHER_LABEL[teacher()?.gender ?? "M"]} signer={teacher()} />
							<Signature label={DIRECTOR_LABEL} signer={director()} />
						</>
					}>
					<Signature label={TEACHER_AND_DIRECTOR_LABEL} signer={director()} />
				</Show>
			</div>

			<footer class="exam-sheet__footer">{FOOTERS[byz() ? 0 : 1]}</footer>
		</article>
	);
}
