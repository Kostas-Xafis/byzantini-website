-- «Αναδιαβάθμιση διδασκόντων»: a teacher may hold several approvals in one music type, one per degree (the principal's
-- January 2026 letter names one teacher twice: Δάσκαλος Βυζαντινῆς Μουσικῆς from 2019-2020 by one decision and from
-- 2020-2021 by another, «είχε 3 πτυχία»). Each approval is a `track` with its own ranks; the letter mentions the
-- teacher once per track. `track_label` is only the secretariat's note of which degree it is (never printed).
ALTER TABLE teacher_ranks ADD COLUMN track INTEGER NOT NULL DEFAULT 0;
ALTER TABLE teacher_ranks ADD COLUMN track_label TEXT NOT NULL DEFAULT '';
DROP INDEX IF EXISTS idx_teacher_ranks_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_teacher_ranks_key ON teacher_ranks (teacher_id, class_id, track, title);
