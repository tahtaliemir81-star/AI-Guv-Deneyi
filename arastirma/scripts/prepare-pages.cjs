const fs = require('fs')
const path = require('path')

const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist')
const pages = path.join(root, '.pages')
const researchAssets = path.join(pages, 'research-assets')

fs.rmSync(pages, { recursive: true, force: true })
fs.mkdirSync(researchAssets, { recursive: true })
fs.cpSync(path.join(dist, 'assets'), researchAssets, { recursive: true })

const index = fs.readFileSync(path.join(dist, 'index.html'), 'utf8')
  .replaceAll('/AI-Guv-Deneyi/assets/', '/AI-Guv-Deneyi/research-assets/')

fs.writeFileSync(path.join(pages, 'arastirma.html'), index)
