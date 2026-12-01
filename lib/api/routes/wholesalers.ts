import { z } from "astro/zod";
import type { Wholesalers } from "@_types/entities";
import { executeBatch, executeQuery } from "@lib/utils.server";
import { z_IdArray, z_Wholesalers } from "@lib/api/schemas";
import { APIError } from "./APIError";
import { APIServer, handlerResult } from "./APIServer";
import { authenticateMiddleware } from "./middleware/authenticate";

/**
 * Wholesalers — Phase 4 route group (contracts + handlers in one place).
 * Ported from lib/routes/wholesalers.client|server.ts.
 * Route keys (get, post, getById, delete) match the old client file exactly.
 */

const postReq = z_Wholesalers.omit({ id: true });

export const wholesalersRoutes = {
	get: new APIServer({ method: "GET", path: "/wholesalers", responseSchema: z.array(z_Wholesalers) }, [authenticateMiddleware], () =>
		handlerResult(() => executeQuery<Wholesalers>("SELECT * FROM wholesalers"), "Σφάλμα κατά την ανάκτηση των χονδρεμπόρων"),
	),
	getById: new APIServer(
		{ method: "POST", path: "/wholesalers/id", schema: z_IdArray, responseSchema: z_Wholesalers },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async () => {
				const [id] = body;
				const [wholesaler] = await executeQuery<Wholesalers>("SELECT * FROM wholesalers WHERE id = ?", [id]);
				if (!wholesaler) throw APIError.notFound("Ο χονδρέμπορος δεν βρέθηκε");
				return wholesaler;
			}),
	),
	post: new APIServer(
		{ method: "POST", path: "/wholesalers", schema: postReq, responseSchema: z.object({ insertId: z.number() }) },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async () => {
				// The wholesaler and its (empty) debt row in one batch; inside it the newest wholesaler is the one just inserted.
				const [wholesaler] = await executeBatch([
					["INSERT INTO wholesalers (name) VALUES (?)", [body.name]],
					["INSERT INTO school_payoffs (wholesaler_id, amount) SELECT MAX(id), 0 FROM wholesalers", []],
				]);
				return { insertId: wholesaler.insertId };
			}, "Σφάλμα κατά την προσθήκη του χονδρεμπόρου"),
	),
	/** Deletes a wholesaler with its debt, its books and their payments, in one batch. */
	delete: new APIServer(
		{ method: "DELETE", path: "/wholesalers", schema: z_IdArray.max(1, "Διαγράφεται ένας χονδρέμπορος κάθε φορά") },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async () => {
				const [wholesaler_id] = body;
				const [wholesaler] = await executeQuery<Wholesalers>(`SELECT * FROM wholesalers WHERE id = ?`, [wholesaler_id]);
				if (!wholesaler) throw APIError.notFound("Ο χονδρέμπορος δεν βρέθηκε");
				await executeBatch([
					["DELETE FROM school_payoffs WHERE wholesaler_id = ?", [wholesaler_id]],
					["DELETE FROM payments WHERE book_id IN (SELECT id FROM books WHERE wholesaler_id = ?)", [wholesaler_id]],
					["DELETE FROM books WHERE wholesaler_id = ?", [wholesaler_id]],
					["DELETE FROM wholesalers WHERE id = ?", [wholesaler_id]],
				]);
				return "Deleted wholesalers successfully";
			}, "Σφάλμα κατά τη διαγραφή του χονδρεμπόρου"),
	),
};
