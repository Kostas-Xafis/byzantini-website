import Icon from "@components/other/Icon.solid";
import { ADMIN_GUIDES, GUIDES_PATH, findGuide, guideUrl, type AdminGuide } from "@lib/content/adminGuides";
import { useLocation, useNavigate, useSearchParams } from "@solidjs/router";
import { For, Show, createEffect, on, onCleanup, onMount } from "solid-js";
import { cardClass, hintClass, primaryButtonClass } from "../Panel.solid";
import GuideBlocks from "./GuideBlocks.solid";

/**
 * «Οδηγίες» (`/admin/odigies`, every signed-in admin): the user guides of lib/content/adminGuides.ts. Without `?guide=`
 * the three guides as cards; with it, one guide (its contents, then its sections; `#<section>` scrolls to one). Each
 * guide prints on its own: «Εκτύπωση οδηγού» (or the browser's own print) gives clean A4 pages without the dashboard
 * around them (PRINT_CSS, only while this page is open).
 */

const PRINT_CSS = `
.guides-print-only { display: none; }
@media print {
	@page { size: A4; margin: 16mm 15mm 18mm; }
	@page { @bottom-center { content: counter(page) " / " counter(pages); font: 9pt system-ui, sans-serif; color: #555; } }
	html:has(#AdminPage), html:has(#AdminPage) body { height: auto; overflow: visible; background: #fff; }
	#AdminPage { display: block; height: auto; overflow: visible; background: #fff; }
	#AdminPage > :not(main), .guides-no-print { display: none !important; }
	#AdminPage > main { overflow: visible; }
	.guides-page { height: auto; overflow: visible; background: #fff; font-size: 10.5pt; }
	.guides-page > div { max-width: none; padding: 0; }
	.guides-layout { display: block; }
	.guides-print-only { display: block; }
	html.dark { --color-ink: #2a1215; --color-ink-muted: #5f5052; --color-line: rgb(127 29 29 / 0.16); --color-surface: #fff; --color-page: #fff; --color-accent-ink: #7f1d1d; --color-accent-soft: #fee2e2; }
	.guides-page, .guides-page * { color: #1a1a1a; }
	.guide-article { display: block; }
	.guide-card { border: none; box-shadow: none; border-radius: 0; padding: 0; margin: 0 0 7mm; background: none; }
	.guide-card h3, .guide-subheading { break-after: avoid; }
	.guide-keep { break-inside: avoid; }
	.guide-note { background: none; border-color: #888; }
	.guide-step-number { background: none; border: 1px solid #333; }
	.guide-dot { background: #fff; border: 2px solid #333; }
	.guide-box { border-color: #333; }
	.guide-article a { text-decoration: none; }
}
`;

const formatDay = (iso: string) => iso.split("-").reverse().join("/");

