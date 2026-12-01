import { z } from "astro/zod";
import type { Payoffs, Wholesalers } from "@_types/entities";
import { executeQuery, questionMarks } from "@lib/utils.server";
import { z_IdArray, z_Payoffs } from "@lib/api/schemas";
import { APIError } from "./APIError";
import { APIServer, handlerResult } from "./APIServer";
import { authenticateMiddleware } from "./middleware/authenticate";

/**
 * Payoffs — Phase 4 port of lib/routes/payoffs.client|server.ts.
 * Route keys must match the old client file exactly.
 */

type PayoffGetResponse = Pick<Payoffs, "wholesaler_id" | "amount"> & Pick<Wholesalers, "id">;

const updateAmountReq = z_Payoffs.pick({ id: true, amount: true });

export const payoffsRoutes = {
	get: new APIServer({ method: "GET", path: "/payoffs", responseSchema: z.array(z_Payoffs) }, [authenticateMiddleware], () =>
		handlerResult(() => executeQuery<PayoffGetResponse>("SELECT * FROM school_payoffs WHERE amount > 0"), "Σφάλμα κατά την ανάκτηση των πληρωμών"),
	),
	getById: new APIServer(
		{ method: "POST", path: "/payoffs/id", schema: z_IdArray, responseSchema: z.array(z_Payoffs) },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async () => {
				const ids = body;
				const payoff = await executeQuery<Payoffs>(`SELECT * FROM school_payoffs WHERE id IN (${questionMarks(ids)})`, ids);
				if (!payoff) throw APIError.notFound("Η οφειλή δεν βρέθηκε");
				return payoff;
			}),
	),
	/** What the school still owes the wholesalers: computed from the rows (no counter that can drift). */
	getTotal: new APIServer({ method: "GET", path: "/payoffs/total", responseSchema: z.object({ total: z.number() }) }, [authenticateMiddleware], () =>
		handlerResult(async () => (await executeQuery<{ total: number }>("SELECT COALESCE(SUM(amount), 0) AS total FROM school_payoffs"))[0]),
	),
	/** Lowers a debt to what is still owed (part of it was paid). One guarded statement: it never rises above the current debt. */
	updateAmount: new APIServer({ method: "PUT", path: "/payoffs", schema: updateAmountReq }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async (T) => {
			const { id, amount } = body;
			if (amount < 0) throw APIError.badRequest("Το ποσό δεν μπορεί να είναι αρνητικό");
			const [previous] = await T.executeQuery<{ amount: number }>("SELECT amount FROM school_payoffs WHERE id = ?", [id]);
			if (!previous) throw APIError.notFound("Η οφειλή δεν βρέθηκε");
			if (previous.amount < amount) throw APIError.conflict("Το ποσό δεν μπορεί να υπερβαίνει την τρέχουσα οφειλή");
			const updated = await T.executeQuery<{ id: number }>("UPDATE school_payoffs SET amount = ?1 WHERE id = ?2 AND amount >= ?1 RETURNING id", [
				amount,
				id,
			]);
			if (updated.length === 0) throw APIError.conflict("Το ποσό δεν μπορεί να υπερβαίνει την τρέχουσα οφειλή");
			return "Updated payoff amount successfully";
		}, "Σφάλμα κατά την ενημέρωση του ποσού της πληρωμής"),
	),
	/** Settles debts (amount 0). Settling twice changes nothing. */
	complete: new APIServer({ method: "DELETE", path: "/payoffs", schema: z_IdArray }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async (T) => {
			const ids = body;
			const payoffs = await T.executeQuery<Pick<Payoffs, "id">>(`SELECT id FROM school_payoffs WHERE id IN (${questionMarks(ids)})`, ids);
			if (payoffs.length === 0) throw APIError.notFound("Η οφειλή δεν βρέθηκε");
			await T.executeQuery(`UPDATE school_payoffs SET amount = 0 WHERE id IN (${questionMarks(ids)})`, ids);
			return "Payoffs completed";
		}, "Σφάλμα κατά την ολοκλήρωση των πληρωμών"),
	),
};
