import { boldSegments } from "@lib/documents/certificates";
import { issueDateParts } from "@lib/examSheets/build";
import { BLANK } from "@lib/examSheets/text";
import type { UpgradeLetter } from "@lib/teachers/upgrade";
import { For, Show, type JSX } from "solid-js";
import { DocumentPaper, orBlank, type Signer } from "../documents/paperKit.solid";
import { SignOff } from "../voithimata/CertificatePaper.solid";
import "./upgradeLetter.css";

/**
 * The «Αναδιαβάθμιση διδασκόντων» letter to the ministry as an A4 page (the principal's letters of 2026). Used by the
 * tab's preview and editor and by the print page. The text comes from lib/teachers/upgrade.ts; `**…**` prints bold and
 * a missing value («……………», e.g. a decision nobody gave) is highlighted on screen.
 */

type Props = {
	letter: UpgradeLetter;
	/** The department whose address line goes at the foot (0 Βυζαντινή, else Παραδοσιακή's). */
	classId: number;
	/** The principal («Υπογραφές και αποφάσεις»); null = a blank signature line. */
	director: Signer | null;
	stamp: string;
};

/** A blank to fill in, or a school year («2022-2023»: never broken at its hyphen at the end of a line). */
const INLINE = new RegExp(`(${BLANK}|\\d{4}-\\d{4})`);

/** A text with its `**bold**` marks, the blanks highlighted. */
function LetterText(props: { text: string }) {
	const inline = (text: string): JSX.Element[] =>
		text
			.split(INLINE)
			.filter(Boolean)
			.map((part) => (part === BLANK ? <span class="blank">{BLANK}</span> : INLINE.test(part) ? <span class="upgrade-letter__year">{part}</span> : part));
	return (
		<Show when={props.text.trim()} fallback={<span class="blank">{BLANK}</span>}>
			<For each={boldSegments(props.text)}>{(segment) => (segment.bold ? <b>{inline(segment.text)}</b> : inline(segment.text))}</For>
		</Show>
	);
}

export default function UpgradeLetterPaper(props: Props) {
	const l = () => props.letter;
	const date = () => issueDateParts(l().date);
	return (
		<DocumentPaper classId={props.classId} class="upgrade-letter" fitKey={() => JSON.stringify([props.letter, props.director, props.stamp])}>
			<div class="exam-sheet__meta">
				<div>
					<span class="label">Ἀριθμ. Πρωτ. </span>
					<b>{orBlank(l().protocol)}</b>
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
			<div class="upgrade-letter__recipient">{l().recipient}</div>
			<Show when={l().intro.trim()}>
				<p class="upgrade-letter__intro">
					<LetterText text={l().intro} />
				</p>
			</Show>
			<For each={l().paragraphs}>
				{(paragraph) => (
					<p class="upgrade-letter__text">
						<LetterText text={paragraph} />
					</p>
				)}
			</For>
			<p class="upgrade-letter__text closing">
				<LetterText text={l().closing} />
			</p>
			<SignOff director={props.director} stamp={props.stamp} />
		</DocumentPaper>
	);
}
