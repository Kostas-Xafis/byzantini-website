/**
 * The documents' PDF and email end to end (Documents.*): site → `PDF_SERVICE` → headless Chrome, and → `EMAIL_SERVICE`
 * (a dry run: a local emails worker never sends). Needs both workers running before the dev server, as pdf.test.ts, and
 * the emails worker's templates in its local store (`bun run templates:build --dev`).
 */
import { z_DocumentEmailSent, z_DocumentRecipient } from "@lib/api/schemas";
import { expect, test } from "bun:test";
import { rawAPI } from "../rawAPI";
import { expectBody, getJson, useTestAPI } from "../testHelpers";

const html = (pages: number) =>
	`<!doctype html><html lang="el"><head><title>Δοκιμή</title><style>@page{size:A4;margin:0}section{height:297mm;break-after:page}section:last-child{break-after:auto}</style></head><body style="margin:0">${"<section>Διὰ τῆς παρούσης βεβαιοῦμεν</section>".repeat(pages)}</body></html>`;

test("--documents-- anonymous callers get nothing", async () => {
	expect((await rawAPI("POST", "/documents/pdf", { html: html(1) })).status).toBe(401);
	expect((await rawAPI("POST", "/documents/email", {})).status).toBe(401);
	expect((await rawAPI("GET", "/documents/recipient/1")).status).toBe(401);
});

test("--documents-- the pages come back as a real PDF, one A4 sheet each", async () => {
	const response = await useTestAPI("Documents.pdf", { RequestObject: { html: html(2) } });
	expect(response.status, "is the PDF worker running locally?").toBe(200);
	expect(response.headers.get("Content-Type")).toStartWith("application/pdf");
	expect(response.headers.get("Cache-Control")).toBe("no-store");
	const text = new TextDecoder("latin1").decode(await response.arrayBuffer());
	expect(text).toStartWith("%PDF-");
	expect(text.match(/\/Type\s*\/Page\b/g)).toHaveLength(2);
});

test("--documents-- a student's document is emailed (dry run)", async () => {
	const search = await getJson(await useTestAPI("Pupils.search", { RequestObject: { query: "", pageSize: 1 } }));
	const id = search.data.rows[0]?.id as number | undefined;
	if (!id) return console.warn("no pupils in the local database: skipped");
	expectBody(await getJson(await useTestAPI("Documents.recipient", { UrlArgs: { id } })), z_DocumentRecipient);

	const body = { kind: "study", pupil_id: id, class_id: 0, instrument_id: 0, school_year: "", title: "Δοκιμή", message: "", html: html(1) } as const;
	const response = await useTestAPI("Documents.email", { RequestObject: { ...body, email: "documents.test@example.com" } });
	expect(response.status, "are both workers running, with the templates published (templates:build --dev)?").toBe(200);
	const sent = await getJson<{ dry_run: boolean }>(response);
	expectBody(sent, z_DocumentEmailSent);
	expect(sent.data.dry_run).toBe(true);
});
