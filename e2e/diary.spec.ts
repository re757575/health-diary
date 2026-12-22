import { crc32, deflateSync } from 'node:zlib'
import { expect, test, type Page } from '@playwright/test'

const openTab = (page: Page, name: '今天' | '趨勢' | '就醫' | '報告' | '設定') =>
  page.getByRole('tab', { name }).click()

/** 在某一餐輸入食物名稱並加入（預設 1 份） */
async function addFood(page: Page, meal: '早餐' | '午餐' | '晚餐', name: string) {
  await page.getByLabel(`新增食物：${meal}`).fill(name)
  await page.getByLabel(`新增食物：${meal}`).press('Enter')
}

/** 某一餐目前列出的某項食物（用移除按鈕定位，名稱是唯一的） */
const foodRow = (page: Page, meal: string, name: string) =>
  page.getByRole('group', { name: meal, exact: true }).getByRole('button', { name: `移除 ${name}` })

test('記錄一天 → 重新整理仍在 → 產生 AI 提示詞', async ({ page }) => {
  await page.goto('./')

  // 體重可以填到小數第二位
  await page.getByLabel('體重（kg）').fill('70.25')
  await page.getByLabel('腰圍（cm）').fill('85.5')
  await page.getByLabel('睡覺醒來（次）').fill('2')
  await page.getByLabel('入睡時間').fill('23:30')
  await page.getByLabel('起床時間').fill('07:00')
  await addFood(page, '早餐', '燕麥奶')
  await addFood(page, '早餐', '香蕉')
  await page
    .getByRole('group', { name: '睡眠品質（1–5）' })
    .getByRole('button', { name: '4' })
    .click()
  const moodFive = page
    .getByRole('group', { name: '心情／精神（1–5）' })
    .getByRole('button', { name: '5' })
  await moodFive.hover()
  await expect(page.getByRole('tooltip')).toContainText('很好：心情愉快，精神充沛')
  await moodFive.click()
  await page.getByRole('button', { name: '新增排便' }).click()
  await page
    .getByRole('group', { name: '布里斯托（1–7）' })
    .getByRole('button', { name: '4' })
    .click()
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()

  // 資料存在裝置上：重新整理後仍在
  await page.reload()
  await expect(foodRow(page, '早餐', '燕麥奶')).toBeVisible()
  await expect(foodRow(page, '早餐', '香蕉')).toBeVisible()
  // 評分按鈕：重新整理後仍是選取狀態，再點一次可取消
  const mood = page
    .getByRole('group', { name: '心情／精神（1–5）' })
    .getByRole('button', { name: '5' })
  await expect(mood).toHaveAttribute('aria-pressed', 'true')
  await mood.click()
  await expect(mood).toHaveAttribute('aria-pressed', 'false')

  await openTab(page, '趨勢')
  await expect(
    page
      .getByRole('region', { name: '歷史紀錄' })
      .getByText('70.25 kg · 腰圍 85.5 cm · 睡 7.5 小時 · 醒來 2 次'),
  ).toBeVisible()

  await openTab(page, '設定')
  await page.getByRole('button', { name: '產生 AI 提示詞' }).click()
  const prompt = page.getByLabel('提示詞')
  await expect(prompt).toContainText('體重：70.25 kg')
  await expect(prompt).toContainText('腰圍：85.5 cm')
  await expect(prompt).toContainText('中途醒來 2 次')
  await expect(prompt).toContainText('早餐：燕麥奶 1 份、香蕉 1 份')
  await expect(prompt).toContainText('布里斯托 4 型')
  // 重新整理後取消的是畫面上的選取，已儲存的紀錄不受影響
  await expect(prompt).toContainText('品質 4/5')
  await expect(prompt).toContainText('心情／精神：5/5')
})

test('填寫基本資料與已知疾病 → 重新整理仍在 → 出現在 AI 提示詞', async ({ page }) => {
  await page.goto('./')
  await openTab(page, '設定')

  await page.getByLabel('生日').fill('1990-05-20')
  await page.getByLabel('身高（cm）').fill('175')
  await page.getByLabel('性別').selectOption({ label: '男' })
  await page.getByRole('button', { name: '儲存基本資料' }).click()
  await expect(page.getByText('已儲存基本資料')).toBeVisible()

  await page.getByLabel('疾病名稱').fill('高血壓')
  await page.getByLabel('開始時間').fill('2020-03')
  await page.getByLabel(/疾病備註/).fill('每日服藥')
  await page.getByRole('button', { name: '新增疾病' }).click()
  await expect(page.getByText('已新增「高血壓」')).toBeVisible()

  await page.reload()
  await openTab(page, '設定')
  await expect(page.getByLabel('身高（cm）')).toHaveValue('175')
  await expect(page.getByText('穩定控制中 · 2020-03 起 · 每日服藥')).toBeVisible()

  // 提示詞需要至少一天的紀錄
  await openTab(page, '今天')
  await page.getByLabel('體重（kg）').fill('70')
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()

  await openTab(page, '設定')
  await page.getByRole('button', { name: '產生 AI 提示詞' }).click()
  const prompt = page.getByLabel('提示詞')
  await expect(prompt).toContainText('- 身高：175 cm')
  await expect(prompt).toContainText('- 高血壓（2020-03 起，穩定控制中）：每日服藥')

  // 刪除後可以復原，內容不變，重新整理後也還在
  await page.getByRole('button', { name: '刪除 高血壓' }).click()
  await expect(page.getByText('尚未填寫。沒有已知疾病可略過。')).toBeVisible()
  await page.getByRole('button', { name: '復原' }).click()
  await expect(page.getByText('已復原「高血壓」')).toBeVisible()
  await page.reload()
  await openTab(page, '設定')
  await expect(page.getByText('穩定控制中 · 2020-03 起 · 每日服藥')).toBeVisible()

  // 不復原就是真的刪掉：重新整理後復原按鈕消失，疾病不會回來
  await page.getByRole('button', { name: '刪除 高血壓' }).click()
  await expect(page.getByText('已刪除「高血壓」')).toBeVisible()
  await page.reload()
  await openTab(page, '設定')
  await expect(page.getByText('尚未填寫。沒有已知疾病可略過。')).toBeVisible()
  await expect(page.getByRole('button', { name: '復原' })).toHaveCount(0)
})

