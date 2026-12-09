-- Issue #19: puzzles loaded from content/drafts.json carry their draft's key, so loading the drafts
-- again adds nothing (even after the owner edited, approved or rejected them). NULL for puzzles
-- entered in the admin screen; editing a loaded puzzle keeps its key.
ALTER TABLE puzzles ADD COLUMN seed_key text UNIQUE;