export default function GuidesPage() {
	const [params] = useSearchParams<{ guide?: string }>();
	const location = useLocation();
	const navigate = useNavigate();
	const guide = () => findGuide(params.guide);
	let scroller!: HTMLDivElement;

	// A section link (`#…`, also from other pages) scrolls to it once the guide is drawn; another guide starts at the top.
	createEffect(
		on(
			() => [params.guide, location.hash] as const,
			([, hash]) =>
				requestAnimationFrame(() => {
					const target = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
					if (target && scroller.contains(target)) target.scrollIntoView({ block: "start" });
					else scroller.scrollTo({ top: 0 });
				}),
		),
	);

	// Printing (the button or the browser's own): the PDF is named after the guide, not «Διαχείριση Σχολής».
	onMount(() => {
		let previous = "";
		const before = () => {
			const current = guide();
			if (!current) return;
			previous = document.title;
			document.title = `Οδηγός ${current.letter}. ${current.title}`;
		};
		const after = () => {
			if (previous) document.title = previous;
			previous = "";
		};
		window.addEventListener("beforeprint", before);
		window.addEventListener("afterprint", after);
		onCleanup(() => {
			window.removeEventListener("beforeprint", before);
			window.removeEventListener("afterprint", after);
		});
	});

	return (
		<div ref={scroller} class="guides-page h-full min-h-0 w-full overflow-y-auto bg-page text-ink">
			<style>{PRINT_CSS}</style>
			<div class="mx-auto grid w-full max-w-6xl gap-5 px-4 py-6 sm:px-8 sm:py-10">
				<header class="guides-no-print grid gap-1">
					<h1 class="font-anaktoria text-4xl">Οδηγίες χρήσης</h1>
					<p class="text-sm text-ink-muted sm:text-base">
						Βήμα προς βήμα οδηγοί για τις εργασίες της Γραμματείας: εγγραφές, Μαθητολόγιο και εξετάσεις. Κάθε οδηγός τυπώνεται χωριστά.
					</p>
				</header>

				<div class="guides-layout grid items-start gap-5 xl:grid-cols-[16rem_minmax(0,1fr)]">
					{/* Phones and tablets: one select. */}
					<label class="guides-no-print grid gap-1 text-sm font-semibold xl:hidden">
						Οδηγός
						<select
							class="rounded-lg border border-line bg-surface px-3 py-2.5 text-base text-ink focus:outline-hidden focus:ring-2 focus:ring-accent-ink/40"
							value={guide()?.id ?? ""}
							onChange={(e) => navigate(e.currentTarget.value ? guideUrl(e.currentTarget.value) : GUIDES_PATH)}>
							<option value="">Όλοι οι οδηγοί</option>
							<For each={ADMIN_GUIDES}>
								{(g) => (
									<option value={g.id}>
										{g.letter}. {g.title}
									</option>
								)}
							</For>
						</select>
					</label>

					<nav
						aria-label="Οδηγοί"
						class="guides-no-print sticky top-4 hidden gap-0.5 rounded-2xl border border-line bg-surface p-2 shadow-sm shadow-shade xl:grid">
						<a
							href={GUIDES_PATH}
							aria-current={!guide() ? "page" : undefined}
							class="flex items-center gap-3 rounded-xl px-3 py-2 font-semibold transition-colors"
							classList={{ "bg-accent-soft text-accent-ink": !guide(), "text-ink hover:bg-surface-muted": !!guide() }}>
							<Icon name="list" class="text-lg" />
							Όλοι οι οδηγοί
						</a>
						<For each={ADMIN_GUIDES}>
							{(g) => (
								<a
									href={guideUrl(g.id)}
									aria-current={guide()?.id === g.id ? "page" : undefined}
									class="flex items-start gap-3 rounded-xl px-3 py-2 transition-colors"
									classList={{
										"bg-accent-soft text-accent-ink": guide()?.id === g.id,
										"text-ink hover:bg-surface-muted": guide()?.id !== g.id,
									}}>
									<span class="mt-0.5 w-6 shrink-0 text-sm font-bold">{g.letter}</span>
									<span class="font-semibold">{g.title}</span>
								</a>
							)}
						</For>
					</nav>

					<Show when={guide()} keyed fallback={<Overview />}>
						{(g) => <Guide guide={g} />}
					</Show>
				</div>
			</div>
		</div>
	);
}

/** No guide chosen: what each one covers, and where to start. */
function Overview() {
	return (
		<div class="grid min-w-0 gap-5">
			<section class={`${cardClass} grid gap-2 p-5 sm:p-6`}>
				<h2 class="font-anaktoria text-2xl">Από πού να ξεκινήσετε</h2>
				<p class="leading-relaxed">
					Αν ανοίγετε την πλατφόρμα για πρώτη φορά, ξεκινήστε από τον οδηγό Α: «Πρώτα βήματα», μετά «Το Μαθητολόγιο». Οι οδηγοί Β1 και Β2 περιγράφουν
					τις εξετάσεις βήμα προς βήμα: διαβάστε τον καθένα μερικές εβδομάδες πριν και τυπώστε τη «Λίστα ελέγχου» του.
				</p>
				<p class="leading-relaxed">
					Ό,τι βλέπετε μέσα σε <span class="font-semibold">«…»</span> είναι γραμμένο ακριβώς όπως στην οθόνη: μενού, κουμπιά, πεδία, μηνύματα.
				</p>
			</section>
			<For each={ADMIN_GUIDES}>
				{(g) => (
					<a href={guideUrl(g.id)} class={`${cardClass} group grid gap-3 p-5 transition-colors hover:border-accent-ink/40 sm:p-6`}>
						<div class="flex items-start gap-3">
							<span class="grid size-11 shrink-0 place-items-center rounded-xl bg-accent-soft font-bold text-accent-ink">{g.letter}</span>
							<div class="grid min-w-0 flex-1 gap-1">
								<h2 class="font-anaktoria text-2xl leading-tight group-hover:underline">{g.title}</h2>
								<p class="text-sm leading-relaxed text-ink-muted">{g.summary}</p>
							</div>
							<Icon name="chevron-right" class="mt-2 shrink-0 text-accent-ink" />
						</div>
						<ol class="gap-x-6 text-sm text-ink-muted sm:columns-2 sm:pl-14">
							<For each={g.sections}>
								{(s, i) => (
									<li class="break-inside-avoid py-0.5">
										{g.numbered === false ? "" : `${i() + 1}. `}
										{s.heading}
									</li>
								)}
							</For>
						</ol>
					</a>
				)}
			</For>
		</div>
	);
}

