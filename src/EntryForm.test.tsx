import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/data/db'
import { loadDraft, saveDraft } from '@/data/draft'
import { getEntry, saveEntry } from '@/data/repository'
import { BRISTOL_DESCRIPTIONS, MOOD_DESCRIPTIONS, SLEEP_QUALITY_DESCRIPTIONS } from '@/domain/entry'
import { emptyForm } from '@/domain/form'
import { render } from '@/test/render'
import { EntryForm } from './EntryForm'

const DATE = '2026-10-29'

beforeEach(async () => {
  await Promise.all([db.entries.clear(), db.foods.clear()])
})

const renderForm = () => render(<EntryForm initial={emptyForm(DATE)} onDateChange={() => {}} />)

const picker = (name: string) => within(screen.getByRole('group', { name }))
const option = (group: string, n: number) => picker(group).getByRole('button', { name: String(n) })

describe('EntryForm：評分按鈕', () => {
  it('睡眠品質、心情、布里斯托都是 1 到 N 的按鈕，一開始都沒選', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.click(screen.getByRole('button', { name: '新增排便' }))

    for (const [group, max] of [
      ['睡眠品質（1–5）', 5],
      ['心情／精神（1–5）', 5],
      ['布里斯托（1–7）', 7],
    ] as const) {
      const buttons = picker(group).getAllByRole('button')
      expect(buttons.map((b) => b.textContent)).toEqual(
        Array.from({ length: max }, (_, i) => String(i + 1)),
      )
      for (const button of buttons) expect(button).toHaveAttribute('aria-pressed', 'false')
    }
  })

  it('點選後只有該數字被選取，改點別的數字會換掉', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.click(option('睡眠品質（1–5）', 4))
    expect(option('睡眠品質（1–5）', 4)).toHaveAttribute('aria-pressed', 'true')

    await user.click(option('睡眠品質（1–5）', 2))
    expect(option('睡眠品質（1–5）', 2)).toHaveAttribute('aria-pressed', 'true')
    expect(option('睡眠品質（1–5）', 4)).toHaveAttribute('aria-pressed', 'false')
  })

  it('再點一次已選的數字會取消選取，儲存後該欄位是空的', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.click(option('心情／精神（1–5）', 3))
    await user.click(option('心情／精神（1–5）', 3))
    expect(option('心情／精神（1–5）', 3)).toHaveAttribute('aria-pressed', 'false')

    await user.click(screen.getByRole('button', { name: '儲存' }))
    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect((await getEntry(DATE))?.mood).toBeUndefined()
  })

  it('選到的值會跟著紀錄存起來，包含每一筆排便的布里斯托', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.click(option('睡眠品質（1–5）', 4))
    await user.click(option('心情／精神（1–5）', 5))
    await user.click(screen.getByRole('button', { name: '新增排便' }))
    await user.click(option('布里斯托（1–7）', 6))
    await user.click(screen.getByRole('button', { name: '儲存' }))

    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    const entry = await getEntry(DATE)
    expect(entry?.sleep?.quality).toBe(4)
    expect(entry?.mood).toBe(5)
    expect(entry?.bowel[0]?.bristol).toBe(6)
  })

  it('多筆排便各自獨立選取', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.click(screen.getByRole('button', { name: '新增排便' }))
    await user.click(screen.getByRole('button', { name: '新增排便' }))

    const [first, second] = screen.getAllByRole('group', { name: '布里斯托（1–7）' })
    await user.click(within(first!).getByRole('button', { name: '3' }))

    expect(within(first!).getByRole('button', { name: '3' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(within(second!).getByRole('button', { name: '3' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
  })

  it('載入已存的紀錄時，對應的數字是選取狀態', () => {
    render(
      <EntryForm
        initial={{ ...emptyForm(DATE), mood: '2', sleepQuality: '5' }}
        onDateChange={() => {}}
      />,
    )

    expect(option('心情／精神（1–5）', 2)).toHaveAttribute('aria-pressed', 'true')
    expect(option('睡眠品質（1–5）', 5)).toHaveAttribute('aria-pressed', 'true')
  })

  it('滑鼠移到數字上會顯示該分數的說明', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.hover(option('睡眠品質（1–5）', 1))
    expect(await screen.findByRole('tooltip')).toHaveTextContent(SLEEP_QUALITY_DESCRIPTIONS[0])

    await user.unhover(option('睡眠品質（1–5）', 1))
    await user.hover(option('心情／精神（1–5）', 5))
    expect(await screen.findByText(MOOD_DESCRIPTIONS[4])).toBeInTheDocument()
  })

  it('鍵盤聚焦到數字也會顯示說明，布里斯托每一型都有自己的說明', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.click(screen.getByRole('button', { name: '新增排便' }))

    option('布里斯托（1–7）', 4).focus()
    expect(await screen.findByRole('tooltip')).toHaveTextContent(BRISTOL_DESCRIPTIONS[3])
  })

  it('說明也是按鈕的無障礙描述，讀屏軟體不用靠 tooltip', () => {
    renderForm()

    expect(option('睡眠品質（1–5）', 3)).toHaveAccessibleDescription(SLEEP_QUALITY_DESCRIPTIONS[2])
  })
})

describe('EntryForm：睡眠時數', () => {
  async function fillSleep(
    user: ReturnType<typeof userEvent.setup>,
    bedtime: string,
    wakeTime: string,
  ) {
    await user.type(screen.getByLabelText('入睡時間'), bedtime)
    await user.type(screen.getByLabelText('起床時間'), wakeTime)
  }

  it('填好入睡與起床時間就即時顯示睡眠時數，缺一個時不顯示', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('入睡時間'), '23:30')
    expect(screen.queryByText(/^睡 .* 小時/)).not.toBeInTheDocument()

    await user.type(screen.getByLabelText('起床時間'), '07:00')
    expect(screen.getByText('睡 7.5 小時')).toBeInTheDocument()

    await user.clear(screen.getByLabelText('起床時間'))
    expect(screen.queryByText(/^睡 .* 小時/)).not.toBeInTheDocument()
  })

  it('12 小時以內不提示，儲存一次就成功', async () => {
    const user = userEvent.setup()
    renderForm()

    await fillSleep(user, '22:00', '10:00')
    expect(screen.getByText('睡 12 小時')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '儲存' }))

    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect((await getEntry(DATE))?.sleep).toMatchObject({ bedtime: '22:00', wakeTime: '10:00' })
  })

  it('超過 12 小時會提示可能填錯，第一次儲存不寫入，確認後再按才存', async () => {
    const user = userEvent.setup()
    renderForm()

    // 入睡 23:50 誤填成 11:50（上午），算出來 19.8 小時
    await fillSleep(user, '11:50', '07:40')
    expect(screen.getByText(/睡 19\.8 小時，時間是不是填錯了/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '儲存' }))
    expect(screen.getByRole('status')).toHaveTextContent('睡眠 19.8 小時，請確認入睡與起床時間')
    expect(await getEntry(DATE)).toBeUndefined()

    await user.click(screen.getByRole('button', { name: '睡眠 19.8 小時無誤，儲存' }))
    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect((await getEntry(DATE))?.sleep).toMatchObject({ bedtime: '11:50', wakeTime: '07:40' })
  })

  it('警告後改正時間，就不需要再確認，一次儲存即可', async () => {
    const user = userEvent.setup()
    renderForm()

    await fillSleep(user, '11:50', '07:40')
    await user.click(screen.getByRole('button', { name: '儲存' }))
    expect(await getEntry(DATE)).toBeUndefined()

    await user.clear(screen.getByLabelText('入睡時間'))
    await user.type(screen.getByLabelText('入睡時間'), '23:50')
    expect(screen.getByText('睡 7.8 小時')).toBeInTheDocument()
    expect(screen.queryByText(/是不是填錯了/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '儲存' }))
    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect((await getEntry(DATE))?.sleep?.bedtime).toBe('23:50')
  })

  it('確認過之後又改了時間且仍超過 12 小時，要重新確認', async () => {
    const user = userEvent.setup()
    renderForm()

    await fillSleep(user, '11:50', '07:40')
    await user.click(screen.getByRole('button', { name: '儲存' }))
    expect(screen.getByRole('button', { name: '睡眠 19.8 小時無誤，儲存' })).toBeInTheDocument()

    await user.clear(screen.getByLabelText('起床時間'))
    await user.type(screen.getByLabelText('起床時間'), '07:50')
    expect(screen.getByRole('button', { name: '儲存' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '儲存' }))
    expect(await getEntry(DATE)).toBeUndefined()
  })
})

