import type { ImageOutputOptions, ImagesBinding, ImageTransformer, ReadableStream as WorkersReadableStream } from "@cloudflare/workers-types";
import { runtimeEnv } from "@env/runtime";
import { orientationTransforms, readJpegOrientation, swapsAxes, withUprightOrientation, type OrientationTransform } from "@lib/imageOrientation";

/**
 * Cloudflare Images-backed thumbnail generation.
 *
 * Replacement for the retired `services/imageCompression` Docker/Cloud Run
 * service (Bun + sharp). The old service received raw image bytes and returned
 * a downscaled copy when the source exceeded ~40 KB; the same behaviour is now
 * implemented in-process on the `IMAGES` binding (declared in `wrangler.jsonc`,
 * simulated locally by miniflare during `astro dev`).
 *
 * Storage still goes through `Bucket` — this module only produces bytes.
 */

/** Target size of the old sharp service (40 KB). */
export const THUMB_MAX_BYTES = 40 * 1024;

export interface ThumbResult {
	bytes: ArrayBuffer;
	contentType: string;
}

/** Output formats the Images binding can produce, keyed by the detected input format. */
const OUTPUT_FORMATS: Record<string, ImageOutputOptions["format"]> = {
	"image/jpeg": "image/jpeg",
	"image/png": "image/png",
	"image/webp": "image/webp",
	"image/avif": "image/avif",
	"image/gif": "image/gif",
};

const bufferToStream = (bytes: ArrayBuffer): WorkersReadableStream<Uint8Array> =>
	new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(new Uint8Array(bytes));
			controller.close();
		},
	}) as unknown as WorkersReadableStream<Uint8Array>;

/**
 * A phone photo's EXIF orientation as explicit transforms: `bytes` is a copy whose tag says "upright" (so the
 * image service never turns it on its own — production would, the local emulation would not, and `info()` reports
 * the stored pixels in both), `transforms` turn it upright and `swap` says the upright width is the stored height.
 */
const uprightSource = (source: ArrayBuffer): { bytes: ArrayBuffer; transforms: OrientationTransform[]; swap: boolean } => {
	const tag = readJpegOrientation(new Uint8Array(source));
	if (!tag || tag.orientation === 1) return { bytes: source, transforms: [], swap: false };
	return { bytes: withUprightOrientation(source, tag), transforms: orientationTransforms(tag.orientation), swap: swapsAxes(tag.orientation) };
};

/** Starts a transform chain on `bytes` with the upright transforms already applied. */
const uprightChain = (images: ImagesBinding, { bytes, transforms }: ReturnType<typeof uprightSource>): ImageTransformer =>
	transforms.reduce((chain, transform) => chain.transform(transform), images.input(bufferToStream(bytes)));

const imagesBinding = (): ImagesBinding => {
	const images = runtimeEnv?.IMAGES as ImagesBinding | undefined;
	if (!images) throw new Error("Η υπηρεσία επεξεργασίας εικόνων (IMAGES binding) δεν είναι διαθέσιμη");
	return images;
};

/**
 * Produce the `thumb_*` variant of an announcement image, mirroring the old
 * sharp service:
 *
 * - Sources of `THUMB_MAX_BYTES` or less are returned as-is (the old service
 *   never re-encoded them).
 * - Larger sources are resized with the same `sqrt(size / 40KB) / 2` shrink
 *   factor; the output format follows the input format (as sharp did).
 * - `fit: "scale-down"` intentionally avoids the old service's accidental
 *   upscaling of images just above the 40 KB threshold.
 * - Phone photos come out upright (EXIF orientation applied — the old service
 *   dropped it, leaving portrait thumbnails sideways).
 * - SVG and other dimension-less inputs are returned as-is.
 */
export const compressImageForThumb = async (source: ArrayBuffer, originalContentType: string): Promise<ThumbResult> => {
	if (source.byteLength <= THUMB_MAX_BYTES) {
		return { bytes: source, contentType: originalContentType };
	}

	const images = imagesBinding();
	const upright = uprightSource(source);
	const info = await images.info(bufferToStream(upright.bytes));
	const outputFormat = OUTPUT_FORMATS[info.format];
	// SVG carries no width/height; unknown formats have no output mapping.
	if (!outputFormat || !("width" in info) || !info.width || !info.height) {
		return { bytes: source, contentType: originalContentType };
	}

	const shrinkFactor = Math.sqrt(source.byteLength / THUMB_MAX_BYTES) / 2;
	const { swap } = upright;
	const result = await uprightChain(images, upright)
		.transform({
			// `width` / `height` refer to the photo after it was turned upright.
			width: Math.floor((swap ? info.height : info.width) / shrinkFactor),
			height: Math.floor((swap ? info.width : info.height) / shrinkFactor),
			fit: "scale-down",
		})
		.output({ format: outputFormat, quality: 80 }); // sharp's default JPEG quality

	return {
		bytes: await result.response().arrayBuffer(),
		contentType: result.contentType(),
	};
};

/**
 * A WebP copy of `source` at most `width` pixels wide (never upscaled), for the resized teacher photos served by
 * the public catch-all. When the result would not be smaller (an already small photo) the source itself is returned,
 * so the caller can store it as the variant all the same. `null` means no variant can be made — the binding is
 * missing (`bun test`) or the input has no dimensions — and the caller serves the original.
 */
export const resizeImageToWidth = async (source: ArrayBuffer, sourceType: string, width: number): Promise<ThumbResult | null> => {
	const images = runtimeEnv?.IMAGES as ImagesBinding | undefined;
	if (!images) return null;
	const upright = uprightSource(source);
	const info = await images.info(bufferToStream(upright.bytes));
	if (!("width" in info) || !info.width || !info.height) return null;
	const result = await uprightChain(images, upright)
		.transform({ width: Math.min(width, upright.swap ? info.height : info.width), fit: "scale-down" })
		.output({ format: "image/webp", quality: 80 });
	const bytes = await result.response().arrayBuffer();
	if (bytes.byteLength >= source.byteLength) return { bytes: source, contentType: sourceType };
	return { bytes, contentType: result.contentType() };
};

/**
 * A JPEG copy of `source` of at most `maxBytes` (Viber takes pictures only as JPEG up to 1 MB), smaller and smaller until it
 * fits; null when it cannot be made (no binding, no dimensions, or still too big at 720 px).
 */
export const jpegUnder = async (source: ArrayBuffer, maxBytes: number): Promise<ArrayBuffer | null> => {
	const images = runtimeEnv?.IMAGES as ImagesBinding | undefined;
	if (!images) return null;
	const upright = uprightSource(source);
	const info = await images.info(bufferToStream(upright.bytes));
	if (!("width" in info) || !info.width || !info.height) return null;
	const full = upright.swap ? info.height : info.width;
	for (const [width, quality] of [
		[1600, 82],
		[1280, 78],
		[960, 72],
		[720, 65],
	] as const) {
		const result = await uprightChain(images, upright)
			.transform({ width: Math.min(width, full), fit: "scale-down" })
			.output({ format: "image/jpeg", quality });
		const bytes = await result.response().arrayBuffer();
		if (bytes.byteLength <= maxBytes) return bytes;
	}
	return null;
};
