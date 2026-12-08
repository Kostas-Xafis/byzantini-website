import { expect, signInThroughForm, test } from "./support/fixtures";

/** «Μαζικά email» without the assistant (no model is called): lay a text out by hand, open a part from the preview, change it. */
test("a designed email is edited from its preview", async ({ page, admins }) => {
	const admin = await admins.create("secretary");
	await page.goto("/login/");
	await signInThroughForm(page, admin);
	await expect(page.locator("#AdminPage main")).toBeVisible();
	await page.goto("/admin/emails?id=new");
	await page.getByRole("textbox", { name: "Τίτλος" }).fill("Δοκιμή e2e");
	await page.getByRole("textbox", { name: "Περιεχόμενο" }).fill("Καλησπέρα σας,\n- ένα\n- δύο");
	await page.getByRole("button", { name: "Σχεδίαση με το χέρι" }).click();

	const email = page.frameLocator("iframe[title='Προεπισκόπηση του email']");
	await email.locator("[data-block]").getByText("δύο").click();
	const second = page.getByRole("textbox", { name: "Κείμενο" }).nth(1);
	await second.press("End");
	await second.pressSequentially(" και τρία");
	await expect(second).toBeFocused();
	await expect(email.locator("[data-block]").getByText("δύο και τρία")).toBeVisible();

	// The draft has its own address after the first save: a reload brings the same email back.
	await expect(page).toHaveURL(/\?id=\d+$/);
	await expect(page.getByText("Αποθηκεύτηκε")).toBeVisible();
	const id = Number(new URL(page.url()).searchParams.get("id"));
	try {
		await page.reload();
		await expect(email.locator("[data-block]").getByText("δύο και τρία")).toBeVisible();
	} finally {
		await page.request.delete("/api/email-campaigns", { data: { id }, headers: { Origin: new URL(page.url()).origin } });
	}
});
