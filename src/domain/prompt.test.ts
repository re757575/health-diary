import { describe, expect, it } from 'vitest'
import type { Entry } from './entry'
import { analysisStartDate, buildAnalysisPrompt, recentEntries } from './prompt'

const entry = (date: string, extra: Partial<Entry> = {}): Entry => ({
  date,
  meals: [],
  bowel: [],
  ...extra,
})

describe('recentEntries', () => {
  const entries = ['2026-10-21', '2026-10-22', '2026-10-28'].map((d) => entry(d))
  const today = new Date(2026, 9, 28)

  it('含今天往前算 N 天，邊界日期要包含', () => {
    expect(recentEntries(entries, 7, today).map((e) => e.date)).toEqual([
      '2026-10-22',
      '2026-10-28',
    ])
  })

  it('跨月也能正確計算起始日', () => {
    const nov = new Date(2026, 10, 2)
    expect(
      recentEntries([entry('2026-10-31'), entry('2026-10-30')], 3, nov).map((e) => e.date),
    ).toEqual(['2026-10-31'])
  })

  it('天數是 Infinity（全部）時，再久以前的紀錄都保留', () => {
    expect(
      recentEntries([entry('1999-01-01'), ...entries], Infinity, today).map((e) => e.date),
    ).toEqual(['1999-01-01', '2026-10-21', '2026-10-22', '2026-10-28'])
  })
})

