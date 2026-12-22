import type { Entry } from './entry'

export interface DayWaist {
  cm: number
  /** 實際量腰圍的那天 */
  measuredOn: string
}

/** `date` 之前（不含當天）最近一次量的腰圍，用來檢查是否打錯；沒量過回傳 undefined */
export function previousWaistBefore(entries: Entry[], date: string): DayWaist | undefined {
  let found: DayWaist | undefined
  for (const e of entries) {
    if (e.waistCm === undefined || e.date >= date) continue
    if (!found || e.date > found.measuredOn) found = { cm: e.waistCm, measuredOn: e.date }
  }
  return found
}

/** 和上次量的腰圍相差超過這個比例，多半是打錯（例如 85 打成 855、58）；和體重用同樣的比例 */
export const SUSPECT_WAIST_CHANGE = 0.1

/** 沒有上次可以比較時，超出這個範圍就當作打錯 */
const PLAUSIBLE_CM = { min: 40, max: 200 }

/** 這個腰圍是否可能打錯：和上次的差超過 10%，或沒有上次時不在合理範圍 */
export function isSuspectWaist(cm: number, previousCm?: number): boolean {
  if (previousCm === undefined) return cm < PLAUSIBLE_CM.min || cm > PLAUSIBLE_CM.max
  return Math.abs(cm - previousCm) / previousCm > SUSPECT_WAIST_CHANGE
}

export interface SuspectWaist {
  date: string
  cm: number
  /** 拿來比較的上次腰圍；沒有上次時是因為超出合理範圍 */
  previous?: DayWaist
}

/**
 * `entries` 裡可能打錯的腰圍，日期由舊到新
 * @param history 全部紀錄，用來找每筆之前最近一次量的腰圍
 */
export function findSuspectWaists(entries: Entry[], history: Entry[] = entries): SuspectWaist[] {
  return [...entries]
    .sort((a, b) => a.date.localeCompare(b.date))
    .flatMap((e) => {
      if (e.waistCm === undefined) return []
      const previous = previousWaistBefore(history, e.date)
      return isSuspectWaist(e.waistCm, previous?.cm)
        ? [{ date: e.date, cm: e.waistCm, ...(previous && { previous }) }]
        : []
    })
}
