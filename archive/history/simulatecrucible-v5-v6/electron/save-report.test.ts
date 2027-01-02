import { expect, it, vi } from 'vitest'
import { saveReport } from './save-report'

it('does not write a file on cancel', async () => {
  const write = vi.fn()
  expect(await saveReport('Example', async () => Buffer.from('pdf'), async () => undefined, write)).toBe(false)
  expect(write).not.toHaveBeenCalled()
})

it('suggests a safe name and saves only a PDF', async () => {
  const choose = vi.fn(async () => 'report.pdf')
  const write = vi.fn()
  const bytes = Buffer.from('pdf')
  expect(await saveReport('A/B: test', async () => bytes, choose, write)).toBe(true)
  expect(choose).toHaveBeenCalledWith('A-B- test - Summary.pdf')
  expect(write).toHaveBeenCalledWith('report.pdf', bytes)
  await expect(saveReport('Test', async () => bytes, async () => 'other.txt', write)).rejects.toThrow(/PDF/)
  expect(write).toHaveBeenCalledTimes(1)
})