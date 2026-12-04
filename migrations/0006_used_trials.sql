-- Emails that have already had their free month, kept after an account is
-- deleted so deleting and signing up again doesn't give a second free month.
-- Only a one-way SHA-256 fingerprint of the email is stored, never the email.
CREATE TABLE IF NOT EXISTS used_trials (
  email_hash TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
