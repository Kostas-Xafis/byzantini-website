import { z_PublicTeacher, z_TeacherClassesResponse, z_TeacherInstruments, z_TeacherLocations, z_Teachers } from "@lib/api/schemas";
import { Random as R } from "@lib/random.ts";
import { type APIResponse } from "@lib/routes/index.client.ts";
import { expect, test } from "bun:test";
import { z } from "astro/zod";
import { fileBaseName } from "@lib/bucket/fileNames";
import { expectBody, fetchBucketFile, getJson, testEnv, useTestAPI } from "../testHelpers.ts";

const areBuffersEqual = (first: ArrayBuffer, second: ArrayBuffer) => {
	const firstView = new Uint8Array(first);
	const secondView = new Uint8Array(second);
	if (firstView.length !== secondView.length) return false;
	for (let i = 0; i < firstView.length; i++) {
		if (firstView[i] !== secondView[i]) return false;
	}
	return true;
};

function teachersTest() {
	const teacher = {
		fullname: "John Doe",
		amka: R.string(11, "0-9"),
		email: R.email(),
		telephone: R.string(10, "0-9"),
		linktree: "http://linktree.com/johndoe",
		gender: R.item(["M", "F"]) as "M" | "F",
		title: R.int(0, 2) as 0 | 1 | 2,
		visible: R.boolean(),
		online: R.boolean(),
		teacherClasses: R.uniqueArray(R.int(1, 2), () => R.int(0, 2)),
		priorities: [1, 2],
		registrations_number: ["10", "20"],
		teacherLocations: R.uniqueArray(R.int(1, 5), () => R.int(3, 15)),
		teacherInstruments: [1, 2],
	};
	let newTeacherId: number | null;

	test("--teachers-- #1", async () => {
		const res = await useTestAPI("Teachers.post", {
			RequestObject: teacher,
		});

		const json = await getJson<APIResponse["Teachers.post"]>(res);
		expectBody(json, z.object({ insertId: z.number() }));

		newTeacherId = json.data.insertId;
	});
	test("--teachers-- #2", async () => {
		const pdfBlob = Bun.file("./notAssets/pdf_templates/byz_template.pdf");
		const expectedBuffer = await pdfBlob.arrayBuffer();
		const res = await useTestAPI("Teachers.fileUpload", {
			UrlArgs: { id: newTeacherId as number },
			RequestObject: pdfBlob,
		});

		const json = await getJson<APIResponse["Teachers.fileUpload"]>(res);
		expectBody(json, "Pdf uploaded successfully");

		const teacherRes = await useTestAPI("Teachers.getById", {
			RequestObject: [newTeacherId as number],
		});
		const teacherJson = await getJson<APIResponse["Teachers.getById"]>(teacherRes);
		expectBody(teacherJson, z_Teachers);

		if (!teacherJson.data || teacherJson.data.cv == null) {
			throw new Error("Teacher CV was not saved after upload");
		}

		const uploadedFile = await fetchBucketFile(`kathigites/cv/${teacherJson.data.cv}`, { asAdmin: true });
		if (uploadedFile == null) {
			throw new Error("Uploaded teacher CV file was not found in bucket");
		}

		if (!areBuffersEqual(expectedBuffer, uploadedFile)) {
			throw new Error("Uploaded teacher CV content does not match the source file");
		}
	});
	test("--teachers-- #2b uploads refuse SVG and oversized files", async () => {
		const svg = new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], { type: "image/svg+xml" });
		expect((await useTestAPI("Teachers.fileUpload", { UrlArgs: { id: newTeacherId as number }, RequestObject: svg })).status).toBe(415);
		const huge = new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: "image/png" });
		expect((await useTestAPI("Teachers.fileUpload", { UrlArgs: { id: newTeacherId as number }, RequestObject: huge })).status).toBe(413);
	});
	test("--teachers-- #2c a re-upload gets a new versioned name and replaces the previous file", async () => {
		const cvOf = async () =>
			(await getJson<APIResponse["Teachers.getById"]>(await useTestAPI("Teachers.getById", { RequestObject: [newTeacherId as number] }))).data.cv;
		const first = await cvOf();
		expect(first).toMatch(/^John Doe-[0-9a-z]{8}\.pdf$/);
		await Bun.sleep(5);

		const res = await useTestAPI("Teachers.fileUpload", {
			UrlArgs: { id: newTeacherId as number },
			RequestObject: Bun.file("./notAssets/pdf_templates/byz_template.pdf"),
		});
		expectBody(await getJson<APIResponse["Teachers.fileUpload"]>(res), "Pdf uploaded successfully");

		const second = await cvOf();
		expect(second).not.toBe(first);
		expect(fileBaseName(second as string)).toBe("John Doe");
		expect(await fetchBucketFile(`kathigites/cv/${second}`, { asAdmin: true })).not.toBeNull();
		expect(await fetchBucketFile(`kathigites/cv/${first}`, { asAdmin: true })).toBeNull();
	});
	test("--teachers-- #3", async () => {
		const res = await useTestAPI("Teachers.fileRename", {
			UrlArgs: { id: newTeacherId as number },
		});

		const json = await getJson<APIResponse["Teachers.fileRename"]>(res);
		expectBody(json, "Files renamed successfully");
	});
	test("--teachers-- #3b a renamed teacher's files follow the new name", async () => {
		const cvOf = async () =>
			(await getJson<APIResponse["Teachers.getById"]>(await useTestAPI("Teachers.getById", { RequestObject: [newTeacherId as number] }))).data.cv;
		const before = await cvOf();
		const update = await useTestAPI("Teachers.update", { RequestObject: { ...teacher, id: newTeacherId as number, fullname: "Jane Doe" } });
		expect(update.status).toBe(200);

		expectBody(
			await getJson<APIResponse["Teachers.fileRename"]>(await useTestAPI("Teachers.fileRename", { UrlArgs: { id: newTeacherId as number } })),
			"Files renamed successfully",
		);

		const after = await cvOf();
		expect(after).toMatch(/^Jane Doe-[0-9a-z]{8}\.pdf$/);
		expect(await fetchBucketFile(`kathigites/cv/${after}`, { asAdmin: true })).not.toBeNull();
		expect(await fetchBucketFile(`kathigites/cv/${before}`, { asAdmin: true })).toBeNull();
	});
	test("--teachers-- #4", async () => {
		const beforeDeleteRes = await useTestAPI("Teachers.getById", {
			RequestObject: [newTeacherId as number],
		});
		const beforeDeleteJson = await getJson<APIResponse["Teachers.getById"]>(beforeDeleteRes);
		expectBody(beforeDeleteJson, z_Teachers);
		if (!beforeDeleteJson.data || beforeDeleteJson.data.cv == null) {
			throw new Error("Expected teacher CV to exist before deletion");
		}
		const deletedCvFilename = beforeDeleteJson.data.cv;

		const res = await useTestAPI("Teachers.fileDelete", {
			RequestObject: { id: newTeacherId as number, type: "cv" },
		});

		const json = await getJson<APIResponse["Teachers.fileDelete"]>(res);
		expectBody(json, "Pdf deleted successfully");

		const afterDeleteRes = await useTestAPI("Teachers.getById", {
			RequestObject: [newTeacherId as number],
		});
		const afterDeleteJson = await getJson<APIResponse["Teachers.getById"]>(afterDeleteRes);
		expectBody(afterDeleteJson, z_Teachers);
		if (!afterDeleteJson.data || afterDeleteJson.data.cv != null) {
			throw new Error("Teacher CV was not cleared after deletion");
		}

		const deletedFile = await fetchBucketFile(`kathigites/cv/${deletedCvFilename}`, { asAdmin: true });
		if (deletedFile != null) {
			throw new Error("Teacher CV file still exists in bucket after deletion");
		}
	});
	test("--teachers-- #5", async () => {
		const res = await useTestAPI("Teachers.getById", {
			RequestObject: [newTeacherId as number],
		});

		const json = await getJson<APIResponse["Teachers.getById"]>(res);
		expectBody(json, z_Teachers);
	});
	test("--teachers-- #6", async () => {
		const updatedTeacher = {
			...teacher,
			id: newTeacherId as number,
			email: R.email(),
			telephone: R.string(10, "0-9"),
			visible: R.boolean(),
		};
		const res = await useTestAPI("Teachers.update", {
			RequestObject: updatedTeacher,
		});

		const json = await getJson<APIResponse["Teachers.update"]>(res);
		expectBody(json, "Teacher added successfully");

		// The classes, study centres and instruments were replaced together with the teacher's details.
		const classes = await getJson<APIResponse["Teachers.getClassesById"]>(
			await useTestAPI("Teachers.getClassesById", { RequestObject: [newTeacherId as number] }),
		);
		expect(classes.data.map((row) => row.class_id).sort()).toEqual([...teacher.teacherClasses].sort());
		const locations = await getJson<APIResponse["Teachers.getLocationsById"]>(
			await useTestAPI("Teachers.getLocationsById", { RequestObject: [newTeacherId as number] }),
		);
		expect(locations.data).toHaveLength(teacher.teacherLocations.length);
	});
	test("--teachers-- #6a updating a teacher who does not exist is a 404 (no orphan classes)", async () => {
		const res = await useTestAPI("Teachers.update", { RequestObject: { ...teacher, id: 999999 } });
		expect(res.status).toBe(404);
		const classes = await getJson<APIResponse["Teachers.getClassesById"]>(await useTestAPI("Teachers.getClassesById", { RequestObject: [999999] }));
		expect(classes.data).toHaveLength(0);
	});
	test("--teachers-- #6b «Πρώην διδάσκων» is off by default and saved by an update", async () => {
		const formerOf = async () => {
			const json = await getJson<APIResponse["Teachers.getById"]>(await useTestAPI("Teachers.getById", { RequestObject: [newTeacherId as number] }));
			expectBody(json, z_Teachers);
			return Boolean(json.data.former);
		};
		expect(await formerOf()).toBe(false);
		const update = await useTestAPI("Teachers.update", { RequestObject: { ...teacher, id: newTeacherId as number, fullname: "Jane Doe", former: true } });
		expect(update.status).toBe(200);
		expect(await formerOf()).toBe(true);
	});
	test("--teachers-- #6b «Ορισμός ως πρώην» hides the teacher and removes their classes; last years list everyone", async () => {
		const marked = await useTestAPI("Teachers.markFormer", { RequestObject: [newTeacherId as number] });
		expect(marked.status).toBe(200);
		const json = await getJson<APIResponse["Teachers.getById"]>(await useTestAPI("Teachers.getById", { RequestObject: [newTeacherId as number] }));
		expect(Boolean(json.data.former)).toBe(true);
		expect(Boolean(json.data.visible)).toBe(false);
		const classes = await getJson<APIResponse["Teachers.getClassesById"]>(
			await useTestAPI("Teachers.getClassesById", { RequestObject: [newTeacherId as number] }),
		);
		expect(classes.data).toHaveLength(0);

		const years = await getJson<APIResponse["Teachers.lastYears"]>(await useTestAPI("Teachers.lastYears"));
		const mine = years.data.find((row) => row.teacher_id === newTeacherId);
		expect(mine).toEqual({ teacher_id: newTeacherId as number, last_year: null });
	});
	test("--teachers-- #7", async () => {
		const res = await useTestAPI("Teachers.delete", {
			RequestObject: [newTeacherId as number],
		});

		const json = await getJson<APIResponse["Teachers.delete"]>(res);
		expectBody(json, "Teacher/s deleted successfully");
	});
}

