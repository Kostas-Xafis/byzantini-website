-- «Δελτία Υποψηφίων» (Πτυχιακές / Διπλωματικές εξετάσεις): the candidate sheets the principal signs every spring.
--
-- A sheet is computed from the register (pupil + enrollments + teacher) every time; what the secretariat edits on
-- top of it is stored here as overrides, so a later change in the register still reaches the fields nobody touched.

-- The teacher's scanned signature (private R2 key under `signatures/`, never public) and the name printed under it,
-- in polytonic and with the title the principal uses («Πρωτ. Σωτήριος Ἀλεβιζάκης»).
ALTER TABLE teachers ADD COLUMN signature TEXT NOT NULL DEFAULT '';
ALTER TABLE teachers ADD COLUMN signature_name TEXT NOT NULL DEFAULT '';

-- One row per sheet the secretariat changed: `overrides` is a JSON object of the edited fields only.
CREATE TABLE IF NOT EXISTS exam_sheets (
	id            INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
	school_year   TEXT    NOT NULL,
	kind          TEXT    NOT NULL,              -- 'ptyxio' (Πτυχιακές) | 'diploma' (Διπλωματικές)
	pupil_id      INTEGER NOT NULL REFERENCES pupils (id) ON DELETE CASCADE,
	instrument_id INTEGER NOT NULL DEFAULT 0,    -- 0 for Βυζαντινή
	overrides     TEXT    NOT NULL DEFAULT '{}',
	updated_at    INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_exam_sheets_key ON exam_sheets (school_year, kind, pupil_id, instrument_id);

-- Small key/value settings of the sheets: `director_teacher_id`, `decision:<school year>` (the ministry decision
-- of that year's κατατακτήριες), `batch:<school year>:<kind>:<department>` (JSON: protocol number, date, exam month).
CREATE TABLE IF NOT EXISTS exam_sheet_settings (
	key   TEXT NOT NULL PRIMARY KEY,
	value TEXT NOT NULL DEFAULT ''
);

-- The decisions the 2026 sheets quote (the principal's files).
INSERT OR IGNORE INTO exam_sheet_settings (key, value) VALUES
	('decision:2021-2022', '438477/05.10.2021'),
	('decision:2022-2023', '466591/13.10.2022'),
	('decision:2023-2024', '452892/3.10.2023'),
	('decision:2024-2025', '413889/10.10.2024'),
	('decision:2025-2026', '430968/06.10.2025');