describe('buildAnalysisPrompt', () => {
  it('沒有紀錄時回傳空字串', () => {
    expect(buildAnalysisPrompt([])).toBe('')
  })

  it('包含分析指示與紀錄期間', () => {
    const prompt = buildAnalysisPrompt([entry('2026-10-28'), entry('2026-10-26')])
    expect(prompt).toContain('請用繁體中文回答')
    expect(prompt).toContain('2026-10-26 ～ 2026-10-28（共 2 天有紀錄）')
  })

  it('每日紀錄依日期由舊到新排列', () => {
    const prompt = buildAnalysisPrompt([entry('2026-10-28'), entry('2026-10-26')])
    expect(prompt.indexOf('## 2026-10-26')).toBeLessThan(prompt.indexOf('## 2026-10-28'))
  })

  it('輸出腰圍與醒來次數；只填次數也會列出睡眠', () => {
    const prompt = buildAnalysisPrompt([
      entry('2026-10-28', {
        waistCm: 85.5,
        sleep: { bedtime: '23:30', wakeTime: '07:00', quality: 4, awakenings: 2 },
      }),
      entry('2026-10-29', { sleep: { awakenings: 0 } }),
    ])
    expect(prompt).toContain('- 腰圍：85.5 cm')
    expect(prompt).toContain('共 7.5 小時，中途醒來 2 次，品質 4/5')
    expect(prompt).toContain('- 睡眠：中途醒來 0 次')
  })

  it('輸出體重、睡眠時數、餐點與排便', () => {
    const prompt = buildAnalysisPrompt([
      entry('2026-10-28', {
        weightKg: 70.5,
        sleep: { bedtime: '23:30', wakeTime: '07:00', quality: 4 },
        meals: [
          { type: 'breakfast', description: '燕麥奶' },
          { type: 'lunch', description: '   ' },
        ],
        bowel: [{ time: '08:10', bristol: 4 }],
        symptoms: '輕微腹脹',
      }),
    ])
    expect(prompt).toContain('- 體重：70.5 kg')
    expect(prompt).toContain('- 睡眠：23:30 入睡、07:00 起床，共 7.5 小時，品質 4/5')
    expect(prompt).toContain('- 早餐：燕麥奶')
    expect(prompt).not.toContain('午餐')
    expect(prompt).toContain('- 排便 1 次：08:10 布里斯托 4 型')
    expect(prompt).toContain('- 症狀：輕微腹脹')
  })

  describe('資料品質備註', () => {
    const today = new Date(2026, 9, 31)
    const complete = {
      weightKg: 68,
      waterMl: 2000,
      mood: 3,
      sleep: { bedtime: '23:30', wakeTime: '07:00' },
    }

    it('疑似填錯的睡眠時數與漏填的欄位，列在每日紀錄之前', () => {
      const prompt = buildAnalysisPrompt(
        [
          entry('2026-10-28', { ...complete, sleep: { bedtime: '11:50', wakeTime: '07:40' } }),
          entry('2026-10-29', { ...complete, weightKg: undefined }),
          entry('2026-10-30', { ...complete, weightKg: undefined, waterMl: undefined }),
        ],
        { today },
      )
      expect(prompt).toContain('# 資料品質備註')
      expect(prompt).toContain(
        '- 疑似填錯：2026-10-28 睡眠 19.8 小時（11:50 入睡、07:40 起床），可能是上午／下午填反',
      )
      // 10/29、10/30 沒量體重，沿用 10/28 的數值，不算沒填
      expect(prompt).not.toContain('- 沒填：體重')
      expect(prompt).toContain('- 沒填：飲水 1 天（2026-10-30）')
      expect(prompt).not.toContain('- 沒填：心情')
      expect(prompt.indexOf('# 資料品質備註')).toBeLessThan(prompt.indexOf('# 每日紀錄'))
    })

    it('資料都沒問題時不加這一段', () => {
      const prompt = buildAnalysisPrompt([entry('2026-10-28', complete)], { today })
      expect(prompt).not.toContain('資料品質備註')
    })

    it('今天的紀錄可能還在填，不算漏填；但睡眠時數有問題照樣標出', () => {
      const prompt = buildAnalysisPrompt(
        [entry('2026-10-31', { sleep: { bedtime: '11:30', wakeTime: '07:10' } })],
        { today },
      )
      expect(prompt).not.toContain('- 沒填：')
      expect(prompt).toContain('疑似填錯：2026-10-31')
    })

    it('漏填的日子太多時只列前五個，其餘用「等」帶過', () => {
      const days = ['01', '02', '03', '04', '05', '06', '07'].map((d) =>
        entry(`2026-10-${d}`, { ...complete, mood: undefined }),
      )
      const prompt = buildAnalysisPrompt(days, { today })
      expect(prompt).toContain(
        '- 沒填：心情 7 天（2026-10-01、2026-10-02、2026-10-03、2026-10-04、2026-10-05 等）',
      )
    })
  })

  it('運動分鐘與當日狀況標籤', () => {
    const prompt = buildAnalysisPrompt([
      entry('2026-10-28', { exerciseMinutes: 120, tags: ['空氣品質差', '久坐'] }),
      entry('2026-10-29', { exerciseMinutes: 0 }),
    ])
    expect(prompt).toContain('- 運動：120 分鐘')
    expect(prompt).toContain('- 當日狀況：空氣品質差、久坐')
    expect(prompt).toContain('- 運動：0 分鐘')
  })

  it('症狀：點選的項目附上輕／中／重，文字補充接在後面', () => {
    const prompt = buildAnalysisPrompt([
      entry('2026-10-28', {
        symptomItems: [
          { name: '頭痛', severity: 2 },
          { name: '鼻塞', severity: 1 },
        ],
        symptoms: '下午開車時腰椎酸痛',
      }),
      entry('2026-10-29', { symptomItems: [{ name: '腹脹', severity: 3 }] }),
    ])
    expect(prompt).toContain('- 症狀：頭痛（中）、鼻塞（輕）；下午開車時腰椎酸痛')
    expect(prompt).toContain('- 症狀：腹脹（重）')
    expect(prompt).toContain('輕／中／重是我自評的嚴重程度')
  })

  it('有填基本資料與已知疾病時，加上對應段落並算出年齡', () => {
    const prompt = buildAnalysisPrompt([entry('2026-10-28')], {
      profile: { birthday: '1990-05-20', heightCm: 175, sex: 'male' },
      conditions: [
        { id: 'c1', name: '高血壓', since: '2020-03', status: 'managed', notes: '每日服藥' },
        { id: 'c2', name: '蕁麻疹', status: 'resolved' },
      ],
      today: new Date(2026, 9, 28),
    })
    expect(prompt).toContain('# 基本資料\n- 性別：男\n- 生日：1990-05-20（36 歲）\n- 身高：175 cm')
    expect(prompt).toContain(
      '# 已知疾病\n- 高血壓（2020-03 起，穩定控制中）：每日服藥\n- 蕁麻疹（已痊癒）',
    )
    // 背景資料在每日紀錄之前，AI 才會先讀到
    expect(prompt.indexOf('# 已知疾病')).toBeLessThan(prompt.indexOf('# 每日紀錄'))
  })

  it('沒有填寫時不出現基本資料與已知疾病段落', () => {
    const prompt = buildAnalysisPrompt([entry('2026-10-28')], { profile: {}, conditions: [] })
    expect(prompt).not.toContain('# 基本資料')
    expect(prompt).not.toContain('# 已知疾病')
  })

  it('生日在未來時只列生日，不顯示年齡', () => {
    const prompt = buildAnalysisPrompt([entry('2026-10-28')], {
      profile: { birthday: '2030-01-01' },
      today: new Date(2026, 9, 28),
    })
    expect(prompt).toContain('- 生日：2030-01-01\n')
    expect(prompt).not.toContain('歲')
  })

  it('確認當天沒有排便才寫 0 次；沒有排便紀錄也沒確認時標示未記錄，不讓 AI 當成便秘', () => {
    expect(buildAnalysisPrompt([entry('2026-10-28', { noBowel: true })])).toContain(
      '- 排便：0 次（確認當天沒有排便）',
    )
    const unknown = buildAnalysisPrompt([entry('2026-10-28')])
    expect(unknown).toContain('- 排便：未記錄')
    expect(unknown).not.toContain('0 次')
  })
})

