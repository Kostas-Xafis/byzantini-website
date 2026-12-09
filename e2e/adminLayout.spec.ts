import { expect, signInThroughForm, test } from "./support/fixtures";

/**
 * The dashboard's window never scrolls and no page is cut off: each page scrolls inside `<main>`. It broke twice: hidden
 * (`sr-only`) inputs stretched the document, and tables sized in `vh` ended below a short window.
 */
const PAGES = ["", "registrations", "pupils", "documents", "teachers", "books", "sysusers", "emails", "emails?id=new", "settings", "odigies?guide=eggrafes"];

test("every page fits the window and scrolls inside itself @phone", async ({ page, admins }) => {
	test.slow();
	const admin = await admins.create("owner");
	await page.goto("/login/");
	await signInThroughForm(page, admin);
	await expect(page.locator("#AdminPage main")).toBeVisible();
	const width = page.viewportSize()!.width;
	for (const height of [620, 900]) {
		await page.setViewportSize({ width, height });
		for (const path of PAGES) {
			await page.goto(`/admin${path ? `/${path}` : ""}`);
			// The page itself, not its loading spinner.
			await expect(page.locator("main").locator("button, a, input, select").first()).toBeAttached();
			const cut = await page.evaluate(() => {
				const main = document.querySelector("main")!;
				return {
					window: document.documentElement.scrollHeight - innerHeight,
					page: main.scrollHeight - main.clientHeight,
					below: Math.max(0, Math.round(main.getBoundingClientRect().bottom - innerHeight)),
				};
			});
			expect(cut, `/admin/${path} at ${width}x${height}`).toEqual({ window: 0, page: 0, below: 0 });
		}
	}
});
