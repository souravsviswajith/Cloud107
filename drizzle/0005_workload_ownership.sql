-- Workload ownership is nullable for pre-existing records.
-- New API writes always set user_id; legacy unowned rows remain inaccessible.
ALTER TABLE workloads
ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id);

CREATE INDEX IF NOT EXISTS workloads_user_id_idx ON workloads(user_id);
