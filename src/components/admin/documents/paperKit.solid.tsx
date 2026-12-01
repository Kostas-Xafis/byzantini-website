import { BLANK, FOOTERS, SCHOOL_HEADER } from "@lib/examSheets/text";
import { toPolytonic } from "@lib/examSheets/polytonic";
import type { APIResponse } from "@routes/index.client";
import { For, Show, createContext, createEffect, createResource, createUniqueId, onCleanup, onMount, useContext, type JSX } from "solid-js";
import "../examSheets/examSheet.css";
import { trimmedSignature } from "../examSheets/signatureTrim";

/**
 * The school's printed documents (the «Δελτία Υποψηφίων» and the «Βοηθήματα»: βεβαιώσεις, πρακτικά) share one A4 page:
 * the letterhead of the principal's Word files, the department's address line at the foot, the signatures and the
 * stamp in pen blue. This module holds those shared pieces; `DocumentPaper` puts them together, and each document
 * renders its own body inside it. Styles: `examSheet.css` (`.exam-sheet*`), which every document reuses.
 */

/** A teacher who can sign (the shape `ExamSheets.list` answers in `signers`). */
export type Signer = APIResponse["ExamSheets.list"]["signers"][number];

/** The signature image of a teacher (signed-in admins only; `v` changes with every new upload, so a cached old one is never shown). */
export const signatureUrl = (signer: Pick<Signer, "id" | "signature">) => `/api/teachers/signature/${signer.id}?v=${encodeURIComponent(signer.signature)}`;

/** The school's stamp (signed-in admins only; `v` is the stored file's name, so a replaced stamp is never served from cache). */
export const stampUrl = (file: string) => `/api/exam-sheets/stamp?v=${encodeURIComponent(file)}`;

/** The name printed under a signature: the one set with the signature, else the register's name in polytonic. */
export const signerName = (signer: Signer | undefined) => (signer ? signer.signature_name || toPolytonic(signer.fullname) : "");

/** A value nobody gave yet: highlighted on screen, a dotted blank on paper. */
export const orBlank = (value: string): JSX.Element => (value.trim() ? value : <span class="blank">{BLANK}</span>);

/**
 * Pen-blue ink for the signatures and the stamp (the principal's wish: blue, not black, whatever colour the scan is).
 * An SVG filter: the scan's brightness L becomes `ink + L × (1 − ink)` per channel, so dark strokes turn blue and the
 * paper stays white. The first step raises the contrast: a scan's near-white paper becomes white (no blue haze around a
 * signature) and faint or already-blue strokes become full ink.
 */
const INK = { r: 0.12, g: 0.24, b: 0.56 };
const LUMA = [0.2126, 0.7152, 0.0722];
const inkRow = (c: number) => [...LUMA.map((l) => +(l * (1 - c)).toFixed(4)), 0, c].join(" ");
const INK_MATRIX = [inkRow(INK.r), inkRow(INK.g), inkRow(INK.b), "0 0 0 1 0"].join("  ");

export function InkFilter(props: { id: string }) {
	return (
		<svg class="exam-sheet__defs" aria-hidden="true" width="0" height="0">
			<filter id={props.id} color-interpolation-filters="sRGB">
				<feComponentTransfer>
					<feFuncR type="linear" slope="2" intercept="-0.85" />
					<feFuncG type="linear" slope="2" intercept="-0.85" />
					<feFuncB type="linear" slope="2" intercept="-0.85" />
				</feComponentTransfer>
				<feColorMatrix type="matrix" values={INK_MATRIX} />
			</filter>
		</svg>
	);
}

/** The ink filter of the page being rendered (one per page: ids must be unique when several pages print together). */
const InkContext = createContext<JSX.CSSProperties>({});
/** The `style` that paints an image in pen blue, inside a `DocumentPaper`. */
export const useInk = () => useContext(InkContext);

let fontRequested = false;
/** Noto Serif (polytonic Greek) from Google Fonts, which the dashboard's CSP allows. */
export function requestFont() {
	if (fontRequested || typeof document === "undefined") return;
	fontRequested = true;
	const link = document.createElement("link");
	link.rel = "stylesheet";
	link.href = "https://fonts.googleapis.com/css2?family=Noto+Serif:ital,wght@0,400;0,700;1,400&display=swap";
	document.head.appendChild(link);
}