describe('EntryForm：快速輸入', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('飲水 +250 ml 從空白開始累加，也能接在手動輸入的數字後面', async () => {
    const user = userEvent.setup()
    renderForm()
    const water = screen.getByLabelText('飲水（ml）')
    const add = screen.getByRole('button', { name: '飲水加 250 ml' })

    await user.click(add)
    await user.click(add)
    expect(water).toHaveValue(500)

    await user.clear(water)
    await user.type(water, '1000')
    await user.click(add)
    expect(water).toHaveValue(1250)

    await user.click(screen.getByRole('button', { name: '儲存' }))
    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect((await getEntry(DATE))?.waterMl).toBe(1250)
  })

  it('「現在」按鈕把入睡、起床時間填成目前的本地時間', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 9, 31, 7, 5))
    const user = userEvent.setup()
    renderForm()

    await user.click(screen.getByRole('button', { name: '填入現在時刻：起床' }))
    expect(screen.getByLabelText('起床時間')).toHaveValue('07:05')
    expect(screen.getByLabelText('入睡時間')).toHaveValue('')

    vi.setSystemTime(new Date(2026, 9, 31, 23, 40))
    await user.click(screen.getByRole('button', { name: '填入現在時刻：入睡' }))
    expect(screen.getByLabelText('入睡時間')).toHaveValue('23:40')
  })

  it('每一筆排便各自有「現在」按鈕，只改自己那一筆', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 9, 31, 8, 15))
    const user = userEvent.setup()
    renderForm()
    await user.click(screen.getByRole('button', { name: '新增排便' }))
    await user.click(screen.getByRole('button', { name: '新增排便' }))

    await user.click(screen.getByRole('button', { name: '填入現在時刻：第 2 次排便' }))

    const times = screen.getAllByLabelText('時間')
    expect(times[0]).toHaveValue('')
    expect(times[1]).toHaveValue('08:15')
  })

  describe('複製前一天的餐點', () => {
    const copy = () => screen.getByRole('button', { name: '複製前一天的餐點' })
    const food = (name: string, amount = 1, unit = '份') => ({ name, amount, unit })
    /** 某一餐列出的食物名稱 */
    const foodsIn = (meal: string) =>
      within(screen.getByRole('group', { name: meal }))
        .queryAllByRole('button', { name: /^移除 / })
        .map((b) => b.getAttribute('aria-label')!.replace('移除 ', ''))

    it('把前一天的餐點（食物、份量與備註）帶進空著的餐別，不帶體重、飲水等每天不同的欄位', async () => {
      await saveEntry({
        date: '2026-10-28',
        weightKg: 68,
        waterMl: 2000,
        meals: [
          { type: 'breakfast', items: [food('豆漿'), food('蛋餅')] },
          { type: 'dinner', items: [food('白飯', 0.5, '碗')], description: '家裡煮' },
        ],
        bowel: [{ time: '08:15', bristol: 3 }],
      })
      const user = userEvent.setup()
      renderForm()

      await user.click(copy())
      // 帶入要先讀前一天的紀錄（非同步），等結果訊息出來再檢查
      await waitFor(() =>
        expect(screen.getByRole('status')).toHaveTextContent('已帶入 2026-10-28 的 2 個餐別'),
      )

      expect(foodsIn('早餐')).toEqual(['豆漿', '蛋餅'])
      expect(foodsIn('晚餐')).toEqual(['白飯'])
      expect(screen.getByLabelText('白飯的數量')).toHaveValue(0.5)
      expect(screen.getByLabelText('白飯的單位')).toHaveValue('碗')
      expect(screen.getByLabelText('晚餐備註')).toHaveValue('家裡煮')
      expect(foodsIn('午餐')).toEqual([])
      expect(screen.getByLabelText('體重（kg）')).toHaveValue(null)
      expect(screen.getByLabelText('飲水（ml）')).toHaveValue(null)
      expect(screen.queryByLabelText('時間')).not.toBeInTheDocument()
      // 帶入只是填進表單，按儲存才會寫入
      expect(await getEntry(DATE)).toBeUndefined()
    })

    it('已經有內容的餐別不會被蓋掉', async () => {
      await saveEntry({
        date: '2026-10-28',
        meals: [
          { type: 'breakfast', items: [food('昨天的早餐')] },
          { type: 'lunch', items: [food('昨天的午餐')] },
        ],
        bowel: [],
      })
      const user = userEvent.setup()
      renderForm()
      await user.type(screen.getByLabelText('新增食物：早餐'), '今天的早餐{Enter}')

      await user.click(copy())
      await waitFor(() =>
        expect(screen.getByRole('status')).toHaveTextContent('已帶入 2026-10-28 的 1 個餐別'),
      )

      expect(foodsIn('早餐')).toEqual(['今天的早餐'])
      expect(foodsIn('午餐')).toEqual(['昨天的午餐'])
    })

    it('所有餐別都已有內容時不帶入，並說明原因', async () => {
      await saveEntry({
        date: '2026-10-28',
        meals: [{ type: 'breakfast', items: [food('昨天的早餐')] }],
        bowel: [],
      })
      const user = userEvent.setup()
      renderForm()
      await user.type(screen.getByLabelText('早餐備註'), '外食')

      await user.click(copy())
      await waitFor(() =>
        expect(screen.getByRole('status')).toHaveTextContent('餐點欄位都已有內容，沒有帶入'),
      )

      expect(foodsIn('早餐')).toEqual([])
      expect(screen.getByLabelText('早餐備註')).toHaveValue('外食')
    })

    it('前一天沒有紀錄，或只有體重沒有餐點時，說明沒有可帶入的餐點', async () => {
      const user = userEvent.setup()
      renderForm()

      await user.click(copy())
      await waitFor(() =>
        expect(screen.getByRole('status')).toHaveTextContent('2026-10-28 沒有餐點紀錄'),
      )

      await saveEntry({ date: '2026-10-28', weightKg: 68, meals: [], bowel: [] })
      await user.click(copy())
      await waitFor(() =>
        expect(screen.getByRole('status')).toHaveTextContent('2026-10-28 沒有餐點紀錄'),
      )
      expect(foodsIn('早餐')).toEqual([])
    })
  })
})

