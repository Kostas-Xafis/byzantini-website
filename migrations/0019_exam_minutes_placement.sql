-- «Πρακτικό κατατακτηρίων εξετάσεων» (exam_minutes.kind = 'placement', lib/documents/minutes.ts): two things its text
-- has that the απολυτήριες do not.
-- `section`: the letter of the committee block («Α. Σχολή Βυζαντινής Μουσικής», «Γ. Σχολή Παραδοσιακής Μουσικής – …»);
--   the Πρακτικά of one group of instruments share it. '' = none.
-- `instrument`: the ΟΡΓΑΝΟ column of the candidates' table («Βιολί»); '' = no such column (Βυζαντινή, Τραγούδι).
ALTER TABLE exam_minutes ADD COLUMN section TEXT NOT NULL DEFAULT '';
ALTER TABLE exam_minutes ADD COLUMN instrument TEXT NOT NULL DEFAULT '';
