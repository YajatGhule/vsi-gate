CREATE TABLE IF NOT EXISTS people (
  id serial PRIMARY KEY,
  name text NOT NULL,
  phone text NOT NULL UNIQUE,
  code text NOT NULL UNIQUE,
  category text NOT NULL CHECK (category IN ('staff','student','visitor')),
  department text NOT NULL DEFAULT '',
  email text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE people ADD COLUMN IF NOT EXISTS email text;
CREATE TABLE IF NOT EXISTS gates (
  id serial PRIMARY KEY,
  name text NOT NULL,
  key_version int NOT NULL DEFAULT 1,
  active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS events (
  id bigserial PRIMARY KEY,
  person_id int NOT NULL REFERENCES people(id),
  gate_id int REFERENCES gates(id),
  direction text NOT NULL CHECK (direction IN ('in','out')),
  source text NOT NULL CHECK (source IN ('scan','admin')),
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_person ON events (person_id, id DESC);
CREATE INDEX IF NOT EXISTS events_at ON events (at);
CREATE TABLE IF NOT EXISTS otps (
  id bigserial PRIMARY KEY,
  person_id int NOT NULL REFERENCES people(id),
  code_hash text NOT NULL,
  demo_code text,
  attempts int NOT NULL DEFAULT 0,
  used boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS otps_person ON otps (person_id, id DESC);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  person_id int REFERENCES people(id),
  is_admin boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL
);