describe('EntryForm：食物拖曳換餐與排序', () => {
  const foodsIn = (meal: string) =>
    within(screen.getByRole('group', { name: meal }))
      .queryAllByRole('button', { name: /^移除 / })
      .map((b) => b.getAttribute('aria-label')!.replace('移除 ', ''))
  const handle = (name: string) => screen.getByRole('button', { name: `拖曳 ${name}` })
  const meal = (name: string) => screen.getByRole('group', { name })

  /** 早餐：燕麥、香蕉、豆漿；午餐：便當 */
  async function fillMeals() {
    const user = userEvent.setup()
    renderForm()
    for (const [mealName, food] of [
      ['早餐', '燕麥'],
      ['早餐', '香蕉'],
      ['早餐', '豆漿'],
      ['午餐', '便當'],
    ]) {
      await user.type(screen.getByLabelText(`新增食物：${mealName}`), `${food}{Enter}`)
    }
    return user
  }

  describe('鍵盤上下鍵', () => {
    it('餐內往下、往上各移一格，焦點跟著那一項，並說明結果', async () => {
      const user = await fillMeals()
      handle('燕麥').focus()

      await user.keyboard('{ArrowDown}')
      expect(foodsIn('早餐')).toEqual(['香蕉', '燕麥', '豆漿'])
      expect(handle('燕麥')).toHaveFocus()
      expect(screen.getByRole('status')).toHaveTextContent('已調整「燕麥」在早餐的順序')

      await user.keyboard('{ArrowDown}')
      expect(foodsIn('早餐')).toEqual(['香蕉', '豆漿', '燕麥'])
      expect(handle('燕麥')).toHaveFocus()

      await user.keyboard('{ArrowUp}')
      expect(foodsIn('早餐')).toEqual(['香蕉', '燕麥', '豆漿'])
    })

    it('排序時份量與單位跟著那一項走', async () => {
      const user = await fillMeals()
      await user.clear(screen.getByLabelText('燕麥的數量'))
      await user.type(screen.getByLabelText('燕麥的數量'), '2')
      await user.selectOptions(screen.getByLabelText('燕麥的單位'), '碗')

      handle('燕麥').focus()
      await user.keyboard('{ArrowDown}')

      expect(screen.getByLabelText('燕麥的數量')).toHaveValue(2)
      expect(screen.getByLabelText('燕麥的單位')).toHaveValue('碗')
      expect(screen.getByLabelText('香蕉的數量')).toHaveValue(1)
    })

    it('最後一項再往下：移到後一餐的最前面；第一項再往上：移到前一餐的最後面', async () => {
      const user = await fillMeals()
      handle('豆漿').focus()
      await user.keyboard('{ArrowDown}')
      expect(foodsIn('早餐')).toEqual(['燕麥', '香蕉'])
      expect(foodsIn('午餐')).toEqual(['豆漿', '便當'])
      expect(handle('豆漿')).toHaveFocus()
      expect(screen.getByRole('status')).toHaveTextContent('已把「豆漿」從早餐移到午餐')

      await user.keyboard('{ArrowUp}')
      expect(foodsIn('早餐')).toEqual(['燕麥', '香蕉', '豆漿'])
      expect(foodsIn('午餐')).toEqual(['便當'])
    })

    it('第一餐的第一項往上：沒有地方可去，不動', async () => {
      const user = await fillMeals()
      handle('燕麥').focus()
      await user.keyboard('{ArrowUp}')
      expect(foodsIn('早餐')).toEqual(['燕麥', '香蕉', '豆漿'])
    })

    it('要換到的那一餐已有同名食物：不移動並說明原因', async () => {
      const user = await fillMeals()
      await user.type(screen.getByLabelText('新增食物：午餐'), '豆漿{Enter}')

      const [fromBreakfast] = screen.getAllByRole('button', { name: '拖曳 豆漿' })
      fromBreakfast.focus()
      await user.keyboard('{ArrowDown}')

      expect(foodsIn('早餐')).toEqual(['燕麥', '香蕉', '豆漿'])
      expect(foodsIn('午餐')).toEqual(['便當', '豆漿'])
      expect(screen.getByRole('status')).toHaveTextContent('午餐已經有「豆漿」，沒有移動')
    })
  })

  describe('用滑鼠或手指拖曳', () => {
    beforeEach(() => {
      // jsdom 沒有版面，也沒有這兩個函式：假設每一列高 40、列與列相隔 100（由上到下依序排）；
      // 點座標的 x 決定「底下」是哪一餐
      HTMLElement.prototype.setPointerCapture = vi.fn()
      document.elementFromPoint = vi.fn((x: number) =>
        meal(x < 100 ? '早餐' : x < 200 ? '午餐' : '晚餐'),
      )
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement,
      ) {
        const rows = [...document.querySelectorAll('[data-food-row]')]
        const top = rows.indexOf(this) * 100
        return {
          top,
          height: 40,
          bottom: top + 40,
          left: 0,
          right: 0,
          width: 0,
          x: 0,
          y: top,
          toJSON() {},
        }
      })
    })
    afterEach(() => vi.restoreAllMocks())

    /** 按住把手、移到 (x, y)，回傳把手，讓測試決定放開或取消 */
    function dragTo(name: string, x: number, y: number) {
      const grab = handle(name)
      fireEvent.pointerDown(grab, { button: 0, pointerId: 1 })
      fireEvent.pointerMove(grab, { clientX: x, clientY: y, pointerId: 1 })
      return grab
    }
    const drop = (grab: HTMLElement) => fireEvent.pointerUp(grab, { pointerId: 1 })
    /** 畫了插入線的那一列旁邊的食物名稱（和在它的上面還是下面） */
    const insertMarks = () =>
      [...document.querySelectorAll<HTMLElement>('[data-food-row]')]
        .filter((row) => row.style.boxShadow)
        .map((row) => ({
          name: (row.querySelector('input[aria-label$="名稱"]') as HTMLInputElement).value,
          side: row.style.boxShadow.includes('-3px') ? 'before' : 'after',
        }))

    it('抓起來時那一列浮起跟著手指走（半透明、原位變淡當佔位），放開後收掉，並輕震一下', async () => {
      const vibrate = vi.fn()
      Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
      await fillMeals()
      const grab = handle('香蕉')

      fireEvent.pointerDown(grab, { button: 0, pointerId: 1, clientX: 10, clientY: 100 })
      expect(vibrate).toHaveBeenCalledWith(10)
      const ghost = document.querySelector<HTMLElement>('[data-drag-ghost]')!
      expect(ghost).toBeInTheDocument()
      // 浮起的是複製品：看得到內容，但不能操作、讀不到，也不會被當成另一列食物或把手
      expect(ghost).toHaveAttribute('aria-hidden', 'true')
      expect([...ghost.querySelectorAll('input')].map((i) => i.value)).toEqual(['香蕉', '1'])
      expect(document.querySelectorAll('[data-food-row]')).toHaveLength(4)
      expect(ghost.querySelector('[data-food-handle]')).toBeNull()
      expect(document.body.style.cursor).toBe('grabbing')
      // 原本那一列留在原地變淡
      expect(grab.closest<HTMLElement>('[data-food-row]')!.style.opacity).toBe('0.4')

      fireEvent.pointerMove(grab, { clientX: 150, clientY: 350, pointerId: 1 })
      expect(ghost.style.transform).toContain('translate(140px, 250px)')

      drop(grab)
      expect(document.querySelector('[data-drag-ghost]')).toBeNull()
      expect(document.body.style.cursor).toBe('')
      delete (navigator as { vibrate?: unknown }).vibrate
    })

    it('中途取消、或拖到一半整個表單被拿掉：浮起的那一列也收掉', async () => {
      const { unmount } = render(<EntryForm initial={emptyForm(DATE)} onDateChange={() => {}} />)
      const user = userEvent.setup()
      await user.type(screen.getByLabelText('新增食物：早餐'), '燕麥{Enter}')
      const grab = handle('燕麥')
      fireEvent.pointerDown(grab, { button: 0, pointerId: 1, clientX: 10, clientY: 100 })
      expect(document.querySelector('[data-drag-ghost]')).toBeInTheDocument()
      fireEvent.pointerCancel(grab, { pointerId: 1 })
      expect(document.querySelector('[data-drag-ghost]')).toBeNull()

      fireEvent.pointerDown(grab, { button: 0, pointerId: 1, clientX: 10, clientY: 100 })
      unmount()
      expect(document.querySelector('[data-drag-ghost]')).toBeNull()
      expect(document.body.style.cursor).toBe('')
    })

    it('拖到另一餐放開就移過去；拖的過程中那一餐框起來，並在插入的位置畫線', async () => {
      await fillMeals()
      // 午餐只有便當（第 4 列，中線 320）：手指在它下半，插在後面
      const grab = dragTo('香蕉', 150, 350)
      expect(meal('午餐')).toHaveAttribute('data-drop-target')
      expect(meal('早餐')).not.toHaveAttribute('data-drop-target')
      expect(insertMarks()).toEqual([{ name: '便當', side: 'after' }])
      drop(grab)

      expect(foodsIn('早餐')).toEqual(['燕麥', '豆漿'])
      expect(foodsIn('午餐')).toEqual(['便當', '香蕉'])
      expect(meal('午餐')).not.toHaveAttribute('data-drop-target')
      expect(insertMarks()).toEqual([])
    })

    it('拖到另一餐某一項的上半，就插在它前面', async () => {
      await fillMeals()
      const grab = dragTo('香蕉', 150, 310)
      expect(insertMarks()).toEqual([{ name: '便當', side: 'before' }])
      drop(grab)
      expect(foodsIn('午餐')).toEqual(['香蕉', '便當'])
    })

    it('同一餐內拖到別的位置就重新排序；只畫插入線，不框起整餐', async () => {
      await fillMeals()
      // 早餐三列的中線在 20、120、220：手指在 130（香蕉下半）就插在香蕉後面、豆漿前面
      const grab = dragTo('燕麥', 50, 130)
      expect(meal('早餐')).not.toHaveAttribute('data-drop-target')
      expect(insertMarks()).toEqual([{ name: '豆漿', side: 'before' }])
      drop(grab)
      expect(foodsIn('早餐')).toEqual(['香蕉', '燕麥', '豆漿'])
    })

    it('拖到同一餐的最後面', async () => {
      await fillMeals()
      const grab = dragTo('燕麥', 50, 260)
      expect(insertMarks()).toEqual([{ name: '豆漿', side: 'after' }])
      drop(grab)
      expect(foodsIn('早餐')).toEqual(['香蕉', '豆漿', '燕麥'])
    })

    it('放在自己前面或後面（位置沒變）：不畫線，放開也不動', async () => {
      await fillMeals()
      const grab = dragTo('香蕉', 50, 90)
      expect(insertMarks()).toEqual([])
      fireEvent.pointerMove(grab, { clientX: 50, clientY: 150, pointerId: 1 })
      expect(insertMarks()).toEqual([])
      drop(grab)
      expect(foodsIn('早餐')).toEqual(['燕麥', '香蕉', '豆漿'])
      expect(screen.queryByRole('status')).not.toHaveTextContent('順序')
    })

    it('中途取消：不動，提示也收掉', async () => {
      await fillMeals()
      const grab = dragTo('香蕉', 150, 350)
      fireEvent.pointerCancel(grab, { pointerId: 1 })
      expect(foodsIn('午餐')).toEqual(['便當'])
      expect(insertMarks()).toEqual([])
      expect(meal('午餐')).not.toHaveAttribute('data-drop-target')
    })

    it('拖到另一餐，但那一餐已有同名食物：不移動並說明原因', async () => {
      const user = await fillMeals()
      await user.type(screen.getByLabelText('新增食物：午餐'), '香蕉{Enter}')
      // 早餐的香蕉（第 2 列）在畫面上排在午餐的便當、香蕉前面
      const grab = within(meal('早餐')).getByRole('button', { name: '拖曳 香蕉' })
      fireEvent.pointerDown(grab, { button: 0, pointerId: 1 })
      fireEvent.pointerMove(grab, { clientX: 150, clientY: 350, pointerId: 1 })
      drop(grab)
      expect(foodsIn('早餐')).toEqual(['燕麥', '香蕉', '豆漿'])
      expect(screen.getByRole('status')).toHaveTextContent('午餐已經有「香蕉」，沒有移動')
    })
  })
})