test('匯出備份（下載並分享）→ 匯入到全新環境還原資料', async ({ page, browser }) => {
  // 測試用的瀏覽器沒有系統分享選單：換成假的，記下收到的檔名
  await page.addInitScript(`
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true })
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data) => {
        window.sharedFileName = data.files[0].name
      },
    })
  `)
  await page.goto('./')
  await openTab(page, '設定')
  await page.getByLabel('身高（cm）').fill('172')
  await page.getByRole('button', { name: '儲存基本資料' }).click()
  await expect(page.getByText('已儲存基本資料')).toBeVisible()
  await page.getByLabel('疾病名稱').fill('胃食道逆流')
  await page.getByRole('button', { name: '新增疾病' }).click()
  await expect(page.getByText('已新增「胃食道逆流」')).toBeVisible()
  await openTab(page, '今天')
  await page.getByLabel('體重（kg）').fill('68.2')
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()

  await openTab(page, '設定')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: '匯出備份' }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/^health-diary-\d{4}-\d{2}-\d{2}\.json$/)
  await expect(page.getByText('已下載備份檔並分享')).toBeVisible()
  expect(await page.evaluate('window.sharedFileName')).toBe(download.suggestedFilename())
  const backupPath = await download.path()

  // 新的 browser context 沒有任何資料
  const context = await browser.newContext()
  const fresh = await context.newPage()
  await fresh.goto(page.url())
  await openTab(fresh, '趨勢')
  await expect(fresh.getByText('還沒有紀錄。')).toBeVisible()

  await openTab(fresh, '設定')
  await fresh.getByLabel('匯入備份').setInputFiles(backupPath)
  await expect(fresh.getByText('已匯入 1 筆紀錄與 1 項疾病')).toBeVisible()
  await expect(
    fresh.getByRole('region', { name: '已知疾病' }).getByText('胃食道逆流'),
  ).toBeVisible()
  await expect(fresh.getByLabel('身高（cm）')).toHaveValue('172')
  await openTab(fresh, '趨勢')
  await expect(fresh.getByRole('region', { name: '歷史紀錄' }).getByText('68.2 kg')).toBeVisible()
  await context.close()
})

