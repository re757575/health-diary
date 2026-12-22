import { describe, expect, it } from 'vitest'
import type { Entry } from './entry'
import { findSuspectWaists, isSuspectWaist, previousWaistBefore } from './waist'

const entry = (date: string, waistCm?: number): Entry => ({ date, waistCm, meals: [], bowel: [] })

describe('previousWaistBefore', () => {
  const entries = [entry('2026-10-30'), entry('2026-10-28', 85), entry('2026-10-20', 86)]

  it('取之前最近一次量的，不含當天，不受陣列順序影響', () => {
    expect(previousWaistBefore(entries, '2026-10-30')).toEqual({ cm: 85, measuredOn: '2026-10-28' })
    expect(previousWaistBefore(entries, '2026-10-28')).toEqual({ cm: 86, measuredOn: '2026-10-20' })
  })

  it('之前都沒量過就沒有', () => {
    expect(previousWaistBefore(entries, '2026-10-20')).toBeUndefined()
  })
})

describe('isSuspectWaist', () => {
  it('和上次差超過 10% 才算可疑', () => {
    expect(isSuspectWaist(82, 80)).toBe(false)
    expect(isSuspectWaist(88, 80)).toBe(false) // 剛好 10%
    expect(isSuspectWaist(88.1, 80)).toBe(true)
    expect(isSuspectWaist(855, 85)).toBe(true)
    expect(isSuspectWaist(58, 85)).toBe(true)
  })

  it('沒有上次時，只看是否在 40～200 cm 的合理範圍', () => {
    expect(isSuspectWaist(85)).toBe(false)
    expect(isSuspectWaist(8.5)).toBe(true)
    expect(isSuspectWaist(855)).toBe(true)
  })
})

describe('findSuspectWaists', () => {
  it('日期由舊到新；前一次可以在要檢查的範圍之外，從 history 找', () => {
    const recent = [entry('2026-10-29', 84.5), entry('2026-10-28', 855), entry('2026-10-27')]
    const history = [entry('2026-09-01', 85), ...recent]
    expect(findSuspectWaists(recent, history)).toEqual([
      { date: '2026-10-28', cm: 855, previous: { cm: 85, measuredOn: '2026-09-01' } },
      // 和體重一樣：打錯的 855 是「前一次」，所以下一筆和它比也會被標出
      { date: '2026-10-29', cm: 84.5, previous: { cm: 855, measuredOn: '2026-10-28' } },
    ])
  })

  it('正常的變化不標；沒有前一次時只看合理範圍', () => {
    expect(findSuspectWaists([entry('2026-10-27', 85), entry('2026-10-28', 84)])).toEqual([])
    expect(findSuspectWaists([entry('2026-10-28', 8.5)])).toEqual([{ date: '2026-10-28', cm: 8.5 }])
  })
})
