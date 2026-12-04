-- Manual bKash payments: members send money to the admin's bKash number and
-- submit the Transaction ID; the admin confirms or rejects it.

-- Site-wide settings the admin changes in the admin area (key -> value).
CREATE TABLE app_config (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL
);

CREATE TABLE payment_claims (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  months       INTEGER NOT NULL,
  amount       INTEGER NOT NULL,
  trx_id       TEXT    NOT NULL UNIQUE,          -- bKash Transaction ID, upper case
  sender       TEXT    NOT NULL,                 -- bKash number they paid from
  status       TEXT    NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
  reason       TEXT,                             -- shown to the member if rejected
  payment_id   INTEGER,                          -- the payment created on confirm
  created_at   INTEGER NOT NULL,
  reviewed_at  INTEGER
);
CREATE INDEX payment_claims_status ON payment_claims(status, created_at);
CREATE INDEX payment_claims_user ON payment_claims(user_id, created_at);

-- While a claim is being checked, the member keeps using their account until this time.
ALTER TABLE users ADD COLUMN grace_until INTEGER;
