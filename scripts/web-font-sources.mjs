import { dirname, extname } from 'node:path'

// Review the pinned source revision and its license before changing a source.
export const webFontSources = [
  { repository: 'notofonts/noto-cjk', revision: 'f8d157532fbfaeda587e826d4cd5b21a49186f7c',
    directories: ['Sans/OTC', 'Serif/OTC'], extensions: ['.ttc'],
    licenses: { 'Sans/LICENSE': 'NotoSansCJK-LICENSE', 'Serif/LICENSE': 'NotoSerifCJK-LICENSE' } },
  { repository: 'IBM/plex', revision: 'bf260093582f04622aacc1e9f9ca604d7ccd0c42',
    directories: ['math', 'mono', 'sans', 'sans-condensed', 'sans-arabic', 'sans-devanagari', 'sans-hebrew',
      'sans-kr', 'sans-thai', 'sans-thai-looped', 'serif'].map((name) => `packages/plex-${name}/fonts/complete/otf`),
    extensions: ['.otf'], licenses: { 'LICENSE.txt': 'IBMPlex-LICENSE.txt' } },
  { repository: 'google/fonts', revision: 'a85815a42757630ce188fdad368c2dfc444d4773',
    files: { 'ofl/notosanssc/NotoSansSC[wght].ttf': 'NotoSansSC-Variable.ttf',
      'ofl/notosanssc/OFL.txt': 'NotoSansSC-LICENSE',
      'ofl/inter/Inter[opsz,wght].ttf': 'Inter-Variable.ttf',
      'ofl/inter/Inter-Italic[opsz,wght].ttf': 'Inter-Italic-Variable.ttf',
      'ofl/inter/OFL.txt': 'Inter-LICENSE',
      'ofl/firacode/FiraCode[wght].ttf': 'FiraCode-Variable.ttf',
      'ofl/firacode/OFL.txt': 'FiraCode-LICENSE',
      'ofl/stixtwotext/STIXTwoText[wght].ttf': 'STIXTwoText-Variable.ttf',
      'ofl/stixtwotext/STIXTwoText-Italic[wght].ttf': 'STIXTwoText-Italic-Variable.ttf',
      'ofl/stixtwotext/OFL.txt': 'STIXTwoText-LICENSE',
      'ofl/stixtwomath/STIXTwoMath-Regular.ttf': 'STIXTwoMath-Regular.ttf',
      'ofl/stixtwomath/OFL.txt': 'STIXTwoMath-LICENSE' } }
]

export async function loadFontSourceEntries(source, request = fetch) {
  const read = async path => {
    const response = await request(`https://api.github.com/repos/${source.repository}/${path}`, {
      headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(60_000)
    })
    if (!response.ok) throw new Error(`Could not inspect ${source.repository}: HTTP ${response.status}`)
    return response.json()
  }
  if (source.files) {
    // Fetch only explicit pinned entries, not the enormous Google Fonts repository tree.
    return Promise.all(Object.keys(source.files).map(async path => {
      const entry = await read(`contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${source.revision}`)
      if (entry.type !== 'file' || entry.path !== path) throw new Error(`Missing pinned font asset: ${path}`)
      return entry
    }))
  }
  const tree = await read(`git/trees/${source.revision}?recursive=1`)
  if (tree.truncated) throw new Error(`Incomplete font tree: ${source.repository}`)
  const selected = tree.tree.filter(entry => entry.type === 'blob' &&
    (Object.hasOwn(source.licenses, entry.path) ||
      source.directories.includes(dirname(entry.path)) && source.extensions.includes(extname(entry.path))))
  for (const directory of source.directories) {
    if (!selected.some(entry => dirname(entry.path) === directory)) throw new Error(`No fonts in ${directory}`)
  }
  for (const license of Object.keys(source.licenses)) {
    if (!selected.some(entry => entry.path === license)) throw new Error(`Missing font license: ${license}`)
  }
  return selected
}
