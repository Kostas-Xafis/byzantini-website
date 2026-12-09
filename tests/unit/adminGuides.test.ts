/**
 * The «Οδηγίες» guides (lib/content/adminGuides.ts): ids, links, «» pairs and the owner's no-em-dash rule. No server.
 * A link that points nowhere (a renamed page, a moved section) fails here instead of in front of a secretary.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { ADMIN_GUIDES, DOCUMENT_TAB_GUIDES, GUIDES_PATH, documentsGuideUrl, type GuideBlock } from "@lib/content/adminGuides";

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

/** The admin pages the router knows (`<Route path="/admin/…">`). */
const ADMIN_ROUTES = new Set([...source("src/components/admin/AdminRouter.solid.tsx").matchAll(/<Route path="(\/admin[^"*]*)"/g)].map((m) => m[1]));
/** The tabs of «Έγγραφα Σχολής» (`{ id: "…", label: … }`). */
const DOCUMENT_TABS = new Set([...source("src/components/admin/documents/DocumentsPage.solid.tsx").matchAll(/\{ id: "([\w-]+)", label:/g)].map((m) => m[1]));

/** Every text a reader sees, with where it is. */
function texts(): { where: string; text: string }[] {
	const out: { where: string; text: string }[] = [];
	const add = (where: string, ...values: string[]) => values.forEach((text) => out.push({ where, text }));
	for (const guide of ADMIN_GUIDES) {
		add(guide.id, guide.title, guide.summary, guide.letter);
		for (const section of guide.sections) {
			const where = `${guide.id}#${section.id}`;
			add(where, section.heading);
			for (const block of section.blocks as GuideBlock[]) {
				if (block.type === "p" || block.type === "h3" || block.type === "draft") add(where, block.text);
				else if (block.type === "note") add(where, block.text, ...(block.title ? [block.title] : []));
				else if (block.type === "steps" || block.type === "list" || block.type === "checklist") add(where, ...block.items);
				else if (block.type === "timeline") block.items.forEach((item) => add(where, item.when, item.what));
				else if (block.type === "faq") block.items.forEach((item) => add(where, item.q, item.a));
			}
		}
	}
	return out;
}

/** `/admin/odigies?guide=x#y` → the guide and section it must open. */
function checkGuideLink(href: string, where: string) {
	const url = new URL(href, "https://example.test");
	const guide = ADMIN_GUIDES.find((g) => g.id === url.searchParams.get("guide"));
	expect(guide, `${where}: unknown guide in ${href}`).toBeDefined();
	if (url.hash)
		expect(
			guide!.sections.map((s) => s.id),
			`${where}: unknown section in ${href}`,
		).toContain(url.hash.slice(1));
}

describe("admin guides", () => {
	test("guide ids are unique, and so are the section ids of each guide", () => {
		const ids = ADMIN_GUIDES.map((g) => g.id);
		expect(new Set(ids).size).toBe(ids.length);
		for (const guide of ADMIN_GUIDES) {
			const sections = guide.sections.map((s) => s.id);
			expect(new Set(sections).size, guide.id).toBe(sections.length);
			for (const id of sections) expect(id, `${guide.id}: section ids are latin kebab-case`).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
			// The page's own anchors must not be taken by a section.
			expect(sections).not.toContain("periexomena");
		}
	});

	test("no em dashes in the text people read (owner's rule)", () => {
		for (const { where, text } of texts()) expect(text.includes("—"), `${where}: ${text}`).toBe(false);
		for (const file of ["src/components/admin/guides/GuidesPage.solid.tsx", "src/components/admin/guides/GuideBlocks.solid.tsx"]) {
			// The components' visible strings (comments are not covered by the rule, but they have none either).
			expect(source(file).includes("—"), file).toBe(false);
		}
	});

	test("the people who register are never «οικογένεια» (pupils are of every age, owner's rule)", () => {
		for (const { where, text } of texts()) expect(/οικογέν|οικογεν/i.test(text), `${where}: ${text}`).toBe(false);
	});

	test("«» come in pairs and **bold** is closed", () => {
		for (const { where, text } of texts()) {
			expect(text.split("«").length, `${where}: ${text}`).toBe(text.split("»").length);
			expect((text.match(/\*\*/g)?.length ?? 0) % 2, `${where}: ${text}`).toBe(0);
		}
	});

	test("every link opens an admin page that exists (and its guide, section or tab)", () => {
		for (const { where, text } of texts()) {
			for (const [, label, href] of text.matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g)) {
				expect(label!.trim(), where).not.toBe("");
				expect(href, `${where}: links stay in the admin panel`).toMatch(/^\/admin/);
				const url = new URL(href!, "https://example.test");
				expect(ADMIN_ROUTES, `${where}: ${href} is not an admin page`).toContain(url.pathname);
				if (url.pathname === GUIDES_PATH) checkGuideLink(href!, where);
				if (url.pathname === "/admin/documents" && url.searchParams.has("tab"))
					expect(DOCUMENT_TABS, `${where}: unknown tab in ${href}`).toContain(url.searchParams.get("tab")!);
			}
		}
	});

	test("the guides page is routed, and every «Έγγραφα Σχολής» tab link opens a real guide section", () => {
		expect(ADMIN_ROUTES).toContain(GUIDES_PATH);
		for (const [tab, link] of Object.entries(DOCUMENT_TAB_GUIDES)) {
			expect(DOCUMENT_TABS, `${tab} is not a tab of «Έγγραφα Σχολής»`).toContain(tab);
			checkGuideLink(documentsGuideUrl(tab), tab);
			expect(documentsGuideUrl(tab)).toContain(`#${link.section}`);
		}
		// A tab without a guide (added later) still leads somewhere useful.
		expect(documentsGuideUrl("a-new-tab")).toBe(GUIDES_PATH);
	});
});
