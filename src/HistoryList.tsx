import { Badge, Button, Divider, Group, Stack, Text } from '@mantine/core'
import { Fragment, useState } from 'react'
import { deleteEntry, saveEntry } from '@/data/repository'
import { sleepHours, type Entry } from '@/domain/entry'
import { Section } from './Section'
import { ShowMoreButton } from './ShowMoreButton'
import { Status } from './Status'
import { useStatus } from './useStatus'

interface Props {
  /** 全部紀錄，由新到舊 */
  entries: Entry[]
  /** 表單正在編輯的日期，標上「編輯中」 */
  editingDate: string
  onEdit: (date: string) => void
}

/** 預設只列最近幾天；紀錄每天增加，全部列出會非常長 */
const RECENT_COUNT = 7

/** 「趨勢」分頁的歷史紀錄：每天一列，可以編輯或刪除，刪除後可復原 */
export function HistoryList({ entries, editingDate, onEdit }: Props) {
  const [status, setStatus, tryWrite] = useStatus()
  /** 剛刪除的紀錄，讓使用者能復原；做了別的操作就清掉 */
  const [deleted, setDeleted] = useState<Entry | null>(null)
  const [expanded, setExpanded] = useState(false)
  const shown = expanded ? entries : entries.slice(0, RECENT_COUNT)
  const hiddenCount = entries.length - RECENT_COUNT

  async function handleDelete(entry: Entry) {
    await tryWrite(async () => {
      await deleteEntry(entry.date)
      setDeleted(entry)
      setStatus(`已刪除 ${entry.date} 的紀錄`)
    }, '刪除失敗')
  }

  async function handleUndo() {
    if (!deleted) return
    await tryWrite(async () => {
      await saveEntry(deleted)
      setDeleted(null)
      setStatus(`已復原 ${deleted.date} 的紀錄`)
    }, '復原失敗')
  }

  function handleEdit(date: string) {
    setDeleted(null)
    setStatus('')
    onEdit(date)
  }

  return (
    <Section title="歷史紀錄">
      {entries.length === 0 && <Text>還沒有紀錄。</Text>}
      <Stack component="ul" gap={0} p={0} m={0} style={{ listStyle: 'none' }}>
        {shown.map((entry, i) => {
          const hours = sleepHours(entry.sleep)
          return (
            <Fragment key={entry.date}>
              {i > 0 && <Divider component="li" />}
              <Group component="li" justify="space-between" wrap="nowrap" py="xs">
                <div>
                  <Group gap="xs">
                    <Text fw={600}>{entry.date}</Text>
                    {entry.date === editingDate && (
                      <Badge variant="light" size="sm">
                        編輯中
                      </Badge>
                    )}
                  </Group>
                  <Text size="sm" c="dimmed">
                    {[
                      entry.weightKg !== undefined && `${entry.weightKg} kg`,
                      entry.waistCm !== undefined && `腰圍 ${entry.waistCm} cm`,
                      hours !== undefined && `睡 ${hours} 小時`,
                      entry.sleep?.awakenings !== undefined && `醒來 ${entry.sleep.awakenings} 次`,
                    ]
                      .filter(Boolean)
                      .join(' · ') || '只有文字紀錄'}
                  </Text>
                </div>
                <Group gap="xs" wrap="nowrap">
                  <Button
                    variant="light"
                    size="compact-md"
                    aria-label={`編輯 ${entry.date}`}
                    onClick={() => handleEdit(entry.date)}
                  >
                    編輯
                  </Button>
                  {/* 每一列都有，不用底色，避免整排紅色搶走注意力；誤刪可以復原。
                      深色模式下 subtle 的預設字色幾乎是白色，改用主題的紅色文字色 */}
                  <Button
                    variant="subtle"
                    color="red"
                    c="red"
                    size="compact-md"
                    aria-label={`刪除 ${entry.date}`}
                    onClick={() => handleDelete(entry)}
                  >
                    刪除
                  </Button>
                </Group>
              </Group>
            </Fragment>
          )
        })}
      </Stack>
      {hiddenCount > 0 && (
        <ShowMoreButton
          expanded={expanded}
          onToggle={() => setExpanded(!expanded)}
          moreLabel={`顯示全部（還有 ${hiddenCount} 天）`}
        />
      )}
      <Group justify="space-between" wrap="nowrap">
        <Status status={status} />
        {deleted && (
          <Button type="button" variant="light" size="compact-md" onClick={handleUndo}>
            復原
          </Button>
        )}
      </Group>
    </Section>
  )
}