describe('EntryForm：症狀', () => {
  const symptomButton = (name: string) => screen.getByRole('button', { name, pressed: undefined })
  const severity = (symptom: string, label: string) =>
    within(screen.getByRole('group', { name: `${symptom}的嚴重程度` })).getByRole('button', {
      name: label,
    })

  it('列出預設的常用症狀，一開始都沒選，也沒有嚴重程度的選項', () => {
    renderForm()

    const group = within(screen.getByRole('group', { name: '症狀' }))
    expect(group.getAllByRole('button').map((b) => b.textContent)).toContain('頭痛')
    for (const button of group.getAllByRole('button')) {
      expect(button).toHaveAttribute('aria-pressed', 'false')
    }
    expect(screen.queryByRole('group', { name: /的嚴重程度/ })).not.toBeInTheDocument()
  })

  it('點選症狀後預設輕，可改成中或重，再點一次症狀就取消', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.click(symptomButton('頭痛'))
    expect(symptomButton('頭痛')).toHaveAttribute('aria-pressed', 'true')
    expect(severity('頭痛', '輕')).toHaveAttribute('aria-pressed', 'true')

    await user.click(severity('頭痛', '重'))
    expect(severity('頭痛', '重')).toHaveAttribute('aria-pressed', 'true')
    expect(severity('頭痛', '輕')).toHaveAttribute('aria-pressed', 'false')

    await user.click(symptomButton('頭痛'))
    expect(screen.queryByRole('group', { name: '頭痛的嚴重程度' })).not.toBeInTheDocument()
  })

  it('每個症狀的嚴重程度各自獨立，儲存後連同文字補充一起存起來', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.click(symptomButton('頭痛'))
    await user.click(symptomButton('鼻塞'))
    await user.click(severity('鼻塞', '中'))
    await user.type(screen.getByLabelText('症狀補充'), '下午開車時腰椎酸痛')
    await user.click(screen.getByRole('button', { name: '儲存' }))

    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    const entry = await getEntry(DATE)
    expect(entry?.symptomItems).toEqual([
      { name: '頭痛', severity: 1 },
      { name: '鼻塞', severity: 2 },
    ])
    expect(entry?.symptoms).toBe('下午開車時腰椎酸痛')
  })

  it('輸入清單裡沒有的症狀：按新增或 Enter 都會加入；Enter 不會送出整張表單', async () => {
    const user = userEvent.setup()
    renderForm()
    const input = screen.getByLabelText('新增其他症狀')

    await user.type(input, '耳鳴{Enter}')
    expect(screen.getByRole('button', { name: '耳鳴' })).toHaveAttribute('aria-pressed', 'true')
    expect(input).toHaveValue('')
    expect(screen.getByRole('status')).toHaveTextContent('')
    expect(await getEntry(DATE)).toBeUndefined()

    await user.type(input, '手麻')
    await user.click(screen.getByRole('button', { name: '新增症狀' }))
    expect(screen.getByRole('button', { name: '手麻' })).toHaveAttribute('aria-pressed', 'true')

    // 重複輸入已選的症狀不會多一筆；空白不會新增
    await user.type(input, '耳鳴{Enter}')
    await user.type(input, '   {Enter}')
    expect(screen.getAllByRole('button', { name: '耳鳴' })).toHaveLength(1)
    expect(screen.getAllByRole('group', { name: /的嚴重程度/ })).toHaveLength(2)
  })

  it('自己輸入的症狀可以取消選取', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('新增其他症狀'), '耳鳴{Enter}')
    await user.click(screen.getByRole('button', { name: '耳鳴' }))

    expect(screen.queryByRole('group', { name: '耳鳴的嚴重程度' })).not.toBeInTheDocument()
  })

  it('候選清單用傳進來的 knownSymptoms（過去用過的症狀）', () => {
    render(
      <EntryForm
        initial={emptyForm(DATE)}
        onDateChange={() => {}}
        knownSymptoms={['頭痛', '耳鳴']}
      />,
    )

    const group = within(screen.getByRole('group', { name: '症狀' }))
    expect(group.getAllByRole('button').map((b) => b.textContent)).toEqual(['頭痛', '耳鳴'])
  })

  it('載入已存的紀錄時，症狀與嚴重程度是選取狀態；舊紀錄的文字症狀留在補充欄', () => {
    render(
      <EntryForm
        initial={{
          ...emptyForm(DATE),
          symptomItems: [{ name: '頭痛', severity: 3 }],
          symptoms: '喉嚨有點痛',
        }}
        onDateChange={() => {}}
      />,
    )

    expect(symptomButton('頭痛')).toHaveAttribute('aria-pressed', 'true')
    expect(severity('頭痛', '重')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('症狀補充')).toHaveValue('喉嚨有點痛')
  })
})

