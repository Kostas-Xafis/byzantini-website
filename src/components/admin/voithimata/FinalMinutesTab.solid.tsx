import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import { newMinutes, type MinutesDoc } from "@lib/documents/minutes";
import { currentSchoolYear, schoolYearOf } from "@lib/pupils/years";
import type { APIResponse } from "@routes/index.client";
import { For, Show, createMemo, createSignal, onMount } from "solid-js";
import { Badge, PanelCard, hintClass, primaryButtonClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import MinutesEditor from "./MinutesEditor.solid";

/**
 * «Πρακτικό απολυτηρίων» tab of the «Βοηθήματα» page: the year's Πρακτικά of the Πτυχιακές / Διπλωματικές exams, one
 * per exam day and department (Βυζαντινή has two days, each traditional instrument its own). Their candidates are the
 * ones ticked in «Δελτία Υποψηφίων» (the owner's decision). Create, edit (MinutesEditor), print (a new tab), delete.
 */

type ListData = APIResponse["ExamMinutes.list"];
type Minutes = ListData["minutes"][number];

const field = "rounded-lg border border-line bg-surface-muted px-3 py-2 text-ink focus:outline-hidden focus:ring-2 focus:ring-accent-ink/40";

const yearOptions = () => {
	const start = Number(currentSchoolYear().slice(0, 4));
	return [start, start - 1, start - 2].map(schoolYearOf);
};

/** The print page of one Πρακτικό (src/pages/admin/voithimata/praktiko.astro). */
const minutesPrintUrl = (id: number) => `/admin/voithimata/praktiko?id=${id}`;

const formatDay = (iso: string) => (iso ? iso.split("-").reverse().join("/") : "");

export default function FinalMinutesTab() {
	const [year, setYear] = createSignal(currentSchoolYear());
	const [data, setData] = createSignal<ListData | null>(null);
	const [loading, setLoading] = createSignal(true);
	const [department, setDepartment] = createSignal("");
	const [editing, setEditing] = createSignal<{ id: number | null; doc: MinutesDoc } | null>(null);

	// Only the latest load may touch the page (a slow answer for another year never lands under the one selected).
	let request = 0;
	const load = async () => {
		const id = ++request;
		setLoading(true);
		try {
			const res = await apiCall("ExamMinutes.list", { UrlArgs: { year: year(), kind: "final" } });
			if (id !== request || !("data" in res)) return;
			setData(res.data);
			if (!res.data.departments.some((d) => d.key === department())) setDepartment(res.data.departments[0]?.key ?? "");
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
			return { ...d, candidates: candidates.length, listed: candidates.filter((c) => listed.has(`${c.pupil_id}:${c.exam}`)).length };
		}),
	);

	const create = () => {
		const list = data();
		if (!list || !department()) return;
		const director = list.teachers.find((t) => t.id === list.director_id) ?? null;
		const previous = [...list.minutes].sort((a, b) => b.updated_at - a.updated_at)[0] ?? null;
		const taken = new Set(list.minutes.filter((m) => m.department === department()).flatMap((m) => m.entries.map((e) => `${e.pupil_id ?? "-"}:${e.exam}`)));
		setEditing({
			id: null,
			doc: newMinutes({
				kind: "final",
				schoolYear: year(),
				department: department(),
				instrumentName: departmentLabel(department()),
				director,
				previous,
				candidates: list.candidates,
				taken,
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

	return (
		<PanelCard
			icon="clipboard-check"
			title="Πρακτικό απολυτηρίων εξετάσεων"
			description="Ένα πρακτικό για κάθε ημέρα εξετάσεων και τμήμα, με τους υποψηφίους που επιλέχθηκαν στα «Δελτία Υποψηφίων».">
			<div class="flex flex-wrap items-end gap-4">
				<label class="grid gap-1 text-sm font-semibold">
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
				<Show when={(data()?.departments.length ?? 0) > 0}>
					<label class="grid gap-1 text-sm font-semibold">
						Τμήμα
						<select class={field} value={department()} onChange={(e) => setDepartment(e.currentTarget.value)}>
							<For each={data()!.departments}>{(d) => <option value={d.key}>{d.label}</option>}</For>
						</select>
					</label>
					<button type="button" class={primaryButtonClass} disabled={loading() || !department()} onClick={create}>
						<Icon name="plus" />
						Νέο πρακτικό
					</button>
				</Show>
			</div>

			<Show when={data()} fallback={<p class={hintClass}>{loading() ? "Φόρτωση…" : "Τα πρακτικά δεν φορτώθηκαν."}</p>}>
				<Show
					when={summary().length > 0}
					fallback={
						<p class={hintClass}>
							Δεν υπάρχουν υποψήφιοι του {year()}. Επιλέξτε πρώτα όσους εξετάζονται στα{" "}
							<a class="font-semibold text-accent-ink underline" href="/admin/exam-sheets">
								«Δελτία Υποψηφίων»
							</a>
							.
						</p>
					}>
					<ul class="flex flex-wrap gap-2" aria-label="Υποψήφιοι ανά τμήμα">
						<For each={summary()}>
							{(s) => (
								<li>
									<Badge tone={s.candidates > 0 && s.listed === s.candidates ? "success" : "neutral"}>
										{s.label}: {s.listed} / {s.candidates} σε πρακτικό
									</Badge>
								</li>
							)}
						</For>
					</ul>
				</Show>

				<Show when={data()!.minutes.length > 0} fallback={<p class={hintClass}>Δεν υπάρχει ακόμη πρακτικό για το {year()}.</p>}>
					<ul class="grid divide-y divide-line">
						<For each={data()!.minutes}>
							{(m) => (
								<li class="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
									<span class="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-ink" aria-hidden="true">
										<Icon name={m.department === "byz" ? "church" : "music"} class="text-lg" />
									</span>
									<div class="grid min-w-0 flex-1">
										<span class="font-bold">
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
										onClick={() => void remove(m)}>
										<Icon name="trash" />
									</button>
								</li>
							)}
						</For>
					</ul>
				</Show>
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
