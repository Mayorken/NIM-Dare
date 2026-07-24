CREATE TABLE `challenges` (
	`id` text PRIMARY KEY NOT NULL,
	`emoji` text DEFAULT '🔥' NOT NULL,
	`title` text NOT NULL,
	`reward_luna` integer NOT NULL,
	`accent` text DEFAULT 'yellow' NOT NULL,
	`creator_address` text,
	`status` text DEFAULT 'open' NOT NULL,
	`deadline_at` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `participants` (
	`id` text PRIMARY KEY NOT NULL,
	`challenge_id` text NOT NULL,
	`participant_id` text NOT NULL,
	`joined_at` integer NOT NULL,
	FOREIGN KEY (`challenge_id`) REFERENCES `challenges`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `participants_challenge_device_unique` ON `participants` (`challenge_id`,`participant_id`);