describe('EntryForm：運動與今天的狀況', () => {
  const tagButton = (name: string) =>
    within(screen.getByRole('group', { name: '今天的狀況' })).getByRole('button', { name })

  it('運動分鐘存起來；填 0 也是有效紀錄', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('運動（分鐘）'), '120')
    await user.click(screen.getByRole('button', { name: '儲存' }))
    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect((await getEntry(DATE))?.exerciseMinutes).toBe(120)
  })

  it('預設的狀況標籤一開始都沒選，點選與取消', async () => {
    const user = userEvent.setup()
    renderForm()
    const group = within(screen.getByRole('group', { name: '今天的狀況' }))
    for (const button of group.getAllByRole('button')) {
      expect(button).toHaveAttribute('aria-pressed', 'false')
    }
    expect(group.getAllByRole('button').map((b) => b.textContent)).toEqual(
      expect.arrayContaining(['空氣品質差', '久坐', '沒午休']),
    )

    await user.click(tagButton('久坐'))
    expect(tagButton('久坐')).toHaveAttribute('aria-pressed', 'true')
    await user.click(tagButton('久坐'))
    expect(tagButton('久坐')).toHaveAttribute('aria-pressed', 'false')
  })

  it('選到的標籤與自己輸入的標籤一起存起來；Enter 不會送出表單', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.click(tagButton('空氣品質差'))
    await user.click(tagButton('沒午休'))
    await user.type(screen.getByLabelText('新增其他狀況'), '出差{Enter}')
    expect(tagButton('出差')).toHaveAttribute('aria-pressed', 'true')
    expect(await getEntry(DATE)).toBeUndefined()

    await user.click(screen.getByRole('button', { name: '儲存' }))
    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect((await getEntry(DATE))?.tags).toEqual(['空氣品質差', '沒午休', '出差'])
  })

  it('標籤與症狀是兩組各自獨立的新增欄位，不會互相加到對方', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('新增其他狀況'), '出差')
    await user.click(screen.getByRole('button', { name: '新增狀況' }))

    expect(tagButton('出差')).toBeInTheDocument()
    expect(
      within(screen.getByRole('group', { name: '症狀' })).queryByRole('button', { name: '出差' }),
    ).not.toBeInTheDocument()
  })

  it('候選清單用傳進來的 knownTags，已存的標籤載入後是選取狀態', () => {
    render(
      <EntryForm
        initial={{ ...emptyForm(DATE), tags: ['出差'] }}
        onDateChange={() => {}}
        knownTags={['久坐', '出差']}
      />,
    )

    const group = within(screen.getByRole('group', { name: '今天的狀況' }))
    expect(group.getAllByRole('button').map((b) => b.textContent)).toEqual(['久坐', '出差'])
    expect(tagButton('出差')).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('EntryForm：當天沒有排便', () => {
  it('勾選後存檔記成 noBowel；新增排便後這個選項消失並取消', async () => {
    const user = userEvent.setup()
    renderForm()

    const noBowel = screen.getByRole('button', { name: '當天沒有排便' })
    expect(noBowel).toHaveAttribute('aria-pressed', 'false')
    await user.click(noBowel)
    expect(noBowel).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: '儲存' }))
    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect((await getEntry(DATE))?.noBowel).toBe(true)

    await user.click(screen.getByRole('button', { name: '新增排便' }))
    expect(screen.queryByRole('button', { name: '當天沒有排便' })).not.toBeInTheDocument()
    await user.click(option('布里斯托（1–7）', 4))
    await user.click(screen.getByRole('button', { name: '儲存' }))
    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    const entry = await getEntry(DATE)
    expect(entry?.noBowel).toBeUndefined()
    expect(entry?.bowel).toHaveLength(1)
  })
})

describe('EntryForm：體重可能打錯', () => {
  const previousWeight = { kg: 70, measuredOn: '2026-10-27' }
  const renderWithPrevious = (initial = emptyForm(DATE)) =>
    render(<EntryForm initial={initial} onDateChange={() => {}} previousWeight={previousWeight} />)

  it('和上次差很多時即時提示；第一次儲存不寫入，確認後再按才存', async () => {
    const user = userEvent.setup()
    renderWithPrevious()

    await user.type(screen.getByLabelText('體重（kg）'), '700')
    expect(
      screen.getByText('體重 700 kg 和上次（10/27 的 70 kg）差很多，是不是打錯了？'),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '儲存' }))
    expect(await screen.findByText(/請確認是否打錯；沒問題請再按一次儲存/)).toBeInTheDocument()
    expect(await getEntry(DATE)).toBeUndefined()

    await user.click(screen.getByRole('button', { name: '體重 700 kg 無誤，儲存' }))
    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect((await getEntry(DATE))?.weightKg).toBe(700)
  })

  it('一般的起伏不提示，一次就存', async () => {
    const user = userEvent.setup()
    renderWithPrevious()

    await user.type(screen.getByLabelText('體重（kg）'), '71.5')
    await user.click(screen.getByRole('button', { name: '儲存' }))

    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect(screen.queryByText(/是不是打錯了/)).not.toBeInTheDocument()
  })

  it('確認過之後又改成另一個可疑的數值，要重新確認', async () => {
    const user = userEvent.setup()
    renderWithPrevious()
    const weight = screen.getByLabelText('體重（kg）')

    await user.type(weight, '700')
    await user.click(screen.getByRole('button', { name: '儲存' }))
    await user.clear(weight)
    await user.type(weight, '7')

    expect(screen.getByRole('button', { name: '儲存' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '儲存' }))
    expect(await getEntry(DATE)).toBeUndefined()
  })

  it('之前就存下來的數值沒改的話，存其他欄位不用再確認', async () => {
    const user = userEvent.setup()
    renderWithPrevious({ ...emptyForm(DATE), weightKg: '700' })

    await user.type(screen.getByLabelText('早餐備註'), '燕麥')
    await user.click(screen.getByRole('button', { name: '儲存' }))

    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
  })

  it('沒有上次的體重可以比較時，不在合理範圍才提示', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('體重（kg）'), '7')
    expect(screen.getByText('體重 7 kg 不太像正常的數值，是不是打錯了？')).toBeInTheDocument()
  })
})

