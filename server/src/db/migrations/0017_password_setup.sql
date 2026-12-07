ALTER TABLE users ADD COLUMN password_setup_hash TEXT;
ALTER TABLE users ADD COLUMN password_setup_expires_at TIMESTAMPTZ;
CREATE UNIQUE INDEX users_password_setup_hash ON users (password_setup_hash) WHERE password_setup_hash IS NOT NULL;

