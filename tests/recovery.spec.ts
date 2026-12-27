import { test, expect } from '@playwright/test'

test('interruption preserves previously verified files and stops progress', async ({ page }) => {
  let release!: () => void
  const slow = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/models/*rec_small.onnx', async (route) => {
    await slow
    await route.abort()
  })
  await page.goto('./')
  const downloading = page.waitForRequest('**/models/*rec_small.onnx')
  await page.getByRole('button', { name: '下载识别资源' }).click()
  await downloading
  await page.getByRole('button', { name: '取消' }).click()
  await expect(page.getByRole('alert')).toContainText('已取消')
  release()
  await page.unrouteAll({ behavior: 'wait' })
  const names = await page.evaluate(async () => {
    const cache = await caches.open('textmeld-models-v1')
    return (await cache.keys()).map((item) => item.url.split('/').at(-1))
  })
  expect(names).toEqual(['PP-OCRv6_det_small.onnx'])
  await expect(page.getByRole('button', { name: '继续下载' })).toBeEnabled()
})

test('unsupported browser identifies the missing capability before a download', async ({ page }) => {
  await page.addInitScript(() => { Reflect.deleteProperty(window, 'OffscreenCanvas') })
  await page.goto('./')
  await expect(page.locator('.resources')).toContainText('OffscreenCanvas')
  await expect(page.getByRole('button', { name: '下载识别资源' })).toHaveCount(0)
})

test('legacy unfinished active record is recovered once and remains editable across reloads', async ({ page }) => {
  await page.goto('./')
  await expect(page.getByRole('button', { name: '选择图片' })).toBeEnabled()
  await page.evaluate(async () => {
    const surface = document.createElement('canvas')
    const blob = await new Promise((resolve) => surface.toBlob(resolve))
    const image = { blob, name: 'legacy.png', width: surface.width, height: surface.height }
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('textmeld-browser-editor', 1)
      request.onsuccess = () => {
        const db = request.result
        const tx = db.transaction('drafts', 'readwrite')
        tx.objectStore('drafts').put({ image, text: '尚未应用的文字', marks: [], orientation: 'vertical' }, 'active')
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onabort = () => reject(tx.error)
      }
    })
  })
  await page.reload()
  const field = page.getByLabel('新文字', { exact: true })
  await expect(field).toHaveValue('尚未应用的文字')
  await expect(page.getByLabel('文字方向')).toHaveValue('vertical')
  await field.fill('已恢复')
  await expect.poll(() => page.evaluate(async () => new Promise<string>((resolve) => {
    const open = indexedDB.open('textmeld-browser-editor')
    open.onsuccess = () => {
      const all = open.result.transaction('drafts').objectStore('drafts').getAll()
      all.onsuccess = () => { resolve(all.result.find((r) => r.form)?.form.text); open.result.close() }
    }
  }))).toBe('已恢复')
  await page.reload()
  await expect(field).toHaveValue('已恢复')
  await page.getByRole('button', { name: '草稿箱' }).click()
  await expect(page.locator('.project-link')).toHaveCount(1)
})

test('storage failure still permits an in-memory editing session and export', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(window, 'indexedDB', { value: undefined }) })
  await page.goto('./')
  await page.getByRole('button', { name: '试用这张图' }).click()
  await expect(page.getByRole('alert')).toContainText('当前图片只保留到离开页面')
  await page.getByRole('button', { name: '下载识别资源' }).click()
  await page.getByRole('button', { name: '应用这一处' }).click()
  await expect(page.getByRole('button', { name: /^导出/ })).toBeEnabled()
  await page.getByRole('button', { name: /^导出/ }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '下载图片' }).click()
  expect((await download).suggestedFilename()).toMatch(/TextMeld.png$/)
})
