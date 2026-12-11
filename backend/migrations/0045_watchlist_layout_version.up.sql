-- Every edit writes a watchlist's whole layout (symbols + sections). A page
-- open on another device used to write its old copy over newer sections.
-- layout_version grows with each layout change; a layout write that names an
-- older base version is refused with 409 and the stored list.
ALTER TABLE watchlists
  ADD COLUMN IF NOT EXISTS layout_version bigint NOT NULL DEFAULT 1;
