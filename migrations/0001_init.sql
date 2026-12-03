-- Crumbwise members' area: accounts, sessions, orders and billing.
-- Times are stored as Unix milliseconds (INTEGER).

CREATE TABLE users (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  email          TEXT    NOT NULL UNIQUE,
  name           TEXT    NOT NULL,
  password_hash  TEXT    NOT NULL,
  slug           TEXT    NOT NULL UNIQUE,      -- public order form address
  role           TEXT    NOT NULL DEFAULT 'member',
  trial_ends_at  INTEGER NOT NULL,
  paid_until     INTEGER,                      -- NULL until the first payment
  next_order_no  INTEGER NOT NULL DEFAULT 1,
  created_at     INTEGER NOT NULL
);

-- One-time links: account creation and password reset (only the hash is stored)
CREATE TABLE tokens (
  token_hash  TEXT    PRIMARY KEY,
  email       TEXT    NOT NULL,
  purpose     TEXT    NOT NULL CHECK (purpose IN ('signup', 'reset')),
  expires_at  INTEGER NOT NULL,
  used_at     INTEGER
);

CREATE TABLE sessions (
  token_hash  TEXT    PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

-- Each member's tracker and order form settings, as JSON
CREATE TABLE settings (
  user_id  INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data     TEXT    NOT NULL
);

CREATE TABLE orders (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  number         INTEGER NOT NULL,
  customer       TEXT    NOT NULL,
  phone          TEXT    NOT NULL DEFAULT '',
  channel        TEXT    NOT NULL DEFAULT '',
  cake           TEXT    NOT NULL DEFAULT '',
  occasion       TEXT    NOT NULL DEFAULT '',
  delivery_date  TEXT,                          -- YYYY-MM-DD
  delivery_time  TEXT    NOT NULL DEFAULT '',
  total          INTEGER,
  advance_paid   INTEGER NOT NULL DEFAULT 0,
  status         INTEGER NOT NULL DEFAULT 0,    -- 0 Enquiry ... 5 Delivered
  notes          TEXT    NOT NULL DEFAULT '',
  source         TEXT    NOT NULL DEFAULT 'manual',  -- 'manual' or 'form'
  details        TEXT,                          -- order form answers, JSON
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL
);
CREATE INDEX orders_user_date ON orders(user_id, delivery_date);

CREATE TABLE payments (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount        INTEGER NOT NULL,
  method        TEXT    NOT NULL,               -- 'test' for now
  reference     TEXT,
  period_start  INTEGER NOT NULL,
  period_end    INTEGER NOT NULL,
  created_at    INTEGER NOT NULL
);

CREATE TABLE rate_limits (
  key       TEXT    PRIMARY KEY,
  count     INTEGER NOT NULL,
  reset_at  INTEGER NOT NULL
);
