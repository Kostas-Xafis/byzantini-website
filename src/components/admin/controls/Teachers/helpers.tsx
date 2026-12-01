import type { ClassType, Teachers as FullTeachers, Instruments, Locations, TeacherClasses, TeacherInstruments, TeacherLocations } from "@_types/entities";
import type { APIClient } from "@hooks/useAPIClient.solid";
import { filePreviewImage } from "@components/input/filePreview";
import { FileHandler, FileProxy } from "@lib/fileHandling.client";
import { API } from "@routes/index.client";
import { type Props as InputProps } from "../../../input/Input.solid";
import { createComponent } from "solid-js";
import { TeacherBioField } from "./TeacherBioField.solid";

export type TeachersMetadata = { teacher_id: number; type: "cv" | "picture" | "signature" };

export type TeacherJoins = {
	teacherClasses: number[];
	teacherInstruments: number[];
	teacherLocations: number[];
	priorities: number[];
	registrations_number: string[];
};

export type APIHook = APIClient;

type ExtraInputs =
	| "teacherClasses"
	| "teacherLocations"
	| "teacherInstrumentsTraditional"
	| "teacherInstrumentsEuropean"
	| "priority_byz"
	| "priority_par"
	| "priority_eur"
	| "ae_byz"
	| "ae_par"
	| "ae_eur";