test('分頁：切換不丟輸入；歷史紀錄按編輯回到今天並載入那一天；前一天後一天', async ({ page }) => {
  await page.goto('./')
  await expect(page.getByRole('tab', { name: '今天' })).toHaveAttribute('aria-selected', 'true')

  // 還沒儲存的輸入，切到別的分頁再回來仍在
  await page.getByLabel('體重（kg）').fill('70')
  await openTab(page, '設定')
  await expect(page.getByRole('region', { name: '每日紀錄' })).toBeHidden()
  await openTab(page, '今天')
  await expect(page.getByLabel('體重（kg）')).toHaveValue('70')
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()

  // 前一天沒有紀錄：表單是空的，補填後存起來
  const today = await page.getByLabel('日期', { exact: true }).inputValue()
  await page.getByRole('button', { name: '前一天', exact: true }).click()
  await expect(page.getByLabel('日期', { exact: true })).not.toHaveValue(today)
  await expect(page.getByLabel('體重（kg）')).toHaveValue('')
  await page.getByLabel('體重（kg）').fill('69')
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()
  const yesterday = await page.getByLabel('日期', { exact: true }).inputValue()

  // 後一天載入的是今天的紀錄，不是前一天的
  await page.getByRole('button', { name: '後一天', exact: true }).click()
  await expect(page.getByLabel('日期', { exact: true })).toHaveValue(today)
  await expect(page.getByLabel('體重（kg）')).toHaveValue('70')

  // 到「趨勢」的歷史紀錄編輯前一天：切回「今天」並載入 69
  await openTab(page, '趨勢')
  await page.getByRole('button', { name: `編輯 ${yesterday}` }).click()
  await expect(page.getByRole('tab', { name: '今天' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByLabel('日期', { exact: true })).toHaveValue(yesterday)
  await expect(page.getByLabel('體重（kg）')).toHaveValue('69')
})

test('睡眠時數：即時顯示；超過 12 小時要確認、不畫進趨勢圖，改正時間後可直接儲存', async ({
  page,
}) => {
  await page.goto('./')

  await page.getByLabel('入睡時間').fill('23:50')
  await page.getByLabel('起床時間').fill('07:40')
  await expect(page.getByText('睡 7.8 小時')).toBeVisible()

  // 入睡時間誤填成上午 11:50
  await page.getByLabel('入睡時間').fill('11:50')
  await expect(page.getByText(/睡 19\.8 小時，時間是不是填錯了/)).toBeVisible()
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('請確認入睡與起床時間')

  // 第一次沒有寫入：重新整理後的內容是從草稿還原的，不是已存的紀錄
  await page.reload()
  await expect(page.getByRole('region', { name: '還原的草稿' })).toBeVisible()
  await expect(page.getByLabel('入睡時間')).toHaveValue('11:50')

  // 時間確實是這樣（例如夜班）：確認後才儲存
  await page.getByLabel('入睡時間').fill('11:50')
  await page.getByLabel('起床時間').fill('07:40')
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await page.getByRole('button', { name: '睡眠 19.8 小時無誤，儲存' }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('入睡時間')).toHaveValue('11:50')

  // 趨勢頁：疑似填錯的睡眠不畫進圖，並說明原因
  await openTab(page, '趨勢')
  const sleepChart = page.getByRole('figure', { name: '睡眠時數趨勢' })
  await expect(sleepChart).toContainText('最近 30 天還沒有睡眠紀錄')
  await expect(sleepChart).toContainText('1 天的睡眠時數超過 12 小時')
  await openTab(page, '今天')

  // 改正後不再警告，一次儲存
  await page.getByLabel('入睡時間').fill('23:50')
  await expect(page.getByText(/是不是填錯了/)).toHaveCount(0)
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()

  // 改正後睡眠回到趨勢圖，不再有說明
  await openTab(page, '趨勢')
  await expect(sleepChart).toContainText('最新 7.8 小時')
  await expect(sleepChart).not.toContainText('超過 12 小時')
})

test('快速輸入：飲水 +250、時間「現在」按鈕、複製前一天的餐點', async ({ page }) => {
  await page.goto('./')

  // 飲水 +250 ml 累加
  await page.getByRole('button', { name: '飲水加 250 ml' }).click()
  await page.getByRole('button', { name: '飲水加 250 ml' }).click()
  await expect(page.getByLabel('飲水（ml）')).toHaveValue('500')

  // 「現在」按鈕填入目前時間（HH:mm）
  await page.getByRole('button', { name: '新增排便' }).click()
  await expect(page.getByLabel('時間', { exact: true })).toHaveValue('')
  await page.getByRole('button', { name: '填入現在時刻：第 1 次排便' }).click()
  await expect(page.getByLabel('時間', { exact: true })).toHaveValue(/^\d{2}:\d{2}$/)

  await addFood(page, '早餐', '豆漿')
  await addFood(page, '早餐', '蛋餅')
  await addFood(page, '午餐', '雞腿便當')
  await page.getByLabel('體重（kg）').fill('68')
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()
  const saved = await page.getByLabel('日期', { exact: true }).inputValue()

  // 隔天的表單是空的；複製前一天只帶餐點，體重、飲水、排便不帶，也還沒儲存
  await page.getByRole('button', { name: '後一天', exact: true }).click()
  await expect(page.getByLabel('日期', { exact: true })).not.toHaveValue(saved)
  await expect(foodRow(page, '早餐', '豆漿')).toHaveCount(0)
  await addFood(page, '午餐', '自己做的午餐')
  await page.getByRole('button', { name: '複製前一天的餐點' }).click()
  await expect(page.getByRole('status')).toContainText(`已帶入 ${saved} 的 1 個餐別`)
  await expect(foodRow(page, '早餐', '豆漿')).toBeVisible()
  await expect(foodRow(page, '早餐', '蛋餅')).toBeVisible()
  await expect(foodRow(page, '午餐', '自己做的午餐')).toBeVisible()
  await expect(foodRow(page, '午餐', '雞腿便當')).toHaveCount(0)
  await expect(page.getByLabel('體重（kg）')).toHaveValue('')
  await expect(page.getByLabel('飲水（ml）')).toHaveValue('')
  await expect(page.getByRole('button', { name: /^填入現在時刻：第/ })).toHaveCount(0)

  // 帶入後按儲存才寫入，重新整理後仍在
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: '後一天', exact: true }).click()
  await expect(foodRow(page, '早餐', '豆漿')).toBeVisible()
  await expect(foodRow(page, '午餐', '自己做的午餐')).toBeVisible()
})