function teachersClassesTest() {
	test("--teachers--", async () => {
		const res = await useTestAPI("Teachers.getClasses");

		const json = await getJson<APIResponse["Teachers.getClasses"]>(res);
		expectBody(json, z.array(z_TeacherClassesResponse));
	});
	test("--teachers--", async () => {
		const res = await useTestAPI("Teachers.getClassesById", {
			RequestObject: [1],
		});

		const json = await getJson<APIResponse["Teachers.getClassesById"]>(res);
		expectBody(json, z.array(z_TeacherClassesResponse));
	});
}

function teachersLocationsTest() {
	test("--teachers--", async () => {
		const res = await useTestAPI("Teachers.getLocations");

		const json = await getJson<APIResponse["Teachers.getLocations"]>(res);
		expectBody(json, z.array(z_TeacherLocations));
	});
	test("--teachers--", async () => {
		const res = await useTestAPI("Teachers.getLocationsById", {
			RequestObject: [1],
		});

		const json = await getJson<APIResponse["Teachers.getLocationsById"]>(res);
		expectBody(json, z.array(z_TeacherLocations));
	});
}

function teachersInstrumentsTest() {
	test("--teachers--", async () => {
		const res = await useTestAPI("Teachers.getInstruments");

		const json = await getJson<APIResponse["Teachers.getInstruments"]>(res);
		expectBody(json, z.array(z_TeacherInstruments));
	});
	test("--teachers--", async () => {
		const res = await useTestAPI("Teachers.getInstrumentsById", {
			RequestObject: [1],
		});

		const json = await getJson<APIResponse["Teachers.getInstrumentsById"]>(res);
		expectBody(json, z.array(z_TeacherInstruments));
	});
}