export const TeachersInputs = (
	class_types: ClassType[],
	locations: Locations[],
	instruments: Instruments[],
	teacher?: FullTeachers,
	classList?: TeacherClasses[],
	locationsList?: TeacherLocations[],
	instrumentsList?: TeacherInstruments[],
): Record<keyof FullTeachers | ExtraInputs, InputProps> => {
	const teacherClasses = classList?.filter((c) => c.teacher_id === teacher?.id) || [];
	const teacherPriorities = teacherClasses.map((c) => {
		return { priority: c.priority, class_id: c.class_id };
	});
	const teacherRegNumber = teacherClasses.map((c) => {
		return {
			registration_number: c.registration_number,
			class_id: c.class_id,
		};
	});
	const multiselectClasses = class_types?.map((ct) => {
		let c = teacherClasses && teacherClasses.find((t) => t.class_id === ct.id);
		return { value: ct.id, label: ct.name, selected: !!c };
	});

	const teacherLocations = locationsList?.filter((l) => l.teacher_id === teacher?.id) || [];
	const multiselectLocations = locations?.map((l) => {
		let c = teacherLocations && teacherLocations.find((t) => t.location_id === l.id);
		return { value: l.id, label: l.name, selected: !!c };
	});

	const teacherInstruments = instrumentsList?.filter((i) => i.teacher_id === teacher?.id) || [];

	const multiselectInstrumentsTraditional = instruments
		?.filter((i) => i.type === "par")
		.map((i) => {
			let c = teacherInstruments && teacherInstruments.find((t) => t.instrument_id === i.id);
			return { value: i.id, label: i.name, selected: !!c };
		});
	const multiselectInstrumentsEuropean = instruments
		?.filter((i) => i.type === "eur")
		.map((i) => {
			let c = teacherInstruments && teacherInstruments.find((t) => t.instrument_id === i.id);
			return { value: i.id, label: i.name, selected: !!c };
		});
	const fields: Record<keyof FullTeachers | ExtraInputs, InputProps> = {
		// Not shown: nothing reads it from the form.
		id: {
			name: "id",
			label: "Id",
			type: "hidden",
		},
		fullname: {
			name: "fullname",
			label: "Ονοματεπώνυμο",
			type: "text",
			icon: "user",
		},
		amka: {
			name: "amka",
			label: "ΑΜΚΑ",
			type: "text",
			icon: "id-card",
		},
		email: {
			name: "email",
			label: "Email",
			type: "email",
			icon: "mail",
		},
		telephone: {
			name: "telephone",
			label: "Τηλέφωνο",
			type: "text",
			icon: "phone",
		},
		gender: {
			name: "gender",
			label: "Φύλο",
			type: "multiselect",
			icon: "gender",
			multiselectOnce: true,
			multiselectList: [
				{ value: 0, label: "Άρρεν", selected: teacher?.gender === "M" },
				{ value: 1, label: "Θήλυ", selected: teacher?.gender === "F" },
			],
		},
		title: {
			name: "title",
			label: "Τίτλος",
			type: "multiselect",
			multiselectList: ["Καθηγητής", "Δάσκαλος", "Επιμελητής"].map((t, i) => {
				return {
					value: i,
					label: t,
					selected: teacher?.title === i,
				};
			}),
			multiselectOnce: true,
			icon: "student",
		},
		ae_byz: {
			name: "ae-byz",
			label: "Αρ.Έγκρισης Βυζαντινής",
			type: "text",
			icon: "id-card",
			value: teacherRegNumber.find((p) => p.class_id === 0)?.registration_number || "",
		},
		ae_par: {
			name: "ae-par",
			label: "Αρ.Έγκρισης Παραδοσιακής",
			type: "text",
			icon: "id-card",
			value: teacherRegNumber.find((p) => p.class_id === 1)?.registration_number || "",
		},
		ae_eur: {
			name: "ae-eur",
			label: "Αρ.Έγκρισης Ευρωπαϊκής",
			type: "text",
			icon: "id-card",
			value: teacherRegNumber.find((p) => p.class_id === 2)?.registration_number || "",
		},
		priority_byz: {
			name: "priority_byz",
			label: "Προτεραιότητα Βυζαντινής",
			type: "number",
			icon: "sort-numeric",
			value: teacherPriorities.find((p) => p.class_id === 0)?.priority || "",
			minmax: [1, 1000],
		},
		priority_par: {
			name: "priority_par",
			label: "Προτεραιότητα Παραδοσιακής",
			type: "number",
			icon: "sort-numeric",
			value: teacherPriorities.find((p) => p.class_id === 1)?.priority || "",
			minmax: [1, 1000],
		},
		priority_eur: {
			name: "priority_eur",
			label: "Προτεραιότητα Ευρωπαϊκής",
			type: "number",
			icon: "sort-numeric",
			value: teacherPriorities.find((p) => p.class_id === 2)?.priority || "",
			minmax: [1, 1000],
		},
		picture: {
			name: "picture",
			label: "Φωτογραφία",
			type: "file",
			icon: "file-image",
			fileExtension: "image/*",
			value: teacher?.picture || undefined,
		},
		cv: {
			name: "cv",
			label: "Βιογραφικό",
			type: "file",
			icon: "file-pdf",
			fileExtension: ".pdf",
			value: teacher?.cv || undefined,
		},
		signature: {
			name: "signature",
			label: "Υπογραφή",
			type: "file",
			icon: "feather",
			fileExtension: "image/png,image/jpeg,image/webp",
			value: teacher?.signature || undefined,
		},
		signature_name: {
			name: "signature_name",
			label: "Όνομα υπογραφής",
			type: "text",
			icon: "feather",
			value: teacher?.signature_name || "",
		},
		linktree: {
			name: "linktree",
			label: "Σύνδεσμος",
			type: "text",
			icon: "link",
		},
		bio: {
			name: "bio",
			label: "Σύντομο βιογραφικό",
			type: "custom",
			render: () => createComponent(TeacherBioField, { value: teacher?.bio }),
		},
		visible: {
			name: "visible",
			label: "Εμφάνιση",
			type: "multiselect",
			icon: "eye",
			multiselectList: [
				{ value: 1, label: "Ναι", selected: !!teacher?.visible },
				{ value: 0, label: "Όχι", selected: !teacher?.visible },
			],
			multiselectOnce: true,
		},
		online: {
			name: "online",
			label: "Ηλεκτρ. Μάθημα",
			type: "multiselect",
			icon: "laptop",
			multiselectList: [
				{ value: 1, label: "Ναι", selected: !!teacher?.online },
				{ value: 0, label: "Όχι", selected: !teacher?.online },
			],
			multiselectOnce: true,
		},
		former: {
			name: "former",
			label: "Πρώην διδάσκων",
			type: "multiselect",
			icon: "history",
			multiselectList: [
				{ value: 1, label: "Ναι", selected: !!teacher?.former },
				{ value: 0, label: "Όχι", selected: !teacher?.former },
			],
			multiselectOnce: true,
		},
		teacherLocations: {
			name: "teacherLocations",
			label: "Τοποθεσίες",
			type: "multiselect",
			icon: "map",
			multiselectList: multiselectLocations,
		},
		teacherClasses: {
			name: "teacherClasses",
			label: "Μαθήματα",
			type: "multiselect",
			icon: "teacher",
			multiselectList: multiselectClasses,
		},
		teacherInstrumentsTraditional: {
			name: "teacherInstrumentsTraditional",
			label: "Παραδοσιακή Μουσική",
			type: "multiselect",
			icon: "guitar",
			multiselectList: multiselectInstrumentsTraditional,
		},
		teacherInstrumentsEuropean: {
			name: "teacherInstrumentsEuropean",
			label: "Ευρωπαϊκή Μουσική",
			type: "multiselect",
			icon: "guitar",
			multiselectList: multiselectInstrumentsEuropean,
		},
	};
	// The modal shows the fields in this order, under these headings. The department fields line up in columns
	// (Βυζαντινή · Παραδοσιακή · Ευρωπαϊκή).
	const layout: [section: string, keys: (keyof typeof fields)[]][] = [
		["", ["id"]],
		["Στοιχεία", ["fullname", "email", "telephone", "amka", "title", "gender"]],
		[
			"Τμήματα",
			[
				"teacherClasses",
				"teacherInstrumentsTraditional",
				"teacherInstrumentsEuropean",
				"ae_byz",
				"ae_par",
				"ae_eur",
				"priority_byz",
				"priority_par",
				"priority_eur",
				"teacherLocations",
			],
		],
		["Ιστοσελίδα", ["visible", "online", "former", "picture", "cv", "linktree", "bio"]],
		["Υπογραφή στα Δελτία Υποψηφίων", ["signature", "signature_name"]],
	];
	return Object.fromEntries(
		layout.flatMap(([section, keys]) => keys.map((key) => [key, { ...fields[key], section: section || undefined }])),
	) as typeof fields;
};