describe('體重沿用之前的數值', () => {
  it('當天沒量就沿用之前最近一次，並註明是沿用哪天的', () => {
    const prompt = buildAnalysisPrompt([
      entry('2026-10-28', { weightKg: 70 }),
      entry('2026-10-29'),
      entry('2026-10-30', { weightKg: 69.5 }),
    ])
    expect(prompt).toContain('## 2026-10-29\n- 體重：70 kg（當天沒量，沿用 2026-10-28 的數值）')
    expect(prompt).toContain('## 2026-10-30\n- 體重：69.5 kg\n')
  })

  it('分析期間之前量的體重，透過 history 也沿用得到', () => {
    const before = entry('2026-10-01', { weightKg: 71 })
    const inRange = entry('2026-10-28')
    expect(buildAnalysisPrompt([inRange])).not.toContain('- 體重：')
    expect(buildAnalysisPrompt([inRange], { history: [before, inRange] })).toContain(
      '- 體重：71 kg（當天沒量，沿用 2026-10-01 的數值）',
    )
  })
})

describe('資料品質備註：可能打錯的體重', () => {
  it('和前一次差超過 10% 的體重標為疑似填錯，前一次可以在分析期間之外', () => {
    const history = [entry('2026-09-01', { weightKg: 70 }), entry('2026-10-28', { weightKg: 700 })]
    const prompt = buildAnalysisPrompt([history[1]!], { history, today: new Date(2026, 9, 31) })
    expect(prompt).toContain(
      '- 疑似填錯：2026-10-28 體重 700 kg（前一次 2026-09-01 是 70 kg），可能是打錯',
    )
  })

  it('一般的起伏不標', () => {
    const prompt = buildAnalysisPrompt(
      [entry('2026-10-27', { weightKg: 70 }), entry('2026-10-28', { weightKg: 71.5 })],
      { today: new Date(2026, 9, 31) },
    )
    expect(prompt).not.toContain('體重 71.5 kg（')
  })
})

describe('用藥', () => {
  const vitC = { id: 'c', name: 'DHC 持續型維他命C', dose: '1000mg', startDate: '2026-10-20' }
  const fishOil = { id: 'f', name: '魚油', startDate: '2026-01-01', endDate: '2026-03-01' }

  it('列出分析期間內固定服用的藥，期間外的不列', () => {
    const prompt = buildAnalysisPrompt([entry('2026-10-28')], { medications: [vitC, fishOil] })
    expect(prompt).toContain('# 固定服用的藥物與保健食品')
    expect(prompt).toContain('- DHC 持續型維他命C（1000mg）：2026-10-20 起')
    expect(prompt).not.toContain('魚油')
    expect(prompt.indexOf('# 固定服用的藥物與保健食品')).toBeLessThan(prompt.indexOf('# 每日紀錄'))
  })

  it('每天寫出沒吃的固定用藥與臨時用藥；已刪除的藥查不到名稱就略過', () => {
    const prompt = buildAnalysisPrompt(
      [
        entry('2026-10-28', {
          missedMedications: ['c', 'deleted'],
          asNeededMedications: ['普拿疼', '胃藥'],
        }),
      ],
      { medications: [vitC] },
    )
    expect(prompt).toContain('- 固定用藥沒吃：DHC 持續型維他命C\n')
    expect(prompt).toContain('- 臨時用藥：普拿疼、胃藥')
  })

  it('沒有固定用藥時不加這一段', () => {
    expect(buildAnalysisPrompt([entry('2026-10-28')])).not.toContain('# 固定服用的藥物')
  })
})

