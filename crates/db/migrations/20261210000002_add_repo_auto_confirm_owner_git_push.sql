ALTER TABLE repos
ADD COLUMN auto_confirm_owner_git_push INTEGER NOT NULL DEFAULT 0;
