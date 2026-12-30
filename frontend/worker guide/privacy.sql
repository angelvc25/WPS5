-- Apply once to the WPS5 D1 database before deploying index.js.
-- Preserve previous visibility for existing accounts.
ALTER TABLE users ADD COLUMN profile_visibility TEXT NOT NULL DEFAULT 'public'
  CHECK (profile_visibility IN ('public', 'friends', 'private'));
ALTER TABLE users ADD COLUMN status_visibility TEXT NOT NULL DEFAULT 'public'
  CHECK (status_visibility IN ('public', 'friends', 'private'));
ALTER TABLE users ADD COLUMN trophies_visibility TEXT NOT NULL DEFAULT 'friends'
  CHECK (trophies_visibility IN ('public', 'friends', 'private'));
UPDATE users SET trophies_visibility = COALESCE(library_visibility, 'friends');
