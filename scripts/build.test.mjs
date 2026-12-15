import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { renderDescription, structuredData } from './build.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

test('renders every occurrence or a selected zero-based occurrence', () => {
  assert.equal(renderDescription('hi hi hi', [{ text: 'hi', lang: 'ja' }]), '<span lang="ja">hi</span> <span lang="ja">hi</span> <span lang="ja">hi</span>')
  assert.equal(renderDescription('hi hi hi', [{ text: 'hi', lang: 'ja', occurrence: 1 }]), 'hi <span lang="ja">hi</span> hi')
  assert.throws(() => renderDescription('hi hi', [{ text: 'hi', lang: 'ja', occurrence: 2 }]), /out of range/)
  assert.throws(() => renderDescription('hi', [{ text: 'hi', lang: 'ja', occurrence: -1 }]), /nonnegative integer/)
})

test('rejects overlapping annotations, including overlapping repeated matches', () => {
  assert.throws(() => renderDescription('abcdef', [{ text: 'abc', lang: 'ja' }, { text: 'cde', lang: 'ko' }]), /overlapping/)
  assert.throws(() => renderDescription('aaa', [{ text: 'aa', lang: 'ja' }]), /overlapping/)
  assert.equal(renderDescription('aaa', [{ text: 'aa', lang: 'ja', occurrence: 1 }]), 'a<span lang="ja">aa</span>')
  assert.equal(renderDescription('abcd', [{ text: 'cd', lang: 'ko' }, { text: 'ab', lang: 'ja' }]), '<span lang="ja">ab</span><span lang="ko">cd</span>')
  assert.equal(renderDescription('abcd', [{ text: 'cd', lang: 'ja' }, { text: 'ab', lang: 'ja' }]), '<span lang="ja">abcd</span>')
})

test('rejects missing and empty text and malformed annotation lists', () => {
  assert.throws(() => renderDescription('hello', [{ text: 'no', lang: 'ja' }]), /no match/)
  assert.throws(() => renderDescription('hello', [{ text: '', lang: 'ja' }]), /nonempty/)
  assert.throws(() => renderDescription('hello', [{ lang: 'ja' }]), /nonempty/)
  assert.throws(() => renderDescription('hello', [{ text: 'hello', lang: 'ja', occurence: 0 }]), /unknown annotation property/)
  assert.throws(() => renderDescription('hello', null), /must be an array/)
})

test('validates BCP 47 language tags and escapes all description text', () => {
  assert.throws(() => renderDescription('hello', [{ text: 'hello', lang: 'en" onmouseover="x' }]), /invalid language tag/)
  assert.throws(() => renderDescription('hello', [{ text: 'hello', lang: 'not_a_tag' }]), /invalid language tag/)
  assert.throws(() => renderDescription('hello', [{ text: 'hello' }]), /invalid language tag/)
  assert.equal(renderDescription('<b> & "hi" </b>', [{ text: '& "hi"', lang: 'zh-Hans' }]), '&lt;b&gt; <span lang="zh-Hans">&amp; &quot;hi&quot;</span> &lt;/b&gt;')
  assert.equal(renderDescription('<img src=x>', []), '&lt;img src=x&gt;')
  assert.equal(renderDescription('a\r\nb', [{ text: '\r\n', lang: 'en' }]), 'a<span lang="en">&#13;\n</span>b')
  assert.throws(() => renderDescription('A😀B', [{ text: '\ud83d', lang: 'ja' }]), /splits a Unicode character/)
  assert.throws(() => renderDescription('A😀B', [{ text: '\ude00', lang: 'ja' }]), /splits a Unicode character/)
  assert.equal(renderDescription('A😀B', [{ text: '😀', lang: 'ja' }]), 'A<span lang="ja">😀</span>B')
})

