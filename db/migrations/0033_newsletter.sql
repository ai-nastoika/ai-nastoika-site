ALTER TABLE `users` ADD `newsletter_optout` int DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE TABLE `newsletter_log` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`campaign` varchar(64) NOT NULL,
	`user_id` bigint unsigned NOT NULL,
	`email` varchar(320) NOT NULL,
	`status` varchar(16) NOT NULL,
	`error` varchar(255),
	`sent_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `newsletter_log_id` PRIMARY KEY(`id`),
	CONSTRAINT `newsletter_log_campaign_user` UNIQUE(`campaign`,`user_id`)
);
