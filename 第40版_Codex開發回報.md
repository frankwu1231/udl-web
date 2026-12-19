# 第 40 版：開發回報

分工：15 項功能與對應測試由 Codex 分四個階段寫成，每階段由 Claude 檢查程式碼後 commit。Codex 在最後階段開始時額度用完，版本號、README、說明頁更新紀錄、最後一次完整測試和這份回報由 Claude 接手（內容依 Codex 各階段回報與程式碼整理）。

全程只在本機開發與測試，沒有部署，沒有連正式網站、正式資料庫或正式試算表。

## 每一項做了什麼

| 項目 | 主要檔案與函式 |
|---|---|
| 八個新設定 | `learning-flow.js`（`defaults`、`valid()`、`PROFILES`、`aidForm()`、`readAids()`）、`teacher.js`、`research.js`（`pick`）、`study-common.js`、`seven.js`、`worker/index.js`、`seven-guide.html` |
| 1 周長圖 | `act-unit12.js`（`perFig()`、`sidePaths()`）、`act-core.js`（`gridSVG` 加 `padX`）、`act.css`。格子改淡底細線，標籤不再被切掉 |
| 2 一條一條描邊 | `step-demo.js`（`traceSides()`、`atSide()`） |
| 3 第一段不指圖形中央 | `act-core.js`（`demoScenes()`、`demoIntro`）、`step-demo.js`（`sideStart()`） |
| 4 2-1、2-3 各步示範 | `act-unit12.js` 各步驟的 `demo`、`demoBlank` |
| 5 長方形、正方形面積示範 | `step-demo.js`（`script()`） |
| 6 提示在圖上動作 | `act-unit12.js`、`act-unit3.js`、`act-unit45.js`、`seven.js`（`pulseFor()`、`figure()`）、`seven-geometry.js` |
| 7 先判斷 | `act-core.js`（`judgment()`、`register()`）、`seven.js`（`issueRaw()`、`answerText()`、`demoShape()`）、`act-unit3.js` |
| 8 2-4 混合練習 | `act-unit12.js`（`mixAP`）、`content-area.js`、`lesson-defaults.json`、`zhuyin.js` |
| 9 自己挑戰題 | `act-core.js`（`paperRect()`、`paperTask()`）、各活動的 `paper()`、`seven.js`（`startPaper()`、`paperView()`）、`research.js`、`worker/index.js` |
| 10 混合複習 | `seven.js`（`reviewId()`、`advanceLesson()`） |
| 11 自動示範、分階段練習 | `seven.js`（`shouldPlayDemo()`、`playNextDemo()`、`ladder()`、`mode()`） |
| 12 自動朗讀 | `seven.js`（`readOnEntry()`、`readWhenReady()`、`cancelAutoRead()`）、`step-demo.js` |
| 13 最少協助 | `seven.js`（`nextSupport()`、`stuckPick()`）、`research.js`（`askTeacher`）、`research/試用紀錄.gs` |
| 14 計算輔助 | `seven.js`（`calcPlan()`、`calcContent()`、`bindCalc()`）、`seven.css` |
| 15 單位圖示 | `act-core.js`（`unitLabel()`），`seven.js` 共用，`clean()` 排除圖示 |
| 版本與文件 | `SITE_VERSION`、`research.js` 的 `VERSION` 改 `v40`；快取參數改 `20261219-40`；README、`seven-guide.html` |

## 和規格不同的地方

1. **3-2 知道面積找邊長的先判斷**：改問「題目已經告訴你什麼？」，答案是面積，單位是公分。照規格問「這題要算什麼？」只能選面積或周長，但這題要找的是邊長，兩個選項都不對。
2. **「這次做幾題」加 2 題選項**：原本只有 0、3、5、8、10，規格測試第 5 項要用 2 題。
3. **研究階段 BC 不自動播示範，也不套用分階段練習**：避免干擾原有的小老師預測任務。
4. **研究階段 A 和維持期不啟用**自己挑戰、混合複習、自動示範、分階段練習、自動朗讀、最少協助、計算輔助。
5. **示範影片關閉時的最少協助**：看完第 3 層提示後，直接給「請老師」和「休息」。
6. **最少協助開啟時，按「我卡住了」直接給下一層提示**，不再出現「先自己試試看」的提醒（`tryFirst`）。
7. **複習題輪流的例外**：前面只有面積或只有周長的活動時，用有的那一類；都沒有就跳過。
8. **3-2 正方形的九九表**：讓學生自己選列，先亮出相關的列會洩漏答案。
9. **2-3 的 A、B 兩圖**：共用一張 SVG，分別描邊和加總。
10. **慢速描線**：沿用播放器原有的 2.2 倍時間，不是剛好加倍。
11. **單位圖示**：依規格不受新設定控制，面積教材包一律顯示（「格」「塊」用空心方形）。

