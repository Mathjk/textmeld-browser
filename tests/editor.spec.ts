import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const canvas = (page: Page) => page.getByLabel('图片选区画布')
const apply = (page: Page) => button(page, '应用这一处')
const applied = (page: Page) => button(page, '继续改下一处')
const replacement = (page: Page) => page.getByLabel('新文字', { exact: true })

async function start(page: Page) {
  await page.goto('./')
  await button(page, '下载识别资源').click()
  await expect(page.locator('.resources')).toHaveCount(0, { timeout: 45_000 })
}

async function sample(page: Page) {
  await button(page, '试用这张图').click()
  await expect(apply(page)).toBeEnabled()
}

async function fixture(page: Page, name = 'original.png', large = false) {
  const data = await page.evaluate(({ large }) => {
    const canvas = document.createElement('canvas')
    canvas.width = large ? 5000 : 800
    canvas.height = 400
    const draw = canvas.getContext('2d')!
    draw.fillStyle = '#fafaf2'
    draw.fillRect(0, 0, canvas.width, canvas.height)
    draw.fillStyle = '#2b3962'
    draw.font = 'bold 72px "Microsoft YaHei","Noto Sans CJK SC",sans-serif'
    draw.fillText('山海之间', 90, 160)
    draw.font = '40px Arial,sans-serif'
    draw.fillText('Travel 2026', 90, 290)
    draw.translate(620, 60)
    draw.rotate(Math.PI / 2)
    draw.font = 'bold 64px "Microsoft YaHei","Noto Sans CJK SC",sans-serif'
    draw.fillText('山海之间', 0, 0)
    return canvas.toDataURL().split(',')[1]
  }, { large })
  await page.getByLabel('选择图片文件').setInputFiles({ name, mimeType: 'image/png', buffer: Buffer.from(data, 'base64') })
  await expect(page.locator('.image-meta')).toContainText(name)
}

async function select(page: Page, x: number, y: number, right: number, bottom: number) {
  const bounds = (await canvas(page).boundingBox())!
  await page.mouse.move(bounds.x + x * bounds.width / 800, bounds.y + y * bounds.height / 400)
  await page.mouse.down()
  await page.mouse.move(bounds.x + right * bounds.width / 800, bounds.y + bottom * bounds.height / 400, { steps: 8 })
  await page.mouse.up()
}

async function download(page: Page, format = 'png') {
  await button(page, /^导出/).click()
  await button(page, format.toUpperCase()).click()
  const event = page.waitForEvent('download')
  await button(page, '下载图片').click()
  const file = await event
  expect(file.suggestedFilename()).toMatch(new RegExp('-TextMeld[.]' + format + '$'))
  const path = await file.path()
  return readFile(path)
}

test('import validation, resize, mobile layout, returning to a saved selection', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => requests.push(request.url()))
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('./')
  await expect(button(page, '选择图片')).toBeEnabled()
  await page.getByLabel('选择图片文件').setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('not an image') })
  await expect(page.getByRole('alert')).toContainText('请选择 PNG')
  await fixture(page)
  await select(page, 70, 72, 395, 180)
  await replacement(page).fill('待完成的改动')
  await expect(page.locator('.selection-box')).toBeVisible()
  await fixture(page, 'large.png', true)
  await expect(page.locator('.image-meta')).toContainText('4096 × 327')
  await expect(page.locator('.canvas-info')).toContainText('已等比缩小')
  await button(page, '草稿箱').click()
  await page.locator('.project-link').filter({ hasText: 'original.png' }).click()
  await expect(replacement(page)).toHaveValue('待完成的改动')
  await expect(page.locator('.selection-box')).toBeVisible()
  expect(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth)).toBe(true)
  expect(requests.filter((url) => /\/(models|runtime)\/|vision\.worker/.test(url))).toEqual([])
})

test('real OCR, live styling, history, comparison, pixel-preserving export and erase', async ({ page }) => {
  await start(page)
  await fixture(page)
  await select(page, 70, 72, 395, 180)
  await expect(page.locator('.recognized strong')).toHaveText('山海之间')
  await button(page, '填入').click()
  await expect(replacement(page)).toHaveValue('山海之间')
  await replacement(page).fill('春天')
  await replacement(page).fill('春暖花开')
  await page.getByLabel('文字颜色').fill('#ab2f24')
  await page.locator('.tuning summary').click()
  await page.getByLabel('水平偏移').press('ArrowRight')
  await expect(page.getByLabel('字距微调')).toBeVisible()
  await apply(page).click()
  await expect(applied(page)).toBeEnabled()
  await button(page, '对比').click()
  await page.getByRole('slider', { name: '图片对比手柄' }).press('ArrowRight')
  await expect(page.getByRole('slider', { name: '图片对比手柄' })).toHaveAttribute('aria-valuenow', '51')
  await button(page, '返回编辑').click()
  const png = await download(page)
  const stats = await page.evaluate(async (base64) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + base64
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width; canvas.height = image.height
    const draw = canvas.getContext('2d')!
    const pixels = (node: HTMLImageElement) => {
      draw.drawImage(node, 0, 0)
      return draw.getImageData(0, 0, image.width, image.height).data
    }
    const original = pixels(document.querySelector('.base-image')!)
    const output = pixels(image)
    let changedOutside = 0, red = 0, leftover = 0
    for (let i = 0; i < output.length; i += 4) {
      const x = i / 4 % image.width, y = Math.floor(i / 4 / image.width)
      if (x < 65 || x > 405 || y < 60 || y > 195) {
        for (let c = 0; c < 4; c++) if (output[i+c] !== original[i+c]) changedOutside++
      } else {
        if (output[i] === 171 && output[i+1] === 47 && output[i+2] === 36) red++
        if (output[i] < 90 && output[i+2] > output[i] + 30) leftover++
      }
    }
    return { width: image.width, height: image.height, changedOutside, red, leftover }
  }, png.toString('base64'))
  expect(stats).toMatchObject({ width: 800, height: 400, changedOutside: 0 })
  expect(stats.red).toBeGreaterThan(500)
  expect(stats.leftover).toBeLessThan(15)
  await button(page, '撤销').click()
  await expect(page.locator('.edit-entry')).toHaveCount(0)
  await button(page, '重做').click()
  await expect(page.locator('.edit-entry')).toHaveText(/春暖花开/)
  await button(page, '仅擦除').click()
  await apply(page).click()
  await expect(page.locator('.edit-entry')).toContainText('擦除')
  await button(page, '删除第 1 处').click()
  await expect(page.locator('.edit-entry')).toHaveCount(0)
  await button(page, '撤销').click()
  await expect(page.locator('.edit-entry')).toHaveCount(1)
  expect((await download(page, 'jpg')).subarray(0, 2).toString('hex')).toBe('ffd8')
  expect((await download(page, 'webp')).subarray(8, 12).toString()).toBe('WEBP')
})

