import {
	classIdOfDepartment,
	committeeLines,
	entryName,
	legalRuns,
	minutesHeading,
	openingRuns,
	pageRows,
	placementCommitteeLines,
	placementHeading,
	placementOpeningRuns,
	placementSectionLine,
	placementVerdict,
	representativeRuns,
	rowsThatFit,
	type MinutesDoc,
	type MinutesEntry,
	type Run,
} from "@lib/documents/minutes";
import { polytonicMinutes, polytonicRuns } from "@lib/documents/minutesPolytonic";
import { MINUTES_COLUMNS, MINUTES_SIGNATURES, PLACEMENT_COLUMNS, PLACEMENT_SIGNATURES } from "@lib/documents/minutesText";
import { For, Index, Show, createEffect, createSignal, on, onCleanup, onMount, type JSX } from "solid-js";
import { DocumentPaper, orBlank } from "../documents/paperKit.solid";
import "./minutes.css";

/**
 * A «Πρακτικό» on paper (απολυτήριες or κατατακτήριες, by `doc.kind`): as many A4 pages as the candidates need. The letterhead is on the first
 * page only, the footer on every page and the number on the later ones (as in the principal's files); the table's
 * header repeats on every page that has rows, and the signatures follow the last row.
 *
 * The rows are split by measuring the rendered pages (`rowsThatFit`): all rows start on page 1, then whatever crosses
 * the footer moves to the next page, page by page, until nothing overflows. The text keeps its size (no fit-to-page).
 * Used by the editor's preview (scaled) and by the print page (`Page` = one printed sheet). A Πρακτικό set to polytonic
 * (`doc.polytonic`) has every text drawn through lib/documents/minutesPolytonic.ts.
 */

type Props = {
	doc: MinutesDoc;
	/** Wraps each page (the print page's `PrintPage`); a plain fragment by default. */
	Page?: (props: { children: JSX.Element }) => JSX.Element;
	/** After every layout: how many pages, and whether something still overflows (the opening alone is too long). */
	onLayout?: (info: { pages: number; overflow: boolean }) => void;
};

/** Rows that move to the next page with the signatures when only these overflow (never the signatures alone). */
const KEEP_WITH_SIGNATURES = 2;

function Runs(props: { runs: Run[] }) {
	return (
		<For each={props.runs}>
			{(run) => {
				if (run.blank) return orBlank("");
				let node: JSX.Element = run.text;
				if (run.sup) node = <sup>{node}</sup>;
				if (run.italic) node = <i>{node}</i>;
				if (run.bold) node = <b>{node}</b>;
				return node;
			}}
		</For>
	);
}

