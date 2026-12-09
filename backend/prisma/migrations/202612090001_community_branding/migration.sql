-- Optional logo and banner images for a community, set by its moderators.
ALTER TABLE communities
    ADD COLUMN logo_media_id uuid REFERENCES media_objects(id) ON DELETE SET NULL,
    ADD COLUMN banner_media_id uuid REFERENCES media_objects(id) ON DELETE SET NULL;
