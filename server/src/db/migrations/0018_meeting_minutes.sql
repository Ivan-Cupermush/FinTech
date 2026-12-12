-- Одна запись на встречу. Аудио хранится с отдельным ключом вне БД.
CREATE TABLE meeting_minutes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID NOT NULL UNIQUE,
  company_id UUID NOT NULL,
  owner_id UUID NOT NULL,
  confirmed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '30 days',
  audio BYTEA,
  mime TEXT,
  audio_until TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '30 days',
  state TEXT NOT NULL CHECK (state IN ('queued','transcribing','analyzing','ready','failed')),
  transcript TEXT NOT NULL DEFAULT '',
  drafts JSONB NOT NULL DEFAULT '[]',
  FOREIGN KEY (meeting_id, company_id) REFERENCES meetings(id, company_id) ON DELETE CASCADE,
  FOREIGN KEY (meeting_id, owner_id) REFERENCES meeting_participants(meeting_id, user_id) ON DELETE CASCADE
);
CREATE INDEX meeting_minutes_expiry ON meeting_minutes (expires_at);
