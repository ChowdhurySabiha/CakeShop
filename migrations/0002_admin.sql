-- Admin area: suspending members, last login, and payment records that
-- survive account deletion (needed for business and tax records).

ALTER TABLE users ADD COLUMN suspended_at INTEGER;      -- NULL = not suspended
ALTER TABLE users ADD COLUMN suspend_reason TEXT;
ALTER TABLE users ADD COLUMN last_login_at INTEGER;

-- Recreate payments so deleting a member keeps their payment records
-- (user_id becomes NULL) and remembers who paid.
CREATE TABLE payments_new (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  email         TEXT,                           -- payer's email at the time
  amount        INTEGER NOT NULL,
  method        TEXT    NOT NULL,               -- 'test', 'bkash', 'card', 'cash', 'other'
  reference     TEXT,
  note          TEXT,
  period_start  INTEGER NOT NULL,
  period_end    INTEGER NOT NULL,
  created_at    INTEGER NOT NULL
);
INSERT INTO payments_new (id, user_id, email, amount, method, reference, period_start, period_end, created_at)
  SELECT p.id, p.user_id, u.email, p.amount, p.method, p.reference, p.period_start, p.period_end, p.created_at
  FROM payments p LEFT JOIN users u ON u.id = p.user_id;
DROP TABLE payments;
ALTER TABLE payments_new RENAME TO payments;
CREATE INDEX payments_user ON payments(user_id);
CREATE INDEX payments_created ON payments(created_at);
CREATE INDEX users_created ON users(created_at);
