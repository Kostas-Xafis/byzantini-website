import Icon from "@components/other/Icon.solid";
import { DEPARTMENT_LABELS, emptyGroup, MAX_GROUPS, type AudienceGroup, type DepartmentChoice, type StudentsGroup } from "@lib/campaigns/audience";
import { classYearsForClassId } from "@lib/classYears";
import { currentSchoolYear } from "@lib/pupils/years";
import type { APIResponse } from "@routes/index.client";
import { For, Index, Match, Show, Switch, type JSX } from "solid-js";
import MultiSelect from "../MultiSelect.solid";
import { hintClass, secondaryButtonClass } from "../Panel.solid";

/**
 * The recipients of a «Μαζικά email»: groups that add up (lib/campaigns/audience.ts). Inside a group the choices narrow
 * each other down and an empty one means «all»; each group shows how many addresses it holds by itself.
 */

export type CampaignOptions = APIResponse["EmailCampaigns.options"];

const toggled = <T,>(list: readonly T[], value: T): T[] => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

const asOptions = (names: readonly string[]) => names.map((name) => ({ value: name, name }));

const selectClass = "w-full max-w-sm rounded-lg border border-line bg-surface px-3 py-2 text-ink focus:outline-hidden focus:ring-2 focus:ring-accent-ink/40";

function Choice(props: { checked: boolean; onChange: () => void; children: JSX.Element }) {
	return (
		<label
			class="inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition-colors has-focus-visible:outline-2 has-focus-visible:outline-accent-ink"
			classList={{
				"border-accent-ink bg-accent-soft font-semibold text-accent-ink": props.checked,
				"border-line bg-surface text-ink hover:bg-surface-muted": !props.checked,
			}}>
			<input type="checkbox" class="accent-brand" checked={props.checked} onChange={() => props.onChange()} />
			{props.children}
		</label>
	);
}

/** A few fixed choices side by side; a longer or growing list is a `MultiSelect`. */
function Field(props: { label: string; hint?: string; children: JSX.Element }) {
	return (
		<fieldset class="grid min-w-0 gap-2">
			<legend class="mb-2 text-sm font-bold">
				{props.label} <span class="font-normal text-ink-muted">{props.hint}</span>
			</legend>
			<div class="flex flex-wrap gap-2">{props.children}</div>
		</fieldset>
	);
}

function YearSelect(props: { label: string; none: string; years: string[]; value: string; onChange: (year: string) => void }) {
	return (
		<label class="grid gap-2 text-sm font-bold">
			{props.label}
			<select class={`${selectClass} font-normal`} value={props.value} onChange={(e) => props.onChange(e.currentTarget.value)}>
				<option value="">{props.none}</option>
				<For each={props.years}>
					{(year) => (
						<option value={year} selected={year === props.value}>
							{year}
						</option>
					)}
				</For>
			</select>
		</label>
	);
}

function StudentsFields(props: { group: StudentsGroup; options: CampaignOptions; update: (patch: Partial<StudentsGroup>) => void }) {
	const department = (id: number) => props.group.departments.find((d) => d.class_id === id);
	const setDepartment = (id: number, next: DepartmentChoice | null) =>
		props.update({
			departments: [...props.group.departments.filter((d) => d.class_id !== id), ...(next ? [next] : [])].sort((a, b) => a.class_id - b.class_id),
		});
	/** Newest first, the running school year included even before its first enrollment. */
	const years = () => [...new Set([currentSchoolYear(), ...props.options.years])];
	return (
		<>
			<MultiSelect
				label="Σχολικά έτη"
				all="Όλα τα έτη"
				options={asOptions(years())}
				value={props.group.years}
				onChange={(years) => props.update({ years })}
			/>
			<Field label="Είδος μουσικής" hint={props.group.departments.length ? "" : "(όλα)"}>
				<For each={DEPARTMENT_LABELS}>
					{(label, id) => (
						<Choice
							checked={!!department(id())}
							onChange={() => setDepartment(id(), department(id()) ? null : { class_id: id(), class_years: [] })}>
							{label}
						</Choice>
					)}
				</For>
			</Field>
			<For each={DEPARTMENT_LABELS}>
				{(label, id) => (
					<Show when={department(id())}>
						{(chosen) => (
							<MultiSelect
								label={`Τάξεις, ${label}`}
								all="Όλες οι τάξεις"
								options={asOptions(classYearsForClassId(id()))}
								value={chosen().class_years}
								onChange={(class_years) => setDepartment(id(), { class_id: id(), class_years })}
							/>
						)}
					</Show>
				)}
			</For>
			<MultiSelect
				label="Μαθητές συγκεκριμένων καθηγητών"
				all="Όλοι οι καθηγητές"
				options={props.options.teachers.map((t) => ({ value: t.id, name: t.fullname + (t.former ? " (πρώην)" : "") }))}
				value={props.group.teacher_ids}
				onChange={(teacher_ids) => props.update({ teacher_ids })}
			/>
			<MultiSelect
				label="Όργανο ή μάθημα"
				all="Όλα τα όργανα και μαθήματα"
				options={props.options.instruments.map((i) => ({ value: i.id, name: i.name }))}
				value={props.group.instrument_ids}
				onChange={(instrument_ids) => props.update({ instrument_ids })}
			/>
			<YearSelect
				label="Χωρίς όσους έχουν ήδη εγγραφεί στο"
				none="Κανένας περιορισμός"
				years={[...new Set([currentSchoolYear(), ...props.options.years])]}
				value={props.group.not_enrolled_in}
				onChange={(not_enrolled_in) => props.update({ not_enrolled_in })}
			/>
		</>
	);
}

