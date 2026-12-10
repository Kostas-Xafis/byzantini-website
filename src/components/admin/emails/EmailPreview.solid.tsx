import { createEffect, createSignal, on } from "solid-js";

/**
 * The email as it will arrive, in a frame without scripts. The frame is same-origin so that the page can redraw it in place
 * (it stays scrolled where it was) and open the part that is clicked. Without `onSelect` (a sent email) it only shows it.
 */
export default function EmailPreview(props: { html: string; selected?: number | null; onSelect?: (block: number | null) => void }) {
	let frame!: HTMLIFrameElement;
	const [loaded, setLoaded] = createSignal<Document>();

	createEffect(
		on([loaded, () => props.html, () => props.selected], ([doc, html, selected], before) => {
			if (!doc) return;
			if (html !== before?.[1] || doc !== before?.[0]) doc.documentElement.innerHTML = html.replace(/^[\s\S]*?<html[^>]*>|<\/html>[\s\S]*$/g, "");
			for (const part of doc.querySelectorAll<HTMLElement>("[data-block]")) {
				const on = part.dataset.block === String(selected);
				part.style.cssText = `cursor:pointer;border-radius:8px;${on ? "outline:2px dashed #9c1006;outline-offset:4px" : ""}`;
				if (on && selected !== before?.[2]) part.scrollIntoView({ block: "nearest" });
			}
		}),
	);

	return (
		<iframe
			ref={frame}
			title="Προεπισκόπηση του email"
			sandbox="allow-same-origin"
			srcdoc="<!doctype html><html></html>"
			class="h-[60dvh] min-h-40 w-full shrink rounded-lg border border-line bg-white xl:h-160"
			onLoad={() => {
				const doc = frame.contentDocument;
				if (!doc) return;
				doc.addEventListener("click", (e) => {
					e.preventDefault();
					const part = (e.target as Element).closest<HTMLElement>("[data-block]");
					if (part) props.onSelect?.(Number(part.dataset.block));
				});
				setLoaded(doc);
			}}
		/>
	);
}
