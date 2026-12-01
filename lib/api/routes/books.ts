import { z } from "astro/zod";
import type { Books } from "@_types/entities";
import { executeBatch, executeQuery, questionMarks } from "@lib/utils.server";
import { z_Books, z_IdArray } from "@lib/api/schemas";
import { APIError } from "./APIError";
import { APIServer, handlerResult } from "./APIServer";
import { authenticateMiddleware } from "./middleware/authenticate";

/**
 * Books — Phase 4 reference route group (contracts + handlers in one place).
 * Ported from lib/routes/books.client|server.ts.
 *
 * A book's copies are owed to its wholesaler (`school_payoffs.amount`, wholesale price × copies received): the book
 * and that debt are written in one batch, so neither is ever stored without the other.
 */

const postReq = z_Books.omit({ id: true });
const quantityReq = z_Books.pick({ id: true, quantity: true });

export const booksRoutes = {
	get: new APIServer({ method: "GET", path: "/books", responseSchema: z.array(z_Books) }, [authenticateMiddleware], () =>
		handlerResult(() => executeQuery<Books>("SELECT * FROM books"), "Σφάλμα κατά την ανάκτηση των βιβλίων"),
	),
	getById: new APIServer({ method: "POST", path: "/books/id", schema: z_IdArray, responseSchema: z_Books }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			const [id] = body;
			const [book] = await executeQuery<Books>("SELECT * FROM books WHERE id = ?", [id]);
			if (!book) throw APIError.notFound("Το βιβλίο δεν βρέθηκε");
			return book;
		}, "Σφάλμα κατά την ανάκτηση του βιβλίου"),
	),
	post: new APIServer(
		{ method: "POST", path: "/books", schema: postReq, responseSchema: z.object({ insertId: z.number() }) },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async () => {
				const [book] = await executeBatch([
					[
						"INSERT INTO books (title, wholesaler_id, wholesale_price, price, quantity, sold) VALUES (?, ?, ?, ?, ?, ?)",
						[body.title, body.wholesaler_id, body.wholesale_price, body.price, body.quantity, body.sold],
					],
					["UPDATE school_payoffs SET amount = amount + ? WHERE wholesaler_id = ?", [body.wholesale_price * body.quantity, body.wholesaler_id]],
				]);
				return { insertId: book.insertId };
			}, "Σφάλμα κατά την προσθήκη του βιβλίου"),
	),
	/**
	 * More copies of a book arrived: the quantity and the wholesaler's debt (the new copies at the wholesale price) change
	 * together. Both statements compute from the stored quantity and repeat the guard "not fewer than now", so a request
	 * that crossed another one can never count copies twice or lower the stock.
	 */
	updateQuantity: new APIServer({ method: "PUT", path: "/books/updateQuantity", schema: quantityReq }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			const { id, quantity } = body;
			const [book] = await executeQuery<Books>("SELECT * FROM books WHERE id = ? LIMIT 1", [id]);
			if (!book) throw APIError.notFound("Το βιβλίο δεν βρέθηκε");
			if (book.quantity > quantity) throw APIError.conflict("Η ποσότητα του βιβλίου δεν μπορεί να μειωθεί");
			const [, updated] = await executeBatch([
				[
					"UPDATE school_payoffs SET amount = amount + (SELECT wholesale_price * (?1 - quantity) FROM books WHERE id = ?2) WHERE wholesaler_id = (SELECT wholesaler_id FROM books WHERE id = ?2 AND quantity <= ?1)",
					[quantity, id],
				],
				["UPDATE books SET quantity = ?1 WHERE id = ?2 AND quantity <= ?1", [quantity, id]],
			]);
			if (updated.changes === 0) throw APIError.conflict("Η ποσότητα του βιβλίου δεν μπορεί να μειωθεί");
			return "Quantity updated successfully";
		}, "Σφάλμα κατά την ενημέρωση της ποσότητας του βιβλίου"),
	),
	/** Deletes books with their payments (paid or not), in one batch. */
	delete: new APIServer({ method: "DELETE", path: "/books", schema: z_IdArray }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			const ids = body;
			const books = await executeQuery<Pick<Books, "id">>(`SELECT id FROM books WHERE id IN (${questionMarks(ids)})`, ids);
			if (books.length === 0) throw APIError.notFound("Το βιβλίο δεν βρέθηκε");

			await executeBatch([
				[`DELETE FROM payments WHERE book_id IN (${questionMarks(ids)})`, ids],
				[`DELETE FROM books WHERE id IN (${questionMarks(ids)})`, ids],
			]);
			return "Book deleted successfully";
		}, "Σφάλμα κατά τη διαγραφή του βιβλίου"),
	),
};
