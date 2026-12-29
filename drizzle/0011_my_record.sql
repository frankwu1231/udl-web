-- 第 46 版：學生自己的學習紀錄開關（依學生代號，和研究階段一樣不分工作區）。沒有設定時由網站依研究階段決定預設值。
-- study＝主持人登記為研究受試者（例如只做紙本探測）：預設關閉，要打開也要再確認
CREATE TABLE `record_switch` (
  `student` text PRIMARY KEY NOT NULL,
  `on_value` integer NOT NULL,
  `study` integer NOT NULL DEFAULT 0,
  `actor` text NOT NULL,
  `at` integer NOT NULL
);
