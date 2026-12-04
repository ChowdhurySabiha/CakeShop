-- Design photos customers add on a baker's order form. Stored in D1 (each is
-- resized in the customer's browser first, so most are 100-400 KB) and
-- deleted together with their order.
CREATE TABLE order_photos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id    INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mime        TEXT    NOT NULL CHECK (mime IN ('image/jpeg', 'image/png')),
  size        INTEGER NOT NULL,
  data        BLOB    NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX order_photos_order ON order_photos(order_id);
CREATE INDEX order_photos_user ON order_photos(user_id, created_at);
