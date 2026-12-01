/**
 * The fee columns of an edited enrollment (lib/fees/enrollmentEdit.ts, docs/FEES.md §3): the pinned catalog on a
 * school-year move and the «Ειδική τιμή» rules.
 */
import { describe, expect, test } from "bun:test";
import { catalogAfterEdit, enrollmentFeeAfterEdit, needsComputedPrice, type StoredEnrollmentFee } from "../../lib/fees/enrollmentEdit";

const Y26 = "2026-2027";
const Y25 = "2025-2026";
const pinned = (extra: Partial<StoredEnrollmentFee> = {}): StoredEnrollmentFee => ({
	registration_year: Y26,
	fee_catalog_id: 7,
	fee_manual: 0,
	total_payment: 50,
	...extra,
});
const unpinned = (extra: Partial<StoredEnrollmentFee> = {}): StoredEnrollmentFee =>
	pinned({ registration_year: Y25, fee_catalog_id: null, total_payment: 30, ...extra });

describe("catalogAfterEdit", () => {
	test("within the school year the pinned catalog stays, even when a newer one is active", () => {
		expect(catalogAfterEdit(pinned(), Y26, 9)).toBe(7);
		expect(catalogAfterEdit(unpinned(), Y25, 9)).toBeNull();
	});
	test("a school-year move pins the target year's active catalog, or none", () => {
		expect(catalogAfterEdit(pinned(), Y25, null)).toBeNull();
		expect(catalogAfterEdit(unpinned(), Y26, 7)).toBe(7);
		expect(catalogAfterEdit(pinned(), "2027-2028", 12)).toBe(12);
	});
});

describe("needsComputedPrice", () => {
	test("only with a catalog, a sent total and no explicit fee_manual", () => {
		expect(needsComputedPrice(7, { registration_year: Y26, total_payment: 40 })).toBe(true);
		expect(needsComputedPrice(null, { registration_year: Y26, total_payment: 40 })).toBe(false);
		expect(needsComputedPrice(7, { registration_year: Y26 })).toBe(false);
		expect(needsComputedPrice(7, { registration_year: Y26, total_payment: 40, fee_manual: false })).toBe(false);
	});
});

describe("enrollmentFeeAfterEdit", () => {
	test("same year, catalog price resent unchanged: stays automatic", () => {
		expect(enrollmentFeeAfterEdit(pinned(), { registration_year: Y26, total_payment: 50 }, 7, 25)).toEqual({
			fee_catalog_id: 7,
			fee_manual: false,
			total_payment: 50,
			moved: false,
		});
	});
	test("same year, a total different from stored and computed becomes manual; equal to computed does not", () => {
		expect(enrollmentFeeAfterEdit(pinned(), { registration_year: Y26, total_payment: 30 }, 7, 25).fee_manual).toBe(true);
		expect(enrollmentFeeAfterEdit(pinned(), { registration_year: Y26, total_payment: 25 }, 7, 25).fee_manual).toBe(false);
		expect(enrollmentFeeAfterEdit(pinned({ fee_manual: 1, total_payment: 30 }), { registration_year: Y26, total_payment: 30 }, 7, 25).fee_manual).toBe(
			true,
		);
		expect(enrollmentFeeAfterEdit(pinned({ fee_manual: 1, total_payment: 30 }), { registration_year: Y26, total_payment: 25 }, 7, 25).fee_manual).toBe(
			false,
		);
	});
	test("explicit fee_manual wins", () => {
		expect(enrollmentFeeAfterEdit(pinned({ fee_manual: 1 }), { registration_year: Y26, total_payment: 30, fee_manual: false }, 7, undefined)).toMatchObject(
			{
				fee_manual: false,
			},
		);
		expect(enrollmentFeeAfterEdit(pinned(), { registration_year: Y26, total_payment: 30, fee_manual: true }, 7, undefined)).toMatchObject({
			fee_manual: true,
			total_payment: 30,
		});
	});
	test("unpinned, staying unpinned: the total as sent", () => {
		expect(enrollmentFeeAfterEdit(unpinned(), { registration_year: Y25, total_payment: 35 }, null, undefined)).toEqual({
			fee_catalog_id: null,
			fee_manual: false,
			total_payment: 35,
			moved: false,
		});
		expect(enrollmentFeeAfterEdit(unpinned(), { registration_year: "2024-2025", total_payment: 30 }, null, undefined)).toMatchObject({
			total_payment: 30,
			moved: true,
		});
	});
	test("moved into a year without a catalog: a catalog price is dropped (the real case: 2026-27 → 2025-26)", () => {
		// The edit modal resends the stored total with fee_manual: false for an automatic row.
		expect(enrollmentFeeAfterEdit(pinned(), { registration_year: Y25, total_payment: 50, fee_manual: false }, null, undefined)).toEqual({
			fee_catalog_id: null,
			fee_manual: false,
			total_payment: 0,
			moved: true,
		});
		expect(enrollmentFeeAfterEdit(pinned(), { registration_year: Y25, total_payment: 50 }, null, undefined).total_payment).toBe(0);
		expect(enrollmentFeeAfterEdit(pinned(), { registration_year: Y25 }, null, undefined).total_payment).toBe(0);
	});
	test("moved into a year without a catalog: a manual price, or a newly typed total, keeps its total", () => {
		const manual = pinned({ fee_manual: 1, total_payment: 35 });
		expect(enrollmentFeeAfterEdit(manual, { registration_year: Y25, total_payment: 35, fee_manual: true }, null, undefined)).toEqual({
			fee_catalog_id: null,
			fee_manual: false,
			total_payment: 35,
			moved: true,
		});
		expect(enrollmentFeeAfterEdit(manual, { registration_year: Y25 }, null, undefined).total_payment).toBe(35);
		expect(enrollmentFeeAfterEdit(pinned(), { registration_year: Y25, total_payment: 40 }, null, undefined).total_payment).toBe(40);
	});
	test("an unpriced row moved into a year with a catalog gets the catalog price", () => {
		// The edit modal resends the stored (hand-typed) total without fee_manual for an unpinned row.
		expect(enrollmentFeeAfterEdit(unpinned(), { registration_year: Y26, total_payment: 30 }, 7, 50)).toEqual({
			fee_catalog_id: 7,
			fee_manual: false,
			total_payment: 30,
			moved: true,
		});
		// …unless the secretariat typed a new total that differs from the catalog price.
		expect(enrollmentFeeAfterEdit(unpinned(), { registration_year: Y26, total_payment: 45 }, 7, 50).fee_manual).toBe(true);
	});
	test("a pinned row moved to another catalog year: automatic stays automatic, manual keeps its total", () => {
		expect(enrollmentFeeAfterEdit(pinned(), { registration_year: "2027-2028", total_payment: 50, fee_manual: false }, 12, undefined)).toEqual({
			fee_catalog_id: 12,
			fee_manual: false,
			total_payment: 50,
			moved: true,
		});
		expect(
			enrollmentFeeAfterEdit(
				pinned({ fee_manual: 1, total_payment: 35 }),
				{ registration_year: "2027-2028", total_payment: 35, fee_manual: true },
				12,
				undefined,
			),
		).toEqual({ fee_catalog_id: 12, fee_manual: true, total_payment: 35, moved: true });
	});
});
