import {
	article,
	boldSegments,
	CERTIFICATE_OPENING,
	CERTIFICATE_USE,
	examDateText,
	SCHOOL_IN_TEXT,
	type PlacementCertificate,
	type StudyCertificate,
} from "@lib/documents/certificates";
import type { DegreeCertificate } from "@lib/documents/degrees";
import { issueDateParts } from "@lib/examSheets/build";
import { BLANK, DIRECTOR_LABEL } from "@lib/examSheets/text";
import { For, Show } from "solid-js";
import { DocumentPaper, SignatureImage, StampImage, orBlank, signerName, type Signer } from "../documents/paperKit.solid";
import "./certificate.css";

/**
 * The two «Βοηθήματα» certificates as A4 pages (the principal's Word files): «Βεβαίωση σπουδών» and «Βεβαίωση
 * κατάταξης». Used by the editor's live preview (scaled down) and by the print page (one per printed page). The text
 * comes from lib/documents/certificates.ts; `**…**` in a text field prints bold.
 */

type Signing = {
	/** The department whose address line goes at the foot (0 Βυζαντινή, else Παραδοσιακή's). */
	classId: number;
	/** The principal («Δελτία Υποψηφίων» → «Διευθυντής και αποφάσεις»); null = a blank signature line. */
	director: Signer | null;
	/** The stamp's stored file ("" = none). */
	stamp: string;
};

/** A text field with its `**bold**` marks; a blank to fill in when empty. */
export function RichText(props: { text: string }) {
	return (
		<Show when={props.text.trim()} fallback={<span class="blank">{BLANK}</span>}>
			<For each={boldSegments(props.text)}>{(segment) => (segment.bold ? <b>{segment.text}</b> : segment.text)}</For>
		</Show>
	);
}

/** «Ἐν Μεταμορφώσει τῇ 15ῃ Ἰουλίου 2023», on the right. */
export function DateLine(props: { iso: string }) {
	const date = () => issueDateParts(props.iso);
	return (
		<div class="certificate__date">
			<span class="label">Ἐν Μεταμορφώσει </span>
			<Show when={date()} fallback={<span class="blank">{BLANK}</span>}>
				<span class="label">τῇ </span>
				<b>
					{date()!.day}
					<sup>ῃ</sup> {date()!.month} {date()!.year}
				</b>
			</Show>
		</div>
	);
}

/** «Ὁ Διευθυντής τῆς Σχολῆς», his signature and name, centred on the page, the stamp to the left (certificate.css). */
export function SignOff(props: { director: Signer | null; stamp: string }) {
	return (
		<div class="certificate__signoff">
			<StampImage file={props.stamp} class="certificate__stamp" />
			<div class="exam-sheet__signature">
				<div>{DIRECTOR_LABEL}</div>
				<SignatureImage signer={props.director ?? undefined} />
				<div class="exam-sheet__signer">{signerName(props.director ?? undefined) || BLANK}</div>
			</div>
		</div>
	);
}

export function StudyCertificatePaper(props: Signing & { certificate: StudyCertificate }) {
	const c = () => props.certificate;
	return (
		<DocumentPaper classId={props.classId} class="certificate" fitKey={() => JSON.stringify([props.certificate, props.director, props.stamp])}>
			<DateLine iso={c().date} />
			<div class="certificate__title">{orBlank(c().title)}</div>
			<p class="certificate__text">
				{CERTIFICATE_OPENING} {article(c().gender)}{" "}
				<b>
					{orBlank(c().name)}
					{c().father.trim() ? ` τοῦ ${c().father.trim()}` : ""}
				</b>
				, <RichText text={c().text} />
			</p>
			<Show when={c().table_intro.trim()}>
				<p class="certificate__line">
					<RichText text={c().table_intro} />
				</p>
			</Show>
			<Show when={c().rows.length > 0}>
				<table class="exam-sheet__table certificate__table">
					<thead>
						<tr>
							<th>Σχολικὸ Ἔτος</th>
							<th>Ἔτος Σπουδῆς</th>
							<th>ΑΡΙΘ. ΜΑΘΗΤΟΛΟΓΙΟΥ</th>
						</tr>
					</thead>
					<tbody>
						<tr>
							<td class="stack">
								<For each={c().rows}>{(row) => <div>{row.year}</div>}</For>
							</td>
							<td class="stack strong">
								<For each={c().rows}>{(row) => <div>{row.level}</div>}</For>
							</td>
							<td class="strong am">{orBlank(c().am)}</td>
						</tr>
					</tbody>
				</table>
			</Show>
			<Show when={c().closing.trim()}>
				<p class="certificate__line indent">
					<RichText text={c().closing} />
				</p>
			</Show>
			<p class="certificate__line indent">{CERTIFICATE_USE}</p>
			<SignOff director={props.director} stamp={props.stamp} />
		</DocumentPaper>
	);
}

export function PlacementCertificatePaper(props: Signing & { certificate: PlacementCertificate }) {
	const c = () => props.certificate;
	return (
		<DocumentPaper classId={props.classId} class="certificate" fitKey={() => JSON.stringify([props.certificate, props.director, props.stamp])}>
			<DateLine iso={c().date} />
			<div class="certificate__title">{orBlank(c().title)}</div>
			<p class="certificate__text">
				{CERTIFICATE_OPENING} {article(c().gender)} <b>{orBlank(c().name)}</b>
				{c().father.trim() ? ` τοῦ ${c().father.trim()}` : ""} ἔλαβε μέρος στὶς κατατακτήριες ἐξετάσεις ποὺ διενεργήθησαν τὴν{" "}
				{orBlank(examDateText(c().exam_date))} στὴ {SCHOOL_IN_TEXT}, σύμφωνα μὲ τὴν ὑπ’ ἀριθμ. πρωτ. <b>{orBlank(c().decision)}</b> ἀπόφαση τοῦ
				Ὑπουργείου {c().ministry} καὶ κατετάγη <RichText text={c().placed} />.
			</p>
			<p class="certificate__line indent">{CERTIFICATE_USE}</p>
			<SignOff director={props.director} stamp={props.stamp} />
		</DocumentPaper>
	);
}

/** «Βεβαίωση πτυχίου» (lib/documents/degrees.ts): the title a pupil was granted, while it waits for the ministry's stamp. */
export function DegreeCertificatePaper(props: Signing & { certificate: DegreeCertificate }) {
	const c = () => props.certificate;
	return (
		<DocumentPaper classId={props.classId} class="certificate" fitKey={() => JSON.stringify([props.certificate, props.director, props.stamp])}>
			<DateLine iso={c().date} />
			<div class="certificate__title">{orBlank(c().title)}</div>
			<p class="certificate__text">
				{CERTIFICATE_OPENING} {article(c().gender)} <b>{orBlank(c().name)}</b>
				{c().father.trim() ? ` τοῦ ${c().father.trim()}` : ""} <RichText text={c().text} />
			</p>
			<p class="certificate__line indent">{CERTIFICATE_USE}</p>
			<SignOff director={props.director} stamp={props.stamp} />
		</DocumentPaper>
	);
}