## 修改過的舊測試

- 第 35 版全形數字測試：明確寫 `judgeFirst: false`，避免沿用前一項測試套用的建議設定。斷言不變。
- 第 30 版 CSV 測試：原本要求「無效點擊次數」是最後一欄，改成逐欄檢查完整表頭，舊欄位順序必須和以前相同。
- 版本字串 `v39` 改 `v40`。

## 測試結果

- 改版前基準：156 項全部通過。
- 改版後 `npm run build` 成功，完整 `npm test`：**183 項通過，0 失敗，0 略過**（約 12 分鐘，瀏覽器測試有實際執行）。其中 27 項是新增的第 40 版測試，涵蓋規格列的 12 項。

## 還沒做或沒把握的地方

- 沒有在實體平板上試過。自動朗讀、示範語音和動畫的同步只用模擬的中文語音測過，要現場確認。
- 老師自己上傳的示範影片，有些平板會擋自動播放，還沒確認。
- BC 階段題末對照時重新整理，只檢查過程式碼，建議複測。
- 挑戰題題目上傳時，後端只接受教材固定的題句。日後新增題目情境，要同時更新 `worker/index.js` 的 `paperPrompts`，否則題目欄會是空的。
- 「請老師次數」這一欄需要老師另外更新正式試算表的 Apps Script（`research/試用紀錄.gs`）。更新前，這個數字會放在「其他」欄。

## 第 1 輪複測後的修正（2026-12-19）

Codex 依 `第40版_Codex測試說明.md` 複測，提出 8 項意見，Claude 全部採用並修正。

| 意見 | 修正 |
|---|---|
| 1 建議設定選 3 題時，第 2 題就是挑戰題 | 照 Codex 建議不改老師選的題數。備課頁和教師觀察新增一行說明，直接寫出「一般題幾題、自己挑戰幾題、最多複習幾題」，少了「一起做」「自己做」或複習時會提醒（`learning-flow.js` 的 `aidPlan()`、`bindAidPlan()`） |
| 2 描邊、逐排的示範切斷前一句 | 先等開場句唸完再開始（`step-demo.js` 的 `opened()`） |
| 3 3-2 連問兩次已知條件 | 開「先判斷」時，原題改問「接下來要找什麼？」（`act-unit3.js`） |
| 4 手機上 2-3 兩圖標籤偏小 | 寬度小於 600 時，算周長的 A、B 改成上下排（`act-unit12.js` 的 `sameFig()`） |
| 5 「再做一次這題」換成另一題 | 重做保留原題，也不多算一題；重新整理後也一樣（`seven.js`） |
| 6 預設設定少了原有說明 | 進一步精簡改成「精簡畫面」和「自動朗讀」都開啟才作用，老師勾選的自問卡照常顯示（`seven.js`、`seven.css`、`act-core.js` 的 `brief()`） |
| 7 示範沒播完就能請老師 | 看完示範再答錯，才提供請老師。為了避免影片播不完而卡住，同一步第二次開示範後也會提供（`seven.js` 的 `nextSupport()`） |
| 8 老師影片不能自動播放時，讀題一直等 | 顯示「按 ▶ 看老師的示範」，並恢復讀題（`seven.js` 的 `mountVideo()`） |

新增 6 項回歸測試。原有的「最少協助」測試改成等示範播完再答錯。

仍要在實體平板確認：實際朗讀的聲音與停止、動畫和語音的同步、老師上傳的影片。

修正後完整 `npm test`：**189 項通過，0 失敗，0 略過**。前一次完整執行有 2 項等示範播完時逾時，單獨重跑都通過，修正前後所需時間相同，所以把這兩項的等待上限從 30、25 秒放寬到 60 秒，檢查內容不變。
