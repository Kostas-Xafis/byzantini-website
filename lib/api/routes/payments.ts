import { z } from "astro/zod";
import type { Books, Payments } from "@_types/entities";
import { executeBatch, executeQuery, questionMarks } from "@lib/utils.server";
import { z_IdArray, z_Payments } from "@lib/api/schemas";
import { APIError } from "./APIError";
import { APIServer, handlerResult } from "./APIServer";
import { authenticateMiddleware } from "./middleware/authenticate";

/**
 * Payments — Phase 4 route group (contracts + handlers in one place).
 * Ported from lib/routes/payments.client|server.ts.
 *
 * Route keys mirror the old `PaymentsRoutes` ("Payments.get", "Payments.post", ...).
 *
 * A payment is a sale of `book_amount` copies of a book: `amount` is what the pupil still owes («Οφειλή») until it is
 * completed (`payment_date` set), then the sale's price. The stock check and the sale are one guarded batch, so two
 * sales at the same moment can never sell more copies than are left.
 */

const postReq = z_Payments.omit({ id: true, amount: true, date: true });
const updatePaymentReq = z_Payments.pick({ id: true, amount: true });

const insertResponse = z.object({ insertId: z.number().int().min(0, "Μη έγκυρο insertId") });

// The sale and the stock change repeat the same guard ("enough copies left"): in one batch both see the stock as it was
// before the sale, so either both are written or neither is.
const INSERT_SALE =
	"INSERT INTO payments (book_id, student_name, amount, book_amount, date) SELECT id, ?, price * ?, ?, ? FROM books WHERE id = ? AND quantity - sold >= ? RETURNING id";
const TAKE_FROM_STOCK = "UPDATE books SET sold = sold + ? WHERE id = ? AND quantity - sold >= ?";

export const paymentsRoutes = {
	get: new APIServer({ method: "GET", path: "/payments", responseSchema: z.array(z_Payments) }, [authenticateMiddleware], () =>
		handlerResult(() => executeQuery<Payments>("SELECT * FROM payments ORDER BY date DESC"), "Σφάλμα κατά την ανάκτηση των πληρωμών"),
	),
	getById: new APIServer(
		{ method: "POST", path: "/payments/id", schema: z_IdArray, responseSchema: z.array(z_Payments) },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async () => {
				const ids = body;
				const payments = await executeQuery<Payments>(`SELECT * FROM payments WHERE id IN (${questionMarks(ids)})`, ids);
				if (!payments) throw APIError.notFound("Η πληρωμή δεν βρέθηκε");
				return payments;
			}),
	),
	/** What the pupils still owe: the sum of the unpaid payments, computed from the rows (no counter that can drift). */
	getTotal: new APIServer({ method: "GET", path: "/payments/total", responseSchema: z.object({ total: z.number() }) }, [authenticateMiddleware], () =>
		handlerResult(async () => (await executeQuery<{ total: number }>("SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE payment_date = 0"))[0]),
	),
	post: new APIServer({ method: "POST", path: "/payments", schema: postReq, responseSchema: insertResponse }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			const { book_id, student_name, book_amount } = body;

			if (book_amount <= 0) throw APIError.badRequest("Χρειάζεται τουλάχιστον 1 βιβλίο για να πραγματοποιηθεί η αγορά");

			const [sale] = await executeBatch<{ id: number }>([
				[INSERT_SALE, [student_name, book_amount, book_amount, Date.now(), book_id, book_amount]],
				[TAKE_FROM_STOCK, [book_amount, book_id, book_amount]],
			]);
			const insertId = sale.rows[0]?.id;
			if (insertId !== undefined) return { insertId };

			// Nothing was written: say why.
			const [book] = await executeQuery<Books>("SELECT * FROM books WHERE id = ? LIMIT 1", [book_id]);
			if (!book) throw APIError.notFound("Το βιβλίο δεν βρέθηκε");
			if (book.quantity - book.sold <= 0) throw APIError.conflict("Το βιβλίο δεν είναι διαθέσιμο");
			throw APIError.conflict("Δεν υπάρχουν αρκετά βιβλία");
		}, "Σφάλμα κατά την προσθήκη της πληρωμής"),
	),
	updatePayment: new APIServer({ method: "PUT", path: "/payments", schema: updatePaymentReq }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			const { id, amount } = body;
			//check if payment exists
			const payment = await executeQuery<Payments>("SELECT * FROM payments WHERE id = ? LIMIT 1", [id]);
			if (payment.length === 0) {
				throw APIError.notFound("Η πληρωμή δεν βρέθηκε");
			}
			await executeQuery("UPDATE payments SET amount = ? WHERE id = ?", [amount, id]);
			return "Updated payment successfully";
		}, "Σφάλμα κατά την ενημέρωση της πληρωμής"),
	),
	/**
	 * Marks the payments paid. Only the unpaid ones change (the date, and the sale's price as the amount): completing a
	 * payment twice, or a retried request, changes nothing.
	 */
	complete: new APIServer({ method: "POST", path: "/payments/complete", schema: z_IdArray }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async (T) => {
			const ids = body;
			//check if payment exists
			const payments = await T.executeQuery<Pick<Payments, "id">>(`SELECT id FROM payments WHERE id IN (${questionMarks(ids)})`, ids);
			if (payments.length === 0) throw APIError.notFound("Η πληρωμή δεν βρέθηκε");
			await T.executeQuery(
				`UPDATE payments AS p SET payment_date = ?, amount = (SELECT price FROM books WHERE books.id = p.book_id) * book_amount WHERE id IN (${questionMarks(ids)}) AND payment_date = 0`,
				[Date.now(), ...ids],
			);
			return "Completed payment successfully";
		}, "Σφάλμα κατά την ολοκλήρωση της πληρωμής"),
	),
	/** Deletes completed payments; an unpaid one is never deleted (the UI refuses it too). */
	delete: new APIServer({ method: "DELETE", path: "/payments", schema: z_IdArray }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async (T) => {
			const ids = body;

			//check if payment exists
			const payments = await T.executeQuery<Payments>(`SELECT * FROM payments WHERE id IN (${questionMarks(ids)}) AND payment_date != 0`, ids);
			if (payments.length === 0) throw APIError.notFound("Οι πληρωμές δεν βρέθηκαν");
			await T.executeQuery(`DELETE FROM payments WHERE id IN (${questionMarks(ids)}) AND payment_date != 0`, ids);
			return "Deleted payment successfully";
		}, "Σφάλμα κατά τη διαγραφή της πληρωμής"),
	),
};