test('build requires annotation files, renders curated descriptions, and rejects unknown entries before writing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'description-languages-'))
  try {
    mkdirSync(join(dir, 'scripts'))
    mkdirSync(join(dir, 'content'))
    cpSync(join(root, 'scripts/build.mjs'), join(dir, 'scripts/build.mjs'))
    cpSync(join(root, 'content/entries.json'), join(dir, 'content/entries.json'))
    cpSync(join(root, 'locales'), join(dir, 'locales'), { recursive: true })
    const run = () => spawnSync(process.execPath, [join(dir, 'scripts/build.mjs')], { encoding: 'utf8' })
    const withoutFiles = run()
    assert.notEqual(withoutFiles.status, 0)
    const entry = JSON.parse(readFileSync(join(dir, 'content/entries.json'), 'utf8'))[0]
    const description = JSON.parse(readFileSync(join(dir, 'locales/en.json'), 'utf8')).entries[entry.id].description
    const text = description.slice(0, 3)
    const annotationDir = join(dir, 'content/description-languages')
    mkdirSync(annotationDir)
    const localeFiles = ['en', 'ja', 'zh-Hans', 'zh-Hant', 'ko', 'vi'].map(locale => join(annotationDir, `${locale}.json`))
    for (const path of localeFiles) writeFileSync(path, '{}')
    for (const path of localeFiles) {
      unlinkSync(path)
      writeFileSync(join(dir, 'index.html'), 'unchanged')
      assert.notEqual(run().status, 0, `missing ${path} should fail`)
      assert.equal(readFileSync(join(dir, 'index.html'), 'utf8'), 'unchanged')
      writeFileSync(path, '{}')
    }
    writeFileSync(join(annotationDir, 'en.json'), JSON.stringify({ [entry.id]: [{ text, lang: 'ja', occurrence: 0 }] }))
    const curated = run()
    assert.equal(curated.status, 0, curated.stderr)
    assert.ok(readFileSync(join(dir, 'index.html'), 'utf8').includes(renderDescription(description, [{ text, lang: 'ja', occurrence: 0 }])))
    writeFileSync(join(annotationDir, 'ko.json'), JSON.stringify({ 'unknown-entry': [] }))
    writeFileSync(join(dir, 'index.html'), 'unchanged')
    const invalid = run()
    assert.notEqual(invalid.status, 0)
    assert.match(invalid.stderr, /unknown entry unknown-entry/)
    assert.equal(readFileSync(join(dir, 'index.html'), 'utf8'), 'unchanged')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('structuredData emits WebSite, CollectionPage and ItemList with Glyph Atlas publisher', () => {
  const data = structuredData({ code: 'zh-Hant', path: 'zh-Hant/' })
  assert.equal(data['@context'], 'https://schema.org')
  assert.equal(data['@graph'].length, 2)
  const [website, page] = data['@graph']
  assert.equal(website['@type'], 'WebSite')
  assert.equal(website.name, '文字翻車錄')
  assert.equal(structuredData({ code: 'ja', path: 'ja/' })['@graph'][0].name, '文字事故集')
  assert.equal(structuredData({ code: 'ko', path: 'ko/' })['@graph'][0].name, '글자 참사집')
  assert.equal(website.publisher.url, 'https://glyphatlas.org/')
  assert.equal(page['@type'], 'CollectionPage')
  assert.equal(page.url, 'https://writing-fails.mkpo.li/zh-Hant/')
  assert.equal(page.inLanguage, 'zh-Hant')
  assert.equal(page.mainEntity['@type'], 'ItemList')
  assert.ok(page.mainEntity.numberOfItems > 0)
  assert.match(page.mainEntity.itemListElement[0].url, /^https:\/\/writing-fails\.mkpo\.li\/zh-Hant\/#/)
})

test('pages avoid third-party render-blocking fonts and eager scripts, and self-hosted fonts are valid woff2', () => {
  const htmlFiles = ['index.html', 'ja/index.html', 'zh-Hans/index.html', 'zh-Hant/index.html', 'ko/index.html', 'vi/index.html']
  const css = readFileSync(join(root, 'style.css'), 'utf8')
  const fontUrls = [...css.matchAll(/url\(['"]?(assets\/fonts\/[^'")]+)['"]?\)/g)].map(match => match[1])
  assert.ok(fontUrls.length >= 8, 'expected self-hosted DM Sans and Space Mono woff2 declarations')

  for (const relPath of htmlFiles) {
    const html = readFileSync(join(root, relPath), 'utf8')
    assert.doesNotMatch(html, /fonts\.googleapis\.com|fonts\.gstatic\.com/, `${relPath} must not load Google Fonts`)
    assert.doesNotMatch(html, /<script[^>]+src=["']https?:\/\//i, `${relPath} must not eagerly load third-party scripts`)
    const sheetMatch = html.match(/<link rel="stylesheet" href="([^"]+)">/)
    assert.ok(sheetMatch, `${relPath} must link style.css`)
    const cssUrl = new URL(sheetMatch[1], new URL(relPath, 'https://writing-fails.mkpo.li/'))
    assert.equal(cssUrl.pathname, '/style.css')
    for (const fontUrl of fontUrls) {
      const resolved = new URL(fontUrl, cssUrl).pathname.slice(1)
      const fullPath = join(root, resolved)
      assert.ok(existsSync(fullPath), `missing self-hosted font ${resolved}`)
      assert.equal(readFileSync(fullPath).subarray(0, 4).toString('ascii'), 'wOF2', `${resolved} must be a valid woff2 file`)
    }
  }
})

test('sponsor dialog lazy-loads supporters roll on open and retries with a fresh URL after failure', async () => {
  const js = readFileSync(join(root, 'script.js'), 'utf8')
  const start = js.indexOf('let supportersRollLoad')
  const end = js.indexOf("sponsorDialog.querySelector('.sponsor-close')")
  assert.ok(start !== -1 && end > start, 'expected lazy supporters loader in script.js')
  const snippet = js.slice(start, end).replace('import(url)', '__load(url)')
  const listeners = []
  const loadedUrls = []
  let opens = 0
  let settleLoad
  const run = new Function('document', 'sponsorDialog', '__load', snippet)
  run(
    { querySelectorAll: () => [{ addEventListener: (_, cb) => listeners.push(cb) }] },
    { showModal: () => { opens += 1 } },
    url => {
      loadedUrls.push(url)
      return new Promise((resolve, reject) => { settleLoad = { resolve, reject } })
    },
  )
  assert.deepEqual(loadedUrls, [])
  listeners[0]()
  listeners[0]()
  assert.deepEqual(loadedUrls, ['https://supporters.mkpo.li/roll.js'])
  assert.equal(opens, 2)
  settleLoad.reject(new Error('offline'))
  await new Promise(resolve => setTimeout(resolve, 0))
  listeners[0]()
  assert.deepEqual(loadedUrls, [
    'https://supporters.mkpo.li/roll.js',
    'https://supporters.mkpo.li/roll.js?retry=1',
  ])
  assert.equal(opens, 3)
  settleLoad.resolve()
  await new Promise(resolve => setTimeout(resolve, 0))
  listeners[0]()
  assert.equal(loadedUrls.length, 2)
  assert.equal(opens, 4)
})
