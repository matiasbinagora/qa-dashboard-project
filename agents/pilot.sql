CREATE TABLE IF NOT EXISTS tasks (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 120),
  category text NOT NULL,
  done boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS pilot_runs (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  mode text NOT NULL CHECK (mode IN ('fixture','live')),
  delivery text NOT NULL,
  issue text NOT NULL,
  change_id text NOT NULL,
  action text NOT NULL,
  previous text,
  state text NOT NULL DEFAULT 'queued',
  attempts int NOT NULL DEFAULT 0,
  revision text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  UNIQUE(mode,delivery), UNIQUE(mode,issue,change_id)
);
CREATE TABLE IF NOT EXISTS pilot_requests (
  run_id uuid NOT NULL, role text NOT NULL, job jsonb NOT NULL, result jsonb,
  failed boolean NOT NULL DEFAULT false,
  PRIMARY KEY(run_id,role)
);
CREATE TABLE IF NOT EXISTS pilot_effects (
  run_id uuid NOT NULL, name text NOT NULL, value jsonb NOT NULL,
  PRIMARY KEY(run_id,name)
);