/** Body text sizes tried, largest first, until the page fits on one A4 (the 13 subjects of Παραδοσιακή need it). */
const FONT_STEPS = [11.5, 11.25, 11, 10.75, 10.5, 10.25, 10, 9.75, 9.5, 9.25, 9];

/** Lowers the body text size (`--sheet-font`) until nothing overflows the page; leaves the smallest size when even that does not fit. */
export function fitToPage(paper: HTMLElement) {
	for (const size of FONT_STEPS) {
		paper.style.setProperty("--sheet-font", `${size}pt`);
		if (paper.scrollHeight <= paper.clientHeight + 1) return true;
	}
	return false;
}

/** The letterhead: the logo, the school's name (three red lines, the principal's uncial) and its legal lines. */
export function Letterhead() {
	return (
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
	);
}

/** The department's address line at the foot of the page (Βυζαντινή: class 0; Παραδοσιακή and the rest: its own). */
export function LetterFooter(props: { classId: number }) {
	return <footer class="exam-sheet__footer">{FOOTERS[props.classId === 0 ? 0 : 1]}</footer>;
}

/** A teacher's signature, cropped to its ink (signatureTrim.ts) and in pen blue; nothing while it loads or when there is none. */
export function SignatureImage(props: { signer: Signer | undefined }) {
	const ink = useInk();
	const [src] = createResource(
		() => (props.signer?.signature ? signatureUrl(props.signer) : undefined),
		(url) => trimmedSignature(url),
	);
	return (
		<Show when={src()} fallback={<span />}>
			<img src={src()} alt="" style={ink} />
		</Show>
	);
}

/** The school's stamp in pen blue (`file` = the stored name from `ExamSheets.list`'s `stamp`; "" = none). */
export function StampImage(props: { file: string; class?: string }) {
	const ink = useInk();
	return (
		<Show when={props.file}>
			<img class={props.class ?? "exam-sheet__stamp"} src={stampUrl(props.file)} alt="" style={ink} />
		</Show>
	);
}

type PaperProps = {
	/** The department whose address line goes at the foot (0 Βυζαντινή, else Παραδοσιακή's). */
	classId: number;
	/** Read inside an effect: whenever it changes, the body text is fitted to the page again. */
	fitKey?: () => unknown;
	/** Extra classes on the page (`exam-sheet` is always there). */
	class?: string;
	ref?: (el: HTMLElement) => void;
	/** False: no letterhead (a document's later pages: the letterhead is on its first page only). Default true. */
	letterhead?: boolean;
	/** The page number printed at the top centre (a document's later pages); none by default. */
	pageNumber?: number;
	/** False: the body text keeps its size (a document that flows onto more pages splits itself instead). Default true. */
	fit?: boolean;
	children: JSX.Element;
};

/**
 * One A4 page (210 × 297 mm) with the letterhead and the footer; the document's body goes in between. The body text
 * is fitted to the page (`--sheet-font`, 11.5 → 9 pt) whenever `fitKey` changes and once the web font has arrived.
 */
export function DocumentPaper(props: PaperProps) {
	requestFont();
	let paper!: HTMLElement;
	createEffect(() => {
		props.fitKey?.();
		if (props.fit === false) return;
		const frame = requestAnimationFrame(() => fitToPage(paper));
		onCleanup(() => cancelAnimationFrame(frame));
	});
	onMount(() => void document.fonts?.ready.then(() => paper && props.fit !== false && fitToPage(paper)));
	const inkId = `exam-sheet-ink-${createUniqueId().replace(/[^\w-]/g, "")}`;

	return (
		<article
			class={props.class ? `exam-sheet ${props.class}` : "exam-sheet"}
			ref={(el) => {
				paper = el;
				props.ref?.(el);
			}}>
			<InkFilter id={inkId} />
			<InkContext.Provider value={{ filter: `url(#${inkId})` }}>
				<Show when={props.pageNumber}>{(page) => <div class="exam-sheet__page-number">{page()}</div>}</Show>
				<Show when={props.letterhead !== false}>
					<Letterhead />
				</Show>
				{props.children}
			</InkContext.Provider>
			<LetterFooter classId={props.classId} />
		</article>
	);
}
