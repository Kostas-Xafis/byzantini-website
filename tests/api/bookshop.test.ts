import { afterAll, expect, test } from "bun:test";
import { type APIResponse } from "@lib/routes/index.client.ts";
import { getJson, useTestAPI } from "../testHelpers.ts";

// Books, payments and payoffs write all-or-nothing (lib/api/routes/books.ts, payments.ts, payoffs.ts): a sale never
// sells more copies than are left, even two at the same moment; completing a payment twice changes nothing; a book's
// copies and the wholesaler's debt change together; the totals are computed from the rows. Everything made here is
// deleted at the end with the wholesaler (Wholesalers.delete takes its books, their payments and its debt).

let wholesalerId = 0;
let bookId = 0;
afterAll(async () => {
	if (wholesalerId) await useTestAPI("Wholesalers.delete", { RequestObject: [wholesalerId] });
});

const paymentsTotal = async () => (await getJson<APIResponse["Payments.getTotal"]>(await useTestAPI("Payments.getTotal"))).data.total;
const payoffsTotal = async () => (await getJson<APIResponse["Payoffs.getTotal"]>(await useTestAPI("Payoffs.getTotal"))).data.total;
const payoffOf = async (id: number) =>
	(await getJson<APIResponse["Payoffs.get"]>(await useTestAPI("Payoffs.get"))).data.find((payoff) => payoff.wholesaler_id === id);
const bookOf = async (id: number) => (await getJson<APIResponse["Books.getById"]>(await useTestAPI("Books.getById", { RequestObject: [id] }))).data;
const sale = (book_amount: number) => useTestAPI("Payments.post", { RequestObject: { book_id: bookId, student_name: "Δοκιμαστικός Αγοραστής", book_amount } });

test("--bookshop-- a new book and the wholesaler's debt are written together", async () => {
	const payoffsBefore = await payoffsTotal();
	const wholesaler = await useTestAPI("Wholesalers.post", { RequestObject: { name: "Δοκιμαστικός Χονδρέμπορος" } });
	expect(wholesaler.status).toBe(200);
	wholesalerId = (await getJson<APIResponse["Wholesalers.post"]>(wholesaler)).data.insertId;

	const book = await useTestAPI("Books.post", {
		RequestObject: { title: "Δοκιμαστικό Βιβλίο", wholesaler_id: wholesalerId, wholesale_price: 4, price: 10, quantity: 3, sold: 0 },
	});
	expect(book.status).toBe(200);
	bookId = (await getJson<APIResponse["Books.post"]>(book)).data.insertId;
	expect((await payoffOf(wholesalerId))?.amount).toBe(12);
	expect(await payoffsTotal()).toBe(payoffsBefore + 12);
});

test("--bookshop-- two sales of the last copies at the same moment: exactly one is written", async () => {
	const owedBefore = await paymentsTotal();
	const answers = await Promise.all([sale(2), sale(2)]);
	expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
	const refused = answers.find((answer) => answer.status === 409)!;
	expect(((await refused.json()) as { error: string }).error).toBe("Δεν υπάρχουν αρκετά βιβλία");
	expect((await bookOf(bookId)).sold).toBe(2);
	expect(await paymentsTotal()).toBe(owedBefore + 20);

	expect((await sale(1)).status).toBe(200);
	const soldOut = await sale(1);
	expect(soldOut.status).toBe(409);
	expect(((await soldOut.json()) as { error: string }).error).toBe("Το βιβλίο δεν είναι διαθέσιμο");
	expect((await bookOf(bookId)).sold).toBe(3);
});

test("--bookshop-- completing a payment twice changes nothing the second time", async () => {
	const payments = (await getJson<APIResponse["Payments.get"]>(await useTestAPI("Payments.get"))).data.filter((p) => p.book_id === bookId);
	const pending = payments.find((p) => p.book_amount === 2)!;
	const owedBefore = await paymentsTotal();

	expect((await useTestAPI("Payments.complete", { RequestObject: [pending.id] })).status).toBe(200);
	const [done] = (await getJson<APIResponse["Payments.getById"]>(await useTestAPI("Payments.getById", { RequestObject: [pending.id] }))).data;
	expect(done.payment_date).toBeGreaterThan(0);
	expect(await paymentsTotal()).toBe(owedBefore - 20);

	await Bun.sleep(5);
	expect((await useTestAPI("Payments.complete", { RequestObject: [pending.id] })).status).toBe(200);
	const [again] = (await getJson<APIResponse["Payments.getById"]>(await useTestAPI("Payments.getById", { RequestObject: [pending.id] }))).data;
	expect(again).toEqual(done);
	expect(await paymentsTotal()).toBe(owedBefore - 20);
});

test("--bookshop-- more copies add only the new ones to the debt; the stock never goes down", async () => {
	expect((await useTestAPI("Books.updateQuantity", { RequestObject: { id: bookId, quantity: 5 } })).status).toBe(200);
	expect((await useTestAPI("Books.updateQuantity", { RequestObject: { id: bookId, quantity: 5 } })).status).toBe(200);
	expect((await payoffOf(wholesalerId))?.amount).toBe(20);
	expect((await useTestAPI("Books.updateQuantity", { RequestObject: { id: bookId, quantity: 4 } })).status).toBe(409);
	expect((await bookOf(bookId)).quantity).toBe(5);

	const payoff = (await payoffOf(wholesalerId))!;
	expect((await useTestAPI("Payoffs.updateAmount", { RequestObject: { id: payoff.id, amount: 21 } })).status).toBe(409);
	expect((await useTestAPI("Payoffs.updateAmount", { RequestObject: { id: payoff.id, amount: 8 } })).status).toBe(200);
	expect((await payoffOf(wholesalerId))?.amount).toBe(8);
});