export default function MinutesPaper(props: Props) {
	const [starts, setStarts] = createSignal<number[]>([0]);
	const papers: HTMLElement[] = [];
	const Page = (p: { children: JSX.Element }) => (props.Page ? props.Page(p) : p.children);

	const numbered = () => props.doc.entries.map((entry, index) => ({ entry, index }));
	const pages = () => pageRows(numbered(), starts());
	const classId = () => classIdOfDepartment(props.doc.department);

	/** Where the footer begins and where an element ends, in the page's own pixels (the preview is scaled). */
	const measure = (paper: HTMLElement) => {
		const box = paper.getBoundingClientRect();
		const scale = box.height / paper.offsetHeight || 1;
		const footer = paper.querySelector<HTMLElement>(".exam-sheet__footer");
		// A little air (about 3 mm) above the footer's line.
		const limit = paper.offsetHeight - (footer?.offsetHeight ?? 0) - 12;
		const bottom = (el: Element) => (el.getBoundingClientRect().bottom - box.top) / scale;
		return { limit, bottom };
	};

	/** The next split, or null when every page fits (or nothing more can be moved). */
	const nextStarts = (current: number[]): number[] | null => {
		for (let k = 0; k < current.length; k++) {
			const paper = papers[k];
			if (!paper) return null;
			const { limit, bottom } = measure(paper);
			const rows = [...paper.querySelectorAll("tr[data-row]")].map(bottom);
			const tail = paper.querySelector("[data-tail]");
			const keep = rowsThatFit(rows, tail ? bottom(tail) : null, limit, KEEP_WITH_SIGNATURES);
			if (keep === null) continue;
			// A later page keeps at least one row; the first page may give all its rows away (a long committee).
			const stay = Math.min(rows.length, k > 0 && rows.length > 0 ? Math.max(keep, 1) : keep);
			// On a later page the signatures always go on with the last `KEEP_WITH_SIGNATURES` rows (never alone, never with a
			// single row): when fewer would move, this page ends earlier, borrowing rows from the page before when it has too few.
			const start = current[k]!;
			if (k > 0 && tail && rows.length - stay < KEEP_WITH_SIGNATURES) {
				const nextStart = start + rows.length - KEEP_WITH_SIGNATURES;
				const pageStart = Math.min(start, nextStart - 1);
				if (pageStart > current[k - 1]!) return [...current.slice(0, k), pageStart, nextStart];
			}
			// Nothing of the rows can move: only the signatures, to a page of their own (when they are not alone already).
			if (stay === rows.length && (!tail || (rows.length === 0 && k > 0))) return null;
			const next = [...current.slice(0, k + 1), current[k]! + stay];
			if (next.length === current.length && next.every((s, i) => s === current[i])) return null;
			return next;
		}
		return null;
	};

	const layout = () => {
		let current = [0];
		setStarts(current);
		for (let guard = 0; guard <= props.doc.entries.length + 3; guard++) {
			const next = nextStarts(current);
			if (!next) break;
			current = next;
			setStarts(current);
		}
		const shown = papers.slice(0, current.length);
		props.onLayout?.({ pages: current.length, overflow: shown.some((p) => p.scrollHeight > p.clientHeight + 1) });
	};

	// Laid out outside the reactive update (a task, not an animation frame: a tab in the background gets no frames, and the
	// measuring forces the browser's layout anyway), so every `setStarts` renders at once and can be measured.
	let timer: ReturnType<typeof setTimeout> | undefined;
	const schedule = () => {
		clearTimeout(timer);
		timer = setTimeout(layout, 0);
	};
	createEffect(on(() => JSON.stringify(props.doc), schedule));
	onMount(() => {
		void document.fonts?.ready.then(schedule);
		document.fonts?.addEventListener("loadingdone", schedule);
	});
	onCleanup(() => {
		clearTimeout(timer);
		document.fonts?.removeEventListener("loadingdone", schedule);
	});

	/** The text as printed: polytonic when the Πρακτικό is set to it, else as typed. */
	const t = (text: string) => (props.doc.polytonic ? polytonicMinutes(text) : text);
	const runs = (list: Run[]) => (props.doc.polytonic ? polytonicRuns(list) : list);
	const placement = () => props.doc.kind === "placement";
	const heading = () => (placement() ? placementHeading(props.doc) : minutesHeading(props.doc));
	const president = () => props.doc.committee[0];
	const members = () => props.doc.committee.slice(1);

	type Rows = { rows: { entry: MinutesEntry; index: number }[]; continued: boolean };

	/** «α.α. | ΕΠΙΘΕΤΟ | ΟΝΟΜΑ | ΠΑΤΡΩΝΥΜΟ | (ΟΡΓΑΝΟ) | ΕΤΟΣ ΚΑΤΑΤΑΞΗΣ»: the κατατακτήριες. */
	const PlacementTable = (p: Rows) => (
		<table classList={{ "minutes__table placement": true, continued: p.continued, "with-instrument": !!props.doc.instrument.trim() }}>
			<colgroup>
				<col class="n" />
				<col class="surname" />
				<col class="first" />
				<col class="father" />
				<Show when={props.doc.instrument.trim()}>
					<col class="instrument" />
				</Show>
				<col />
			</colgroup>
			<thead>
				<tr>
					<th>{PLACEMENT_COLUMNS.n}</th>
					<th>{PLACEMENT_COLUMNS.surname}</th>
					<th>{PLACEMENT_COLUMNS.name}</th>
					<th>{PLACEMENT_COLUMNS.father}</th>
					<Show when={props.doc.instrument.trim()}>
						<th>{PLACEMENT_COLUMNS.instrument}</th>
					</Show>
					<th>{PLACEMENT_COLUMNS.year}</th>
				</tr>
			</thead>
			<tbody>
				<For each={p.rows}>
					{(row) => (
						<tr data-row>
							<td>{row.index + 1}</td>
							<td>{orBlank(t(row.entry.last_name))}</td>
							<td>{t(row.entry.first_name)}</td>
							<td>{t(row.entry.father)}</td>
							<Show when={props.doc.instrument.trim()}>
								<td>{t(props.doc.instrument.trim())}</td>
							</Show>
							<td>{t(row.entry.title)}</td>
						</tr>
					)}
				</For>
			</tbody>
		</table>
	);

	const Table = (p: Rows) => (placement() ? <PlacementTable {...p} /> : <FinalTable {...p} />);

	/** «Α/Α | ΟΝΟΜΑΤΕΠΩΝΥΜΟ | ΟΝΟΜΑ ΠΑΤΡΟΣ | ΤΙΤΛΟΣ | ΒΑΘΜΟΣ»: the απολυτήριες. */
	const FinalTable = (p: Rows) => (
		<table class={p.continued ? "minutes__table continued" : "minutes__table"}>
			<colgroup>
				<col class="n" />
				<col class="name" />
				<col class="father" />
				<col class="title" />
				<col />
			</colgroup>
			<thead>
				<tr>
					<For each={MINUTES_COLUMNS}>
						{(column) => (
							<th>
								{column === "ΟΝΟΜΑ ΠΑΤΡΟΣ" ? (
									<>
										ΟΝΟΜΑ
										<br />
										ΠΑΤΡΟΣ
									</>
								) : (
									column
								)}
							</th>
						)}
					</For>
				</tr>
			</thead>
			<tbody>
				<For each={p.rows}>
					{(row) => (
						<tr data-row>
							<td>{row.index + 1}</td>
							<td>{orBlank(t(entryName(row.entry, props.doc.name_order)))}</td>
							<td>{t(row.entry.father)}</td>
							<td>{t(row.entry.title)}</td>
							<td>{t(row.entry.grade)}</td>
						</tr>
					)}
				</For>
			</tbody>
		</table>
	);

	return (
		<Index each={pages()}>
			{(rows, k) => (
				<Page>
					<DocumentPaper
						classId={classId()}
						class="minutes"
						fit={false}
						letterhead={k === 0}
						// The κατατακτήριες files have no page numbers; the απολυτήριες number the later pages.
						pageNumber={k > 0 && !placement() ? k + 1 : undefined}
						ref={(el) => (papers[k] = el)}>
						<Show when={k === 0}>
							<div class="minutes__heading">
								<For each={heading().lines}>{(line) => <div>{line}</div>}</For>
								<div class="minutes__yearline">
									<span>{heading().schoolYear}</span>
									<span>{heading().month}</span>
								</div>
							</div>
							<Show
								when={placement()}
								fallback={
									<>
										<p class="minutes__opening">
											<Runs runs={runs(openingRuns(props.doc))} />
										</p>
										<div class="minutes__committee">
											<For each={committeeLines(props.doc.committee)}>
												{(line) => (
													<div>
														<Runs runs={runs(line)} />
													</div>
												)}
											</For>
										</div>
										<p class="minutes__representative">
											<Runs runs={runs(representativeRuns(props.doc.representative))} />
										</p>
										<p class="minutes__legal">
											<Runs runs={runs(legalRuns(props.doc.department))} />
										</p>
									</>
								}>
								<p class="minutes__opening">
									<Runs runs={runs(placementOpeningRuns(props.doc))} />
								</p>
								<p class="minutes__section">{t(placementSectionLine(props.doc))}</p>
								<div class="minutes__committee placement">
									<For each={placementCommitteeLines(props.doc.committee)}>
										{(line) => (
											<div>
												<Runs runs={runs(line)} />
											</div>
										)}
									</For>
								</div>
								<p class="minutes__verdict">{t(placementVerdict(props.doc.department))}</p>
							</Show>
						</Show>

						<Show when={rows().length > 0}>
							<Table rows={rows()} continued={k > 0} />
						</Show>
						<Show when={k === pages().length - 1}>
							<Show
								when={placement()}
								fallback={
									<div class="minutes__signatures" data-tail>
										<div class="side">
											<div>{t(MINUTES_SIGNATURES.president)}</div>
											<div class="space" />
											<div>
												<b>{orBlank(t(president()?.name ?? ""))}</b>
											</div>
											<div class="gap" />
											<div>{t(MINUTES_SIGNATURES.representative[props.doc.representative.gender])}</div>
											<div class="space" />
											<div>{orBlank(t(props.doc.representative.name))}</div>
										</div>
										<div class="side">
											<div class="members-title">{t(MINUTES_SIGNATURES.members)}</div>
											<For each={members()}>
												{(member, i) => (
													<div class="member">
														<span>
															{i() + 1}. {orBlank(t(member.name))}
														</span>
														<span class="line" />
													</div>
												)}
											</For>
										</div>
									</div>
								}>
								{/* The κατατακτήριες: a line to sign above each bold name; the president and the representative left, the members right. */}
								<div class="minutes__signatures placement" data-tail>
									<div class="side">
										<div class="signer">
											<div>{t(PLACEMENT_SIGNATURES.president)}</div>
											<div class="line" />
											<b>{orBlank(t(president()?.name ?? ""))}</b>
										</div>
										<div class="signer">
											<div>{t(PLACEMENT_SIGNATURES.representative[props.doc.representative.gender])}</div>
											<div class="line" />
											<b>{orBlank(t(props.doc.representative.name))}</b>
										</div>
									</div>
									<div class="side members">
										<div class="members-title">{t(PLACEMENT_SIGNATURES.members)}</div>
										<For each={members()}>
											{(member, i) => (
												<div class="signer">
													<div class="line" />
													<b>
														{i() + 1}. {orBlank(t(member.name))}
													</b>
												</div>
											)}
										</For>
									</div>
								</div>
							</Show>
						</Show>
					</DocumentPaper>
				</Page>
			)}
		</Index>
	);
}
