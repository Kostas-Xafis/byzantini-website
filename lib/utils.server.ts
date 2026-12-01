import type { Insert } from "@_types/entities";
import { getEnv } from "@env/env";
import { dbExec, getDb, logQueries, logQuery, prepareStatement, type QueryArguments, type Transaction } from "@lib/db";
import { Random as R } from "@lib/random";

export function isProduction() {
	const { MODE, PROD } = getEnv();
	return MODE === "production" && PROD === true;
}

export const MIMETypeMap: Record<string, string> = {
	jpeg: "image/jpeg",
	png: "image/png",
	webp: "image/webp",
	gif: "image/gif",
	jfif: "image/jfif",
	jpg: "image/jpeg",
	svg: "image/svg+xml",
	pdf: "application/pdf",
	doc: "application/msword",
	docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	xls: "application/vnd.ms-excel",
	xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	ppt: "application/vnd.ms-powerpoint",
	pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
	txt: "text/plain",
};

//  ---------------------- DATABASE UTILS ----------------------  \\

/**
 * @returns Return the number of question marks needed for a query
 */
export const questionMarks = (arg: number | QueryArguments) => {
	const length = Array.isArray(arg) ? arg.length : typeof arg === "number" ? arg : Object.keys(arg).length;
	return "?".repeat(length).split("").join(", ");
};

export const executeQuery = async <T = undefined>(query: string, args: QueryArguments = [], tx?: Transaction, log = false) => {
	query = query.trim().replaceAll("\n", "");
	const res = await dbExec<T>(query, args);
	if (tx && !query.startsWith("SELECT")) {
		tx.queryHistory.push({
			id: R.link(20),
			query,
			args,
		});
	}
	if (log && !tx) {
		await logQuery(query, args);
	}
	return ("rows" in (res as any) ? (res as any).rows : { insertId: Number((res as any).insertId) }) as T extends undefined ? Insert : T[];
};

/** One statement of `executeBatch`: the SQL and its arguments, written as for `executeQuery` (`???`, object arguments). */
export type BatchStatement = readonly [query: string, args?: QueryArguments];

/** What one statement of `executeBatch` did. */
export type BatchResult<T = Record<string, unknown>> = {
	/** The rows of a SELECT, or of a write with RETURNING. */
	rows: T[];
	/** Rows the statement wrote: 0 when a guarded write (`… WHERE <enough left>`) did not apply. */
	changes: number;
	/** The rowid an INSERT gave. */
	insertId: number;
};

/**
 * Runs the statements as ONE `db.batch`, which D1 executes as a single transaction: every statement is applied, or
 * (when one fails) none is. This is the only all-or-nothing write D1 has (`executeTransaction` applies each statement
 * at once). JavaScript cannot look at a result between the statements, so make a later statement depend on an earlier
 * one in SQL (a subquery such as `(SELECT MAX(id) FROM …)`, a guard in WHERE that every statement repeats) and read
 * `changes` / `rows` afterwards. The writes are logged to `query_logs` after the batch (`error` = 1 when it failed),
 * as `executeTransaction` logs its statements; `log: false` for a write that was never logged (like `executeQuery`).
 */
export async function executeBatch<T = Record<string, unknown>>(
	statements: readonly BatchStatement[],
	{ log = true }: { log?: boolean } = {},
): Promise<BatchResult<T>[]> {
	if (statements.length === 0) return [];
	const queries = statements.map(([query, args = []]) => ({ query: query.trim().replace(/\s*\n\s*/g, " "), args }));
	const writes = log ? queries.filter(({ query }) => !/^SELECT\b/i.test(query)) : [];
	let results;
	try {
		results = await getDb().batch<T>(queries.map(({ query, args }) => prepareStatement(query, args)));
	} catch (error) {
		await logQueries(writes, true);
		throw error;
	}
	await logQueries(writes);
	return results.map((result) => ({
		rows: result.results ?? [],
		changes: result.meta?.changes ?? 0,
		insertId: Number(result.meta?.last_row_id ?? 0),
	}));
}

/**
 * D1 note: there are NO interactive transactions — statements execute
 * immediately (autocommit). Use this for flows where the statements are
 * independently safe; rollback-sensitive flows use `executeBatch` (see
 * AGENTS.md, "Platform gotchas").
 */
export const executeTransaction = <T>(func: (t: Transaction) => Promise<T>): Promise<T> => {
	const tx = {
		execute: <T2>(query: string, args: QueryArguments = []) => dbExec<T2>(query, args),
		queryHistory: [] as any,
		executeQuery: null as any,
	} as Transaction;
	tx.executeQuery = <T2 = undefined>(query: string, args?: QueryArguments, log = false) => {
		return executeQuery<T2>(query, args, tx, log);
	};
	return (async () => {
		let hasError = false;
		try {
			return await func(tx);
		} catch (error) {
			hasError = true;
			throw error;
		} finally {
			for (const q of tx.queryHistory) {
				if (q.query.startsWith("SELECT")) continue;
				await logQuery(q.query, q.args, hasError);
			}
		}
	})();
};
