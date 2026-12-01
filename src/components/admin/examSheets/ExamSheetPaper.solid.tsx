import { EXAM_KIND_LABELS, issueDateParts, type ExamKind, type Sheet, type SheetBatch } from "@lib/examSheets/build";
import { BLANK, DIRECTOR_LABEL, SHEET_TITLE, TEACHER_AND_DIRECTOR_LABEL, TEACHER_LABEL } from "@lib/examSheets/text";
import { For, Show } from "solid-js";
import { DocumentPaper, SignatureImage, StampImage, orBlank, signerName, type Signer } from "../documents/paperKit.solid";

/**
 * One «Δελτίον Υποψηφίου» as an A4 page (210 × 297 mm): the layout of the principal's Word sheets. Used by the
 * editor's live preview (scaled down) and by the print page (one per printed page). The letterhead, the footer, the
 * ink and the fitting come from `DocumentPaper` (documents/paperKit.solid.tsx), shared with the «Βοηθήματα».
 */

// Kept for the modules that import them from here.
export { fitToPage, signatureUrl, signerName, stampUrl, type Signer } from "../documents/paperKit.solid";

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

export default function ExamSheetPaper(props: Props) {
	const teacher = () => props.signers.find((s) => s.id === props.sheet.teacher_id);
	const director = () => props.signers.find((s) => s.id === props.directorId);
	const teacherIsDirector = () => props.directorId !== null && props.sheet.teacher_id === props.directorId;
	const date = () => issueDateParts(props.batch.date);
	const byz = () => props.classId === 0;

	const Signature = (p: { label: string; signer: Signer | undefined }) => (
		<div class="exam-sheet__signature">
			<div>{p.label}</div>
			<SignatureImage signer={p.signer} />
			<div class="exam-sheet__signer">{signerName(p.signer) || BLANK}</div>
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
		<DocumentPaper classId={props.classId} fitKey={() => JSON.stringify([props.sheet, props.batch, props.signers, props.directorId, props.stamp])}>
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
				<StampImage file={props.stamp} />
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
		</DocumentPaper>
	);
}