/** One guide: header, contents, sections. */
function Guide(props: { guide: AdminGuide }) {
	const g = props.guide;
	const numbered = g.numbered !== false;
	return (
		<article class="guide-article grid min-w-0 gap-5" aria-labelledby="guide-title">
			<header class={`${cardClass} guide-card grid gap-3 p-5 sm:p-6`}>
				<p class="guides-print-only text-sm">Σχολή Βυζαντινής & Παραδοσιακής Μουσικής · Οδηγίες χρήσης της πλατφόρμας</p>
				{/* Phones: one column (the letter is in «Οδηγός …», the button below the text). */}
				<div class="grid items-start gap-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
					<span class="guides-no-print grid size-12 place-items-center rounded-xl bg-accent-soft text-lg font-bold text-accent-ink max-sm:hidden">
						{g.letter}
					</span>
					<div class="grid min-w-0 gap-1">
						<p class="text-xs font-bold tracking-wide text-ink-muted uppercase">Οδηγός {g.letter}</p>
						<h2 id="guide-title" class="font-anaktoria text-3xl leading-tight">
							{g.title}
						</h2>
						<p class="leading-relaxed text-ink-muted">{g.summary}</p>
						<p class={`${hintClass} text-xs`}>Τελευταία ενημέρωση: {formatDay(g.updated)}</p>
					</div>
					<button type="button" class={`${primaryButtonClass} guides-no-print`} onClick={() => window.print()}>
						<Icon name="printer" />
						Εκτύπωση οδηγού
					</button>
				</div>
			</header>

			<nav id="periexomena" aria-labelledby="guide-contents" class={`${cardClass} guide-card grid scroll-mt-4 gap-3 p-5 sm:p-6`}>
				<h3 id="guide-contents" class="font-anaktoria text-2xl">
					Περιεχόμενα
				</h3>
				<ol class="gap-x-8 sm:columns-2">
					<For each={g.sections}>
						{(s, i) => (
							<li class="grid break-inside-avoid grid-cols-[1.75rem_minmax(0,1fr)] py-0.5">
								<span class="text-ink-muted tabular-nums">{numbered ? `${i() + 1}.` : "•"}</span>
								<a href={`#${s.id}`} class="font-semibold text-accent-ink underline-offset-4 hover:underline">
									{s.heading}
								</a>
							</li>
						)}
					</For>
				</ol>
			</nav>

			<For each={g.sections}>
				{(s, i) => (
					<section id={s.id} aria-labelledby={`${s.id}-title`} class={`${cardClass} guide-card grid scroll-mt-4 gap-4 p-5 sm:p-6`}>
						<div class="flex items-baseline gap-3">
							<h3 id={`${s.id}-title`} class="flex-1 font-anaktoria text-2xl leading-tight">
								{numbered ? `${i() + 1}. ` : ""}
								{s.heading}
							</h3>
							<a
								href="#periexomena"
								class="guides-no-print flex shrink-0 items-center gap-1 text-xs font-semibold text-accent-ink hover:underline">
								<Icon name="chevron-up" />
								Περιεχόμενα
							</a>
						</div>
						<GuideBlocks blocks={s.blocks} />
					</section>
				)}
			</For>
		</article>
	);
}
