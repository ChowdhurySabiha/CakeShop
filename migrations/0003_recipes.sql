-- Pricing Calculator: cakes a member has priced and saved, to reuse later.
CREATE TABLE recipes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT    NOT NULL,
  data        TEXT    NOT NULL,                 -- JSON: ingredients, decorations, hours, overrides
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX recipes_user ON recipes(user_id, name);
