-- «Αναδιαβάθμιση διδασκόντων» (lib/teachers/upgrade.ts): a Δάσκαλος or Ἐπιμελητής who completes five school years of
-- teaching is upgraded to Καθηγητής by the ministry, on the school's letter. The register gives the years a teacher had
-- pupils; it cannot know the rank they taught in, nor the ministry decision that approved it. This table holds that.
--
-- One row per teacher, music type and rank: from which school year the teacher taught in that rank and by which ministry
-- decision. `teachers.title` stays the teacher's rank today (the «Ορισμός ως Καθηγητές» action writes both).
CREATE TABLE IF NOT EXISTS teacher_ranks (
	id         INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
	teacher_id INTEGER NOT NULL REFERENCES teachers (id) ON DELETE CASCADE,
	class_id   INTEGER NOT NULL DEFAULT 0,  -- music type: 0 Βυζαντινή, 1 Παραδοσιακή, 2 Ευρωπαϊκή
	title      INTEGER NOT NULL,            -- as teachers.title: 0 Καθηγητής, 1 Δάσκαλος, 2 Επιμελητής
	from_year  TEXT    NOT NULL,            -- the first school year in that rank: '2019-2020'
	decision   TEXT    NOT NULL DEFAULT '', -- the ministry decision that approved it: '123456/7890/01.12.2020'
	updated_at INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_teacher_ranks_key ON teacher_ranks (teacher_id, class_id, title);
