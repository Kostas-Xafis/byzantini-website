import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import { newMinutes, type MinutesDoc, type MinutesKind } from "@lib/documents/minutes";
import { currentSchoolYear, schoolYearOf } from "@lib/pupils/years";
import type { APIResponse } from "@routes/index.client";
import type { IconName } from "@lib/icons";
import { For, Show, createMemo, createSignal, onMount, type JSX } from "solid-js";
import { PanelCard, hintClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import MinutesEditor from "./MinutesEditor.solid";

/**
 * The «Πρακτικά» tabs of the «Βοηθήματα» page (one per `kind`): the year's Πρακτικά, a new one per department, edit
 * (MinutesEditor), print (a new tab), delete.
 * - `final` («Πρακτικό απολυτηρίων»): one per exam day and department (Βυζαντινή has two days, each traditional
 *   instrument its own); the candidates are the ones ticked in «Δελτία Υποψηφίων» (the owner's decision).
 * - `placement` («Πρακτικό κατατακτηρίων»): one per department examined in October; the candidates are the pupils
 *   placed that school year (marked «Κατάταξη», or first enrolled above the starting class: offered unticked).
 */

type ListData = APIResponse["ExamMinutes.list"];
type Minutes = ListData["minutes"][number];

const field = "rounded-lg border border-line bg-surface-muted px-3 py-2 text-ink focus:outline-hidden focus:ring-2 focus:ring-accent-ink/40";

const yearOptions = () => {
	const start = Number(currentSchoolYear().slice(0, 4));
	return [start, start - 1, start - 2].map(schoolYearOf);
};

/** The print page of one Πρακτικό (src/pages/admin/voithimata/praktiko.astro). */
const minutesPrintUrl = (...ids: number[]) => `/admin/voithimata/praktiko?id=${ids.join(",")}`;

const formatDay = (iso: string) => (iso ? iso.split("-").reverse().join("/") : "");

const TEXT: Record<MinutesKind, { icon: IconName; title: string; description: string; legend: string; empty: (year: string) => JSX.Element }> = {
	final: {
		icon: "clipboard-check",
		title: "Πρακτικό απολυτηρίων εξετάσεων",
		description: "Ένα πρακτικό για κάθε ημέρα εξετάσεων και τμήμα, με τους υποψηφίους που επιλέχθηκαν στα «Δελτία Υποψηφίων».",
		legend: "Υποψήφιοι: όσοι επιλέχθηκαν στα «Δελτία Υποψηφίων» του έτους. Σε πρακτικό: πόσοι από αυτούς είναι ήδη σε πρακτικό.",
		empty: (year) => (
			<>
				Δεν υπάρχουν υποψήφιοι του {year}. Επιλέξτε πρώτα όσους εξετάζονται στα{" "}
				<a class="font-semibold text-accent-ink underline" href="/admin/documents?tab=deltia">
					«Δελτία Υποψηφίων»
				</a>
				.
			</>
		),
	},
	placement: {
		icon: "clipboard-list",
		title: "Πρακτικό κατατακτηρίων εξετάσεων",
		description: "Ένα πρακτικό για κάθε τμήμα που εξετάστηκε, με τους μαθητές που κατατάχθηκαν το σχολικό έτος και την τάξη κατάταξης.",
		legend: "Κατατάχθηκαν: οι εγγραφές του έτους με σημείωση «Κατάταξη» στο Μαθητολόγιο. Σε πρακτικό: πόσες από αυτές είναι ήδη σε πρακτικό. Χωρίς «Κατάταξη»: μαθητές που ξεκίνησαν το τμήμα σε μεγαλύτερη τάξη χωρίς τη σημείωση. Ελέγξτε τους πριν τους προσθέσετε σε πρακτικό.",
		empty: (year) => (
			<>
				Δεν βρέθηκαν μαθητές που κατατάχθηκαν το {year}. Η κατάταξη φαίνεται στο Μαθητολόγιο: εγγραφή του έτους με «Κατάταξη» ή πρώτη εγγραφή τμήματος
				σε ανώτερη τάξη.
			</>
		),
	},
};

export default function MinutesTab(props: { kind: MinutesKind }) {
	const text = TEXT[props.kind];
	const [year, setYear] = createSignal(currentSchoolYear());
	const [data, setData] = createSignal<ListData | null>(null);
	const [loading, setLoading] = createSignal(true);
	const [editing, setEditing] = createSignal<{ id: number | null; doc: MinutesDoc } | null>(null);

	// Only the latest load may touch the page (a slow answer for another year never lands under the one selected).
	let request = 0;
	const load = async () => {
		const id = ++request;
		setLoading(true);
		try {
			const res = await apiCall("ExamMinutes.list", { UrlArgs: { year: year(), kind: props.kind } });
			if (id !== request || !("data" in res)) return;
			setData(res.data);
		} catch (error) {
			if (id === request) toast.error(error, { title: "Αποτυχία φόρτωσης των πρακτικών" });
		} finally {
			if (id === request) setLoading(false);
		}
	};
	onMount(() => void load());

	const departmentLabel = (key: string) => data()?.departments.find((d) => d.key === key)?.label ?? key;
	const summary = createMemo(() =>
		(data()?.departments ?? []).map((d) => {
			const candidates = data()!.candidates.filter((c) => c.department === d.key);
			const listed = new Set(
				data()!
					.minutes.filter((m) => m.department === d.key)
					.flatMap((m) => m.entries.map((e) => `${e.pupil_id}:${e.exam}`)),
			);
			const flagged = candidates.filter((c) => c.flagged);
			return {
				...d,
				candidates: flagged.length,
				unflagged: candidates.length - flagged.length,
				listed: flagged.filter((c) => listed.has(`${c.pupil_id}:${c.exam}`)).length,
			};
		}),
	);

	/** The κατατακτήριες' groups (one committee letter, several instruments) that print together. */
	const groups = createMemo(() => {
		const bySection = new Map<string, number[]>();
		for (const m of data()?.minutes ?? []) if (m.section) bySection.set(m.section, [...(bySection.get(m.section) ?? []), m.id]);
		return [...bySection.entries()].filter(([, ids]) => ids.length > 1).map(([section, ids]) => ({ section, ids }));
	});

	/** A new Πρακτικό of one department, nobody listed yet (the editor adds the candidates). */
	const create = (department: string) => {
		const list = data();
		if (!list) return;
		const director = list.teachers.find((t) => t.id === list.director_id) ?? null;
		const previous = [...list.minutes].sort((a, b) => b.updated_at - a.updated_at)[0] ?? null;
		setEditing({
			id: null,
			doc: newMinutes({
				kind: props.kind,
				schoolYear: year(),
				examDate: list.exam_date,
				decision: list.decision,
				others: list.minutes,
				department,
				instrumentName: departmentLabel(department),
				director,
				previous,
			}),
		});
	};

	const edit = (m: Minutes) => {
		const { id, created_at: _created, updated_at: _updated, ...doc } = m;
		setEditing({ id, doc });
	};

	const remove = async (m: Minutes) => {
		if (!window.confirm(`Διαγραφή του πρακτικού «${departmentLabel(m.department)}»${m.exam_date ? ` της ${formatDay(m.exam_date)}` : ""};`)) return;
		try {
			await apiCall("ExamMinutes.delete", { UrlArgs: { id: m.id } });
			toast.success("Το πρακτικό διαγράφηκε");
			void load();
		} catch (error) {
			toast.error(error, { title: "Αποτυχία διαγραφής" });
		}
	};

	const placement = props.kind === "placement";

	return (
		<PanelCard icon={text.icon} title={text.title} description={text.description}>
			<label class="grid w-fit gap-1 text-sm font-semibold">
				Σχολικό έτος
				<select
					class={field}
					value={year()}
					onChange={(e) => {
						setYear(e.currentTarget.value);
						setData(null);
						void load();
					}}>
					<For each={yearOptions()}>{(y) => <option value={y}>{y}</option>}</For>
				</select>
			</label>

			<Show when={data()} fallback={<p class={hintClass}>{loading() ? "Φόρτωση…" : "Τα πρακτικά δεν φορτώθηκαν."}</p>}>
				<section class="grid gap-2" aria-labelledby="minutes-list-title">
					<h3 id="minutes-list-title" class="font-semibold">
						Πρακτικά του {year()}
					</h3>
					<Show
						when={data()!.minutes.length > 0}
						fallback={
							<p class={hintClass}>Δεν υπάρχει ακόμη πρακτικό. Ξεκινήστε με «Νέο πρακτικό» στο τμήμα που εξετάστηκε, στον πίνακα παρακάτω.</p>
						}>
						<Show when={groups().length > 0}>
							<div class="flex flex-wrap items-center gap-2">
								<span class={hintClass}>Μαζί, όπως στα αρχεία του Διευθυντή:</span>
								<For each={groups()}>
									{(g) => (
										<a class={secondaryButtonClass} href={minutesPrintUrl(...g.ids)} target="_blank" rel="noopener">
											<Icon name="printer" />
											Ενότητα «{g.section}» ({g.ids.length} πρακτικά)
										</a>
									)}
								</For>
							</div>
						</Show>
						<ul class="grid divide-y divide-line rounded-xl border border-line px-3">
							<For each={data()!.minutes}>
								{(m) => (
									<li class="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
										<span class="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-ink" aria-hidden="true">
											<Icon name={m.department === "byz" ? "church" : "music"} class="text-lg" />
										</span>
										<div class="grid min-w-0 flex-1">
											<span class="font-bold">
												{m.section ? `${m.section}. ` : ""}
												{departmentLabel(m.department)}
												{m.exam_date ? `, ${formatDay(m.exam_date)}` : ""}
												{m.exam_time ? ` ${m.exam_time}` : ""}
											</span>
											<span class={hintClass}>
												{m.entries.length} {m.entries.length === 1 ? "υποψήφιος" : "υποψήφιοι"} · επιτροπή {m.committee.length}
												{m.decision ? ` · απόφαση ${m.decision}` : " · χωρίς απόφαση"}
											</span>
										</div>
										<button type="button" class={secondaryButtonClass} onClick={() => edit(m)}>
											<Icon name="edit" />
											Επεξεργασία
										</button>
										<a
											class={secondaryButtonClass}
											href={minutesPrintUrl(m.id)}
											target="_blank"
											rel="noopener"
											aria-label={`Εκτύπωση: ${departmentLabel(m.department)}`}>
											<Icon name="printer" />
											Εκτύπωση
										</a>
										<button
											type="button"
											class={secondaryButtonClass}
											aria-label={`Διαγραφή: ${departmentLabel(m.department)}`}
											title="Διαγραφή"
											onClick={() => void remove(m)}>
											<Icon name="trash" />
										</button>
									</li>
								)}
							</For>
						</ul>
					</Show>
				</section>

				<section class="grid gap-2" aria-labelledby="minutes-departments-title">
					<h3 id="minutes-departments-title" class="font-semibold">
						{placement ? "Κατατάξεις ανά τμήμα" : "Υποψήφιοι ανά τμήμα"}
					</h3>
					<Show when={summary().length > 0} fallback={<p class={hintClass}>{text.empty(year())}</p>}>
						<p class={hintClass}>{text.legend}</p>
						<div class="overflow-x-auto rounded-xl border border-line">
							<table class="w-full text-sm">
								<thead class="bg-surface-muted text-left text-xs font-bold tracking-wide text-ink-muted uppercase">
									<tr>
										<th scope="col" class="px-3 py-2">
											Τμήμα
										</th>
										<th scope="col" class="px-3 py-2 text-right">
											{placement ? "Κατατάχθηκαν" : "Υποψήφιοι"}
										</th>
										<th scope="col" class="px-3 py-2 text-right">
											Σε πρακτικό
										</th>
										<Show when={placement}>
											<th scope="col" class="px-3 py-2 text-right">
												Χωρίς «Κατάταξη»
											</th>
										</Show>
										<th scope="col" class="px-3 py-2">
											<span class="sr-only">Ενέργειες</span>
										</th>
									</tr>
								</thead>
								<tbody class="divide-y divide-line">
									<For each={summary()}>
										{(s) => {
											const done = () => s.candidates > 0 && s.listed === s.candidates;
											return (
												<tr>
													<th scope="row" class="px-3 py-2 text-left font-semibold">
														{s.label}
													</th>
													<td class="px-3 py-2 text-right tabular-nums">{s.candidates}</td>
													<td class="px-3 py-2 text-right tabular-nums whitespace-nowrap">
														<Show when={done()} fallback={`${s.listed} / ${s.candidates}`}>
															<span class="inline-flex items-center gap-1 font-semibold text-green-700 dark:text-green-300">
																<Icon name="check" />
																όλοι
															</span>
														</Show>
													</td>
													<Show when={placement}>
														<td class="px-3 py-2 text-right tabular-nums">
															<Show when={s.unflagged > 0} fallback={<span class="text-ink-muted">-</span>}>
																<span class="font-semibold text-amber-700 dark:text-amber-300">{s.unflagged}</span>
															</Show>
														</td>
													</Show>
													<td class="px-3 py-1.5 text-right">
														<button
															type="button"
															class={`${secondaryButtonClass} whitespace-nowrap`}
															disabled={loading()}
															aria-label={`Νέο πρακτικό: ${s.label}`}
															onClick={() => create(s.key)}>
															<Icon name="plus" />
															Νέο πρακτικό
														</button>
													</td>
												</tr>
											);
										}}
									</For>
								</tbody>
							</table>
						</div>
					</Show>
				</section>
			</Show>

			<Show when={data()}>
				<MinutesEditor
					open={editing()}
					data={data()!}
					departmentLabel={editing() ? departmentLabel(editing()!.doc.department) : ""}
					onClose={() => setEditing(null)}
					onSaved={() => void load()}
				/>
			</Show>
		</PanelCard>
	);
}