test('症狀：點選＋輕中重 → 自訂症狀 → 趨勢頁出現天數 → 隔天清單有自訂症狀 → 進 AI 提示詞', async ({
  page,
}) => {
  await page.goto('./')

  const symptoms = page.getByRole('group', { name: '症狀', exact: true })
  await symptoms.getByRole('button', { name: '頭痛' }).click()
  await page
    .getByRole('group', { name: '頭痛的嚴重程度' })
    .getByRole('button', { name: '重' })
    .click()
  await symptoms.getByRole('button', { name: '鼻塞' }).click()
  // 自訂症狀：Enter 是新增，不會送出表單
  await page.getByLabel('新增其他症狀').fill('耳鳴')
  await page.getByLabel('新增其他症狀').press('Enter')
  await expect(symptoms.getByRole('button', { name: '耳鳴' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByText(/已儲存/)).toHaveCount(0)
  await page.getByLabel('症狀補充').fill('下午開車時腰椎酸痛')
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()

  // 重新整理後仍是選取狀態，嚴重程度也在
  await page.reload()
  await expect(
    page.getByRole('group', { name: '症狀', exact: true }).getByRole('button', { name: '頭痛' }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(
    page.getByRole('group', { name: '頭痛的嚴重程度' }).getByRole('button', { name: '重' }),
  ).toHaveAttribute('aria-pressed', 'true')

  // 趨勢頁：各症狀出現天數
  await openTab(page, '趨勢')
  const chart = page.getByRole('figure', { name: '症狀出現天數' })
  await expect(chart.getByRole('listitem').filter({ hasText: '頭痛' })).toContainText(
    '1 天（重 1）',
  )
  await expect(chart.getByRole('listitem').filter({ hasText: '鼻塞' })).toContainText(
    '1 天（輕 1）',
  )
  await expect(chart.getByRole('listitem').filter({ hasText: '耳鳴' })).toContainText(
    '1 天（輕 1）',
  )

  // 隔天的清單裡有自訂的「耳鳴」，但沒選
  await openTab(page, '今天')
  await page.getByRole('button', { name: '後一天', exact: true }).click()
  await expect(
    page.getByRole('group', { name: '症狀', exact: true }).getByRole('button', { name: '耳鳴' }),
  ).toHaveAttribute('aria-pressed', 'false')

  // AI 提示詞：症狀附上程度
  await openTab(page, '設定')
  await page.getByRole('button', { name: '產生 AI 提示詞' }).click()
  await expect(page.getByLabel('提示詞')).toContainText(
    '症狀：頭痛（重）、鼻塞（輕）、耳鳴（輕）；下午開車時腰椎酸痛',
  )
})

test('運動與今天的狀況：填寫後重新整理仍在，自訂標籤隔天出現在清單，進 AI 提示詞', async ({
  page,
}) => {
  await page.goto('./')

  await page.getByLabel('運動（分鐘）').fill('120')
  const tags = page.getByRole('group', { name: '今天的狀況' })
  await tags.getByRole('button', { name: '空氣品質差' }).click()
  await tags.getByRole('button', { name: '久坐' }).click()
  await page.getByLabel('新增其他狀況').fill('出差')
  await page.getByRole('button', { name: '新增狀況' }).click()
  await expect(tags.getByRole('button', { name: '出差' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()

  await page.reload()
  await expect(page.getByLabel('運動（分鐘）')).toHaveValue('120')
  await expect(tags.getByRole('button', { name: '空氣品質差' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(tags.getByRole('button', { name: '沒午休' })).toHaveAttribute(
    'aria-pressed',
    'false',
  )

  // 隔天：自訂的「出差」在清單裡但沒選，運動是空的
  await page.getByRole('button', { name: '後一天', exact: true }).click()
  await expect(page.getByLabel('運動（分鐘）')).toHaveValue('')
  await expect(tags.getByRole('button', { name: '出差' })).toHaveAttribute('aria-pressed', 'false')

  await openTab(page, '設定')
  await page.getByRole('button', { name: '產生 AI 提示詞' }).click()
  const prompt = page.getByLabel('提示詞')
  await expect(prompt).toContainText('- 運動：120 分鐘')
  await expect(prompt).toContainText('- 當日狀況：空氣品質差、久坐、出差')
})

test('AI 提示詞的資料品質備註：標出疑似填錯的睡眠與漏填的欄位', async ({ page }) => {
  await page.goto('./')

  // 今天：入睡誤填成上午，確認後儲存
  await page.getByLabel('入睡時間').fill('11:50')
  await page.getByLabel('起床時間').fill('07:40')
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await page.getByRole('button', { name: '睡眠 19.8 小時無誤，儲存' }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()

  // 前一天：只填體重，其餘核心欄位算漏填
  await page.getByRole('button', { name: '前一天', exact: true }).click()
  await page.getByLabel('體重（kg）').fill('68')
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()
  const yesterday = await page.getByLabel('日期', { exact: true }).inputValue()

  await openTab(page, '設定')
  await page.getByRole('button', { name: '產生 AI 提示詞' }).click()
  const prompt = page.getByLabel('提示詞')
  await expect(prompt).toContainText('# 資料品質備註')
  await expect(prompt).toContainText('疑似填錯：')
  await expect(prompt).toContainText('睡眠 19.8 小時（11:50 入睡、07:40 起床）')
  // 前一天漏填；今天的紀錄還可能在填，不列入
  await expect(prompt).toContainText(`- 沒填：飲水 1 天（${yesterday}）`)
  await expect(prompt).toContainText(`- 沒填：心情 1 天（${yesterday}）`)
  await expect(prompt).not.toContainText('體重 1 天')
})

test('漏填提示：列出沒填完的日子，補填跳到那天，補完後消失', async ({ page }) => {
  await page.goto('./')
  const notice = page.getByRole('region', { name: '未填完的紀錄' })
  await expect(notice).toHaveCount(0)

  // 前一天只填體重並儲存
  await page.getByRole('button', { name: '前一天', exact: true }).click()
  await page.getByLabel('體重（kg）').fill('68')
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()
  const yesterday = await page.getByLabel('日期', { exact: true }).inputValue()

  // 正在編輯那一天：列出缺漏，但不給補填
  await expect(notice).toContainText('最近有 1 天的紀錄沒填完')
  await expect(notice).toContainText('沒填：飲水、睡眠時間、心情')
  await expect(notice.getByText('編輯中')).toBeVisible()

  // 回到今天：可以按補填跳回前一天，體重還在
  await page.getByRole('button', { name: '後一天', exact: true }).click()
  await page.getByRole('button', { name: `補填 ${yesterday}` }).click()
  await expect(page.getByLabel('日期', { exact: true })).toHaveValue(yesterday)
  await expect(page.getByLabel('體重（kg）')).toHaveValue('68')

  // 補完所有核心欄位後存檔，提示消失
  await page.getByLabel('飲水（ml）').fill('2000')
  await page.getByLabel('入睡時間').fill('23:30')
  await page.getByLabel('起床時間').fill('07:00')
  await page
    .getByRole('group', { name: '心情／精神（1–5）' })
    .getByRole('button', { name: '3' })
    .click()
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()
  await expect(notice).toHaveCount(0)
})

test('趨勢：睡眠對心情與症狀的對照；睡眠填錯的日子不列入', async ({ page }) => {
  // 以今天往前數 1～6 天；前 3 天睡不夠、心情低、常有症狀，後 3 天睡得夠、心情好、沒症狀
  const dateOf = (daysAgo: number) => {
    const d = new Date()
    d.setDate(d.getDate() - daysAgo)
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  }
  const short = { bedtime: '01:00', wakeTime: '06:00' }
  const enough = { bedtime: '23:00', wakeTime: '07:00' }
  const entry = (daysAgo: number, sleep: object, mood: number, symptomItems: object[]) => ({
    date: dateOf(daysAgo),
    sleep,
    mood,
    symptomItems,
    meals: [],
    bowel: [],
  })
  const backup = {
    app: 'health-diary',
    version: 3,
    exportedAt: new Date().toISOString(),
    conditions: [],
    entries: [
      entry(1, short, 2, [{ name: '頭痛', severity: 2 }]),
      entry(2, short, 2, [{ name: '頭痛', severity: 1 }]),
      entry(3, short, 3, []),
      entry(4, enough, 4, []),
      entry(5, enough, 5, []),
      entry(6, enough, 4, [{ name: '鼻塞', severity: 1 }]),
      // 入睡誤填成上午：不列入睡眠對照
      entry(7, { bedtime: '11:50', wakeTime: '07:40' }, 3, []),
    ],
  }

  await page.goto('./')
  await openTab(page, '設定')
  await page.getByLabel('匯入備份').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  })
  await expect(page.getByText('已匯入 7 筆紀錄')).toBeVisible()

  await openTab(page, '趨勢')
  const figure = page.getByRole('figure', { name: '睡眠、心情與症狀對照' })
  await expect(figure.getByRole('img', { name: /共 7 天有紀錄/ })).toBeVisible()
  const table = figure.getByRole('table', { name: '睡眠對照表' })
  await expect(table.getByRole('row', { name: /睡不到 6.5 小時/ })).toContainText('3 天2.32／3 天')
  await expect(table.getByRole('row', { name: /睡 6.5 小時以上/ })).toContainText('3 天4.31／3 天')

  // 資料表：填錯的那天睡眠是「—」
  await figure.getByText('檢視資料表').click()
  const data = figure.getByRole('table', { name: '睡眠、心情與症狀資料表' })
  await expect(data.getByRole('row', { name: new RegExp(dateOf(7)) })).toContainText('—3/5沒有症狀')
})

test('可安裝的 PWA：有 manifest 與圖示，service worker 接手後離線也能開啟並存檔', async ({
  page,
  context,
}) => {
  await page.goto('./')

  const manifest = await page.request.get('manifest.webmanifest')
  expect(manifest.ok()).toBe(true)
  const { name, display, icons } = (await manifest.json()) as {
    name: string
    display: string
    icons: { src: string; purpose?: string }[]
  }
  expect(name).toBe('健康日記')
  expect(display).toBe('standalone')
  expect(icons.some((i) => i.purpose === 'maskable')).toBe(true)
  for (const icon of icons) expect((await page.request.get(icon.src)).ok()).toBe(true)

  // 等 service worker 安裝完並控制這個頁面，之後的請求才會從快取回應
  // （用字串是因為 e2e 的 tsconfig 沒有 DOM 型別）
  await page.waitForFunction('navigator.serviceWorker.controller !== null')

  await context.setOffline(true)
  await page.reload()
  await page.getByLabel('體重（kg）').fill('66')
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()
})

test('草稿：沒儲存就被關掉（重新整理），再開啟時還原；捨棄後回到空白', async ({ page }) => {
  await page.goto('./')
  await addFood(page, '早餐', '燕麥奶')
  await page.getByLabel('早餐備註').fill('早餐店')
  await page.getByLabel('體重（kg）').fill('70')

  // 模擬切到別的 App 時被系統關掉：直接重新載入，不經過儲存
  page.once('dialog', (dialog) => dialog.accept())
  await page.reload()

  await expect(page.getByRole('region', { name: '還原的草稿' })).toContainText(
    /已還原 \d{2}:\d{2} 沒儲存的內容/,
  )
  await expect(foodRow(page, '早餐', '燕麥奶')).toBeVisible()
  await expect(page.getByLabel('早餐備註')).toHaveValue('早餐店')
  await expect(page.getByLabel('體重（kg）')).toHaveValue('70')

  await page.getByRole('button', { name: '捨棄' }).click()
  await expect(foodRow(page, '早餐', '燕麥奶')).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('region', { name: '還原的草稿' })).toHaveCount(0)
  await expect(page.getByLabel('早餐備註')).toHaveValue('')
})

test('用藥：設定登記固定用藥 → 每日預設有吃、標沒吃、加臨時用藥 → 進 AI 提示詞', async ({
  page,
}) => {
  await page.goto('./')
  await openTab(page, '設定')
  const meds = page.getByRole('region', { name: '藥物與保健食品' })
  await meds.getByLabel('名稱').fill('DHC 持續型維他命C')
  await meds.getByLabel('劑量／用法').fill('1000mg')
  await meds.getByRole('button', { name: '新增藥物' }).click()
  await expect(meds.getByText('已新增「DHC 持續型維他命C」')).toBeVisible()

  await openTab(page, '今天')
  const vitC = page
    .getByRole('group', { name: '固定吃的藥' })
    .getByRole('button', { name: 'DHC 持續型維他命C' })
  await expect(vitC).toHaveAttribute('aria-pressed', 'true')
  await vitC.click()
  await expect(vitC).toHaveAttribute('aria-pressed', 'false')
  await page.getByLabel('新增其他臨時用藥').fill('普拿疼')
  await page.getByRole('button', { name: '新增臨時用藥' }).click()
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()

  // 重新整理後仍在
  await page.reload()
  await expect(vitC).toHaveAttribute('aria-pressed', 'false')

  await openTab(page, '設定')
  await page.getByRole('button', { name: '產生 AI 提示詞' }).click()
  const prompt = page.getByLabel('提示詞')
  await expect(prompt).toContainText('# 固定服用的藥物與保健食品')
  await expect(prompt).toContainText('- DHC 持續型維他命C（1000mg）：')
  await expect(prompt).toContainText('- 固定用藥沒吃：DHC 持續型維他命C')
  await expect(prompt).toContainText('- 臨時用藥：普拿疼')

  // 趨勢頁：今天開始吃、今天沒吃
  await openTab(page, '趨勢')
  await expect(page.getByRole('figure', { name: '固定用藥' })).toContainText(
    '服藥 0／1 天（沒吃 1 天）',
  )
})

test('常吃的食物：匯入清單 → 早餐直接點選 → 存檔後進 AI 提示詞', async ({ page }) => {
  await page.goto('./')
  await openTab(page, '設定')
  const foods = page.getByRole('region', { name: '常吃的食物' })
  await foods.getByLabel('貼上食物清單').fill('燕麥\n香蕉\n無糖豆漿')
  await foods.getByRole('button', { name: '匯入清單' }).click()
  await expect(foods.getByText('已加入 3 項')).toBeVisible()

  // 匯出清單：電腦上直接下載一行一個的文字檔
  const downloadPromise = page.waitForEvent('download')
  await foods.getByRole('button', { name: '匯出清單' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toMatch(/^health-diary-foods-\d{4}-\d{2}-\d{2}\.txt$/)
  const stream = await download.createReadStream()
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(chunk as Buffer)
  expect(Buffer.concat(chunks).toString('utf8')).toBe('燕麥\n香蕉\n無糖豆漿\n')
  await expect(foods.getByText('已匯出 3 項')).toBeVisible()

  await openTab(page, '今天')
  await page.getByLabel('新增食物：早餐').click()
  const chips = page.getByRole('group', { name: '常吃的食物：早餐' })
  await chips.getByRole('button', { name: '燕麥' }).click()
  await chips.getByRole('button', { name: '無糖豆漿' }).click()
  await expect(foodRow(page, '早餐', '燕麥')).toBeVisible()
  await page.getByLabel('無糖豆漿的單位').selectOption('杯')
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()

  await openTab(page, '設定')
  await page.getByRole('button', { name: '產生 AI 提示詞' }).click()
  await expect(page.getByLabel('提示詞')).toContainText('早餐：燕麥 1 份、無糖豆漿 1 杯')
})

test('食物可以拖曳到另一餐：存檔後重新整理仍在新的那一餐', async ({ page }) => {
  await page.goto('./')
  await addFood(page, '早餐', '燕麥奶')
  await addFood(page, '早餐', '香蕉')

  // 按住香蕉前面的把手，拖到午餐區塊上放開（先捲到兩者都在畫面內）
  const handle = page.getByRole('button', { name: '拖曳 香蕉' })
  // 把手捲到畫面上方，午餐就會在它下面的畫面內
  const top = (await handle.boundingBox())!.y
  await page.evaluate(`window.scrollBy(0, ${top - 120})`)
  const from = (await handle.boundingBox())!
  const lunch = (await page.getByRole('group', { name: '午餐', exact: true }).boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(lunch.x + lunch.width / 2, lunch.y + lunch.height / 2, { steps: 8 })
  // 拖的過程中：浮起的那一列跟著滑鼠走（只有一個），放開後收掉
  const ghost = page.locator('[data-drag-ghost]')
  await expect(ghost).toHaveCount(1)
  const ghostBox = (await ghost.boundingBox())!
  expect(Math.abs(ghostBox.y + ghostBox.height / 2 - (lunch.y + lunch.height / 2))).toBeLessThan(
    from.height,
  )
  await page.mouse.up()
  await expect(ghost).toHaveCount(0)

  await expect(foodRow(page, '早餐', '香蕉')).toHaveCount(0)
  await expect(foodRow(page, '早餐', '燕麥奶')).toBeVisible()
  await expect(foodRow(page, '午餐', '香蕉')).toBeVisible()

  await page.getByRole('button', { name: '儲存' }).click()
  await expect(page.getByRole('status').filter({ hasText: '已儲存' })).toBeVisible()
  await page.reload()
  await expect(foodRow(page, '午餐', '香蕉')).toBeVisible()
  await expect(foodRow(page, '早餐', '香蕉')).toHaveCount(0)
})

test('同一餐內拖曳重新排序：存檔後重新整理順序不變', async ({ page }) => {
  await page.goto('./')
  for (const name of ['燕麥奶', '香蕉', '豆漿']) await addFood(page, '早餐', name)
  const names = () =>
    Promise.all([1, 2, 3].map((n) => page.getByLabel(`早餐第 ${n} 項的名稱`).inputValue()))
  expect(await names()).toEqual(['燕麥奶', '香蕉', '豆漿'])

  // 先捲到早餐在畫面上方，再按住豆漿的把手，拖到第一列的上緣放開
  const first = page.getByLabel('早餐第 1 項的名稱')
  const top = (await first.boundingBox())!.y
  await page.evaluate(`window.scrollBy(0, ${top - 120})`)
  const handle = (await page.getByRole('button', { name: '拖曳 豆漿' }).boundingBox())!
  const firstBox = (await first.boundingBox())!
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(firstBox.x + firstBox.width / 2, firstBox.y + 4, { steps: 8 })
  await page.mouse.up()
  await expect.poll(names).toEqual(['豆漿', '燕麥奶', '香蕉'])

  await page.getByRole('button', { name: '儲存' }).click()
  await expect(page.getByRole('status').filter({ hasText: '已儲存' })).toBeVisible()
  await page.reload()
  expect(await names()).toEqual(['豆漿', '燕麥奶', '香蕉'])

  // 鍵盤：聚焦把手按往下，移一格，焦點跟著
  await page.getByRole('button', { name: '拖曳 豆漿' }).focus()
  await page.keyboard.press('ArrowDown')
  await expect.poll(names).toEqual(['燕麥奶', '豆漿', '香蕉'])
  await expect(page.getByRole('button', { name: '拖曳 豆漿' })).toBeFocused()
})

test('用照片辨識食物：貼上 AI 回覆 → 改名稱 → 匯入午餐 → 存檔後進 AI 提示詞', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('button', { name: '用照片辨識食物' }).click()
  const panel = page.getByRole('region', { name: '用照片辨識食物' })

  await panel.getByRole('button', { name: '複製提示詞' }).waitFor()
  await panel.getByLabel('貼上 AI 的回覆').fill(
    '好的，辨識結果如下：\n```json\n' +
      JSON.stringify({
        items: [
          { name: '雞腿便當', amount: 1, unit: '個' },
          { name: '無糖綠茶', amount: 1, unit: '瓶' },
        ],
        note: '外食',
      }) +
      '\n```',
  )
  await panel.getByRole('button', { name: '解析回覆' }).click()
  await panel.getByLabel('辨識結果第 2 項的名稱').fill('綠茶')
  await panel.getByLabel('匯入到').selectOption('lunch')
  await panel.getByRole('button', { name: '匯入 2 項' }).click()
  await expect(page.getByText('已加入 2 項到午餐，記得儲存')).toBeVisible()
  await expect(foodRow(page, '午餐', '雞腿便當')).toBeVisible()
  await expect(foodRow(page, '午餐', '綠茶')).toBeVisible()

  // 匯入後還能在餐點裡再改名稱
  await page.getByLabel('午餐第 1 項的名稱').fill('排骨便當')
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()

  await page.reload()
  await expect(foodRow(page, '午餐', '排骨便當')).toBeVisible()
  await expect(page.getByLabel('午餐備註')).toHaveValue('外食')
  await openTab(page, '設定')
  await page.getByRole('button', { name: '產生 AI 提示詞' }).click()
  await expect(page.getByLabel('提示詞')).toContainText('午餐：排骨便當 1 個、綠茶 1 瓶；外食')
})

test('匯入舊版備份：整段文字的餐點自動拆成一項項的食物，地點移到備註', async ({ page }) => {
  const today = await page.evaluate(() => {
    const d = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  })
  const backup = {
    app: 'health-diary',
    version: 5,
    exportedAt: new Date().toISOString(),
    conditions: [],
    entries: [
      {
        date: today,
        meals: [{ type: 'lunch', description: '外食：蒸餃x9 魯肉飯小 白飯1碗' }],
        bowel: [],
      },
    ],
  }

  await page.goto('./')
  await openTab(page, '設定')
  await page.getByLabel('匯入備份').setInputFiles({
    name: 'old.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  })
  await expect(page.getByText('已匯入 1 筆紀錄')).toBeVisible()

  await openTab(page, '今天')
  await expect(foodRow(page, '午餐', '蒸餃')).toBeVisible()
  await expect(page.getByLabel('蒸餃的數量')).toHaveValue('9')
  await expect(page.getByLabel('白飯的單位')).toHaveValue('碗')
  await expect(foodRow(page, '午餐', '魯肉飯（小）')).toBeVisible()
  await expect(page.getByLabel('午餐備註')).toHaveValue('外食')
})

test('就醫報告：選期間後整理重點，列印時只印報告', async ({ page }) => {
  await page.goto('./')
  await page.getByLabel('體重（kg）').fill('70')
  await page.getByLabel('入睡時間').fill('23:00')
  await page.getByLabel('起床時間').fill('07:00')
  await page.getByRole('group', { name: '症狀' }).getByRole('button', { name: '頭痛' }).click()
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()

  await openTab(page, '報告')
  await page.getByRole('button', { name: '最近 7 天' }).click()
  await expect(page.getByRole('region', { name: '健康紀錄報告' })).toContainText(
    '（7 天，有紀錄 1 天）',
  )
  await expect(page.getByRole('table', { name: '期間摘要' })).toContainText('平均 8 小時')
  await expect(page.getByRole('region', { name: '有狀況的日子' })).toContainText('症狀：頭痛（輕）')

  // 列印對話框無法自動測，只確認有呼叫，並用列印樣式檢查只剩報告
  // （用字串是因為 e2e 的 tsconfig 沒有 DOM 型別）
  await page.evaluate('window.printed = false; window.print = () => { window.printed = true }')
  await page.getByRole('button', { name: '列印／存成 PDF' }).click()
  expect(await page.evaluate('window.printed')).toBe(true)
  await page.emulateMedia({ media: 'print' })
  await expect(page.getByRole('tab', { name: '報告' })).toBeHidden()
  await expect(page.getByRole('button', { name: '列印／存成 PDF' })).toBeHidden()
  await expect(page.getByRole('region', { name: '期間摘要' })).toBeVisible()
})

test('就醫紀錄：帶入當天症狀 → 填診所與醫囑 → 重新整理仍在 → 進就醫報告與 AI 提示詞', async ({
  page,
}) => {
  await page.goto('./')
  await page.getByRole('group', { name: '症狀' }).getByRole('button', { name: '頭痛' }).click()
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()

  await openTab(page, '就醫')
  const form = page.getByRole('region', { name: '記錄就醫' })
  await form.getByRole('button', { name: '帶入這天每日紀錄的症狀' }).click()
  await expect(form.getByLabel('症狀／看診原因')).toHaveValue('頭痛（輕）')
  await form.getByLabel('診所／醫院').fill('安心診所')
  await form.getByLabel('科別').fill('神經內科')
  await form.getByLabel('看診醫師').fill('王醫師')
  await form.getByLabel('診斷').fill('緊張型頭痛')
  await form.getByLabel('醫囑').fill('規律作息\n避免長時間低頭')
  await form.getByRole('button', { name: '新增就醫紀錄' }).click()
  await expect(form.getByText(/已新增 \d{4}-\d{2}-\d{2} 的就醫紀錄/)).toBeVisible()

  await page.reload()
  await openTab(page, '就醫')
  const list = page.getByRole('region', { name: '就醫紀錄' })
  await expect(list).toContainText('安心診所（神經內科，王醫師）')
  await expect(list).toContainText('診斷：緊張型頭痛')

  await openTab(page, '報告')
  const report = page.getByRole('region', { name: '就醫紀錄' })
  await expect(report).toContainText('安心診所（神經內科，王醫師）')
  await expect(report).toContainText('醫囑：規律作息')

  await openTab(page, '設定')
  await page.getByRole('button', { name: '產生 AI 提示詞' }).click()
  const prompt = page.getByLabel('提示詞')
  await expect(prompt).toContainText('# 就醫紀錄')
  await expect(prompt).toContainText('- 醫囑：規律作息；避免長時間低頭')
})

/** 純色的 PNG（RGB）：不依賴任何套件，產生 E2E 用的大尺寸「照片」 */
function solidPng(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8) // 8 位元、RGB、無壓縮濾鏡與交錯
  // 每列：濾鏡位元組 0 + 每像素 3 個位元組（橘色）
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0)])
  for (let x = 0; x < width; x++) row.set([230, 120, 40], 1 + x * 3)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

test('拍照 → 縮圖 → 分享給 AI App → 貼上並解析 → 匯入午餐', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  // 測試用的瀏覽器沒有系統分享選單：換成假的，記下收到的照片（尺寸要解碼才看得到）與提示詞
  await page.addInitScript(`
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true })
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data) => {
        const photo = data.files[0]
        const bitmap = await createImageBitmap(photo)
        window.shared = {
          type: photo.type,
          size: photo.size,
          width: bitmap.width,
          height: bitmap.height,
          text: data.text,
        }
      },
    })
  `)
  await page.goto('./')
  await page.getByRole('button', { name: '用照片辨識食物' }).click()
  const panel = page.getByRole('region', { name: '用照片辨識食物' })

  // 選到手機相機拍的大圖（3000×2000）：縮到長邊 1280 以內再分享
  const original = solidPng(3000, 2000)
  await panel.getByLabel('食物照片（相機）').setInputFiles({
    name: 'IMG_0001.png',
    mimeType: 'image/png',
    buffer: original,
  })
  await expect(panel.getByAltText('食物照片預覽')).toBeVisible()

  await panel.getByRole('button', { name: '分享給 AI App' }).click()
  await expect(panel.getByRole('status')).toContainText('已分享照片；提示詞也複製了')
  const shared = await page.evaluate<Record<string, string | number>>('window.shared')
  expect(shared.type).toBe('image/jpeg')
  expect(shared.width).toBe(1280)
  expect(shared.height).toBe(853)
  expect(shared.text).toContain('"items"')
  expect(await page.evaluate('navigator.clipboard.readText()')).toBe(shared.text)

  // AI 回覆複製後，一鍵貼上並解析
  const reply = '```json\n{"items":[{"name":"雞腿便當","amount":1,"unit":"個"}],"note":"外食"}\n```'
  await page.evaluate(`navigator.clipboard.writeText(${JSON.stringify(reply)})`)
  await panel.getByRole('button', { name: '貼上並解析' }).click()
  await expect(panel.getByLabel('辨識結果第 1 項的名稱')).toHaveValue('雞腿便當')
  await panel.getByLabel('匯入到').selectOption('lunch')
  await panel.getByRole('button', { name: '匯入 1 項' }).click()

  await expect(page.getByText('已加入 1 項到午餐，記得儲存')).toBeVisible()
  await expect(foodRow(page, '午餐', '雞腿便當')).toBeVisible()
  await expect(page.getByLabel('午餐備註')).toHaveValue('外食')
  // 匯入後面板收起、照片清掉
  await page.getByRole('button', { name: '用照片辨識食物' }).click()
  await expect(panel.getByAltText('食物照片預覽')).toHaveCount(0)
})

test('腰圍和前一次差太多：儲存前先確認，確認後才寫入', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('button', { name: '前一天', exact: true }).click()
  await page.getByLabel('腰圍（cm）').fill('85')
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()

  await page.getByRole('button', { name: '後一天', exact: true }).click()
  await expect(page.getByLabel('腰圍（cm）')).toHaveValue('')
  await page.getByLabel('腰圍（cm）').fill('855')
  await expect(page.getByText(/腰圍 855 cm 和上次（.* 的 85 cm）差很多/)).toBeVisible()
  await page.getByRole('button', { name: '儲存', exact: true }).click()
  await expect(page.getByText(/請確認是否打錯；沒問題請再按一次儲存/)).toBeVisible()
  await page.getByRole('button', { name: '腰圍 855 cm 無誤，儲存' }).click()
  await expect(page.getByText(/已儲存 \d{4}-\d{2}-\d{2} 的紀錄/)).toBeVisible()
})
