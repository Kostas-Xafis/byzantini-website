/**
 * «Έγγραφα Σχολής»: a certificate's «Λήψη PDF» saves a real one-page PDF with its text, and «Αποστολή με email» sends it to the
 * address of the Μαθητολόγιο (a dry run here: nothing leaves a local emails worker). Needs the PDF worker and the
 * emails worker running besides the dev server, and its templates in the worker's local store
 * (`bun run templates:build --dev` in services/emailWorker). The pupil is a «Δοκιμαστικός Μαθητής», deleted at the end.
 */
import { readFileSync } from "node:fs";
import { currentSchoolYear } from "../lib/pupils/years";
import { withLocalDb } from "../tests/localDb";
import { expect, signInThroughForm, test } from "./support/fixtures";

const EMAIL = `pupils.test.e2e.docs.${Date.now().toString(36)}@example.com`;
let pupilId = 0;

test.beforeAll(() => {
	withLocalDb((db) => {
		const { am } = db.query("SELECT MAX(COALESCE(am, 0)) + 1 AS am FROM pupils WHERE am >= 9000").get() as { am: number | null };
		pupilId = Number(
			db
				.query(
					`INSERT INTO pupils (am, first_name, last_name, fathers_name, birth_date, email, amka, telephone, cellphone, registration_url, created_at)
					 VALUES (?, 'Δοκιμαστικός', 'Μαθητής', 'Ιωάννης', 946684800000, ?, '', '', '', ?, ?) RETURNING id`,
				)
				.get(am ?? 9000, EMAIL, crypto.randomUUID(), Date.now())!["id" as never],
		);
		db.run(
			"INSERT INTO pupil_enrollments (pupil_id, registration_year, class_id, class_year, instrument_id, teacher_id, date) VALUES (?, ?, 0, 'Α'' Έτος', 0, 0, ?)",
			[pupilId, currentSchoolYear(), Date.now()],
		);
	});
});
test.afterAll(() => {
	withLocalDb((db) => {
		db.run("DELETE FROM pupil_enrollments WHERE pupil_id = ?", [pupilId]);
		db.run("DELETE FROM pupils WHERE id = ?", [pupilId]);
		db.run("UPDATE total_enrollments SET amount = (SELECT COUNT(*) FROM pupil_enrollments)");
	});
});

test("a study certificate downloads as PDF and goes out by email", async ({ page, admins }) => {
	const admin = await admins.create();
	await page.goto(`/login?redirect_url=${encodeURIComponent(`/admin/documents?tab=spoudon&pupil=${pupilId}`)}`);
	await signInThroughForm(page, admin);

	const downloading = page.waitForEvent("download");
	await page.getByRole("button", { name: "Λήψη PDF" }).click();
	const download = await downloading;
	expect(download.suggestedFilename()).toBe("Βεβαίωση σπουδών, Μαθητής Δοκιμαστικός.pdf");
	const pdf = readFileSync(await download.path());
	expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
	expect(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)).toHaveLength(1);

	await page.getByRole("button", { name: "Αποστολή με email" }).click();
	const dialog = page.getByRole("dialog", { name: "Αποστολή με email" });
	await expect(dialog.getByLabel("Προς")).toHaveValue(EMAIL);
	await dialog.getByLabel("Μήνυμα (προαιρετικό)").fill("Καλή συνέχεια στις σπουδές σας.");
	const sent = page.waitForResponse((res) => new URL(res.url()).pathname === "/api/documents/email");
	await dialog.getByRole("button", { name: "Αποστολή", exact: true }).click();
	const response = await sent;
	expect(response.status(), await response.text()).toBe(200);
	expect((await response.json()).data).toEqual({ dry_run: true });
	await expect(dialog).toBeHidden();
	await expect(page.getByText(`το email προς ${EMAIL} ετοιμάστηκε`).last()).toBeVisible();
});