teachersTest();
teachersClassesTest();
teachersLocationsTest();
teachersInstrumentsTest();

test("--teachers--", async () => {
	try {
		const res = await useTestAPI("Teachers.get");

		const json = await getJson<APIResponse["Teachers.get"]>(res);
		expectBody(json, z.array(z_Teachers));
	} catch (err) {
		console.error({ err });
	}
});

test("--teachers--", async () => {
	const res = await useTestAPI("Teachers.getByFullnames");

	const json = await getJson<APIResponse["Teachers.getByFullnames"]>(res);
	expectBody(json, z.array(z_Teachers));
});

test("--teachers--", async () => {
	const res = await useTestAPI("Teachers.getByPriorityClasses", {
		UrlArgs: { class_type: "byz" },
	});

	const json = await getJson<APIResponse["Teachers.getByPriorityClasses"]>(res);
	expectBody(json, z.array(z_PublicTeacher));
});

// Public teacher routes must never leak ΑΜΚΑ, phone or email; the full rows are admin-only.
const anonymousBase = (() => {
	const base = testEnv.VITE_URL ?? "http://localhost:4321/";
	return (base.endsWith("/") ? base : base + "/") + "api";
})();
const privateTeacherFields = ["amka", "telephone", "email"];

test("--teachers-- public routes omit private fields", async () => {
	for (const path of ["/teachers/public", "/teachers/priority/byz"]) {
		const res = await fetch(anonymousBase + path);
		expect(res.status).toBe(200);
		const json = (await res.json()) as { data: Record<string, unknown>[] };
		expectBody(json, z.array(z_PublicTeacher));
		for (const row of json.data) {
			for (const field of privateTeacherFields) expect(row).not.toHaveProperty(field);
		}
	}
});

test("--teachers-- the public list blanks hidden teachers' picture, CV, bio and link", async () => {
	const res = await fetch(anonymousBase + "/teachers/public");
	const json = (await res.json()) as { data: { visible: boolean; picture?: string | null; cv?: string | null; bio?: string; linktree?: string }[] };
	for (const t of json.data.filter((row) => !row.visible)) {
		expect(t.picture ?? null).toBeNull();
		expect(t.cv ?? null).toBeNull();
		expect(t.bio ?? "").toBe("");
		expect(t.linktree ?? "").toBe("");
	}
});

test("--teachers-- full teacher rows reject anonymous callers", async () => {
	for (const path of ["/teachers", "/teachers/fullnames"]) {
		const res = await fetch(anonymousBase + path);
		expect(res.status).toBe(401);
	}
});
