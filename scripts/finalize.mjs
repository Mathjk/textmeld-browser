import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const root = 'dist'
const manifest = JSON.parse(await readFile(join(root, 'model-files.json'), 'utf8'))
const hash = (data) => createHash('sha256').update(data).digest('hex')
for (const [name, info] of Object.entries(manifest)) {
  const data = await readFile(join(root, 'models', name))
  if (data.length !== info.size || hash(data) !== info.sha256) throw new Error('Model integrity check failed for ' + name)
}
const sw = await readFile(join(root, 'sw.js'), 'utf8')
const index = await readFile(join(root, 'index.html'), 'utf8')
const revision = hash(sw + index + JSON.stringify(manifest)).slice(0, 16)
await writeFile(join(root, 'sw.js'), sw.replace('__BUILD__', revision))
