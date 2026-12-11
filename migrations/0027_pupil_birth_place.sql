-- «Τόπος γέννησης» (the principal's answer, December 2026): the pupil's birth place, asked by the public registration
-- form and kept in the Μαθητολόγιο. Stored as typed, in the nominative («Λάρισα», «Αμαρούσιο Αττικής»); the degree
-- titles turn it into their accusative («ἐγεννήθη εἰς Λάρισαν», lib/documents/degrees.ts). '' = not given.
--
-- No backfill from the titles' birth places (`degrees.overrides`): those are typed in the accusative and in polytonic
-- («Ἀμαρούσιον Ἀττικῆς») for print, not the register's plain nominative, and the titles keep using them anyway.
ALTER TABLE pupils ADD COLUMN birth_place TEXT NOT NULL DEFAULT '';
