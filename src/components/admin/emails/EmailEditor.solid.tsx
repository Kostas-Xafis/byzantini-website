import Icon from "@components/other/Icon.solid";
import { apiCall } from "@hooks/apiCall";
import type { AudienceGroup } from "@lib/campaigns/audience";
import { describeGroup } from "@lib/campaigns/audience";
import { checkCampaign } from "@lib/campaigns/checks";
import { designText, EMPTY_BLOCK, insertBeforeSign, plainDesign, type Design, type DesignBlock } from "@lib/campaigns/design";
import { ATTACHMENT_TYPES, MAX_ATTACHMENTS_BYTES, MAX_IMAGE_BYTES } from "@lib/campaigns/files";
import { renderCampaignHtml, type CampaignContent, type CampaignFile } from "@lib/campaigns/render";
import { UPLOAD_IMAGE_TYPES } from "@lib/bucket/publicFiles";
import type { APIResponse } from "@routes/index.client";
import { For, Show, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import { createStore, produce, unwrap } from "solid-js/store";
import AnnouncementTextEditor from "../AnnouncementTextEditor.solid";
import { PanelCard, cardClass, hintClass, inputClass, primaryButtonClass, secondaryButtonClass } from "../Panel.solid";
import { toast } from "../toast";
import AudienceEditor, { type CampaignOptions } from "./AudienceEditor.solid";
import EmailAssistant, { type ChatMessage } from "./EmailAssistant.solid";
import EmailBlocks from "./EmailBlocks.solid";
import EmailPreview from "./EmailPreview.solid";
import type { ViberChannel } from "./ViberChannels.solid";
import ViberPost, { type ViberPostRow } from "./ViberPost.solid";
import { describePlan, sendingPlan, type MailLimitsView } from "@lib/campaigns/limits";

/**
 * One draft of «Μαζικά email»: recipients, text, files, and the email as it will arrive. The text is plain until the
 * assistant (or a person) lays it out as blocks; from then on the blocks are the email and the plain text only waits for
 * «Επιστροφή στο απλό κείμενο». The draft saves itself a moment after each change; «Αποστολή» confirms the exact number of
 * recipients and the server checks it again.
 */

export type Draft = CampaignContent & { id?: number; audience: AudienceGroup[]; viber?: ViberPostRow[] };
const linkClass = "w-fit cursor-pointer text-sm text-accent-ink underline disabled:cursor-default disabled:opacity-50";
const SAVE_DELAY_MS = 1200;
const fileSize = (bytes: number) =>
	bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toLocaleString("el-GR", { maximumFractionDigits: 1 })} MB`;

export default function EmailEditor(props: {
	draft: Draft;
	options: CampaignOptions;
	channels: ViberChannel[];
	limits?: MailLimitsView;
	onClose: () => void;
	onSent: () => void;
}) {
	const [draft, setDraft] = createStore<Draft>(structuredClone(unwrap(props.draft)));
	const [audience, setAudience] = createSignal<APIResponse["EmailCampaigns.audience"] | null>(null);
	const [state, setState] = createSignal<"saved" | "changed" | "saving" | "error">("saved");
	const [posts, setPosts] = createSignal<ViberPostRow[]>(props.draft.viber ?? []);
	const [busy, setBusy] = createSignal<"" | "assistant" | "test" | "send" | "upload">("");

	// ---- saving: one request at a time, so a new draft is never created twice ----
	let queue: Promise<unknown> = Promise.resolve();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let version = 0;
	let closed = false;
	const save = () => {
		clearTimeout(timer);
		const result = queue.then(async () => {
			const saving = version;
			setState("saving");
			try {
				const { id, subject, body, button_label, button_url, files, audience, design } = unwrap(draft);
				const res = await apiCall("EmailCampaigns.save", { RequestObject: { id, subject, body, button_label, button_url, files, audience, design } });
				if ("data" in res) {
					// A reload opens this draft, not another new one.
					if (!id && !closed) window.history.replaceState(window.history.state, "", `?id=${res.data.id}`);
					setDraft("id", res.data.id);
				}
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
		touched();
	};
	const touched = () => {
		version++;
		setState("changed");
		clearTimeout(timer);
		timer = setTimeout(() => void save().catch(() => {}), SAVE_DELAY_MS);
	};
	const pending = () => state() !== "saved";
	const onLeave = (e: BeforeUnloadEvent) => pending() && e.preventDefault();
	window.addEventListener("beforeunload", onLeave);
	onCleanup(() => {
		closed = true;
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
	const written = createMemo(() => (draft.design ? designText(draft.design) : draft.body));
	const problems = createMemo(() => checkCampaign({ ...draft, body: written(), images: images().length, attachments: attachments().length }));
	const html = createMemo(() => renderCampaignHtml(draft, window.location.origin, true));
	const complete = () => draft.subject.trim() !== "" && written().trim() !== "";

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

	// ---- the assistant and the designed email ----
	const [messages, setMessages] = createSignal<ChatMessage[]>([]);
	/** What the email was before each change of the assistant. */
	const [history, setHistory] = createSignal<{ subject: string; design: Design | null }[]>([]);
	const [block, setBlock] = createSignal<number | null>(null);
	const snapshot = () => structuredClone({ subject: draft.subject, design: unwrap(draft).design });
	const ask = async (message: string, again: boolean) => {
		let done = false;
		const before = snapshot();
		const chat = messages().map((m) => `${m.from === "me" ? "Γραμματεία" : "Βοηθός"}: ${m.text}`.slice(0, 1500));
		if (message) setMessages((list) => [...list, { from: "me", text: message }]);
		await run("assistant", "Ο βοηθός δεν απάντησε", async () => {
			const { id, subject, body, button_label, button_url, files, audience, design } = unwrap(draft);
			const res = await apiCall("EmailCampaigns.design", {
				RequestObject: { id, subject, body, button_label, button_url, files, audience, design, message, again, chat: chat.slice(-12) },
			});
			if (!("data" in res)) return;
			const answer = res.data;
			if (answer.design) {
				setHistory((list) => [...list, before]);
				setBlock(null);
				change({ subject: answer.subject, design: answer.design });
			}
			const text = answer.reply || "Έτοιμο. Διαβάστε το πριν το στείλετε: ο βοηθός κάνει και λάθη.";
			setMessages((list) => [...list, { from: "assistant", text, answer }]);
			done = true;
		});
		if (!done && message) setMessages((list) => list.slice(0, -1));
		return done;
	};
	const undo = () => {
		const before = history().at(-1);
		if (!before) return;
		setHistory((list) => list.slice(0, -1));
		setBlock(null);
		change(before);
	};
	const layOutMyself = () => change({ design: plainDesign(structuredClone(unwrap(draft))) });
	const backToText = () => {
		const before = snapshot();
		setBlock(null);
		change({ design: null });
		toast.success("Το email ξαναέγινε απλό κείμενο", { duration: 15000, action: { label: "Αναίρεση", onClick: () => change(before) } });
	};
	const editBlocks = (edit: (blocks: DesignBlock[]) => void) => {
		setDraft(produce((d) => d.design && edit(d.design.blocks)));
		touched();
	};

	const upload = (kind: CampaignFile["kind"], list: FileList | null) =>
		run("upload", "Το αρχείο δεν ανέβηκε", async () => {
			for (const file of list ?? []) {
				const used = kind === "image" ? 0 : attachments().reduce((sum, f) => sum + f.size, 0);
				const limit = kind === "image" ? MAX_IMAGE_BYTES : MAX_ATTACHMENTS_BYTES;
				if (file.size + used > limit)
					throw new Error(`«${file.name}»: ${kind === "image" ? "κάθε εικόνα" : "όλα τα συνημμένα μαζί"} έως ${fileSize(limit)}`);
				const res = await apiCall("EmailCampaigns.fileUpload", { RequestObject: { name: file.name, kind, fileType: file.type, fileData: file } });
				if (!("data" in res)) continue;
				change({ files: [...unwrap(draft).files, res.data] });
				const image: DesignBlock = { ...EMPTY_BLOCK.image(), key: res.data.key };
				if (kind === "image") editBlocks((blocks) => insertBeforeSign(blocks, image));
			}
		});

	const test = () =>
		run("test", "Το δοκιμαστικό δεν στάλθηκε", async () => {
			await save();
			const res = await apiCall("EmailCampaigns.test", { RequestObject: { id: draft.id! } });
			if ("message" in res) toast.success(res.message);
		});
	/** When the emails will go, with MailerSend's limits. */
	const plan = createMemo(() => {
		const total = audience()?.total;
		const view = props.limits;
		if (!total || !view?.limits) return null;
		return describePlan(total, sendingPlan(total, view.limits, view.settings, view.pending));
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
				...(plan() ? [plan()!] : []),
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
							onClick={() => {
								const { key } = file;
								change({ files: unwrap(draft).files.filter((f) => f.key !== key) });
								editBlocks((blocks) => {
									for (let i = blocks.length - 1; i >= 0; i--) if ((blocks[i] as { key?: string }).key === key) blocks.splice(i, 1);
								});
							}}>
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
							class={`${inputClass} max-w-none! text-lg`}
							maxLength={200}
							value={draft.subject}
							onInput={(e) => change({ subject: e.currentTarget.value })}
						/>
					</label>
					<Show when={!draft.design}>
						<AnnouncementTextEditor name="body" label="Περιεχόμενο" value={draft.body} noPreview onText={(body) => change({ body })} />
					</Show>
					<EmailAssistant
						messages={messages()}
						designed={draft.design !== null}
						working={busy() === "assistant"}
						disabled={busy() !== "" || written().trim() === ""}
						canUndo={history().length > 0}
						onAsk={ask}
						onUndo={undo}
					/>
					<Show
						when={draft.design}
						fallback={
							<button type="button" class={linkClass} disabled={busy() !== "" || written().trim() === ""} onClick={layOutMyself}>
								Σχεδίαση με το χέρι
							</button>
						}>
						{(design) => (
							<section class="grid grid-cols-1 gap-3 border-t border-line pt-4" aria-label="Τα μέρη του email">
								<div>
									<h3 class="text-lg font-bold">Τα μέρη του email</h3>
									<p class={hintClass}>Πατήστε ένα μέρος εδώ ή στην προεπισκόπηση για να το αλλάξετε.</p>
								</div>
								<EmailBlocks
									design={design()}
									images={images()}
									opened={block()}
									onOpen={setBlock}
									edit={editBlocks}
									onBadge={(badge) => {
										setDraft("design", (d) => d && { ...d, badge });
										touched();
									}}
								/>
								<button type="button" class={linkClass} disabled={busy() !== ""} onClick={backToText}>
									Επιστροφή στο απλό κείμενο
								</button>
							</section>
						)}
					</Show>
				</PanelCard>

				<PanelCard icon="images" title={draft.design ? "Εικόνες και αρχεία" : "Κουμπί, εικόνες και αρχεία"} description="Όλα προαιρετικά.">
					<Show when={!draft.design}>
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
					</Show>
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

				<ViberPost
					content={draft}
					channels={props.channels}
					posts={posts()}
					save={async () => {
						await save();
						return draft.id!;
					}}
					onPosted={(rows) => setPosts((list) => [...rows, ...list])}
				/>
			</div>

			{/* Beside the form: never taller than the window, so «Αποστολή» is always in view and the email takes the rest. */}
			<div class="min-w-0 xl:sticky xl:top-4">
				<section class={`${cardClass} flex flex-col gap-4 p-5 sm:p-6 xl:max-h-[calc(100dvh-9.5rem)]`}>
					<h2 class="flex items-center gap-3 font-anaktoria text-2xl leading-tight">
						<Icon name="eye" class="text-lg text-accent-ink" />
						Έτσι θα φτάσει
					</h2>
					<p class="font-bold wrap-anywhere">{draft.subject || "(χωρίς τίτλο)"}</p>
					<EmailPreview html={html()} selected={block()} onSelect={setBlock} />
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
					<Show when={plan()}>{(text) => <p class={hintClass}>{text()}</p>}</Show>
				</section>
			</div>
		</div>
	);
}
