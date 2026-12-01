/**
 * A D1 stand-in for unit tests: an in-memory bun:sqlite database with every migration applied, behind the part of the
 * D1 API the data layer uses (`prepare().bind().all()/run()/first()` and `batch`). `batch` runs in one SQLite
 * transaction and rolls back when a statement fails, as D1 does. Install it with `setTestDatabase` (lib/db.ts), so route
 * handlers run their real SQL without workerd or a dev server.
 */
import { Database } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { D1Database } from "@cloudflare/workers-types";

const MIGRATIONS = path.resolve(import.meta.dir, "../migrations");

type Result = { success: true; results: Record<string, unknown>[]; meta: { changes: number; last_row_id: number } };

class FakeStatement {
	constructor(
		private readonly db: Database,
		readonly sql: string,
		private readonly params: unknown[] = [],
	) {}

	bind(...params: unknown[]) {
		for (const param of params) if (param === undefined) throw new Error("D1_TYPE_ERROR: undefined is not supported");
		return new FakeStatement(this.db, this.sql, params);
	}

	execute(): Result {
		const results = this.db.prepare(this.sql).all(...(this.params as any[])) as Record<string, unknown>[];
		const readOnly = /^\s*(SELECT|PRAGMA|EXPLAIN)\b/i.test(this.sql);
		const meta = readOnly
			? { changes: 0, last_row_id: 0 }
			: (this.db.query("SELECT changes() AS changes, last_insert_rowid() AS last_row_id").get() as { changes: number; last_row_id: number });
		return { success: true, results, meta };
	}

	async all() {
		return this.execute();
	}
	async run() {
		return this.execute();
	}
	async first(column?: string) {
		const [row] = this.execute().results;
		if (!row) return null;
		return column ? (row[column] ?? null) : row;
	}
}

export class FakeD1 {
	readonly sqlite = new Database(":memory:");

	constructor() {
		for (const file of readdirSync(MIGRATIONS)
			.filter((name) => name.endsWith(".sql"))
			.sort()) {
			this.sqlite.exec(readFileSync(path.join(MIGRATIONS, file), "utf8"));
		}
	}

	prepare(sql: string) {
		return new FakeStatement(this.sqlite, sql);
	}

	/** Like D1: one transaction, all or nothing. `failOn` makes the statement whose SQL matches it fail (tests only). */
	async batch(statements: FakeStatement[]) {
		const failOn = this.failOn;
		return this.sqlite.transaction(() =>
			statements.map((statement) => {
				if (failOn?.test(statement.sql)) throw new Error("D1_ERROR: injected failure");
				return statement.execute();
			}),
		)();
	}

	/** A batch with a statement matching this fails (and rolls back), like a lost connection halfway. */
	failOn: RegExp | null = null;

	/** Rows of a query, straight from SQLite (assertions). */
	rows<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
		return this.sqlite.prepare(sql).all(...(params as any[])) as T[];
	}

	run(sql: string, ...params: unknown[]) {
		return this.sqlite.prepare(sql).run(...(params as any[]));
	}

	asD1(): D1Database {
		return this as unknown as D1Database;
	}
}