describe('EntryForm：腰圍可能打錯', () => {
  const previousWaist = { cm: 85, measuredOn: '2026-10-20' }
  const previousWeight = { kg: 70, measuredOn: '2026-10-27' }
  const renderWithPrevious = (initial = emptyForm(DATE)) =>
    render(
      <EntryForm
        initial={initial}
        onDateChange={() => {}}
        previousWeight={previousWeight}
        previousWaist={previousWaist}
      />,
    )

  it('和上次差很多時即時提示；第一次儲存不寫入，確認後再按才存', async () => {
    const user = userEvent.setup()
    renderWithPrevious()

    await user.type(screen.getByLabelText('腰圍（cm）'), '855')
    expect(
      screen.getByText('腰圍 855 cm 和上次（10/20 的 85 cm）差很多，是不是打錯了？'),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '儲存' }))
    expect(await screen.findByText(/請確認是否打錯；沒問題請再按一次儲存/)).toBeInTheDocument()
    expect(await getEntry(DATE)).toBeUndefined()

    await user.click(screen.getByRole('button', { name: '腰圍 855 cm 無誤，儲存' }))
    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect((await getEntry(DATE))?.waistCm).toBe(855)
  })

  it('一般的變化不提示，一次就存', async () => {
    const user = userEvent.setup()
    renderWithPrevious()

    await user.type(screen.getByLabelText('腰圍（cm）'), '83.5')
    await user.click(screen.getByRole('button', { name: '儲存' }))

    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect(screen.queryByText(/是不是打錯了/)).not.toBeInTheDocument()
  })

  it('確認過之後又改成另一個可疑的數值，要重新確認', async () => {
    const user = userEvent.setup()
    renderWithPrevious()
    const waist = screen.getByLabelText('腰圍（cm）')

    await user.type(waist, '855')
    await user.click(screen.getByRole('button', { name: '儲存' }))
    await user.clear(waist)
    await user.type(waist, '58')
    await user.click(screen.getByRole('button', { name: '儲存' }))

    expect(await getEntry(DATE)).toBeUndefined()
  })

  it('之前就存下來的數值沒改的話，存其他欄位不用再確認', async () => {
    const user = userEvent.setup()
    renderWithPrevious({ ...emptyForm(DATE), waistCm: '855' })

    await user.type(screen.getByLabelText('早餐備註'), '燕麥')
    await user.click(screen.getByRole('button', { name: '儲存' }))

    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
  })

  it('體重和腰圍都可疑時一起確認', async () => {
    const user = userEvent.setup()
    renderWithPrevious()

    await user.type(screen.getByLabelText('體重（kg）'), '700')
    await user.type(screen.getByLabelText('腰圍（cm）'), '855')
    await user.click(screen.getByRole('button', { name: '儲存' }))
    await user.click(screen.getByRole('button', { name: '體重與腰圍確認無誤，儲存' }))

    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect(await getEntry(DATE)).toMatchObject({ weightKg: 700, waistCm: 855 })
  })

  it('沒有上次的腰圍可以比較時，不在合理範圍才提示', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('腰圍（cm）'), '8.5')
    expect(screen.getByText('腰圍 8.5 cm 不太像正常的數值，是不是打錯了？')).toBeInTheDocument()
  })
})

