import { getEnv } from "@env/env";
import { Bucket } from "@lib/bucket";
import { viberPost, VIBER_CAPTION_MAX, VIBER_TEXT_MAX } from "@lib/campaigns/viber";
import type { CampaignContent, CampaignFile } from "@lib/campaigns/render";
import { jpegUnder } from "@lib/images";
import { executeQuery } from "@lib/utils.server";
import { unseal } from "@utilities/seal.server";
import { posterOf, viberCall, ViberError, type ViberAccount } from "./api.server";

/**
 * Posts a «Μαζικά email» campaign to the school's Viber channels: the pictures first (the first one with the text as its
 * caption when it fits), then the text, then the files. Viber downloads media from a public address, so a picture that
 * is not a JPEG of at most 1 MB gets a JPEG copy, and an attachment a public copy, both under `emails/files/` with
 * unguessable names. A channel that fails half-way is `partial`; the others go on.
 */

export const TOKEN_PURPOSE = { salt: "byzantini:viber-channels", info: "channel-token:v1" };
const PICTURE_MAX_BYTES = 1024 * 1024;

export type ChannelRow = { id: number; name: string; token: string };
export type PostResult = { channel_id: number; channel_name: string; status: "sent" | "partial" | "failed"; error: string };
type Message = Record<string, unknown> & { type: string };

export const secret = () => {
	const { SECRET } = getEnv();
	if (!SECRET) throw new Error("SECRET is not set");
	return SECRET;
};

/** The address Viber downloads a picture from: the original when it is already a small JPEG. */
async function pictureUrl(image: CampaignFile, origin: string): Promise<string> {
	if (image.type === "image/jpeg" && image.key.endsWith(".jpeg") && image.size <= PICTURE_MAX_BYTES) return `${origin}/${image.key}`;
	const key = `${image.key}.viber.jpeg`;
	if (!(await Bucket.getS3Bucket().head(key))) {
		const source = await Bucket.get(image.key);
		const jpeg = source && (await jpegUnder(await source.arrayBuffer(), PICTURE_MAX_BYTES));
		if (!jpeg) throw new ViberError(1, `no jpeg for ${image.key}`);
		await Bucket.put(jpeg, key, "image/jpeg");
	}
	return `${origin}/${key}`;
}

/** The attachments are private: Viber gets a public copy. */
async function fileUrl(file: CampaignFile, origin: string): Promise<string> {
	const key = file.key.replace(/^emails\/attachments\//, "emails/files/");
	if (!(await Bucket.getS3Bucket().head(key)) && !(await Bucket.copy(file.key, key))) throw new ViberError(1, `missing ${file.key}`);
	return `${origin}/${key}`;
}

/** The messages of a post, the same for every channel. */
export async function postMessages(content: CampaignContent, origin: string): Promise<Message[]> {
	const post = viberPost(content);
	if (post.text.length > VIBER_TEXT_MAX) throw new ViberError(3, "text too long");
	const captioned = post.images.length === 1 && post.text.length <= VIBER_CAPTION_MAX;
	const messages: Message[] = [];
	for (const image of post.images) messages.push({ type: "picture", media: await pictureUrl(image, origin), text: captioned ? post.text : "" });
	if (!captioned) messages.push({ type: "text", text: post.text });
	for (const file of post.files) {
		const extension = file.key.slice(file.key.lastIndexOf("."));
		const name = file.name.toLowerCase().endsWith(extension) ? file.name : `${file.name}${extension}`;
		messages.push({ type: "file", media: await fileUrl(file, origin), size: file.size, file_name: name.slice(-256) });
	}
	return messages;
}

export async function postToChannel(channel: ChannelRow, messages: Message[]): Promise<PostResult> {
	const result = (status: PostResult["status"], error = ""): PostResult => ({ channel_id: channel.id, channel_name: channel.name, status, error });
	const token = await unseal(channel.token, secret(), TOKEN_PURPOSE);
	if (!token) return result("failed", "Ο κωδικός του καναλιού δεν διαβάζεται πια. Συνδέστε το κανάλι ξανά.");
	let sent = 0;
	try {
		const account = await viberCall<ViberAccount>("get_account_info", { auth_token: token });
		// The name, picture and members as Viber has them today.
		await executeQuery("UPDATE viber_channels SET name = ?, icon = ?, subscribers = ? WHERE id = ?", [
			account.name || channel.name,
			account.icon ?? "",
			account.subscribers_count ?? 0,
			channel.id,
		]);
		const from = posterOf(account);
		if (!from) return result("failed", "Το κανάλι δεν έχει πια super admin: το Viber δέχεται δημοσιεύσεις μόνο στο όνομα ενός super admin.");
		for (const message of messages) {
			await viberCall("post", { auth_token: token, from, ...message });
			sent++;
		}
		return result("sent");
	} catch (error) {
		if (!(error instanceof ViberError)) throw error;
		console.error("[viber] post", channel.id, error.status, error.detail);
		return result(sent ? "partial" : "failed", error.message);
	}
}

/** Posts to every chosen channel and records each result. */
export async function postCampaign(campaign: CampaignContent & { id: number }, channelIds: number[], origin: string, by: string): Promise<PostResult[]> {
	const channels = await executeQuery<ChannelRow>(
		`SELECT id, name, token FROM viber_channels WHERE id IN (${channelIds.map(() => "?").join(", ")})`,
		channelIds,
	);
	let results: PostResult[] = [];
	try {
		const messages = await postMessages(campaign, origin);
		for (const channel of channels) results.push(await postToChannel(channel, messages));
	} catch (error) {
		if (!(error instanceof ViberError)) throw error;
		const message = error.status === 3 ? `Το κείμενο είναι μεγάλο για το Viber (έως ${VIBER_TEXT_MAX} χαρακτήρες).` : error.message;
		results = channels.map((channel) => ({ channel_id: channel.id, channel_name: channel.name, status: "failed" as const, error: message }));
	}
	const now = Date.now();
	for (const row of results)
		await executeQuery("INSERT INTO viber_posts (campaign_id, channel_id, channel_name, status, error, posted_by, posted_at) VALUES (???)", [
			campaign.id,
			row.channel_id,
			row.channel_name,
			row.status,
			row.error,
			by,
			now,
		]);
	return results;
}
