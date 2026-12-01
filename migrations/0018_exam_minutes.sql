-- «Βοηθήματα»: the minutes («Πρακτικά») of the exams, signed by the committee of each exam day (lib/documents/minutes.ts).
--
-- One row per Πρακτικό. `kind` is 'final' (απολυτήριες: Πτυχιακές / Διπλωματικές, one per exam day and department) or
-- 'placement' (κατατακτήριες). A Πρακτικό is a document the secretariat writes once and prints: its names are stored as
-- typed (the register may change later, the signed minutes do not), so the committee, the ministry's representative
-- and the candidates are JSON columns (shapes in lib/documents/minutes.ts, validated by lib/api/schemas.ts).
CREATE TABLE IF NOT EXISTS exam_minutes (
	id               INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
	kind             TEXT    NOT NULL,                -- 'final' | 'placement'
	school_year      TEXT    NOT NULL,                -- '2025-2026'
	department       TEXT    NOT NULL,                -- 'byz' | 'par-<instrument id>' (as the «Δελτία Υποψηφίων»)
	department_title TEXT    NOT NULL DEFAULT '',     -- the department in the genitive, as the text names it («Παραδοσιακού Κλαρίνου»)
	exam_date        TEXT    NOT NULL DEFAULT '',     -- yyyy-mm-dd, '' until known
	exam_time        TEXT    NOT NULL DEFAULT '',     -- '18:00'
	decision         TEXT    NOT NULL DEFAULT '',     -- the ministry decision that appointed the committee ('123456/11.06.2026')
	name_order       TEXT    NOT NULL DEFAULT 'first_last', -- the candidates' names: 'first_last' | 'last_first'
	committee        TEXT    NOT NULL DEFAULT '[]',   -- JSON: [{ teacher_id, name, name_acc, role }], the president first
	representative   TEXT    NOT NULL DEFAULT '{}',   -- JSON: { name, gender } of the ministry's representative
	entries          TEXT    NOT NULL DEFAULT '[]',   -- JSON: [{ pupil_id, exam, first_name, last_name, father, title, grade }], in print order
	created_at       INTEGER NOT NULL DEFAULT 0,
	updated_at       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_exam_minutes_year ON exam_minutes (kind, school_year);
