import { Link } from "@react-email/components";
import { CtaButton } from "../parts/CtaButton";
import { EmailLayout, MailText } from "../parts/EmailLayout";
import { COLORS } from "../theme";

export type NewsletterConfirmProps = {
	/** Literal placeholder (e.g. "{{link}}") or the real 7-day confirmation URL. */
	link: string;
};

/**
 * Επιβεβαίωση εγγραφής στη λίστα ενημερώσεων: the double opt-in email of the site's newsletter page
 * (site: `EmailSubscriptions.emailSubscribe`). The address joins the list only once its owner opens the link,
 * so this one has no unsubscribe footer: there is nothing to unsubscribe from yet.
 */
export function NewsletterConfirm({ link }: NewsletterConfirmProps) {
	return (
		<EmailLayout preview="Επιβεβαιώστε τη διεύθυνσή σας για να λαμβάνετε τα νέα της Σχολής. Ο σύνδεσμος ισχύει για 7 ημέρες.">
			<MailText>Χαίρετε,</MailText>
			<MailText>λάβαμε αίτημα εγγραφής αυτής της διεύθυνσης στη λίστα ενημερώσεων της Σχολής Βυζαντινής και Παραδοσιακής Μουσικής.</MailText>
			<MailText>Για να λαμβάνετε τα νέα και τις ανακοινώσεις μας, επιβεβαιώστε την εγγραφή σας:</MailText>
			<MailText style={{ textAlign: "center" }}>
				<CtaButton href={link}>Επιβεβαίωση εγγραφής</CtaButton>
			</MailText>
			<MailText>Αν ο παραπάνω σύνδεσμος δεν λειτουργεί, αντιγράψτε τον στην μπάρα του browser:</MailText>
			<MailText>
				<Link href={link} style={{ color: COLORS.brand, fontWeight: "bold", wordBreak: "break-all" }}>
					{link}
				</Link>
			</MailText>
			<MailText style={{ fontSize: 15, color: COLORS.textMuted }}>
				Ο σύνδεσμος ισχύει για 7 ημέρες. Αν δεν ζητήσατε εσείς την εγγραφή, αγνοήστε αυτό το μήνυμα: η διεύθυνσή σας δεν θα προστεθεί στη λίστα και δεν
				θα λάβετε άλλα μηνύματα.
			</MailText>
			<MailText>Εκ της Γραμματείας.</MailText>
		</EmailLayout>
	);
}
