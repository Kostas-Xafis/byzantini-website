import { Text } from "@react-email/components";
import type { ReactNode } from "react";
import { EmailLayout, MailText } from "../parts/EmailLayout";
import { HighlightBox } from "../parts/HighlightBox";
import { COLORS, FONT_FAMILY } from "../theme";

/**
 * Έγγραφο ενός μαθητή ως συνημμένο PDF: one template per document the dashboard can email (site: `Documents.email`,
 * lib/documents/email.ts lists the same kinds). The site sets the department's inbox as reply-to, so an answer reaches
 * the secretariat. No unsubscribe footer: it is the recipient's own document, not a newsletter.
 */
export type StudentDocumentKind = "study" | "placement" | "degree_certificate" | "degree" | "exam_sheet";

export type StudentDocumentProps = {
	kind: StudentDocumentKind;
	student: string;
	am: string;
	department: string;
	school_year: string;
	/** «Πτυχίο» / «Δίπλωμα» (titles), «Πτυχιακές» / «Διπλωματικές» (candidate sheet). */
	exam: string;
	/** The secretariat's own words: "" or a text that starts with a blank line (it continues the first paragraph). */
	message: string;
};

type Copy = { badge: string; preview: string; intro: string; after?: string; rows: (p: StudentDocumentProps) => [label: string, value: string][] };

const COPY: Record<StudentDocumentKind, Copy> = {
	study: {
		badge: "Βεβαίωση σπουδών",
		preview: "Η βεβαίωση σπουδών από τη Σχολή, συνημμένη σε μορφή PDF.",
		intro: "σας στέλνουμε συνημμένη, σε μορφή PDF, τη βεβαίωση σπουδών από τη Σχολή μας.",
		after: "Η βεβαίωση εκδόθηκε από τα στοιχεία του Μαθητολογίου της Σχολής.",
		rows: () => [],
	},
	placement: {
		badge: "Βεβαίωση κατάταξης",
		preview: "Η βεβαίωση κατάταξης από τις κατατακτήριες εξετάσεις της Σχολής, συνημμένη σε μορφή PDF.",
		intro: "σας στέλνουμε συνημμένη, σε μορφή PDF, τη βεβαίωση κατάταξης από τις κατατακτήριες εξετάσεις της Σχολής μας.",
		rows: (p) => [["Σχολικό έτος", p.school_year]],
	},
	degree_certificate: {
		badge: "Βεβαίωση πτυχίου",
		preview: "Η βεβαίωση για τον τίτλο σπουδών σας, συνημμένη σε μορφή PDF.",
		intro: "σας στέλνουμε συνημμένη, σε μορφή PDF, τη βεβαίωση για τον τίτλο σπουδών από τη Σχολή μας.",
		after: "Η βεβαίωση εκδίδεται για το διάστημα μέχρι να επιστρέψει ο τίτλος θεωρημένος από το Υπουργείο.",
		rows: (p) => [
			["Τίτλος", p.exam],
			["Σχολικό έτος", p.school_year],
		],
	},
	degree: {
		badge: "Τίτλος σπουδών",
		preview: "Αντίγραφο του τίτλου σπουδών από τη Σχολή, συνημμένο σε μορφή PDF.",
		intro: "σας στέλνουμε συνημμένο, σε μορφή PDF, αντίγραφο του τίτλου σπουδών από τη Σχολή μας.",
		after: "Το αντίγραφο είναι για ενημέρωσή σας. Επίσημος τίτλος είναι το πρωτότυπο, με τις υπογραφές και τη σφραγίδα, που παραλαμβάνετε από τη Γραμματεία.",
		rows: (p) => [
			["Τίτλος", p.exam],
			["Σχολικό έτος", p.school_year],
		],
	},
	exam_sheet: {
		badge: "Δελτίο Υποψηφίου",
		preview: "Το Δελτίο Υποψηφίου για τις εξετάσεις της Σχολής, συνημμένο σε μορφή PDF.",
		intro: "σας στέλνουμε συνημμένο, σε μορφή PDF, το Δελτίο Υποψηφίου για τις εξετάσεις της Σχολής μας.",
		rows: (p) => [
			["Εξετάσεις", p.exam],
			["Σχολικό έτος", p.school_year],
		],
	},
};

const rowStyle = { margin: "2px 0", fontFamily: FONT_FAMILY, fontSize: 16, lineHeight: 1.6, color: COLORS.text } as const;

function Row({ label, children }: { label: string; children: ReactNode }) {
	return (
		<Text style={rowStyle}>
			<span style={{ color: COLORS.textMuted }}>{label}:</span> <b>{children}</b>
		</Text>
	);
}

export function StudentDocument(props: StudentDocumentProps) {
	const copy = COPY[props.kind];
	return (
		<EmailLayout preview={copy.preview} badge={copy.badge}>
			<MailText>Χαίρετε,</MailText>
			<MailText>
				{copy.intro}
				{/* pre-wrap on the span only: the pretty-printed whitespace around it must not show. */}
				<span style={{ whiteSpace: "pre-wrap" }}>{props.message}</span>
			</MailText>
			<HighlightBox tone="neutral" title="Στοιχεία εγγράφου" style={{ borderLeft: `4px solid ${COLORS.brand}` }}>
				<Row label="Ονοματεπώνυμο">{props.student}</Row>
				<Row label="Αριθμός Μητρώου Μαθητού">{props.am}</Row>
				<Row label="Τμήμα">{props.department}</Row>
				{copy.rows(props).map(([label, value]) => (
					<Row key={label} label={label}>
						{value}
					</Row>
				))}
			</HighlightBox>
			{copy.after && <MailText>{copy.after}</MailText>}
			<MailText>
				Ελέγξτε τα στοιχεία του εγγράφου. Αν κάτι δεν είναι σωστό ή χρειάζεστε κάτι άλλο, απαντήστε σε αυτό το email: η απάντησή σας πηγαίνει στη
				Γραμματεία.
			</MailText>
			<MailText style={{ fontSize: 14, color: COLORS.textMuted }}>
				Το έγγραφο περιέχει προσωπικά στοιχεία. Αν λάβατε αυτό το μήνυμα κατά λάθος, διαγράψτε το και ενημερώστε μας.
			</MailText>
			<MailText>Εκ της Γραμματείας.</MailText>
		</EmailLayout>
	);
}
