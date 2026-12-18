/**
 * What the activity log records (client-safe: the «Ιστορικό ενεργειών» page uses the same table).
 *
 * Only the endpoints listed here are recorded — real changes made by a signed-in admin. Reads that travel
 * as POST (`getById`, `search`, `previewFees`, `PDF.generate`, …), sign-ins and the public forms are not.
 * To log a new route, add its endpoint key with a short Greek description.
 */
export const ACTIVITY_LABELS: Record<string, string> = {
	"Pupils.post": "Νέα εγγραφή μαθητή",
	"Pupils.create": "Προσθήκη μαθητή στο Μαθητολόγιο",
	"Pupils.update": "Επεξεργασία στοιχείων μαθητή",
	"Pupils.enroll": "Προσθήκη εγγραφής σε μαθητή",
	"Pupils.updateEnrollment": "Επεξεργασία εγγραφής",
	"Pupils.deleteEnrollments": "Διαγραφή εγγραφών",
	"Pupils.delete": "Διαγραφή μαθητή",
	"Pupils.settleYear": "Εξόφληση διδάκτρων έτους",

	"Payments.post": "Νέα οφειλή μαθητή",
	"Payments.updatePayment": "Ενημέρωση οφειλής μαθητή",
	"Payments.complete": "Εξόφληση οφειλής μαθητή",
	"Payments.delete": "Διαγραφή οφειλών μαθητών",
	"Payoffs.updateAmount": "Ενημέρωση οφειλής σχολής",
	"Payoffs.complete": "Εξόφληση οφειλής σχολής",

	"Books.post": "Νέο βιβλίο",
	"Books.updateQuantity": "Ενημέρωση αποθέματος βιβλίου",
	"Books.delete": "Διαγραφή βιβλίων",
	"Wholesalers.post": "Νέος χονδρέμπορος",
	"Wholesalers.delete": "Διαγραφή χονδρεμπόρων",

	"Teachers.post": "Νέος καθηγητής",
	"Teachers.update": "Επεξεργασία καθηγητή",
	"Teachers.fileUpload": "Ανέβασμα αρχείου καθηγητή",
	"Teachers.fileRename": "Μετονομασία αρχείου καθηγητή",
	"Teachers.fileDelete": "Διαγραφή αρχείου καθηγητή",
	"Teachers.delete": "Διαγραφή καθηγητών",
	"Teachers.markFormer": "Ορισμός καθηγητών ως πρώην",
	"ExamSheets.save": "Επεξεργασία δελτίου υποψηφίου",
	"ExamSheets.setIncluded": "Επιλογή υποψηφίων εξετάσεων",
	"ExamSheets.saveBatch": "Στοιχεία πρωτοκόλλου δελτίων υποψηφίων",
	"ExamSheets.saveDecisions": "Υπουργικές αποφάσεις και ημερομηνίες κατατακτηρίων",
	"Teachers.signatureUpload": "Ανέβασμα υπογραφής καθηγητή",
	"Teachers.signatureDelete": "Διαγραφή υπογραφής καθηγητή",
	"Teachers.signatureName": "Όνομα υπογραφής καθηγητή",
	"ExamSheets.saveDirector": "Ορισμός Διευθυντή στα δελτία",
	"ExamSheets.stampUpload": "Σφραγίδα δελτίων υποψηφίων",
	"ExamSheets.stampDelete": "Διαγραφή σφραγίδας δελτίων υποψηφίων",
	"Certificates.savePlacementDate": "Ημερομηνία κατατακτηρίων εξετάσεων",
	"Instruments.post": "Νέο όργανο",
	"Instruments.delete": "Διαγραφή οργάνων",

	"Locations.post": "Νέο παράρτημα",
	"Locations.update": "Επεξεργασία παραρτήματος",
	"Locations.fileUpload": "Ανέβασμα εικόνας παραρτήματος",
	"Locations.fileDelete": "Διαγραφή εικόνας παραρτήματος",
	"Locations.delete": "Διαγραφή παραρτημάτων",

	"Announcements.post": "Νέα ανακοίνωση",
	"Announcements.update": "Επεξεργασία ανακοίνωσης",
	"Announcements.delete": "Διαγραφή ανακοινώσεων",
	"Announcements.postImage": "Ανέβασμα εικόνας ανακοίνωσης",
	"Announcements.imagesDelete": "Διαγραφή εικόνων ανακοίνωσης",

	"FeeCatalog.create": "Νέα έκδοση καταλόγου διδάκτρων",
	"SettingsBackup.getDatabase": "Λήψη αντιγράφου ασφαλείας",

	"SysUsers.createRegisterLink": "Πρόσκληση νέου διαχειριστή",
	"SysUsers.resendInvite": "Επαναποστολή πρόσκλησης διαχειριστή",
	"SysUsers.revokeInvite": "Ακύρωση πρόσκλησης διαχειριστή",
	"SysUsers.setRole": "Αλλαγή ρόλου διαχειριστή",
	"SysUsers.delete": "Διαγραφή διαχειριστών",
	"Errors.delete": "Διαγραφή καταγεγραμμένων σφαλμάτων",
	"InterestDeclarations.delete": "Διαγραφή δηλώσεων ενδιαφέροντος",
	"Authentication.changePassword": "Αλλαγή κωδικού",
	"Authentication.unlinkProvider": "Αποσύνδεση λογαριασμού εισόδου",
	"Authentication.revokeSession": "Αποσύνδεση συσκευής",
	"Authentication.revokeOtherSessions": "Αποσύνδεση άλλων συσκευών",

	"GoogleContacts.connect": "Σύνδεση λογαριασμού Google για τις επαφές",
	"GoogleContacts.disconnect": "Αποσύνδεση λογαριασμού Google των επαφών",
	"GoogleContacts.apply": "Συγχρονισμός επαφών Google",

	"ExamMinutes.save": "Αποθήκευση πρακτικού εξετάσεων",
	"ExamMinutes.delete": "Διαγραφή πρακτικού εξετάσεων",
	"Degrees.save": "Επεξεργασία τίτλου σπουδών (πτυχίο, δίπλωμα)",
	"Degrees.number": "Αρίθμηση τίτλων σπουδών",
	"Documents.email": "Αποστολή εγγράφου με email",

	"EmailCampaigns.send": "Αποστολή μαζικού email",
	"EmailCampaigns.action": "Παύση, συνέχιση ή ακύρωση μαζικού email",
	"EmailCampaigns.delete": "Διαγραφή πρόχειρου email",
	"EmailCampaigns.optoutAdd": "Προσθήκη στη λίστα «δεν λαμβάνουν email»",
	"EmailCampaigns.optoutDelete": "Αφαίρεση από τη λίστα «δεν λαμβάνουν email»",
	"EmailCampaigns.viberPost": "Δημοσίευση στο Viber",
	"EmailCampaigns.saveLimits": "Αλλαγή ορίων αποστολής email",
	"ViberChannels.connect": "Σύνδεση καναλιού Viber",
	"ViberChannels.disconnect": "Αποσύνδεση καναλιού Viber",

	"TeacherRanks.save": "Βαθμίδες και αποφάσεις διδάσκοντα",
	"TeacherRanks.promote": "Αναδιαβάθμιση διδασκόντων σε Καθηγητές",
};