export const class_types = [
	{ id: 0, name: "Βυζαντινή Μουσική" },
	{ id: 1, name: "Παραδοσιακή Μουσική" },
	{ id: 2, name: "Ευρωπαϊκή Μουσική" },
];

export const fileUpload = async (fileHandler: FileHandler<TeachersMetadata>, apiHook: APIHook) => {
	const newFile = fileHandler.getNewFiles().at(0);
	if (!newFile) return;
	const id = newFile.getMetadata().teacher_id;
	return apiHook(API.Teachers.fileUpload, {
		RequestObject: await fileHandler.fileToBlob(0),
		UrlArgs: { id },
	});
};
/** Deletes a REMOVED stored file. A replaced one is left to `fileUpload` (the route deletes it once the new file is stored). */
export const fileDelete = (fileHandler: FileHandler<TeachersMetadata>, apiHook: APIHook) => {
	const deletedFile = fileHandler.getRemovedFiles().at(0);
	if (!deletedFile) {
		return;
	}
	const { teacher_id, type } = deletedFile.getMetadata();
	// Only the photo and the CV: the signature has its own route (`signatureSave`).
	if (type === "signature") return;
	return apiHook(API.Teachers.fileDelete, {
		RequestObject: {
			id: teacher_id,
			type: type,
		},
	});
};

/**
 * A stored signature is private: it loads through the signed-in `Teachers.signature` route, never a public URL. The
 * route is cached for an hour, so the file name (new on every upload) is in the URL, as on the sheets.
 */
export function signaturePreview(file: FileProxy<TeachersMetadata>) {
	return filePreviewImage(file, (f) => `/api/teachers/signature/${f.getMetadata().teacher_id}?v=${encodeURIComponent(f.getName())}`, {
		alt: "Υπογραφή",
		contain: true,
	});
}

/**
 * Saves the form's signature: a removed one is deleted, a new one uploaded (the route replaces the old file), and the
 * printed name stored when it changed.
 */
export async function signatureSave(handler: FileHandler<TeachersMetadata>, teacherId: number, name: string, previousName: string, apiHook: APIHook) {
	const added = handler.getNewFiles().at(0);
	if (added) await apiHook(API.Teachers.signatureUpload, { RequestObject: await handler.fileToBlob(0), UrlArgs: { id: teacherId } });
	else if (handler.getRemovedFiles().at(0)) await apiHook(API.Teachers.signatureDelete, { UrlArgs: { id: teacherId } });
	if (name !== previousName) await apiHook(API.Teachers.signatureName, { RequestObject: { id: teacherId, signature_name: name } });
}

export function picturePreview(file: FileProxy<TeachersMetadata>) {
	return filePreviewImage(file, (f) => `/kathigites/picture/${f.getName()}`, { alt: "Φωτογραφία", top: true });
}
// The first page of the CV (a stored CV is fetched from its public URL and rendered too).
export function cvPreview(file: FileProxy<TeachersMetadata>) {
	return filePreviewImage(file, (f) => `/kathigites/cv/${f.getName()}`, { alt: "Βιογραφικό", top: true });
}

export const PREFIX = "teachers";
export const INSTRUMENTS_PREFIX = "instruments";
