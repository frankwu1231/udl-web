-- 第三年：同時事件紀錄（同期的原班教學、家庭練習、其他科技支持）。只存代號；刪除只做標記，原始紀錄保留
CREATE TABLE `y3_outside_events` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `student` text NOT NULL,
  `kind` text NOT NULL,
  `from_day` text NOT NULL,
  `to_day` text NOT NULL,
  `area` text NOT NULL,
  `minutes` integer,
  `note` text NOT NULL DEFAULT '',
  `actor` text NOT NULL,
  `at` integer NOT NULL,
  `void_at` integer,
  `void_by` text NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE INDEX `y3_outside_events_student` ON `y3_outside_events` (`student`, `from_day`);
