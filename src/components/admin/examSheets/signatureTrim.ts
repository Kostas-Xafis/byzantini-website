/**
 * A scanned signature carries its own margins: white paper around the ink, often more on one side than the other,
 * so a scan centred on the sheet showed its ink off-centre and at varying heights above the name (the principal's
 * remark). `trimmedSignature` cuts the image down to the box around its ink, in the browser, before it is placed:
 * every signature is then centred on its own strokes and sits on the name the same way. The stored file is untouched.
 *
 * Results are cached per URL (one decode per signature, however many sheets show it); `signaturesTrimmed()` lets the
 * print page wait for every pending crop before it opens the print dialog.
 */

const cache = new Map<string, Promise<string>>();

/**
 * A pixel counts as ink when, laid on white, it is darker than this (0-255): lenient, because some scans are faint
 * (a stricter level cut off the light lower half of one). Single specks of dust are skipped by `isInk` instead.
 */
const INK_LEVEL = 200;
/** Breathing room around the ink, in pixels of the scan. */
const PAD = 4;

function load(url: string) {
	return new Promise<HTMLImageElement>((resolve, reject) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error(`signature ${url} did not load`));
		img.src = url;
	});
}

async function trim(url: string): Promise<string> {
	const img = await load(url);
	const { naturalWidth: w, naturalHeight: h } = img;
	if (!w || !h) return url;
	const canvas = document.createElement("canvas");
	canvas.width = w;
	canvas.height = h;
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	if (!ctx) return url;
	ctx.drawImage(img, 0, 0);
	const { data } = ctx.getImageData(0, 0, w, h);

	const dark = new Uint8Array(w * h);
	for (let p = 0; p < w * h; p++) {
		const i = p * 4;
		const alpha = data[i + 3] / 255;
		const luma = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
		// Laid on white paper: a transparent pixel is white, whatever its colour.
		dark[p] = 255 - alpha * (255 - luma) < INK_LEVEL ? 1 : 0;
	}
	// A stroke has dark neighbours; a speck of dust or scanner noise does not.
	const isInk = (x: number, y: number) => {
		if (!dark[y * w + x]) return false;
		let around = 0;
		if (x > 0) around += dark[y * w + x - 1];
		if (x < w - 1) around += dark[y * w + x + 1];
		if (y > 0) around += dark[(y - 1) * w + x];
		if (y < h - 1) around += dark[(y + 1) * w + x];
		return around >= 2;
	};

	let top = h,
		left = w,
		right = -1,
		bottom = -1;
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			if (!isInk(x, y)) continue;
			if (y < top) top = y;
			if (y > bottom) bottom = y;
			if (x < left) left = x;
			if (x > right) right = x;
		}
	}
	if (right < 0) return url;
	left = Math.max(0, left - PAD);
	top = Math.max(0, top - PAD);
	const width = Math.min(w, right + PAD + 1) - left;
	const height = Math.min(h, bottom + PAD + 1) - top;
	if (width === w && height === h) return url;

	const out = document.createElement("canvas");
	out.width = width;
	out.height = height;
	out.getContext("2d")!.drawImage(canvas, left, top, width, height, 0, 0, width, height);
	const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, "image/png"));
	return blob ? URL.createObjectURL(blob) : url;
}

/** The signature cropped to its ink (a blob: URL), or the original URL when it cannot be read. */
export function trimmedSignature(url: string): Promise<string> {
	let pending = cache.get(url);
	if (!pending) {
		pending = trim(url).catch(() => url);
		cache.set(url, pending);
	}
	return pending;
}

/** Resolves once every crop started so far has finished. */
export async function signaturesTrimmed() {
	await Promise.all(cache.values());
}
