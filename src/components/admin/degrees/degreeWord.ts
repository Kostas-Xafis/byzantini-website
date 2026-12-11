import { boldSegments } from "@lib/documents/certificates";
import type { CommitteeSigner, Degree } from "@lib/documents/degrees";
import { BORN, COMMITTEE, DEGREE_HEADER, GRADE_LINE, NAME_ARTICLE, NUMBER_LABEL } from "@lib/documents/degreesText";
import { BLANK } from "@lib/examSheets/text";
import type { IRunOptions } from "docx";
import type { DegreeOptions } from "./DegreePaper.solid";

/**
 * «Word»: the chosen titles as one .docx, one per page, laid out as the printed page (DegreePaper) as closely as Word
 * allows, for the principal to edit where needed. Built in the browser with the `docx` package (loaded only when
 * asked for: it is large); nothing goes to the server. Fonts are named, not embedded: the body in Palatino Linotype
 * (every Windows has it, with the polytonic letters), the letterhead and the title in the principal's uncial
 * («2003_ANNA_BYZANT_100.0», the name his own Word files use; Word substitutes another face where it is missing).
 */

export type WordTitle = { degree: Degree; number: number | null; classId: number };

const BODY = "Palatino Linotype";
const UNCIAL = "2003_ANNA_BYZANT_100.0";
const LEGAL = "Anaktoria";
/** The ink of each music type (DegreePaper's `--degree-ink`). */
const INK: Record<number, string> = { 0: "5C3A1E", 1: "C4422A" };

/** The school's emblem (public/logo.svg) as a PNG for Word, which needs a raster next to an SVG. */
async function emblemPng(): Promise<Uint8Array | null> {
	try {
		const svg = await (await fetch("/logo.svg")).text();
		const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
		try {
			const image = new Image();
			image.src = url;
			await image.decode();
			const canvas = document.createElement("canvas");
			canvas.width = canvas.height = 400;
			canvas.getContext("2d")!.drawImage(image, 0, 0, 400, 400);
			const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
			return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
		} finally {
			URL.revokeObjectURL(url);
		}
	} catch {
		return null;
	}
}