/** The page's category filter: endpoint group → Greek name. */
export const ACTIVITY_GROUPS: Record<string, string> = {
	Pupils: "Μαθητολόγιο",
	Payments: "Οφειλές μαθητών",
	Payoffs: "Οφειλές σχολής",
	Books: "Βιβλία",
	Wholesalers: "Βιβλία",
	Teachers: "Καθηγητές",
	Instruments: "Καθηγητές",
	Locations: "Παραρτήματα",
	Announcements: "Ανακοινώσεις",
	FeeCatalog: "Δίδακτρα",
	SettingsBackup: "Αντίγραφα ασφαλείας",
	SysUsers: "Διαχειριστές",
	Authentication: "Διαχειριστές",
	Errors: "Σφάλματα",
	GoogleContacts: "Επαφές Google",
	InterestDeclarations: "Δηλώσεις ενδιαφέροντος",
	Certificates: "Έγγραφα Σχολής",
	Documents: "Έγγραφα Σχολής",
	ExamMinutes: "Έγγραφα Σχολής",
	ExamSheets: "Έγγραφα Σχολής",
	Degrees: "Έγγραφα Σχολής",
	EmailCampaigns: "Μαζικά email",
	ViberChannels: "Μαζικά email",
	TeacherRanks: "Καθηγητές",
};

/** Endpoint groups behind one category name (e.g. «Βιβλία» → Books, Wholesalers). */
export const groupsOfCategory = (category: string) =>
	Object.entries(ACTIVITY_GROUPS)
		.filter(([, name]) => name === category)
		.map(([group]) => group);