describe('EntryForm：草稿', () => {
  it('打字就存成草稿；重新開啟同一天會還原並提示，儲存後草稿清掉', async () => {
    const user = userEvent.setup()
    const { unmount } = renderForm()
    await user.type(screen.getByLabelText('早餐備註'), '燕麥')
    expect(loadDraft(DATE)?.form.meals.breakfast.note).toBe('燕麥')
    unmount()

    renderForm()
    expect(screen.getByLabelText('早餐備註')).toHaveValue('燕麥')
    expect(screen.getByRole('region', { name: '還原的草稿' })).toHaveTextContent(
      /已還原 \d{2}:\d{2} 沒儲存的內容/,
    )

    await user.click(screen.getByRole('button', { name: '儲存' }))
    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect(screen.queryByRole('region', { name: '還原的草稿' })).not.toBeInTheDocument()
    expect((await getEntry(DATE))?.meals).toEqual([{ type: 'breakfast', description: '燕麥' }])
  })

  it('按「捨棄」回到已存的內容，草稿也清掉', async () => {
    const user = userEvent.setup()
    saveDraft({ ...emptyForm(DATE), weightKg: '70' })
    renderForm()
    expect(screen.getByLabelText('體重（kg）')).toHaveValue(70)

    await user.click(screen.getByRole('button', { name: '捨棄' }))

    expect(screen.getByLabelText('體重（kg）')).toHaveValue(null)
    expect(screen.queryByRole('region', { name: '還原的草稿' })).not.toBeInTheDocument()
    expect(loadDraft(DATE)).toBeUndefined()
  })

  it('草稿和已存的內容一樣時不還原、不提示；別天的草稿不會跑到這天', () => {
    saveDraft({ ...emptyForm(DATE), weightKg: '70' })
    saveDraft({ ...emptyForm('2026-10-28'), notes: '別天' })
    render(<EntryForm initial={{ ...emptyForm(DATE), weightKg: '70' }} onDateChange={() => {}} />)

    expect(screen.queryByRole('region', { name: '還原的草稿' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('備註')).toHaveValue('')
  })
})

describe('EntryForm：儲存失敗', () => {
  it('寫入資料庫失敗時顯示錯誤，輸入還在，也留有草稿', async () => {
    const user = userEvent.setup()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const put = vi.spyOn(db.entries, 'put').mockRejectedValue(new Error('Connection lost'))
    renderForm()

    await user.type(screen.getByLabelText('早餐備註'), '燕麥')
    await user.click(screen.getByRole('button', { name: '儲存' }))

    expect(
      await screen.findByText('儲存失敗，輸入的內容已存成草稿，請重新整理頁面後再試一次'),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('早餐備註')).toHaveValue('燕麥')
    expect(loadDraft(DATE)?.form.meals.breakfast.note).toBe('燕麥')
    put.mockRestore()
  })
})

describe('EntryForm：用藥', () => {
  const vitC = { id: 'c', name: 'DHC 維他命C', startDate: '2026-10-01' }

  it('固定用藥預設都有吃；點一下標成沒吃，存檔記下沒吃的 id', async () => {
    const user = userEvent.setup()
    render(<EntryForm initial={emptyForm(DATE)} onDateChange={() => {}} medications={[vitC]} />)

    const group = screen.getByRole('group', { name: '固定吃的藥' })
    const med = within(group).getByRole('button', { name: 'DHC 維他命C' })
    expect(med).toHaveAttribute('aria-pressed', 'true')

    await user.click(med)
    expect(med).toHaveAttribute('aria-pressed', 'false')
    expect(med).toHaveTextContent('（沒吃）')
    await user.click(screen.getByRole('button', { name: '儲存' }))
    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect((await getEntry(DATE))?.missedMedications).toEqual(['c'])
  })

  it('都有吃時不記任何東西', async () => {
    const user = userEvent.setup()
    render(<EntryForm initial={emptyForm(DATE)} onDateChange={() => {}} medications={[vitC]} />)

    await user.type(screen.getByLabelText('體重（kg）'), '70')
    await user.click(screen.getByRole('button', { name: '儲存' }))
    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect((await getEntry(DATE))?.missedMedications).toBeUndefined()
  })

  it('沒有登記固定用藥時提示可以到設定登記；臨時用藥可以點選或自行輸入', async () => {
    const user = userEvent.setup()
    render(
      <EntryForm initial={emptyForm(DATE)} onDateChange={() => {}} knownAsNeeded={['普拿疼']} />,
    )

    expect(screen.getByText('每天固定吃的藥或保健食品，可以到「設定」登記')).toBeInTheDocument()
    const asNeeded = screen.getByRole('group', { name: '臨時用藥' })
    await user.click(within(asNeeded).getByRole('button', { name: '普拿疼' }))
    await user.type(screen.getByLabelText('新增其他臨時用藥'), '胃藥')
    await user.click(screen.getByRole('button', { name: '新增臨時用藥' }))
    await user.click(screen.getByRole('button', { name: '儲存' }))

    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect((await getEntry(DATE))?.asNeededMedications).toEqual(['普拿疼', '胃藥'])
  })
})

describe('EntryForm：餐點的食物', () => {
  const foodsIn = (meal: string) =>
    within(screen.getByRole('group', { name: meal }))
      .queryAllByRole('button', { name: /^移除 / })
      .map((b) => b.getAttribute('aria-label')!.replace('移除 ', ''))
  const renderWithFoods = (breakfast: string[]) =>
    render(
      <EntryForm
        initial={emptyForm(DATE)}
        onDateChange={() => {}}
        foodsByMeal={{ breakfast, lunch: ['便當'] }}
      />,
    )

  it('輸入名稱按 Enter 或「加入」新增一項，預設 1 份；可以改數量、單位，存檔後存成食物項目', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('新增食物：早餐'), '燕麥{Enter}')
    await user.type(screen.getByLabelText('新增食物：早餐'), '白飯')
    await user.click(screen.getByRole('button', { name: '加入食物：早餐' }))
    expect(foodsIn('早餐')).toEqual(['燕麥', '白飯'])
    expect(screen.getByLabelText('燕麥的數量')).toHaveValue(1)
    expect(screen.getByLabelText('燕麥的單位')).toHaveValue('份')
    expect(screen.getByLabelText('新增食物：早餐')).toHaveValue('')

    await user.clear(screen.getByLabelText('白飯的數量'))
    await user.type(screen.getByLabelText('白飯的數量'), '0.5')
    await user.selectOptions(screen.getByLabelText('白飯的單位'), '碗')
    await user.type(screen.getByLabelText('早餐備註'), '家裡煮')
    await user.click(screen.getByRole('button', { name: '移除 燕麥' }))
    await user.click(screen.getByRole('button', { name: '儲存' }))

    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect((await getEntry(DATE))?.meals).toEqual([
      {
        type: 'breakfast',
        items: [{ name: '白飯', amount: 0.5, unit: '碗' }],
        description: '家裡煮',
      },
    ])
  })

  it('已加入的食物可以改名稱，改完存檔的是新名稱，份量不變', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('新增食物：早餐'), '燕麥{Enter}')
    await user.type(screen.getByLabelText('新增食物：早餐'), '香蕉{Enter}')
    await user.clear(screen.getByLabelText('燕麥的數量'))
    await user.type(screen.getByLabelText('燕麥的數量'), '2')

    // 輸入途中名稱欄位維持同一個、不會失去焦點
    const name = screen.getByLabelText('早餐第 1 項的名稱')
    await user.clear(name)
    await user.type(name, '燕麥粥')
    expect(name).toHaveFocus()
    expect(foodsIn('早餐')).toEqual(['燕麥粥', '香蕉'])

    await user.click(screen.getByRole('button', { name: '儲存' }))
    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect((await getEntry(DATE))?.meals[0]?.items).toEqual([
      { name: '燕麥粥', amount: 2, unit: '份' },
      { name: '香蕉', amount: 1, unit: '份' },
    ])
  })

  it('名稱清空的食物存檔時略過', async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText('新增食物：早餐'), '燕麥{Enter}')
    await user.type(screen.getByLabelText('新增食物：早餐'), '香蕉{Enter}')
    await user.clear(screen.getByLabelText('早餐第 1 項的名稱'))
    await user.click(screen.getByRole('button', { name: '儲存' }))

    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect((await getEntry(DATE))?.meals[0]?.items).toEqual([
      { name: '香蕉', amount: 1, unit: '份' },
    ])
  })

  it('常吃的食物只在正在填的那一餐下面列出；點一下加入、再點一下拿掉', async () => {
    const user = userEvent.setup()
    renderWithFoods(['燕麥', '香蕉'])
    expect(screen.queryByRole('group', { name: /^常吃的食物/ })).not.toBeInTheDocument()

    await user.click(screen.getByLabelText('新增食物：早餐'))
    const chips = screen.getByRole('group', { name: '常吃的食物：早餐' })
    expect(screen.queryByRole('group', { name: '常吃的食物：午餐' })).not.toBeInTheDocument()
    await user.click(within(chips).getByRole('button', { name: '香蕉' }))
    expect(foodsIn('早餐')).toEqual(['香蕉'])
    expect(within(chips).getByRole('button', { name: '香蕉' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await user.click(within(chips).getByRole('button', { name: '香蕉' }))
    expect(foodsIn('早餐')).toEqual([])

    await user.click(screen.getByLabelText('新增食物：午餐'))
    expect(screen.queryByRole('group', { name: '常吃的食物：早餐' })).not.toBeInTheDocument()
    expect(
      within(screen.getByRole('group', { name: '常吃的食物：午餐' })).getByRole('button', {
        name: '便當',
      }),
    ).toBeInTheDocument()
  })

  it('先列 12 項，其餘收進「更多」；輸入時篩選，沒有符合的提示直接新增', async () => {
    const user = userEvent.setup()
    const many = Array.from({ length: 15 }, (_, i) => `食物${i + 1}`)
    renderWithFoods([...many, '無糖豆漿'])
    await user.click(screen.getByLabelText('新增食物：早餐'))
    const chips = () => screen.getByRole('group', { name: '常吃的食物：早餐' })
    const names = () =>
      within(chips())
        .getAllByRole('button')
        .map((b) => b.textContent)

    expect(names()).toHaveLength(13)
    expect(names().at(-1)).toBe('更多（4）')
    await user.click(within(chips()).getByRole('button', { name: '更多（4）' }))
    expect(names()).toContain('無糖豆漿')
    expect(names().at(-1)).toBe('收合')

    await user.type(screen.getByLabelText('新增食物：早餐'), '豆')
    expect(names()).toEqual(['無糖豆漿'])
    await user.click(within(chips()).getByRole('button', { name: '無糖豆漿' }))
    expect(foodsIn('早餐')).toEqual(['無糖豆漿'])
    expect(screen.getByLabelText('新增食物：早餐')).toHaveValue('')

    await user.type(screen.getByLabelText('新增食物：早餐'), '鳳梨酥')
    expect(screen.getByText('清單裡沒有「鳳梨酥」，按「加入」直接新增')).toBeInTheDocument()
  })

  it('存檔時，清單裡沒有的食物自動加進常吃的食物', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.type(screen.getByLabelText('新增食物：晚餐'), '鮭魚{Enter}')
    await user.click(screen.getByRole('button', { name: '儲存' }))
    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect(await db.foods.get('鮭魚')).toBeDefined()
  })

  it('名稱有空格的食物照樣存進餐點，但不加進常吃清單（清單用空格分隔，匯出再匯入會被拆開）', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.type(screen.getByLabelText('新增食物：晚餐'), 'Big Mac{Enter}')
    await user.click(screen.getByRole('button', { name: '儲存' }))
    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect((await getEntry(DATE))?.meals[0]?.items?.[0]?.name).toBe('Big Mac')
    expect(await db.foods.count()).toBe(0)
  })
})

