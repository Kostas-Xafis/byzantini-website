import { boldSegments } from "@lib/documents/certificates";
import type { CommitteeSigner, Degree } from "@lib/documents/degrees";
import { BORN, COMMITTEE, DEGREE_HEADER, GRADE_LINE, NAME_ARTICLE, NUMBER_LABEL } from "@lib/documents/degreesText";
import { BLANK } from "@lib/examSheets/text";
import { For, Show } from "solid-js";
import { DocumentPaper, SignatureImage, StampImage, orBlank, type Signer } from "../documents/paperKit.solid";
import "./degree.css";

/**
 * One «Πτυχίον» / «Δίπλωμα» as an A4 page, as the principal's titles of June 2026 print it: the number top right, the
 * letterhead (emblem, the school's name in the uncial), the name, the birth line, the narrative, the title in the
 * uncial, the grades, and the examining committee with room for the ministry's «ΘΕΩΡΗΘΗΚΕ» stamp. Used by the editor's
 * preview and the print page (one per printed page). The text comes from lib/documents/degrees.ts.
 */

export type DegreeOptions = {
	/** The emblem and the school's name (off: paper with the letterhead printed on it). */
	letterhead: boolean;
	/** A double frame round the page (off: paper with its own border). On by default: the school prints its titles on blank paper. */
	frame: boolean;
	/** The committee's scanned signatures and the school's stamp (off: signed and stamped by hand). */
	signatures: boolean;
};

/** The principal's answer of December 2026: the titles are printed whole on blank paper, signed and stamped by hand. */
export const DEFAULT_DEGREE_OPTIONS: DegreeOptions = { letterhead: true, frame: true, signatures: false };

type Props = {
	degree: Degree;
	number: number | null;
	/** 0 Βυζαντινή (brown, two exam parts), 1 Παραδοσιακή (red, 13 subjects). */
	classId: number;
	options: DegreeOptions;
	/** The teachers (their signatures), when `options.signatures`. */
	signers: Signer[];
	stamp: string;
};

let fontRequested = false;
/** GFS Neohellenic (polytonic, close to the face of the principal's titles) and Noto Sans, from Google Fonts (allowed by the dashboard's CSP). */
function requestDegreeFont() {
	if (fontRequested || typeof document === "undefined") return;
	fontRequested = true;
	const link = document.createElement("link");
	link.rel = "stylesheet";
	link.href = "https://fonts.googleapis.com/css2?family=GFS+Neohellenic:ital,wght@0,400;0,700;1,400;1,700&family=Noto+Sans:wght@400;700&display=swap";
	document.head.appendChild(link);
}

/** A text with `**bold**` marks (a blank to fill in when empty). */
function Rich(props: { text: string }) {
	return (
		<Show when={props.text.trim()} fallback={<span class="blank">{BLANK}</span>}>
			<For each={boldSegments(props.text)}>{(segment) => (segment.bold ? <b>{segment.text}</b> : segment.text)}</For>
		</Show>
	);
}

export default function DegreePaper(props: Props) {
	requestDegreeFont();
	const d = () => props.degree;
	const byz = () => props.classId === 0;
	const signerOf = (who: CommitteeSigner) => (props.options.signatures && who.teacher_id ? props.signers.find((s) => s.id === who.teacher_id) : undefined);
	const half = () => Math.floor(d().grades.length / 2);

	const SignBlock = (p: { label?: string; who: CommitteeSigner }) => (
		<div class="degree__signer" classList={{ member: !p.label }}>
			<Show when={p.label}>
				<div class="label">{p.label}</div>
			</Show>
			<div class="sign">
				<Show when={signerOf(p.who)}>{(signer) => <SignatureImage signer={signer()} />}</Show>
			</div>
			<div class="name">{orBlank(p.who.name)}</div>
		</div>
	);
	const Stamp = () => (
		<Show when={props.options.signatures && props.stamp}>
			<StampImage file={props.stamp} class="degree__stamp" />
		</Show>
	);
	const Members = () => <For each={d().members}>{(member) => <SignBlock who={member} />}</For>;

	return (
		<DocumentPaper
			classId={props.classId}
			letterhead={false}
			class={`degree ${byz() ? "degree--byz" : "degree--par"}`}
			fitKey={() => JSON.stringify([props.degree, props.number, props.options, props.stamp])}>
			<Show when={props.options.frame}>
				<div class="degree__frame" aria-hidden="true" />
			</Show>
			<div class="degree__number">
				{NUMBER_LABEL} <b>{props.number ?? <span class="blank">{BLANK}</span>}</b>
			</div>

			<Show when={props.options.letterhead}>
				<header class="degree__head">
					<img class="degree__emblem" src="/logo.svg" alt="" />
					<For each={DEGREE_HEADER.title}>{(line) => <div class="degree__uncial">{line}</div>}</For>
					<div class="degree__uncial small">{DEGREE_HEADER.municipality}</div>
					<div class="degree__legal">{DEGREE_HEADER.legal}</div>
					<div class="degree__rule" aria-hidden="true" />
				</header>
			</Show>

			<div class="degree__name">
				{NAME_ARTICLE[d().gender]} {orBlank(d().name)}
				{d().father.trim() ? ` τοῦ ${d().father.trim()}` : ""}
			</div>
			<div class="degree__born">
				{BORN} {orBlank(d().birth_place)} {orBlank(d().birth_when)}.
			</div>
			<p class="degree__text">
				<Rich text={d().narrative} />
			</p>

			<div class="degree__title">{orBlank(d().title)}</div>
			<div class="degree__grade">
				{GRADE_LINE} <b>{orBlank(d().grade)}</b>
			</div>

			<Show
				when={byz()}
				fallback={
					<div class="degree__subjects columns">
						<div>
							<For each={d().grades.slice(0, half())}>
								{(g) => (
									<span>
										{g.subject}: <b>{orBlank(g.grade)}</b>
									</span>
								)}
							</For>
						</div>
						<div>
							<For each={d().grades.slice(half())}>
								{(g) => (
									<span>
										{g.subject}: <b>{orBlank(g.grade)}</b>
									</span>
								)}
							</For>
						</div>
					</div>
				}>
				<Show when={d().parts.length > 0}>
					<div class="degree__parts">
						<For each={d().parts}>
							{(p) => (
								<span>
									{p.subject}: <b>{orBlank(p.grade)}</b>
								</span>
							)}
						</For>
					</div>
				</Show>
				<Show when={d().grades_intro.trim()}>
					<div class="degree__intro">{d().grades_intro}</div>
				</Show>
				<div class="degree__subjects inline">
					<For each={d().grades}>
						{(g) => (
							<span>
								• {g.subject}: <b>{orBlank(g.grade)}</b>
							</span>
						)}
					</For>
				</div>
			</Show>

			<div class="degree__committee">{COMMITTEE.heading}</div>
			<Show
				when={byz()}
				fallback={
					<div class="degree__panel">
						<div class="column left">
							<Stamp />
							<SignBlock label={COMMITTEE.president} who={d().president} />
							<SignBlock label={d().teacher_label} who={d().teacher} />
						</div>
						<div class="column" />
						<div class="column">
							<div class="degree__members-title">{COMMITTEE.members}</div>
							<Members />
						</div>
					</div>
				}>
				<div class="degree__signers">
					<Stamp />
					<SignBlock label={COMMITTEE.president} who={d().president} />
					<SignBlock label={d().teacher_label} who={d().teacher} />
					<div />
				</div>
				<div class="degree__members-title">{COMMITTEE.members}</div>
				<div class="degree__members">
					<Members />
				</div>
			</Show>
		</DocumentPaper>
	);
}
