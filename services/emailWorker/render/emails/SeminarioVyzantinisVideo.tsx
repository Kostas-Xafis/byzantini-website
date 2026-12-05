import { Hr, Link, Text } from "@react-email/components";
import { SEMINAR_POSTER_URL, SEMINAR_VIDEO_FORM_URL } from "../assets";
import { CenteredImage } from "../parts/CenteredImage";
import { CtaButton } from "../parts/CtaButton";
import { EmailLayout, MailText } from "../parts/EmailLayout";
import { HighlightBox } from "../parts/HighlightBox";
import { IconList } from "../parts/IconList";
import { SCHOOL_CONTACT } from "../schoolContact";
import { COLORS, FONT_FAMILY } from "../theme";

export type SeminarioVyzantinisVideoProps = {
	/** Literal placeholder (e.g. "{{token}}") or a real unsubscribe token. */
	token: string;
};

/**
 * Μετά το Σεμινάριο Βυζαντινής Μουσικής της Τετάρτης 2 Δεκεμβρίου 2026: η βιντεοσκόπηση διατίθεται κατόπιν αιτήματος,
 * μέσω της φόρμας Google της Γραμματείας. Το κείμενο είναι της Διεύθυνσης· η αφίσα ξαναμπαίνει, inline και συνημμένη.
 */
export function SeminarioVyzantinisVideo({ token }: SeminarioVyzantinisVideoProps) {
	const secretariat = SCHOOL_CONTACT.emails.secretariat;
	return (
		<EmailLayout
			token={token}
			preview="Η βιντεοσκόπηση του Σεμιναρίου Βυζαντινής Μουσικής της 2ας Δεκεμβρίου διατίθεται κατόπιν αιτήματος, μέσω σύντομης φόρμας."
			badge="Βιντεοσκόπηση σεμιναρίου">
			<MailText>Αγαπητοί σπουδαστές και αγαπητές σπουδάστριες,</MailText>
			<MailText>
				όσοι επιθυμείτε να παρακολουθήσετε τη <b>βιντεοσκόπηση του Σεμιναρίου Βυζαντινής Μουσικής</b> που πραγματοποιήθηκε την{" "}
				<b>Τετάρτη 2 Δεκεμβρίου</b>, μπορείτε να την αιτηθείτε από τη Γραμματεία της Σχολής, συμπληρώνοντας μια σύντομη ηλεκτρονική φόρμα.
			</MailText>
			<Text
				style={{
					margin: "4px 0 14px",
					fontFamily: FONT_FAMILY,
					fontSize: 17,
					fontWeight: 700,
					color: COLORS.brand,
				}}>
				Συγκεκριμένα:
			</Text>
			<HighlightBox tone="brand">
				<IconList
					items={[
						{
							icon: "🎥",
							text: (
								<>
									<b>Για όσους δεν παρακολούθησαν το σεμινάριο:</b> όσοι δεν κατάφεραν να συμμετάσχουν, αλλά επιθυμούν να το παρακολουθήσουν
									εκ των υστέρων μέσω της βιντεοσκόπησης, μπορούν να υποβάλουν σχετικό αίτημα. Όσοι λάβουν το βίντεο και το παρακολουθήσουν θα
									έχουν επίσης τη δυνατότητα να λάβουν <b>βεβαίωση παρακολούθησης</b>.
								</>
							),
						},
						{
							icon: "✅",
							text: (
								<>
									<b>Για όσους παρακολούθησαν το σεμινάριο:</b> όσοι συμμετείχαν και επιθυμούν να λάβουν το βίντεο του σεμιναρίου μπορούν
									επίσης να υποβάλουν σχετικό αίτημα.
								</>
							),
						},
					]}
				/>
			</HighlightBox>
			<MailText>Τα αιτήματα συγκεντρώνονται από τη Γραμματεία μέσω της παρακάτω φόρμας:</MailText>
			<div style={{ textAlign: "center", margin: "8px 0 22px" }}>
				<CtaButton href={SEMINAR_VIDEO_FORM_URL}>Αίτηση για το βίντεο του σεμιναρίου</CtaButton>
			</div>
			<CenteredImage
				src={SEMINAR_POSTER_URL}
				alt="Αφίσα: Σεμινάριο Βυζαντινής Μουσικής, Τετάρτη 2 Δεκεμβρίου 2026"
				width={420}
				href={SEMINAR_POSTER_URL}
			/>
			<MailText>
				Για οποιαδήποτε απορία μπορείτε να επικοινωνήσετε με τη Γραμματεία στο{" "}
				<Link href={`mailto:${secretariat}`} style={{ color: COLORS.brand, fontWeight: 700 }}>
					{secretariat}
				</Link>
				.
			</MailText>
			<MailText style={{ color: COLORS.textMuted, fontSize: 15 }}>📎 Στο συνημμένο αρχείο θα βρείτε την αφίσα του σεμιναρίου.</MailText>
			<Hr style={{ margin: "22px 0 16px", borderColor: COLORS.border }} />
			<Text style={{ margin: "0 0 4px", textAlign: "right", fontFamily: FONT_FAMILY, fontSize: 15, color: COLORS.textMuted }}>Με εκτίμηση,</Text>
			<Text
				style={{
					margin: 0,
					textAlign: "right",
					fontFamily: FONT_FAMILY,
					fontSize: 14,
					fontWeight: 700,
					letterSpacing: 0.4,
					color: COLORS.textMuted,
				}}>
				Η Γραμματεία της Σχολής Βυζαντινής και Παραδοσιακής Μουσικής
			</Text>
		</EmailLayout>
	);
}
