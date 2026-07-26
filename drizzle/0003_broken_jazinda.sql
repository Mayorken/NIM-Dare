CREATE TABLE `app_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `auth_nonces` (
	`nonce` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`used_at` integer
);
--> statement-breakpoint
CREATE INDEX `auth_nonces_expiry_idx` ON `auth_nonces` (`expires_at`);--> statement-breakpoint
CREATE TABLE `moderation_actions` (
	`id` text PRIMARY KEY NOT NULL,
	`actor` text NOT NULL,
	`action` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text NOT NULL,
	`reason` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `moderation_actions_target_idx` ON `moderation_actions` (`target_type`,`target_id`);--> statement-breakpoint
CREATE TABLE `rate_limits` (
	`key` text PRIMARY KEY NOT NULL,
	`window_start` integer NOT NULL,
	`count` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `reports` (
	`id` text PRIMARY KEY NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text NOT NULL,
	`reporter_key` text NOT NULL,
	`reporter_address_hash` text,
	`category` text NOT NULL,
	`details` text,
	`status` text DEFAULT 'open' NOT NULL,
	`created_at` integer NOT NULL,
	`resolved_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reports_target_reporter_unique` ON `reports` (`target_type`,`target_id`,`reporter_key`);--> statement-breakpoint
CREATE INDEX `reports_status_idx` ON `reports` (`status`);--> statement-breakpoint
CREATE INDEX `reports_target_idx` ON `reports` (`target_type`,`target_id`);--> statement-breakpoint
CREATE TABLE `submissions` (
	`id` text PRIMARY KEY NOT NULL,
	`challenge_id` text NOT NULL,
	`participant_id` text NOT NULL,
	`author_address` text,
	`caption` text,
	`media_key` text,
	`media_type` text,
	`media_bytes` integer,
	`moderation_status` text DEFAULT 'pending' NOT NULL,
	`report_count` integer DEFAULT 0 NOT NULL,
	`moderation_note` text,
	`reviewed_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`challenge_id`) REFERENCES `challenges`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `submissions_challenge_idx` ON `submissions` (`challenge_id`);--> statement-breakpoint
CREATE INDEX `submissions_moderation_idx` ON `submissions` (`moderation_status`);--> statement-breakpoint
CREATE TABLE `wallet_sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`address` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `wallet_sessions_address_idx` ON `wallet_sessions` (`address`);--> statement-breakpoint
ALTER TABLE `challenges` ADD `moderation_status` text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE `challenges` ADD `report_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `challenges` ADD `hidden_at` integer;--> statement-breakpoint
ALTER TABLE `challenges` ADD `moderation_note` text;--> statement-breakpoint
ALTER TABLE `challenges` ADD `cancelled_at` integer;--> statement-breakpoint
ALTER TABLE `challenges` ADD `cancel_reason` text;--> statement-breakpoint
CREATE INDEX `challenges_moderation_idx` ON `challenges` (`moderation_status`);--> statement-breakpoint
CREATE INDEX `challenges_status_idx` ON `challenges` (`status`);