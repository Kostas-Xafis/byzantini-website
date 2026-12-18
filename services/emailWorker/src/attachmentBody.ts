/** The message's JSON with the shared attachments streamed into it, not copied. */
export function withAttachments(message: string, attachments: Uint8Array): ReadableStream {
	const encoder = new TextEncoder();
	const pieces: Uint8Array[] = [encoder.encode(`${message.slice(0, -1)},"attachments":`)];
	for (let i = 0; i < attachments.length; i += 0x40000) pieces.push(attachments.subarray(i, i + 0x40000));
	pieces.push(encoder.encode("}"));
	// A known length: MailerSend gets a Content-Length, not a chunked body.
	const { readable, writable } = new FixedLengthStream(pieces.reduce((size, piece) => size + piece.length, 0));
	const write = async () => {
		const writer = writable.getWriter();
		for (const piece of pieces) await writer.write(piece);
		await writer.close();
	};
	// A dropped connection fails the fetch itself, which the queue records.
	write().catch(() => {});
	return readable;
}
