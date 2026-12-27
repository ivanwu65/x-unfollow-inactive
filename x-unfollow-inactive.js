// X 不活躍帳號檢查器 V5（修復版）
// 使用方式：在 x.com 你自己的 Following 頁面開啟 DevTools Console，整段貼上執行。
// 預設 DRY_RUN: true，只列名單、不退追。確認名單無誤後，再改成 false 重新執行。
(async function () {
  const CONFIG = {
    DAYS_INACTIVE: 30,
    MAX_CHECK: 50,
    DRY_RUN: true, // 安全預設：先只列名單
    MIN_DELAY_MS: 2500,
    MAX_DELAY_MS: 5500,
    MAX_WAIT_LOAD_MS: 10000,
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const randomDelay = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
  const now = new Date();
  const cutoffTime = now.getTime() - CONFIG.DAYS_INACTIVE * 24 * 60 * 60 * 1000;

  const parseXDateText = (text) => {
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 6);
    const headerText = lines.join(' | ');

    if (/(剛剛|秒|分鐘?|小時|\b\d+[smh]\b|\bnow\b)/i.test(headerText)) {
      return new Date(now.getTime());
    }
    const daysMatch = headerText.match(/(\d+)\s*天|\b(\d+)d\b/i);
    if (daysMatch) {
      const days = parseInt(daysMatch[1] || daysMatch[2], 10);
      return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    }
    const zhFull = headerText.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
    if (zhFull) {
      return new Date(parseInt(zhFull[1], 10), parseInt(zhFull[2], 10) - 1, parseInt(zhFull[3], 10));
    }
    const zhShort = headerText.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
    if (zhShort) {
      const m = parseInt(zhShort[1], 10) - 1;
      const d = parseInt(zhShort[2], 10);
      let date = new Date(now.getFullYear(), m, d);
      if (date.getTime() > now.getTime() + 24 * 60 * 60 * 1000) date.setFullYear(now.getFullYear() - 1);
      return date;
    }
    const enFull = headerText.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2}),?\s+(\d{4})\b/i);
    if (enFull) return new Date(`${enFull[1]} ${enFull[2]}, ${enFull[3]}`);
    const enShort = headerText.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2})\b/i);
    if (enShort) {
      let date = new Date(`${enShort[1]} ${enShort[2]}, ${now.getFullYear()}`);
      if (date.getTime() > now.getTime() + 24 * 60 * 60 * 1000) date.setFullYear(now.getFullYear() - 1);
      return date;
    }
    return null;
  };

  console.log(`🚀 啟動 X 不活躍帳號檢查器 V5 | DRY_RUN: ${CONFIG.DRY_RUN}`);
  console.log(`📅 基準日：${new Date(cutoffTime).toISOString().split('T')[0]} 之前未發文視為不活躍`);

  const getFollowingButtons = () =>
    Array.from(document.querySelectorAll('button')).filter((b) =>
      /^(正在跟隨|跟隨中|Following)$/i.test((b.innerText || '').trim())
    );

  const findHandleFromButton = (btn) => {
    let el = btn.parentElement;
    for (let i = 0; i < 8 && el; i++) {
      const links = Array.from(el.querySelectorAll('a[href^="/"]'));
      const candidate = links.find((a) => {
        const href = a.getAttribute('href') || '';
        return /^\/[A-Za-z0-9_]+$/.test(href) &&
          !/^\/(home|explore|notifications|messages|i|search|settings|compose)$/i.test(href);
      });
      if (candidate) return candidate.getAttribute('href').slice(1);
      const match = (el.innerText || '').match(/@([A-Za-z0-9_]{1,15})/);
      if (match) return match[1];
      el = el.parentElement;
    }
    return null;
  };

  const findButtonByHandle = (handle) =>
    getFollowingButtons().find((b) => findHandleFromButton(b) === handle) || null;

  if (getFollowingButtons().length === 0) {
    console.error('❌ 畫面上找不到「正在跟隨 / 跟隨中 / Following」按鈕，請確認你在 following 頁面且名單已載入。');
    return;
  }

  const workerWin = window.open('', 'X_Checker_Worker', 'width=500,height=700,left=100,top=100');
  if (!workerWin) {
    console.error('❌ 無法開啟檢查視窗！請允許 x.com 顯示彈出式視窗。');
    return;
  }

  const visited = new Set();
  const inactiveList = [];
  let checkedCount = 0;
  let errorCount = 0;

  while (checkedCount < CONFIG.MAX_CHECK) {
    const buttons = getFollowingButtons();
    let foundNew = false;

    for (const btn of buttons) {
      if (checkedCount >= CONFIG.MAX_CHECK) break;
      const handle = findHandleFromButton(btn);
      if (!handle || visited.has(handle)) continue;

      visited.add(handle);
      foundNew = true;
      checkedCount++;
      console.log(`[${checkedCount}/${CONFIG.MAX_CHECK}] 檢查 @${handle} ...`);

      try {
        workerWin.location.href = `https://x.com/${handle}`;
        let waited = 0;
        let articles = [];
        while (waited < CONFIG.MAX_WAIT_LOAD_MS) {
          await sleep(500);
          waited += 500;
          try {
            const doc = workerWin.document;
            if (doc && doc.readyState !== 'loading') {
              const found = doc.querySelectorAll('article');
              if (found.length > 0) { articles = Array.from(found); break; }
            }
          } catch (e) { /* 跨頁載入中，繼續等 */ }
        }

        if (articles.length === 0) {
          errorCount++;
          console.log(`  ⚠️ @${handle}: 抓不到推文（可能沒發過文或受保護），跳過不退追。`);
          continue;
        }

        let latestDate = null;
        let isPinnedSkipped = false;

        for (const article of articles) {
          const text = article.innerText || '';
          const topLines = text.split('\n').slice(0, 3).join(' ');
          if (/Pinned|置頂|已置頂/i.test(topLines)) { isPinnedSkipped = true; continue; }

          // 優先用 <time datetime>，比純文字解析可靠
          const timeEl = article.querySelector('time[datetime]');
          if (timeEl) {
            const parsed = new Date(timeEl.getAttribute('datetime'));
            if (!isNaN(parsed.getTime())) { latestDate = parsed; break; }
          }
          const parsed = parseXDateText(text);
          if (parsed && !isNaN(parsed.getTime())) { latestDate = parsed; break; }
        }

        if (!latestDate) {
          errorCount++;
          console.log(`  ⚠️ @${handle}: 無法解析日期，跳過不退追。`);
        } else {
          const dateStr = latestDate.toISOString().split('T')[0];
          const isInactive = latestDate.getTime() < cutoffTime;
          if (isInactive) {
            console.log(`  ❌ @${handle}: 最後發文 ${dateStr}（超過 ${CONFIG.DAYS_INACTIVE} 天）${isPinnedSkipped ? ' [已跳過置頂]' : ''}`);
            inactiveList.push({ handle, lastPost: dateStr });

            if (!CONFIG.DRY_RUN) {
              // 重新找按鈕，避免原按鈕因捲動/重繪失效
              const freshBtn = findButtonByHandle(handle) || btn;
              freshBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
              await sleep(400);
              freshBtn.click();
              await sleep(randomDelay(800, 1400));
              const confirmBtn =
                document.querySelector('[data-testid="confirmationSheetConfirm"]') ||
                Array.from(document.querySelectorAll('button')).find((b) =>
                  /^(取消跟隨|取消追蹤|Unfollow)$/i.test((b.innerText || '').trim())
                );
              if (confirmBtn) {
                confirmBtn.click();
                console.log(`     👉 已取消跟隨 @${handle}`);
              } else {
                console.warn(`     ⚠️ 找不到取消跟隨確認按鈕，請手動處理 @${handle}`);
              }
            }
          } else {
            console.log(`  ✅ @${handle}: 最後發文 ${dateStr}（活躍）${isPinnedSkipped ? ' [已跳過置頂]' : ''}`);
          }
        }
      } catch (err) {
        errorCount++;
        console.warn(`  ⚠️ @${handle} 發生錯誤:`, err.message);
      }
      await sleep(randomDelay(CONFIG.MIN_DELAY_MS, CONFIG.MAX_DELAY_MS));
    }

    if (!foundNew) {
      console.log('⬇️ 往下捲動載入更多帳號...');
      window.scrollBy(0, window.innerHeight * 0.8);
      await sleep(3000);
      const allVisited = getFollowingButtons().every((b) => {
        const h = findHandleFromButton(b);
        return !h || visited.has(h);
      });
      if (allVisited) { console.log('🏁 已到達名單底部或無法載入更多帳號。'); break; }
    }
  }

  workerWin.close();
  console.log('🎉 檢查完成！');
  console.log(`統計：共檢查 ${checkedCount} 個 | 失敗/跳過 ${errorCount} 個 | 不活躍 ${inactiveList.length} 個`);
  if (inactiveList.length > 0) console.table(inactiveList);
})();