describe('就醫紀錄', () => {
  const visit = {
    id: 'v1',
    date: '2026-10-27',
    facility: '安心診所',
    department: '耳鼻喉科',
    doctor: '王醫師',
    symptoms: '喉嚨痛',
    diagnosis: '急性咽喉炎',
    advice: '多喝水\n避免辛辣',
    followUpDate: '2026-11-03',
  }

  it('列出分析期間內的看診，多行的醫囑併成一行；期間外的不列', () => {
    const prompt = buildAnalysisPrompt([entry('2026-10-26'), entry('2026-10-28')], {
      visits: [visit, { id: 'v2', date: '2026-09-01', facility: '台大醫院' }],
    })
    expect(prompt).toContain(
      [
        '# 就醫紀錄',
        '## 2026-10-27 安心診所（耳鼻喉科，王醫師）',
        '- 症狀：喉嚨痛',
        '- 診斷：急性咽喉炎',
        '- 醫囑：多喝水；避免辛辣',
        '- 下次回診：2026-11-03',
      ].join('\n'),
    )
    expect(prompt).not.toContain('台大醫院')
    expect(prompt.indexOf('# 就醫紀錄')).toBeLessThan(prompt.indexOf('# 每日紀錄'))
  })

  it('有給分析範圍時，列出範圍起始日到今天的看診，不受每日紀錄的頭尾限制', () => {
    const today = new Date(2026, 9, 31)
    const at = (id: string, date: string) => ({ id, date, facility: `${date} 診所` })
    const visits = [
      at('a', '2026-10-24'),
      at('b', '2026-10-25'),
      at('c', '2026-10-31'),
      at('d', '2026-11-01'),
    ]
    const listed = (days: number) => {
      const prompt = buildAnalysisPrompt([entry('2026-10-28')], {
        visits,
        today,
        startDate: analysisStartDate(days, today),
      })
      return visits.filter((v) => prompt.includes(v.facility)).map((v) => v.id)
    }
    expect(listed(7)).toEqual(['b', 'c'])
    expect(listed(Infinity)).toEqual(['a', 'b', 'c'])
  })

  it('期間內沒有看診時不加這一段', () => {
    expect(buildAnalysisPrompt([entry('2026-10-28')], { visits: [visit] })).not.toContain(
      '# 就醫紀錄',
    )
  })
})

describe('餐點', () => {
  it('食物與份量在前、備註在後；只有備註的餐點照樣列出', () => {
    const prompt = buildAnalysisPrompt([
      entry('2026-10-28', {
        meals: [
          {
            type: 'breakfast',
            items: [
              { name: '燕麥', amount: 1, unit: '份' },
              { name: '白飯', amount: 0.5, unit: '碗' },
            ],
            description: '早餐店',
          },
          { type: 'dinner', description: '外食' },
        ],
      }),
    ])
    expect(prompt).toContain('- 早餐：燕麥 1 份、白飯 0.5 碗；早餐店')
    expect(prompt).toContain('- 晚餐：外食')
  })
})

describe('資料品質備註：可能打錯的腰圍', () => {
  const today = new Date(2026, 9, 31)

  it('和前一次差超過 10% 的腰圍標為疑似填錯，前一次可以在分析期間之外', () => {
    const history = [entry('2026-09-01', { waistCm: 85 }), entry('2026-10-28', { waistCm: 855 })]
    expect(buildAnalysisPrompt([history[1]!], { history, today })).toContain(
      '- 疑似填錯：2026-10-28 腰圍 855 cm（前一次 2026-09-01 是 85 cm），可能是打錯',
    )
  })

  it('沒有前一次時，不在合理範圍才標；一般的變化不標', () => {
    expect(buildAnalysisPrompt([entry('2026-10-28', { waistCm: 8.5 })], { today })).toContain(
      '- 疑似填錯：2026-10-28 腰圍 8.5 cm（不在一般腰圍的範圍），可能是打錯',
    )
    const normal = [entry('2026-10-27', { waistCm: 85 }), entry('2026-10-28', { waistCm: 84 })]
    expect(buildAnalysisPrompt(normal, { today })).not.toContain('- 疑似填錯')
  })
})
