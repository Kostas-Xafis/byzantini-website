-- «Πρακτικά»: printed in polytonic when set (the principal's request); 0 = monotonic, as before.
ALTER TABLE exam_minutes ADD COLUMN polytonic INTEGER NOT NULL DEFAULT 0;
