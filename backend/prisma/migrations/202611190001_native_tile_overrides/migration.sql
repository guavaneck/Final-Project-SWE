CREATE TABLE "native_tile_overrides" (
    "name" varchar(40) PRIMARY KEY,
    "rows" jsonb NOT NULL,
    "updated_by_id" uuid NOT NULL REFERENCES "users"("id"),
    "updated_at" timestamptz NOT NULL DEFAULT now()
);
