CREATE TABLE `site_settings` (
	`key` varchar(64) NOT NULL,
	`value` varchar(255) NOT NULL DEFAULT '',
	CONSTRAINT `site_settings_key` PRIMARY KEY(`key`)
);
