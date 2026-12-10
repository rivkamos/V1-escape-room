-- Owner's decision: the content puzzles (content/drafts.json, issue #19) play approved, without a manual
-- approval in the admin screen. A database where they were already loaded as drafts gets them approved
-- once, here. Puzzles the owner rejected stay rejected; one without its three hints stays a draft
-- (approving needs them); the exit puzzle stays a draft while another exit puzzle is approved.
-- New loads (startup or the admin button) insert them approved; approving, rejecting and editing in
-- the admin screen work as before.
UPDATE puzzles p SET status = 'approved'
WHERE p.seed_key IS NOT NULL
  AND p.status = 'draft'
  AND btrim(p.hint_small) <> '' AND btrim(p.hint_big) <> '' AND btrim(p.hint_solution) <> ''
  AND NOT (p.is_exit_puzzle AND EXISTS (
    SELECT 1 FROM puzzles other WHERE other.status = 'approved' AND other.is_exit_puzzle));
