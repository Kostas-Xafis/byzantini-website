import { apiCall } from "@hooks/apiCall";
import {
	cellLines,
	columnWidths,
	columnsFromParam,
	departmentOptions,
	describeFilters,
	filterRegister,
	filtersFromParams,
	formatDate,
	splitPages,
	type RegisterColumn,
	type RegisterColumnId,
	type RegisterRow,
} from "@lib/pupils/register";
import { For, Show, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import { Letterhead, requestFont } from "../documents/paperKit.solid";
import PrintShell from "../documents/PrintShell.solid";
import "./register.css";

/**
 * Print page of the «Μητρώο σπουδαστών» (`/admin/mitroo/print?…`, opened in a new tab by the «Έγγραφα Σχολής» tab with
 * its filters and columns in the URL): the matching rows of the register in ΑΜ order on landscape A4 pages, the
 * letterhead and the title on the first page, the table's header on every page and «Σελίδα X από Y» at the foot, then
 * the browser's print dialog (`PrintShell`; `&preview=1` shows the pages without it).
 *
 * The rows are split into pages once: they are laid out in a hidden copy of a page (`register--measure`), their
 * heights read in one pass, and `splitPages` decides where each page begins. Over a thousand rows print without the
 * page-by-page measuring of the Πρακτικά. A web font that arrives later lays them out again.
 */

export const REGISTER_TITLE = "ΓΕΝΙΚΟ ΜΗΤΡΩΟ ΣΠΟΥΔΑΣΤΩΝ";

/** Columns whose cells are centred (numbers, dates). */
const CENTRED = new Set<RegisterColumnId>(["am", "born", "enrolled"]);

/** Room left under the last row of a page (px), for rounding: a row never touches the footer. */
const SAFETY = 6;

export function RegisterTable(props: { rows: readonly RegisterRow[]; columns: readonly RegisterColumn[]; continued?: boolean }) {
	const widths = createMemo(() => columnWidths(props.columns));
	return (
		<table class={props.continued ? "register__table continued" : "register__table"}>
			<colgroup>
				<For each={props.columns}>{(_, i) => <col style={{ width: `${widths()[i()]}mm` }} />}</For>
			</colgroup>
			<thead>
				<tr>
					<For each={props.columns}>{(column) => <th class={CENTRED.has(column.id) ? "center" : undefined}>{column.label}</th>}</For>
				</tr>
			</thead>
			<tbody>
				<For each={props.rows}>
					{(row) => (
						<tr>
							{props.columns.map((column) => (
								<td class={column.id === "am" ? "center am" : CENTRED.has(column.id) ? "center" : undefined}>
									{cellLines(row, column.id).map((line) => (
										<div>{line}</div>
									))}
								</td>
							))}
						</tr>
					)}
				</For>
			</tbody>
		</table>
	);
}

type PaperProps = {
	rows: readonly RegisterRow[];
	columns: readonly RegisterColumn[];
	/** The first page: the letterhead and the title above the table. */
	first: boolean;
	subtitle: string;
	/** «Σελίδα X από Y»; '' while measuring. */
	pageLabel: string;
	printed: string;
	measure?: boolean;
	ref?: (el: HTMLElement) => void;
};

function RegisterPaper(props: PaperProps) {
	return (
		<article class={props.measure ? "exam-sheet register register--measure" : "exam-sheet register"} ref={props.ref} aria-hidden={props.measure}>
			<Show when={props.first}>
				<Letterhead />
				<div class="register__title">
					<h1>{REGISTER_TITLE}</h1>
					<p>{props.subtitle}</p>
				</div>
			</Show>
			<RegisterTable rows={props.rows} columns={props.columns} continued={!props.first} />
			<footer class="register__footer">
				<span>Γενικό Μητρώο Σπουδαστών</span>
				<span>{props.pageLabel}</span>
				<span>Εκτύπωση {props.printed}</span>
			</footer>
		</article>
	);
}

/** Noto Serif (requested by the documents' kit) and every face the pages use, loaded: only then are the rows measured. */
async function fontsLoaded() {
	requestFont();
	const link = document.querySelector<HTMLLinkElement>('link[href*="family=Noto+Serif"]');
	if (link && !link.sheet)
		await new Promise((resolve) => {
			link.addEventListener("load", resolve, { once: true });
			link.addEventListener("error", resolve, { once: true });
		});
	await Promise.all(['400 10pt "Noto Serif"', '700 10pt "Noto Serif"'].map((font) => document.fonts.load(font, "ΑΒΓ").catch(() => [])));
	await document.fonts.ready;
}

export default function RegisterPrint() {
	requestFont();
	const search = new URLSearchParams(window.location.search);
	const filters = filtersFromParams((name) => search.get(name));
	const columns = columnsFromParam(search.get("cols"));
	const printed = formatDate(Date.now());

	const [rows, setRows] = createSignal<RegisterRow[] | null>(null);
	const [subtitle, setSubtitle] = createSignal("");
	const [starts, setStarts] = createSignal<number[] | null>(null);
	const [measuring, setMeasuring] = createSignal(false);
	const [error, setError] = createSignal("");

	let firstCopy: HTMLElement | undefined;
	let laterCopy: HTMLElement | undefined;

	/** Splits the rows into pages from the hidden copies: the first page's room (under the letterhead), the later pages'. */
	const measure = () => {
		const list = rows();
		if (!list || !firstCopy || !laterCopy) return;
		const pageHeight = (firstCopy.offsetWidth * 210) / 297;
		const below = (copy: HTMLElement) => copy.querySelector("thead")!.getBoundingClientRect().bottom - copy.getBoundingClientRect().top;
		const footer = firstCopy.querySelector(".register__footer")!.getBoundingClientRect().height;
		const rects = [...firstCopy.querySelectorAll("tbody tr")].map((tr) => tr.getBoundingClientRect());
		const heights = rects.map((rect, i) => (rects[i + 1]?.top ?? rect.bottom) - rect.top);
		setStarts(splitPages(heights, pageHeight - footer - below(firstCopy) - SAFETY, pageHeight - footer - below(laterCopy) - SAFETY));
		setMeasuring(false);
	};

	/** Lays the rows out in the hidden copies, waits for the fonts, measures. */
	let layoutRun = 0;
	const layout = async () => {
		const run = ++layoutRun;
		setMeasuring(true);
		// Reading the layout starts the downloads of the faces the letterhead and the table use.
		void firstCopy?.offsetHeight;
		await fontsLoaded();
		if (run === layoutRun) measure();
	};

	const pages = createMemo(() => {
		const list = rows();
		const at = starts();
		if (!list || !at || list.length === 0) return [];
		return at.map((start, i) => list.slice(start, at[i + 1] ?? list.length));
	});

	let relayout: ReturnType<typeof setTimeout> | undefined;
	const onFontLoaded = () => {
		clearTimeout(relayout);
		relayout = setTimeout(() => void layout(), 50);
	};

	onMount(async () => {
		document.title = "Γενικό Μητρώο Σπουδαστών";
		try {
			const res = await apiCall("PupilRegister.list");
			if (!("data" in res)) throw new Error(res.message);
			const all = res.data.rows;
			const matching = filterRegister(all, filters);
			const options = departmentOptions(all);
			const parts = describeFilters(filters, (value) => options.find((o) => o.value === value)?.title ?? value);
			const first = matching[0]?.am;
			const last = matching[matching.length - 1]?.am;
			const count = `${matching.length.toLocaleString("el-GR")} ${matching.length === 1 ? "σπουδαστής" : "σπουδαστές"}`;
			parts.push(first != null && last != null ? `${count}, Α.Μ. ${first} έως ${last}` : count);
			setSubtitle(parts.join(" · "));
			setRows(matching);
			if (matching.length === 0) return setStarts([]);
			await layout();
			document.fonts?.addEventListener("loadingdone", onFontLoaded);
		} catch {
			setError("Το μητρώο δεν φορτώθηκε. Κλείστε την καρτέλα και δοκιμάστε ξανά από τα «Έγγραφα Σχολής».");
			setStarts([]);
		}
	});
	onCleanup(() => {
		clearTimeout(relayout);
		document.fonts?.removeEventListener("loadingdone", onFontLoaded);
	});

	return (
		<PrintShell
			icon="book"
			title={rows() ? `Γενικό Μητρώο Σπουδαστών: ${subtitle()}` : "Γενικό Μητρώο Σπουδαστών"}
			count={pages().length}
			unit={["σελίδα", "σελίδες"]}
			ready={starts() !== null && !measuring()}
			error={error()}
			empty="Κανένας σπουδαστής δεν ταιριάζει με τα φίλτρα."
			fileName="Γενικό Μητρώο Σπουδαστών">
			<Show when={measuring() && rows()}>
				{(list) => (
					<div class="no-print" aria-hidden="true">
						<RegisterPaper
							measure
							first
							rows={list()}
							columns={columns}
							subtitle={subtitle()}
							pageLabel=""
							printed={printed}
							ref={(el) => (firstCopy = el)}
						/>
						<RegisterPaper
							measure
							first={false}
							rows={[]}
							columns={columns}
							subtitle=""
							pageLabel=""
							printed={printed}
							ref={(el) => (laterCopy = el)}
						/>
					</div>
				)}
			</Show>
			<Show when={measuring()}>
				<p class="no-print font-sans text-gray-700">Σελιδοποίηση…</p>
			</Show>
			<For each={pages()}>
				{(slice, k) => (
					<div class="print-sheet register-print-sheet w-fit shadow-lg">
						<RegisterPaper
							first={k() === 0}
							rows={slice}
							columns={columns}
							subtitle={subtitle()}
							pageLabel={`Σελίδα ${k() + 1} από ${pages().length}`}
							printed={printed}
						/>
					</div>
				)}
			</For>
		</PrintShell>
	);
}
