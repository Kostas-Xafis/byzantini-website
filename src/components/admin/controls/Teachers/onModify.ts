import type { SimpleTeacher as Teachers } from "@_types/entities";
import type { CacheMutationsReturnType } from "@hooks/useCacheMutations.solid";
import { FileHandler } from "@lib/fileHandling.client";
import { API, type APIResponse } from "@routes/index.client";
import { type ExtendedFormData } from "@utilities/forms";
import { createMemo } from "solid-js";
import { InputFields } from "../../../input/Input.solid";
import { createAlert, pushAlert } from "../../Alert.solid";
import { ActionEnum, ActionIcon, type EmptyAction } from "../../table/TableControlTypes";
import type { Action } from "../../table/TableControls.solid";
import {
	PREFIX,
	TeachersInputs,
	class_types,
	cvPreview,
	fileDelete,
	fileUpload,
	picturePreview,
	signaturePreview,
	signatureSave,
	type APIHook,
	type TeacherJoins,
	type TeachersMetadata,
} from "./helpers";

export const onModify = function (hydrate: CacheMutationsReturnType, store: Partial<APIResponse>, selectedItems: number[], apiHook: APIHook) {
	return createMemo((): Action | EmptyAction => {
		const modifyModal = {
			type: ActionEnum.MODIFY,
			icon: ActionIcon.MODIFY,
		};
		const teachers = store[API.Teachers.get];
		if (!teachers || selectedItems.length !== 1) return modifyModal;

		const teacher = teachers.find((p) => p.id === selectedItems[0]);
		const classList = store[API.Teachers.getClasses];
		const locations = store[API.Locations.get];
		const locationsList = store[API.Teachers.getLocations];
		const instruments = store[API.Instruments.get];
		const teacherInstruments = store[API.Teachers.getInstruments];
		if (!teacher || !classList || !locations || !locationsList || !instruments || !teacherInstruments) return modifyModal;

		const submit = async function (fd: ExtendedFormData<Teachers & TeacherJoins & { signature_name: string }>, form?: HTMLFormElement) {
			if (!form) return;
			const classes = fd.multiSelect("teacherClasses", "number", { single: false });
			const data: Teachers & TeacherJoins = {
				id: teacher.id,
				fullname: fd.string("fullname"),
				amka: fd.string("amka", ""),
				email: fd.string("email"),
				telephone: fd.string("telephone"),
				linktree: fd.string("linktree"),
				bio: fd.string("bio", ""),
				gender: fd.multiSelect("gender", "number", { single: true }) ? "F" : "M",
				title: fd.multiSelect("title", "number", { single: true }) as 0 | 1 | 2,
				visible: fd.multiSelect("visible", "boolean", { single: true }),
				online: fd.multiSelect("online", "boolean", { single: true }),
				former: fd.multiSelect("former", "boolean", { single: true }),
				teacherClasses: classes,
				teacherInstruments: classes
					.map((c) => {
						return fd.multiSelect((c === 1 ? "teacherInstrumentsTraditional" : c === 2 ? "teacherInstrumentsEuropean" : "") as any, "number");
					})
					.flat() as number[],
				teacherLocations: fd.multiSelect("teacherLocations", "number", {
					single: false,
				}),
				priorities: fd.getByName("priority", "number", {
					cmp: "startsWith",
					single: false,
				}),
				registrations_number: fd.getByName("ae-", "string", {
					cmp: "startsWith",
					single: false,
				}),
			};
			const res = await apiHook(API.Teachers.update, { RequestObject: data });
			if (!("data" in res ? res.data : res.message)) return;

			const pictureHandler = FileHandler.getHandler<TeachersMetadata>(PREFIX + modifyModal.type + "picture");
			const cvHandler = FileHandler.getHandler<TeachersMetadata>(PREFIX + modifyModal.type + "cv");
			pictureHandler.setMetadata({ teacher_id: teacher.id, type: "picture" });
			cvHandler.setMetadata({ teacher_id: teacher.id, type: "cv" });

			await Promise.all([fileDelete(pictureHandler, apiHook), fileDelete(cvHandler, apiHook)]);
			await Promise.all([fileUpload(pictureHandler, apiHook), fileUpload(cvHandler, apiHook)]);
			const signatureHandler = FileHandler.getHandler<TeachersMetadata>(PREFIX + modifyModal.type + "signature");
			signatureHandler.setMetadata({ teacher_id: teacher.id, type: "signature" });
			await signatureSave(signatureHandler, teacher.id, fd.string("signature_name", "").trim(), teacher.signature_name ?? "", apiHook);

			if (teacher.fullname !== data.fullname) {
				await apiHook(API.Teachers.fileRename, { UrlArgs: { id: teacher.id } });
			}

			hydrate({
				action: ActionEnum.MODIFY,
				id: teacher.id,
				isMultiple: false,
			});
			pushAlert(createAlert("success", "Επιτυχής ενημέρωση καθηγητή"));
		};
		return {
			inputs: new InputFields(TeachersInputs(class_types, locations, instruments, teacher, classList, locationsList, teacherInstruments))
				.fill((field, key) => {
					if (key === "picture") {
						const metadata = { teacher_id: teacher.id, type: "picture" };
						field.metadata = metadata;
						field.filePreview = picturePreview as any;
						if (teacher.picture) {
							field.value = [teacher.picture, metadata];
						}
					} else if (key === "cv") {
						const metadata = { teacher_id: teacher.id, type: "cv" };
						field.metadata = metadata;
						field.filePreview = cvPreview as any;
						if (teacher.cv) {
							field.value = [teacher.cv, metadata];
						}
					} else if (key === "signature") {
						const metadata = { teacher_id: teacher.id, type: "signature" };
						field.metadata = metadata;
						field.filePreview = signaturePreview as any;
						if (teacher.signature) {
							field.value = [teacher.signature, metadata];
						}
					} else if (key in teacher) {
						//@ts-ignore
						field.value = teacher[key];
					}
				})
				.omit(["id"])
				.getInputs(),
			onSubmit: submit,
			submitText: "Ενημέρωση",
			headerText: "Επεξεργασία Καθηγητή",
			...modifyModal,
		};
	});
};