test('clickable whole-image detection, saved patches and a fresh offline worker', async ({ page, context }) => {
  await start(page)
  await sample(page)
  await expect(page.locator('.recognized strong')).toHaveText('山海之间')
  await apply(page).click()
  await applied(page).click()
  await button(page, '整图找字').click()
  await page.locator('.detected').first().click()
  await expect(page.locator('.recognized strong')).not.toHaveText('')
  await button(page, '仅擦除').click()
  await apply(page).click()
  await expect(page.locator('.edit-entry')).toHaveCount(2)
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('.patch')).toHaveCount(2)
  await applied(page).click()
  await button(page, '整图找字').click()
  await expect(page.locator('.detected').first()).toBeVisible()
  await button(page, '结束查找').click()
  await page.locator('.edit-entry').first().click()
  await replacement(page).fill('阳光灿烂')
  await apply(page).click()
  await expect(page.locator('.edit-entry').first()).toContainText('阳光灿烂')
  await page.locator('.font-matching summary').click()
  await page.getByRole('searchbox').fill('Noto Sans')
  await expect(page.locator('.online-font-picker li').first()).toBeVisible()
})

test('rotated text, keyboard apply and starting a new area without replacing an existing edit', async ({ page }) => {
  await start(page)
  await fixture(page)
  await page.getByLabel('文字方向').selectOption('clockwise')
  await select(page, 600, 45, 698, 335)
  await expect(page.locator('.recognized strong')).toHaveText('山海之间')
  await replacement(page).fill('春日来信')
  await expect(apply(page)).toBeEnabled()
  await replacement(page).press('Control+Enter')
  await expect(applied(page)).toBeEnabled()
  await select(page, 70, 72, 395, 180)
  await expect(replacement(page)).toHaveValue('')
  await expect(page.getByLabel('文字方向')).toHaveValue('horizontal')
  await replacement(page).fill('万象更新')
  await apply(page).click()
  await expect(page.locator('.edit-entry')).toHaveCount(2)
  await expect(page.locator('.edit-entry').first()).toContainText('春日来信')
})

test('manual brush, overlap protection and conflicting tabs', async ({ page, context }) => {
  await start(page)
  await fixture(page)
  await page.getByLabel('手动修补').check()
  await button(page, '仅擦除').click()
  await button(page, '画笔').click()
  await select(page, 92, 140, 382, 140)
  await apply(page).click()
  await applied(page).click()
  await page.getByLabel('手动修补').check()
  await button(page, '仅擦除').click()
  await select(page, 85, 100, 395, 165)
  await apply(page).click()
  await expect(page.getByRole('alert')).toContainText('重叠')
  const other = await context.newPage()
  await other.goto('./')
  await expect(other.locator('.edit-entry')).toHaveCount(1)
  await button(page, '删除第 1 处').click()
  await expect(page.locator('.edit-entry')).toHaveCount(0)
  await button(other, '删除第 1 处').click()
  await expect(other.getByRole('alert').last()).toContainText('其他窗口')
  await other.close()
  await page.reload()
  await expect(page.locator('.edit-entry')).toHaveCount(0)
  await button(page, '草稿箱').click()
  page.once('dialog', (dialog) => dialog.accept())
  await button(page, /删除草稿/).click()
  await expect(button(page, '选择图片')).toBeVisible()
})

test('a corrupted model is detected and only the missing file is downloaded again', async ({ page }) => {
  await start(page)
  await page.evaluate(async () => {
    const cache = await caches.open('textmeld-models-v1')
    await cache.put(new URL('models/alphabet.json', document.baseURI), new Response('broken'))
  })
  const files: string[] = []
  page.on('request', (request) => { if (request.url().includes('/models/')) files.push(request.url()) })
  await page.reload()
  await button(page, '下载识别资源').click()
  await expect(page.locator('.resources')).toHaveCount(0)
  expect(files).toHaveLength(1)
  expect(files[0]).toContain('alphabet.json')
  await sample(page)
})
