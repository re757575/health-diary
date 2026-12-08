import {
  getProfile,
  listConditions,
  listEntries,
  listFoods,
  listMedications,
  listVisits,
  recordBackup,
} from '@/data/repository'
import { serializeBackup } from '@/domain/backup'
import { toDateString } from '@/domain/form'
import { downloadAndShare, type DownloadAndShareResult } from './shareFile'

/** 備份檔一定會下載；shared 表示也從分享選單送出去了 */
export type ExportResult = DownloadAndShareResult

/**
 * 匯出整份資料的備份檔：先下載到本機，支援分享時再開分享選單（可存到 Google 雲端硬碟等），
 * 並記下備份時間（備份提醒依此計算）；關掉分享選單仍算備份，因為檔案已經下載了
 */
export async function exportBackup(now: Date = new Date()): Promise<ExportResult> {
  const data = {
    entries: await listEntries(),
    conditions: await listConditions(),
    medications: await listMedications(),
    foods: await listFoods(),
    visits: await listVisits(),
    profile: await getProfile(),
  }
  const file = new File([serializeBackup(data, now)], `health-diary-${toDateString(now)}.json`, {
    type: 'application/json',
  })

  const result = await downloadAndShare(file, '健康日記備份')
  await recordBackup(now)
  return result
}