describe('EntryForm：用照片辨識食物', () => {
  const REPLY = JSON.stringify({
    items: [
      { name: '燕麥粥', amount: 1, unit: '碗' },
      { name: '水煮蛋', amount: 2, unit: '顆' },
    ],
    note: '家裡煮',
  })
  const panel = () => within(screen.getByRole('region', { name: '用照片辨識食物' }))
  const foodsIn = (meal: string) =>
    within(screen.getByRole('group', { name: meal }))
      .queryAllByRole('button', { name: /^移除 / })
      .map((b) => b.getAttribute('aria-label')!.replace('移除 ', ''))

  /** paste 比 type 快，也不會把 JSON 的 { 當成 userEvent 的特殊字元 */
  async function pasteReply(user: ReturnType<typeof userEvent.setup>, reply: string) {
    await user.click(panel().getByLabelText('貼上 AI 的回覆'))
    await user.paste(reply)
    await user.click(panel().getByRole('button', { name: '解析回覆' }))
  }

  async function open(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button', { name: '用照片辨識食物' }))
  }

  it('一開始收合，按鈕可以展開與收起', async () => {
    const user = userEvent.setup()
    renderForm()
    expect(screen.queryByRole('region', { name: '用照片辨識食物' })).not.toBeInTheDocument()

    await open(user)
    expect(panel().getByRole('button', { name: '複製提示詞' })).toBeVisible()

    await user.click(screen.getByRole('button', { name: '收起照片辨識' }))
    expect(screen.queryByRole('region', { name: '用照片辨識食物' })).not.toBeInTheDocument()
  })

  it('複製提示詞：寫進剪貼簿，內容含食物 JSON 格式與常吃的食物', async () => {
    const user = userEvent.setup()
    // userEvent.setup() 會換掉 navigator.clipboard，要在它之後再取
    render(<EntryForm initial={emptyForm(DATE)} onDateChange={() => {}} knownFoods={['燕麥']} />)
    await open(user)

    await user.click(panel().getByRole('button', { name: '複製提示詞' }))
    const copied = await navigator.clipboard.readText()
    expect(copied).toContain('"items"')
    expect(copied).toContain('燕麥')
    expect(panel().getByText('已複製提示詞，連同食物照片一起貼給 AI')).toBeVisible()
  })

  it('複製失敗時把提示詞列出來讓使用者手動複製', async () => {
    const user = userEvent.setup()
    renderForm()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'))
    await open(user)

    await user.click(panel().getByRole('button', { name: '複製提示詞' }))
    expect(await panel().findByLabelText('提示詞')).toHaveDisplayValue(/"items"/)
    expect(panel().getByRole('status')).toHaveTextContent('無法自動複製')
  })

  it('貼上回覆 → 可修改名稱與份量 → 匯入指定的餐別，備註一起帶入，存檔後成為食物項目', async () => {
    const user = userEvent.setup()
    renderForm()
    await open(user)
    await pasteReply(user, REPLY)

    expect(panel().getByLabelText('辨識結果第 1 項的名稱')).toHaveValue('燕麥粥')
    expect(panel().getByLabelText('辨識結果備註')).toHaveValue('家裡煮')
    await user.clear(panel().getByLabelText('辨識結果第 2 項的名稱'))
    await user.type(panel().getByLabelText('辨識結果第 2 項的名稱'), '茶葉蛋')
    await user.clear(panel().getByLabelText('辨識結果：茶葉蛋的數量'))
    await user.type(panel().getByLabelText('辨識結果：茶葉蛋的數量'), '1')
    await user.selectOptions(panel().getByLabelText('匯入到'), '午餐')
    await user.click(panel().getByRole('button', { name: '匯入 2 項' }))

    // 匯入後面板收起，食物進到午餐，之後還能再改名稱
    expect(screen.queryByRole('region', { name: '用照片辨識食物' })).not.toBeInTheDocument()
    expect(foodsIn('午餐')).toEqual(['燕麥粥', '茶葉蛋'])
    expect(foodsIn('早餐')).toEqual([])
    expect(screen.getByLabelText('午餐備註')).toHaveValue('家裡煮')
    expect(screen.getByText('已加入 2 項到午餐，記得儲存')).toBeVisible()

    await user.click(screen.getByRole('button', { name: '儲存' }))
    await screen.findByText(`已儲存 ${DATE} 的紀錄`)
    expect((await getEntry(DATE))?.meals).toEqual([
      {
        type: 'lunch',
        items: [
          { name: '燕麥粥', amount: 1, unit: '碗' },
          { name: '茶葉蛋', amount: 1, unit: '顆' },
        ],
        description: '家裡煮',
      },
    ])
  })

  it('預設匯入到正在填的那一餐', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.click(screen.getByLabelText('新增食物：晚餐'))
    await open(user)
    await pasteReply(user, REPLY)

    expect(panel().getByLabelText('匯入到')).toHaveValue('dinner')
  })

  it('可以移除不要的項目；全部移除後不能匯入', async () => {
    const user = userEvent.setup()
    renderForm()
    await open(user)
    await pasteReply(user, REPLY)

    await user.click(panel().getByRole('button', { name: '辨識結果：移除 水煮蛋' }))
    expect(panel().getByRole('button', { name: '匯入 1 項' })).toBeEnabled()
    await user.click(panel().getByRole('button', { name: '辨識結果：移除 燕麥粥' }))
    expect(panel().getByRole('button', { name: '匯入 0 項' })).toBeDisabled()
  })

  it('這餐已有同名的食物就略過，不蓋掉已經填好的份量', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.type(screen.getByLabelText('新增食物：早餐'), '燕麥粥{Enter}')
    await user.clear(screen.getByLabelText('燕麥粥的數量'))
    await user.type(screen.getByLabelText('燕麥粥的數量'), '3')
    await open(user)
    await pasteReply(user, REPLY)
    await user.selectOptions(panel().getByLabelText('匯入到'), '早餐')
    await user.click(panel().getByRole('button', { name: '匯入 2 項' }))

    expect(foodsIn('早餐')).toEqual(['燕麥粥', '水煮蛋'])
    expect(screen.getByLabelText('燕麥粥的數量')).toHaveValue(3)
    expect(screen.getByText('已加入 1 項到早餐（1 項早餐已有，已略過），記得儲存')).toBeVisible()
  })

  it('回覆格式不對時顯示錯誤，不出現可匯入的項目；重貼新內容後可再解析', async () => {
    const user = userEvent.setup()
    renderForm()
    await open(user)

    expect(panel().getByRole('button', { name: '解析回覆' })).toBeDisabled()
    await pasteReply(user, '抱歉，我看不到照片')
    expect(panel().getByRole('status')).toHaveTextContent('找不到 JSON')
    expect(panel().queryByRole('button', { name: /^匯入 / })).not.toBeInTheDocument()

    await user.clear(panel().getByLabelText('貼上 AI 的回覆'))
    await user.paste(REPLY)
    await user.click(panel().getByRole('button', { name: '解析回覆' }))
    expect(panel().getByRole('button', { name: '匯入 2 項' })).toBeEnabled()
  })

  it('解析後又改了貼上的內容，舊的辨識結果就收掉，要重新解析', async () => {
    const user = userEvent.setup()
    renderForm()
    await open(user)
    await pasteReply(user, REPLY)
    expect(panel().getByRole('button', { name: '匯入 2 項' })).toBeVisible()

    await user.type(panel().getByLabelText('貼上 AI 的回覆'), ' ')
    expect(panel().queryByRole('button', { name: /^匯入 / })).not.toBeInTheDocument()
  })
})
