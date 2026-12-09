import { z } from "astro/zod";
import { z_ViberChannel, z_ViberConnect, z_Id } from "@lib/api/schemas";
import { SITE_URL } from "@lib/campaigns/emailHtml";
import { executeQuery } from "@lib/utils.server";
import { seal } from "@utilities/seal.server";
import { accountOf, posterOf, viberCall } from "@lib/viber/api.server";
import { secret, TOKEN_PURPOSE } from "@lib/viber/post.server";
import { APIError } from "./APIError";
import { APIServer, handlerResult } from "./APIServer";
import { authenticateMiddleware, currentSession } from "./middleware/authenticate";
import { rateLimitMiddleware } from "./middleware/rateLimit";

/**
 * The school's Viber channels (migration 0022, every admin): connected with the token a super admin copies from the
 * channel's «Developer Tools»; the token is stored sealed and never leaves the server. Connecting points the channel's
 * webhook at the production site (Viber refuses posts before that), whichever site connects it.
 */

const WEBHOOK = `${SITE_URL}/api/viber/webhook`;
const COLUMNS = "id, name, uri, icon, subscribers, connected_by, connected_at";

export const viberChannelsRoutes = {
	list: new APIServer({ method: "GET", path: "/viber-channels", responseSchema: z.array(z_ViberChannel) }, [authenticateMiddleware], () =>
		handlerResult(
			() => executeQuery<z.infer<typeof z_ViberChannel>>(`SELECT ${COLUMNS} FROM viber_channels ORDER BY name`),
			"Σφάλμα κατά την ανάκτηση των καναλιών",
		),
	),
	connect: new APIServer(
		{ method: "POST", path: "/viber-channels", schema: z_ViberConnect, responseSchema: z_ViberChannel },
		[authenticateMiddleware],
		({ body, cookies }) =>
			handlerResult(async () => {
				const account = await accountOf(body.token);
				if (!posterOf(account)) throw APIError.badRequest("Ο κωδικός πρέπει να είναι από super admin του καναλιού.");
				if (account.webhook !== WEBHOOK) {
					await viberCall("set_webhook", { url: WEBHOOK, auth_token: body.token }).catch((error) => {
						console.error("[viber] set_webhook", error);
						throw APIError.conflict("Το Viber δεν ολοκλήρωσε τη σύνδεση. Δοκιμάστε ξανά σε λίγο.");
					});
				}
				const { email } = await currentSession(cookies);
				const [row] = await executeQuery<z.infer<typeof z_ViberChannel>>(
					`INSERT INTO viber_channels (viber_id, name, uri, icon, subscribers, token, connected_by, connected_at) VALUES (???)
					ON CONFLICT (viber_id) DO UPDATE SET name = excluded.name, uri = excluded.uri, icon = excluded.icon, subscribers = excluded.subscribers,
						token = excluded.token, connected_by = excluded.connected_by, connected_at = excluded.connected_at
					RETURNING ${COLUMNS}`,
					[
						account.id,
						account.name ?? "Κανάλι Viber",
						account.uri ?? "",
						account.icon ?? "",
						account.subscribers_count ?? 0,
						await seal(body.token, secret(), TOKEN_PURPOSE),
						email,
						Date.now(),
					],
				);
				return row!;
			}, "Σφάλμα κατά τη σύνδεση του καναλιού"),
	),
	disconnect: new APIServer({ method: "DELETE", path: "/viber-channels", schema: z.object({ id: z_Id }) }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			const [deleted] = await executeQuery<{ name: string }>("DELETE FROM viber_channels WHERE id = ? RETURNING name", [body.id]);
			if (!deleted) throw APIError.notFound("Το κανάλι δεν βρέθηκε");
			return `Το κανάλι «${deleted.name}» αποσυνδέθηκε. Στο Viber δεν άλλαξε τίποτα.`;
		}, "Σφάλμα κατά την αποσύνδεση του καναλιού"),
	),
	/** Viber calls it when the webhook is set (and would for events, which channels do not send for posts): it only answers. */
	webhook: new APIServer({ method: "POST", path: "/viber/webhook" }, [rateLimitMiddleware("viber")], () =>
		Promise.resolve(APIServer.json({ message: "ok" }, 200)),
	),
};
