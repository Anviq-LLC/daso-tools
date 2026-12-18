CREATE TABLE `licenses` (
	`resource_id` text PRIMARY KEY NOT NULL,
	`status` text NOT NULL,
	`files` text DEFAULT '[]' NOT NULL,
	`at` text NOT NULL
);
