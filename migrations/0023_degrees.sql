-- «Πτυχία και Διπλώματα» (lib/documents/degrees.ts): the titles the school grants after the June exams.
--
-- A title is computed every time from the year's «Πρακτικό απολυτηρίων» (who, which title, grade, committee), the
-- pupil's «Δελτίο Υποψηφίου» (person, subject grades, special teacher) and the register (the narrative). What the
-- secretariat changes on a title is stored here as overrides (only the fields that differ), so a later change in the
-- δελτίο or the πρακτικό still reaches every field nobody touched. A row exists only for a title that was edited or
-- numbered.
CREATE TABLE IF NOT EXISTS degrees (
	id            INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
	school_year   TEXT    NOT NULL,                -- the school year of the exams ('2025-2026')
	kind          TEXT    NOT NULL,                -- 'ptyxio' | 'diploma'
	pupil_id      INTEGER NOT NULL REFERENCES pupils (id) ON DELETE CASCADE,
	instrument_id INTEGER NOT NULL DEFAULT 0,      -- 0 for Βυζαντινή
	number        INTEGER,                         -- «Ἀρ. τίτλου»: one running number across all the school's titles; NULL until given
	overrides     TEXT    NOT NULL DEFAULT '{}',   -- JSON: the edited fields only (birth place, text, grades, signers …)
	updated_at    INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_degrees_key ON degrees (school_year, kind, pupil_id, instrument_id);
-- A number belongs to one title (NULLs, the titles not numbered yet, do not clash).
CREATE UNIQUE INDEX IF NOT EXISTS idx_degrees_number ON degrees (number);
