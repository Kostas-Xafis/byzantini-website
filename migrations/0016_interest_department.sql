-- «Δήλωση Ενδιαφέροντος»: the department the family is interested in (required on the form since 0016) and, for
-- Παραδοσιακή / Ευρωπαϊκή, the instrument or lesson. `class_id` is the music type as on pupil_enrollments
-- (0 Βυζαντινή, 1 Παραδοσιακή, 2 Ευρωπαϊκή); NULL on declarations made before this migration.
-- `instrument_id` points at `instruments` (NULL for Βυζαντινή); the admin list joins the name, so a deleted
-- instrument shows as "-".
ALTER TABLE interest_declarations ADD COLUMN class_id INTEGER;
ALTER TABLE interest_declarations ADD COLUMN instrument_id INTEGER;
