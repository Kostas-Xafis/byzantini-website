import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import type { AudienceGroup } from "@lib/campaigns/audience";
import { describeGroup } from "@lib/campaigns/audience";
import { checkCampaign } from "@lib/campaigns/checks";
import { diffWords } from "@lib/campaigns/diff";
import { ATTACHMENT_TYPES, MAX_ATTACHMENTS_BYTES, MAX_IMAGE_BYTES } from "@lib/campaigns/files";
import { renderCampaignHtml, type CampaignContent, type CampaignFile } from "@lib/campaigns/render";
import { UPLOAD_IMAGE_TYPES } from "@lib/bucket/publicFiles";
import type { APIResponse } from "@routes/index.client";
import { For, Show, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import { createStore, unwrap } from "solid-js/store";
import AnnouncementTextEditor from "../AnnouncementTextEditor.solid";
import { PanelCard, cardClass, hintClass, inputClass, primaryButtonClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import AudienceEditor, { type CampaignOptions } from "./AudienceEditor.solid";

/**
 * One draft of «Μαζικά email»: recipients, text, proofreading, files, and the email as it will arrive. The draft saves
 * itself a moment after each change; «Αποστολή» confirms the exact number of recipients and the server checks it again.
 */

export type Draft = CampaignContent & { id?: number; audience: AudienceGroup[] };
/** With the text it was asked about: the marks compare with that, whatever is typed meanwhile. */
type Review = APIResponse["EmailCampaigns.review"] & { from: { subject: string; body: string } };

function Changes(props: { before: string; after: string }) {
	return (
		<For each={diffWords(props.before, props.after)}>
			{(part) =>
				part.change === "same" ? (
					part.text
				) : part.change === "added" ? (
					<ins class="rounded bg-green-200 text-green-950 no-underline dark:bg-green-900 dark:text-green-100">{part.text}</ins>
				) : (
					<del class="rounded bg-red-200 text-red-950 dark:bg-red-900 dark:text-red-100">{part.text}</del>
				)
			}
		</For>
	);
}

const SAVE_DELAY_MS = 1200;
const fileSize = (bytes: number) =>
	bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toLocaleString("el-GR", { maximumFractionDigits: 1 })} MB`;

export default function EmailEditor(props: { draft: Draft; options: CampaignOptions; onClose: () => void; onSent: () => void }) {
	const [draft, setDraft] = createStore<Draft>(structuredClone(unwrap(props.draft)));
	const [audience, setAudience] = createSignal<APIResponse["EmailCampaigns.audience"] | null>(null);
	const [state, setState] = createSignal<"saved" | "changed" | "saving" | "error">("saved");
	const [busy, setBusy] = createSignal<"" | "review" | "test" | "send" | "upload">("");
	const [review, setReview] = createSignal<Review | null>(null);
	/** A new number rebuilds the text editor (it keeps its own text), e.g. with the accepted proposal. */
	const [editorVersion, setEditorVersion] = createSignal(1);

	// ---- saving: one request at a time, so a new draft is never created twice ----
	let queue: Promise<unknown> = Promise.resolve();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let version = 0;
	const save = () => {
		clearTimeout(timer);
		const result = queue.then(async () => {
			const saving = version;
			setState("saving");
			try {
				const { id, subject, body, button_label, button_url, files, audience } = unwrap(draft);
				const res = await apiCall("EmailCampaigns.save", { RequestObject: { id, subject, body, button_label, button_url, files, audience } });
				if ("data" in res) setDraft("id", res.data.id);
				setState(version === saving ? "saved" : "changed");
			} catch (error) {
				setState("error");
				throw error;
			}
		});
		queue = result.catch(() => {});
		return result;
	};
	const change = (patch: Partial<Draft>) => {
		setDraft(patch);
		version++;
		setState("changed");
		clearTimeout(timer);
		timer = setTimeout(() => void save().catch(() => {}), SAVE_DELAY_MS);
	};
	const pending = () => state() !== "saved";
	const onLeave = (e: BeforeUnloadEvent) => pending() && e.preventDefault();
	window.addEventListener("beforeunload", onLeave);
	onCleanup(() => {
		window.removeEventListener("beforeunload", onLeave);
		clearTimeout(timer);
		if (state() === "changed") void save().catch((error) => toast.error(error, { title: "Το πρόχειρο δεν αποθηκεύτηκε" }));
	});

	// ---- recipients ----
	let counting = 0;
	createEffect(
		on(
			() => JSON.stringify(draft.audience),
			(json) => {
				const request = ++counting;
				setAudience(null);
				const groups = JSON.parse(json) as AudienceGroup[];
				if (!groups.length) return setAudience({ total: 0, teachers: 0, counts: [] });
				const wait = setTimeout(async () => {
					try {
						const res = await apiCall("EmailCampaigns.audience", { RequestObject: { groups } });
						if (request === counting && "data" in res) setAudience(res.data);
					} catch (error) {
						if (request === counting) toast.error(error, { title: "Δεν υπολογίστηκαν οι παραλήπτες" });
					}
				}, 300);
				onCleanup(() => clearTimeout(wait));
			},
		),
	);
	const names = createMemo(() => ({
		teachers: new Map(props.options.teachers.map((t) => [t.id, t.fullname])),
		instruments: new Map(props.options.instruments.map((i) => [i.id, i.name])),
	}));

	// ---- text ----
	const images = () => draft.files.filter((f) => f.kind === "image");
	const attachments = () => draft.files.filter((f) => f.kind === "attachment");
	const problems = createMemo(() => checkCampaign({ ...draft, images: images().length, attachments: attachments().length }));
	const html = createMemo(() => renderCampaignHtml(draft, window.location.origin));
	const complete = () => draft.subject.trim() !== "" && draft.body.trim() !== "";

	const run = async (what: Exclude<ReturnType<typeof busy>, "">, title: string, work: () => Promise<void>) => {
		setBusy(what);
		try {
			await work();
		} catch (error) {
			toast.error(error, { title });
		} finally {
			setBusy("");
		}
	};
	const proofread = () =>
		run("review", "Ο έλεγχος δεν έγινε", async () => {
			const from = { subject: draft.subject, body: draft.body };
			const res = await apiCall("EmailCampaigns.review", { RequestObject: from });
			if ("data" in res) setReview({ ...res.data, from });
		});
	const accept = (proposal: Review) => {
		const before = { subject: draft.subject, body: draft.body };
		const replace = (text: typeof before) => {
			change({ subject: text.subject, body: text.body });
			setEditorVersion((v) => v + 1);
		};
		replace(proposal);
		setReview(null);
		toast.success("Το διορθωμένο κείμενο μπήκε στο email", { duration: 15000, action: { label: "Αναίρεση", onClick: () => replace(before) } });
	};

	const upload = (kind: CampaignFile["kind"], list: FileList | null) =>
		run("upload", "Το αρχείο δεν ανέβηκε", async () => {
			for (const file of list ?? []) {
				const used = kind === "image" ? 0 : attachments().reduce((sum, f) => sum + f.size, 0);
				const limit = kind === "image" ? MAX_IMAGE_BYTES : MAX_ATTACHMENTS_BYTES;
				if (file.size + used > limit)
					throw new Error(`«${file.name}»: ${kind === "image" ? "κάθε εικόνα" : "όλα τα συνημμένα μαζί"} έως ${fileSize(limit)}`);
				const res = await apiCall("EmailCampaigns.fileUpload", { RequestObject: { name: file.name, kind, fileType: file.type, fileData: file } });
				if ("data" in res) change({ files: [...unwrap(draft).files, res.data] });
			}
		});

	const test = () =>
		run("test", "Το δοκιμαστικό δεν στάλθηκε", async () => {
			await save();
			const res = await apiCall("EmailCampaigns.test", { RequestObject: { id: draft.id! } });
			if ("message" in res) toast.success(res.message);
		});
	const send = () =>
		run("send", "Η αποστολή δεν ξεκίνησε", async () => {
			await save();
			const total = audience()?.total ?? 0;
			const lines = [
				`Αποστολή σε ${total} παραλήπτες;`,
				`«${draft.subject}»`,
				draft.audience.map((group) => `• ${describeGroup(group, names())}`).join("\n"),
				...(problems().length
					? [
							`Προσοχή:\n${problems()
								.map((p) => `• ${p}`)
								.join("\n")}`,
						]
					: []),
				"Όσα email φύγουν δεν παίρνονται πίσω.",
			];
			if (!window.confirm(lines.join("\n\n"))) return;
			const res = await apiCall("EmailCampaigns.send", { RequestObject: { id: draft.id!, total } });
			if ("message" in res) toast.success(res.message);
			setState("saved");
			props.onSent();
		});

	const fileList = (files: () => CampaignFile[]) => (
		<ul class="grid gap-2">
			<For each={files()}>
				{(file) => (
					<li class="flex min-w-0 items-center gap-3 rounded-lg border border-line bg-surface-muted px-3 py-2">
						<Show when={file.kind === "image"} fallback={<Icon name="file-text" class="text-accent-ink" />}>
							<img src={`/${file.key}`} alt="" class="size-10 rounded object-cover" />
						</Show>
						<span class="min-w-0 flex-1 truncate">{file.name}</span>
						<span class={hintClass}>{fileSize(file.size)}</span>
						<button
							type="button"
							class="grid size-8 cursor-pointer place-items-center rounded-lg text-ink-muted hover:bg-accent-soft hover:text-accent-ink"
							aria-label={`Αφαίρεση: ${file.name}`}
							onClick={() => change({ files: unwrap(draft).files.filter((f) => f.key !== file.key) })}>
							<Icon name="close" />
						</button>
					</li>
				)}
			</For>
		</ul>
	);
	const uploadButton = (kind: CampaignFile["kind"], label: string, accept: string) => (
		<label class={`${secondaryButtonClass} cursor-pointer has-focus-visible:outline-2`} classList={{ "opacity-50": busy() === "upload" }}>
			<Icon name={busy() === "upload" ? "spinner" : "plus"} spin={busy() === "upload"} />
			{label}
			<input
				type="file"
				multiple
				class="sr-only"
				accept={accept}
				disabled={busy() !== ""}
				onChange={(e) => {
					const input = e.currentTarget;
					void upload(kind, input.files).finally(() => (input.value = ""));
				}}
			/>
		</label>
	);

	return (
		<div class="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,27rem)]">
			<div class="grid min-w-0 gap-5">
				<div class="flex flex-wrap items-center gap-3">
					<button type="button" class={secondaryButtonClass} onClick={() => props.onClose()}>
						<Icon name="arrow-left" />
						Όλα τα email
					</button>
					<span class={hintClass} role="status">
						{{ saved: draft.id ? "Αποθηκεύτηκε" : "", changed: "…", saving: "Αποθήκευση…", error: "Δεν αποθηκεύτηκε: ελέγξτε τα πεδία" }[state()]}
					</span>
				</div>

				<PanelCard
					icon="users"
					title="Παραλήπτες"
					description="Κάθε διεύθυνση λαμβάνει το email μία φορά. Όσοι έχουν απεγγραφεί δεν περιλαμβάνονται."
					aside={
						<p class="shrink-0 text-right" aria-live="polite">
							<span class="block font-anaktoria text-3xl leading-none text-accent-ink">{audience()?.total ?? "…"}</span>
							<span class={hintClass}>σύνολο</span>
						</p>
					}>
					<AudienceEditor
						groups={draft.audience}
						counts={audience()?.counts ?? []}
						options={props.options}
						onChange={(groups) => change({ audience: groups })}
					/>
				</PanelCard>

				<PanelCard icon="edit" title="Κείμενο" description="Η υπογραφή της Σχολής και ο σύνδεσμος απεγγραφής μπαίνουν μόνα τους.">
					<label class="grid gap-1 text-lg">
						Τίτλος
						<input
							class={`${inputClass} max-w-none text-lg`}
							maxLength={200}
							value={draft.subject}
							onInput={(e) => change({ subject: e.currentTarget.value })}
						/>
					</label>
					<Show when={editorVersion()} keyed>
						<AnnouncementTextEditor name="body" label="Περιεχόμενο" value={draft.body} noPreview onText={(body) => change({ body })} />
					</Show>
					<div class="grid gap-2">
						<button type="button" class={primaryButtonClass} disabled={busy() !== "" || !draft.body.trim()} onClick={proofread}>
							<Icon name={busy() === "review" ? "spinner" : "check-double"} spin={busy() === "review"} />
							{busy() === "review" ? "Διόρθωση, περίπου ένα λεπτό…" : "Διόρθωση και μορφοποίηση"}
						</button>
						<p class={hintClass}>Διορθώνει ορθογραφία, τόνους και σύνταξη και βάζει το κείμενο σε τάξη. Πρώτα βλέπετε την πρόταση.</p>
					</div>
					<Show when={review()}>
						{(proposal) => (
							<section class="grid gap-4 rounded-xl border-2 border-accent-ink/40 p-4" aria-label="Προτεινόμενο κείμενο">
								<Show when={proposal().lost.length || proposal().added.length}>
									<div class="rounded-lg bg-amber-100 px-3 py-2 text-amber-950 dark:bg-amber-900/50 dark:text-amber-100" role="alert">
										<p class="font-bold">Άλλαξαν αριθμοί ή σύνδεσμοι. Ελέγξτε τους πριν το δεχτείτε.</p>
										<Show when={proposal().lost.length}>
											<p class="wrap-anywhere">Λείπουν: {proposal().lost.join(", ")}</p>
										</Show>
										<Show when={proposal().added.length}>
											<p class="wrap-anywhere">Προστέθηκαν: {proposal().added.join(", ")}</p>
										</Show>
									</div>
								</Show>
								<Show when={proposal().notes.length}>
									<div>
										<p class="font-bold">Προς έλεγχο</p>
										<ul class="list-disc pl-5">
											<For each={proposal().notes}>{(note) => <li>{note}</li>}</For>
										</ul>
									</div>
								</Show>
								<div class="grid gap-2">
									<p class={hintClass}>
										Με χρώμα όσες λέξεις άλλαξαν, διαγραμμένες οι παλιές. Διαβάστε το πριν το δεχτείτε: η αυτόματη διόρθωση κάνει και λάθη.
									</p>
									<p class="text-lg font-bold">
										<Changes before={proposal().from.subject} after={proposal().subject} />
									</p>
									<p class="max-h-96 overflow-y-auto rounded-lg bg-surface-muted px-3 py-2 whitespace-pre-wrap wrap-anywhere">
										<Changes before={proposal().from.body} after={proposal().body} />
									</p>
								</div>
								<div class="flex flex-wrap gap-3">
									<button type="button" class={primaryButtonClass} onClick={() => accept(proposal())}>
										<Icon name="check" />
										Χρήση αυτού του κειμένου
									</button>
									<button type="button" class={secondaryButtonClass} onClick={() => setReview(null)}>
										Κρατάω το δικό μου
									</button>
								</div>
							</section>
						)}
					</Show>
				</PanelCard>

				<PanelCard icon="images" title="Κουμπί, εικόνες και αρχεία" description="Όλα προαιρετικά.">
					<div class="grid gap-4 sm:grid-cols-2">
						<label class="grid gap-1 text-sm font-bold">
							Κείμενο κουμπιού
							<input
								class={`${inputClass} font-normal`}
								maxLength={80}
								placeholder="Δήλωση συμμετοχής"
								value={draft.button_label}
								onInput={(e) => change({ button_label: e.currentTarget.value })}
							/>
						</label>
						<label class="grid gap-1 text-sm font-bold">
							Σύνδεσμος κουμπιού
							<input
								class={`${inputClass} font-normal`}
								type="url"
								placeholder="https://"
								value={draft.button_url}
								onChange={(e) => {
									const url = e.currentTarget.value.trim();
									change({ button_url: url && !/^https?:\/\//i.test(url) ? `https://${url}` : url });
								}}
							/>
						</label>
					</div>
					<div class="grid gap-2">
						<p class="text-sm font-bold">Εικόνες μέσα στο email</p>
						{fileList(images)}
						{uploadButton("image", "Εικόνα", UPLOAD_IMAGE_TYPES.join(","))}
					</div>
					<div class="grid gap-2">
						<p class="text-sm font-bold">Συνημμένα (έως {fileSize(MAX_ATTACHMENTS_BYTES)} συνολικά)</p>
						{fileList(attachments)}
						{uploadButton("attachment", "Αρχείο", Object.keys(ATTACHMENT_TYPES).join(","))}
					</div>
				</PanelCard>
			</div>

			{/* Beside the form: never taller than the window, so «Αποστολή» is always in view and the email takes the rest. */}
			<div class="min-w-0 xl:sticky xl:top-4">
				<section class={`${cardClass} flex flex-col gap-4 p-5 sm:p-6 xl:max-h-[calc(100dvh-9.5rem)]`}>
					<h2 class="flex items-center gap-3 font-anaktoria text-2xl leading-tight">
						<Icon name="eye" class="text-lg text-accent-ink" />
						Έτσι θα φτάσει
					</h2>
					<p class="font-bold wrap-anywhere">{draft.subject || "(χωρίς τίτλο)"}</p>
					{/* `sandbox` without scripts: the email is only looked at. */}
					<iframe
						title="Προεπισκόπηση του email"
						sandbox=""
						srcdoc={html()}
						class="h-[60dvh] min-h-40 w-full shrink rounded-lg border border-line bg-white xl:h-160"
					/>
					<Show when={complete() && problems().length}>
						<ul class="grid gap-1 rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-950 dark:bg-amber-900/50 dark:text-amber-100">
							<For each={problems()}>
								{(problem) => (
									<li class="flex gap-2">
										<Icon name="warning" class="mt-1 shrink-0" />
										{problem}
									</li>
								)}
							</For>
						</ul>
					</Show>
					<div class="flex flex-wrap items-center gap-3">
						<button type="button" class={primaryButtonClass} disabled={busy() !== "" || !complete() || !audience()?.total} onClick={send}>
							<Icon name={busy() === "send" ? "spinner" : "send"} spin={busy() === "send"} />
							{audience()?.total ? `Αποστολή σε ${audience()!.total}` : "Αποστολή"}
						</button>
						<button type="button" class={secondaryButtonClass} disabled={busy() !== "" || !complete()} onClick={test}>
							<Icon name={busy() === "test" ? "spinner" : "mail"} spin={busy() === "test"} />
							Δοκιμή σε εμένα
						</button>
					</div>
				</section>
			</div>
		</div>
	);
}
