-- No names, memories, media, cleartext archive keys or login tokens.
CREATE TABLE objects (
  tag TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK (bytes BETWEEN 53 AND 41943040),
  started INTEGER NOT NULL,
  UNIQUE (owner, tag)
);
CREATE INDEX objects_age ON objects(started);
CREATE TABLE heads (
  owner TEXT NOT NULL,
  slot TEXT NOT NULL,
  tag TEXT NOT NULL UNIQUE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  modified INTEGER NOT NULL,
  PRIMARY KEY (owner, slot),
  FOREIGN KEY (owner,tag) REFERENCES objects(owner,tag)
);
CREATE TABLE limits_daily (
  day INTEGER NOT NULL,
  operation TEXT NOT NULL,
  used INTEGER NOT NULL,
  PRIMARY KEY(day,operation)
);