/** The titles as a .docx, downloaded as `filename`. */
export async function downloadDegreesWord(titles: WordTitle[], options: DegreeOptions, filename: string) {
	const docx = await import("docx");
	const {
		AlignmentType,
		BorderStyle,
		Document,
		ImageRun,
		Packer,
		PageBorderOffsetFrom,
		Paragraph,
		Table,
		TableBorders,
		TableCell,
		TableRow,
		TextRun,
		WidthType,
	} = docx;
	const mm = docx.convertMillimetersToTwip;
	const emblem = options.letterhead ? await emblemPng() : null;

	/** Half-points (Word's run size): 11 pt → 22. */
	const pt = (points: number) => Math.round(points * 2);
	type Run = InstanceType<typeof TextRun>;
	const run = (text: string, extra: Omit<IRunOptions, "text"> = {}): Run => new TextRun({ text, font: BODY, ...extra });
	/** A text with `**bold**` marks, as runs. */
	const rich = (text: string, size: number): Run[] =>
		text.trim() ? boldSegments(text).map((s) => run(s.text, { bold: s.bold, size })) : [run(BLANK, { size })];
	const centered = (children: (Run | InstanceType<typeof ImageRun>)[], spacing: { before?: number; after?: number } = {}) =>
		new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 0, after: 0, ...spacing }, children });

	/** A signer: the label, room for the hand signature (`room` mm), the dotted line and the name. */
	const signer = (label: string, who: CommitteeSigner, room = 11) => [
		...(label ? [centered([run(label, { size: pt(10) })])] : []),
		centered([run("……………………………", { size: pt(10) })], { before: mm(room) }),
		centered([run(who.name.trim() || BLANK, { size: pt(10) })], { after: mm(1.5) }),
	];
	const cell = (children: InstanceType<typeof Paragraph>[], width: number) =>
		new TableCell({ children: children.length > 0 ? children : [new Paragraph({})], width: { size: width, type: WidthType.PERCENTAGE } });
	const table = (columns: InstanceType<typeof Paragraph>[][]) =>
		new Table({
			width: { size: 100, type: WidthType.PERCENTAGE },
			borders: TableBorders.NONE,
			rows: [new TableRow({ children: columns.map((c) => cell(c, Math.floor(100 / columns.length))) })],
		});

	const page = ({ degree: d, number, classId }: WordTitle) => {
		const ink = INK[classId === 0 ? 0 : 1]!;
		const byz = classId === 0;
		const children: (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] = [];

		children.push(
			new Paragraph({
				alignment: AlignmentType.RIGHT,
				children: [run(`${NUMBER_LABEL} `, { size: pt(10) }), run(number ? String(number) : BLANK, { bold: true, size: pt(10) })],
			}),
		);

		if (options.letterhead) {
			if (emblem) children.push(centered([new ImageRun({ type: "png", data: emblem, transformation: { width: 64, height: 64 } })]));
			for (const line of DEGREE_HEADER.title) children.push(centered([run(line, { font: UNCIAL, size: pt(15), color: ink })]));
			children.push(centered([run(DEGREE_HEADER.municipality, { font: UNCIAL, size: pt(11), color: ink })]));
			children.push(
				new Paragraph({
					alignment: AlignmentType.CENTER,
					spacing: { before: mm(1), after: mm(2) },
					border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: ink, space: 4 } },
					children: [run(DEGREE_HEADER.legal, { font: LEGAL, size: pt(7), color: ink })],
				}),
			);
		}

		children.push(
			centered(
				[run(`${NAME_ARTICLE[d.gender]} ${d.name.trim() || BLANK}${d.father.trim() ? ` τοῦ ${d.father.trim()}` : ""}`, { size: pt(19), color: ink })],
				{
					before: mm(2),
					after: mm(1),
				},
			),
		);
		children.push(centered([run(`${BORN} ${d.birth_place.trim() || BLANK} ${d.birth_when.trim() || BLANK}.`, { size: pt(11) })]));
		children.push(
			new Paragraph({ alignment: AlignmentType.JUSTIFIED, spacing: { before: 0, after: 0, line: 312 }, children: rich(d.narrative, pt(11.5)) }),
		);

		const titleLines = (d.title.trim() || BLANK).split("\n");
		children.push(
			centered(
				titleLines.map((line, i) => run(line.trim(), { font: UNCIAL, size: pt(22), color: ink, break: i > 0 ? 1 : undefined })),
				{ before: mm(4) },
			),
		);
		children.push(centered([run(`${GRADE_LINE} `, { size: pt(12.5) }), run(d.grade.trim() || BLANK, { bold: true, size: pt(12.5) })], { before: mm(1) }));

		if (byz) {
			if (d.parts.length > 0)
				children.push(
					centered(
						d.parts.flatMap((p, i) => [
							run(`${i > 0 ? "     " : ""}${p.subject}: `, { size: pt(12) }),
							run(p.grade.trim() || BLANK, { bold: true, size: pt(12) }),
						]),
						{ before: mm(1) },
					),
				);
			if (d.grades_intro.trim()) children.push(centered([run(d.grades_intro, { size: pt(12) })], { before: mm(1) }));
			children.push(
				centered(
					d.grades.flatMap((g, i) => [
						run(`${i > 0 ? "          " : ""}• ${g.subject}: `, { size: pt(12) }),
						run(g.grade.trim() || BLANK, { bold: true, size: pt(12) }),
					]),
				),
			);
		} else {
			const half = Math.floor(d.grades.length / 2);
			const column = (grades: Degree["grades"]) =>
				grades.map(
					(g) =>
						new Paragraph({
							spacing: { after: mm(0.3) },
							children: [run(`${g.subject}: `, { size: pt(10) }), run(g.grade.trim() || BLANK, { bold: true, italics: true, size: pt(10) })],
						}),
				);
			children.push(new Paragraph({ spacing: { after: mm(1) }, children: [] }));
			children.push(table([column(d.grades.slice(0, half)), column(d.grades.slice(half))]));
		}

		children.push(centered([run(COMMITTEE.heading, { bold: true, size: pt(12) })], { before: mm(3), after: mm(1.5) }));
		// Παραδοσιακή's committee stands in columns: less room per signature, as on its titles.
		const members = d.members.flatMap((m) => signer("", m, 6));
		if (byz) {
			children.push(table([signer(COMMITTEE.president, d.president), signer(d.teacher_label, d.teacher), []]));
			children.push(centered([run(COMMITTEE.members, { size: pt(11.5) })], { before: mm(1) }));
			children.push(table(d.members.map((m) => signer("", m))));
		} else {
			children.push(
				table([
					[...signer(COMMITTEE.president, d.president, 8), ...signer(d.teacher_label, d.teacher, 8)],
					[],
					[centered([run(COMMITTEE.members, { size: pt(11.5) })]), ...members],
				]),
			);
		}
		return children;
	};

	const frameOf = (color: string) => {
		const side = { style: BorderStyle.DOUBLE, size: 24, color, space: 25 };
		return {
			pageBorders: { offsetFrom: PageBorderOffsetFrom.PAGE },
			pageBorderTop: side,
			pageBorderRight: side,
			pageBorderBottom: side,
			pageBorderLeft: side,
		};
	};
	const doc = new Document({
		creator: "Σχολή Βυζαντινής και Παραδοσιακής Μουσικής",
		title: "Πτυχία και Διπλώματα",
		styles: { default: { document: { run: { font: BODY, size: pt(11) } } } },
		sections: titles.map((title) => ({
			properties: {
				page: {
					size: { width: mm(210), height: mm(297) },
					margin: { top: mm(10), bottom: mm(10), left: mm(16), right: mm(16) },
					// «Πλαίσιο»: the printed page's double frame, 9 mm from the edge (Word counts the space in points).
					...(options.frame ? { borders: frameOf(INK[title.classId] ?? INK[0]!) } : {}),
				},
			},
			children: page(title),
		})),
	});
	const blob = await Packer.toBlob(doc);
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = filename;
	document.body.appendChild(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
