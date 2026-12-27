create table if not exists doc_counters (
  kind text not null,
  day text not null,
  seq integer not null,
  primary key (kind, day)
);