const TITLES = { students: "Μαθητές", teachers: "Καθηγητές", newsletter: "Λίστα ενημερώσεων" } as const;

export default function AudienceEditor(props: {
	groups: AudienceGroup[];
	counts: number[];
	options: CampaignOptions;
	onChange: (groups: AudienceGroup[]) => void;
}) {
	const update = (index: number, patch: Partial<AudienceGroup>) =>
		props.onChange(props.groups.map((group, i) => (i === index ? ({ ...group, ...patch } as AudienceGroup) : group)));
	const add = (group: AudienceGroup) => props.onChange([...props.groups, group]);

	return (
		<div class="grid gap-4">
			<Index each={props.groups}>
				{(group, index) => (
					<section class="grid min-w-0 gap-4 rounded-xl border border-line bg-surface-muted p-4" aria-label={TITLES[group().type]}>
						<div class="flex items-center gap-2">
							<Icon
								name={group().type === "students" ? "student" : group().type === "teachers" ? "teacher" : "mail-open"}
								class="text-accent-ink"
							/>
							<h3 class="font-bold">{TITLES[group().type]}</h3>
							<span class={hintClass}>{props.counts[index] === undefined ? "" : `${props.counts[index]} διευθύνσεις`}</span>
							<button
								type="button"
								class="ml-auto grid size-8 cursor-pointer place-items-center rounded-lg text-ink-muted hover:bg-accent-soft hover:text-accent-ink"
								aria-label={`Αφαίρεση ομάδας: ${TITLES[group().type]}`}
								onClick={() => props.onChange(props.groups.filter((_, i) => i !== index))}>
								<Icon name="trash" />
							</button>
						</div>
						<Switch>
							<Match when={group().type === "students" && (group() as StudentsGroup)}>
								{(students) => <StudentsFields group={students()} options={props.options} update={(patch) => update(index, patch)} />}
							</Match>
							<Match when={group().type === "teachers" && (group() as Extract<AudienceGroup, { type: "teachers" }>)}>
								{(teachers) => (
									<>
										<Field label="Διδάσκουν" hint={teachers().class_ids.length ? "" : "(όλα τα είδη)"}>
											<For each={DEPARTMENT_LABELS}>
												{(label, id) => (
													<Choice
														checked={teachers().class_ids.includes(id())}
														onChange={() => update(index, { class_ids: toggled(teachers().class_ids, id()) })}>
														{label}
													</Choice>
												)}
											</For>
										</Field>
										<MultiSelect
											label="Μόνο συγκεκριμένοι καθηγητές"
											all="Όλοι οι καθηγητές"
											options={props.options.teachers.filter((t) => !t.former).map((t) => ({ value: t.id, name: t.fullname }))}
											value={teachers().teacher_ids}
											onChange={(teacher_ids) => update(index, { teacher_ids })}
										/>
									</>
								)}
							</Match>
							<Match when={group().type === "newsletter" && (group() as Extract<AudienceGroup, { type: "newsletter" }>)}>
								{(newsletter) => (
									<>
										<p class={hintClass}>Όλες οι εγγεγραμμένες διευθύνσεις: σημερινοί και παλιοί μαθητές, φίλοι της Σχολής.</p>
										<YearSelect
											label="Χωρίς όσους έχουν εγγραφή από το"
											none="Όλη η λίστα"
											years={props.options.years}
											value={newsletter().not_enrolled_since}
											onChange={(not_enrolled_since) => update(index, { not_enrolled_since })}
										/>
									</>
								)}
							</Match>
						</Switch>
					</section>
				)}
			</Index>
			<Show when={props.groups.length < MAX_GROUPS}>
				<div class="flex flex-wrap items-center gap-2">
					<span class="text-sm font-bold">{props.groups.length ? "Και ακόμη:" : "Σε ποιους θα πάει;"}</span>
					<button type="button" class={secondaryButtonClass} onClick={() => add(emptyGroup.students(currentSchoolYear()))}>
						<Icon name="plus" />
						Μαθητές
					</button>
					<button type="button" class={secondaryButtonClass} onClick={() => add(emptyGroup.teachers())}>
						<Icon name="plus" />
						Καθηγητές
					</button>
					<button type="button" class={secondaryButtonClass} onClick={() => add(emptyGroup.newsletter())}>
						<Icon name="plus" />
						Λίστα ενημερώσεων
					</button>
				</div>
			</Show>
		</div>
	);
}
