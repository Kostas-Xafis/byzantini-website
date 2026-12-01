/**
 * The fee fields of an edited enrollment (`Pupils.updateEnrollment`, docs/FEES.md §3 «Ειδική τιμή» and «School
 * year move»). Pure and client-safe: the route reads the stored row, the target year's active catalog and (when
 * needed) the computed price, and this decides what is written before the year's recalculation.
 */

/** The stored fee state of the enrollment being edited. */
export type StoredEnrollmentFee = {
	registration_year: string;
	fee_catalog_id: number | null;
	fee_manual: boolean | number;
	total_payment: number;
};

/** What the edit sends. */
export type EnrollmentFeeEditBody = {
	registration_year: string;
	total_payment?: number;
	fee_manual?: boolean;
};

/** The fee columns to write: the recalculation that follows fills `fee_base` / `evaluation_fee` / the total of an automatic row. */
export type EnrollmentFeeFields = {
	fee_catalog_id: number | null;
	fee_manual: boolean;
	total_payment: number;
	/** The school year changed: the stored `fee_base` / `evaluation_fee` came from another catalog and are cleared. */
	moved: boolean;
};

/**
 * The catalog the edited enrollment is pinned to: unchanged within its school year (a later catalog edit never
 * reprices it), the target year's active catalog on a school-year move, or none when that year has no catalog.
 */
export function catalogAfterEdit(
	stored: Pick<StoredEnrollmentFee, "registration_year" | "fee_catalog_id">,
	targetYear: string,
	targetActiveCatalogId: number | null,
): number | null {
	return stored.registration_year === targetYear ? stored.fee_catalog_id : targetActiveCatalogId;
}

/** Whether `enrollmentFeeAfterEdit` needs the catalog price of the edited row (in its new year, from `catalogId`). */
export function needsComputedPrice(catalogId: number | null, body: EnrollmentFeeEditBody): boolean {
	return catalogId !== null && body.fee_manual === undefined && body.total_payment !== undefined;
}

/**
 * The fee columns of an edited enrollment.
 *
 * - With a catalog (kept, or pinned by a school-year move): `fee_manual: false` → catalog price, `true` → the sent
 *   total; omitted → a sent total different from both the stored and the `computed` price becomes manual (an
 *   already manual row stays manual unless the sent total equals the computed price). An unpriced row moved into
 *   a year with a catalog resends its stored total, so it gets the catalog price.
 * - Moved into a year without a catalog: unpinned. A manual price keeps its total; a catalog price came from
 *   another year's catalog, so it is dropped (0) unless a different total was sent.
 * - Unpinned and staying unpinned: the total as sent, as before the automatic fees.
 */
export function enrollmentFeeAfterEdit(
	stored: StoredEnrollmentFee,
	body: EnrollmentFeeEditBody,
	catalogId: number | null,
	computed: number | undefined,
): EnrollmentFeeFields {
	const moved = stored.registration_year !== body.registration_year;
	if (catalogId === null) {
		if (stored.fee_catalog_id === null) return { fee_catalog_id: null, fee_manual: false, total_payment: body.total_payment ?? 0, moved };
		const sent = body.total_payment ?? stored.total_payment;
		const keep = body.fee_manual ?? (!!stored.fee_manual || sent !== stored.total_payment);
		return { fee_catalog_id: null, fee_manual: false, total_payment: keep ? sent : 0, moved };
	}

	const total = body.total_payment ?? stored.total_payment;
	let manual: boolean;
	if (body.fee_manual !== undefined) manual = body.fee_manual;
	else if (body.total_payment === undefined) manual = !!stored.fee_manual;
	else if (stored.fee_manual) manual = body.total_payment !== computed;
	else manual = body.total_payment !== stored.total_payment && body.total_payment !== computed;
	return { fee_catalog_id: catalogId, fee_manual: manual, total_payment: total, moved };
}
