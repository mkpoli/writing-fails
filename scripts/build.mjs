import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const site = 'https://writing-fails.mkpo.li'
const brand = 'Writing fails'
const submitUrl = 'https://github.com/mkpoli/writing-fails/issues/new?template=example.yml'

const locales = [
  { code: 'en', path: '', label: 'EN', ogLocale: 'en_US' },
  { code: 'ja', path: 'ja/', label: '日本語', ogLocale: 'ja_JP' },
  { code: 'zh-Hans', path: 'zh-Hans/', label: '简体中文', ogLocale: 'zh_CN' },
  { code: 'zh-Hant', path: 'zh-Hant/', label: '繁體中文', ogLocale: 'zh_TW' },
  { code: 'ko', path: 'ko/', label: '한국어', ogLocale: 'ko_KR' },
  { code: 'vi', path: 'vi/', label: 'Tiếng Việt', ogLocale: 'vi_VN' },
]

const galleryLocales = new Set(['ja', 'zh-Hans', 'zh-Hant', 'ko'])

const kindKeys = ['direction', 'layout', 'flipped', 'assembly', 'lookalike', 'typo', 'wording', 'unfamiliar', 'translation', 'conversion', 'damage']
const langOrder = ['korean', 'chinese', 'japanese', 'english', 'french', 'spanish', 'german', 'italian', 'portuguese', 'other']

const entries = JSON.parse(readFileSync(join(root, 'content/entries.json'), 'utf8'))
const langKeys = langOrder.filter(key => entries.some(entry => entry.language === key))
const catalogs = Object.fromEntries(locales.map(locale => [
  locale.code,
  JSON.parse(readFileSync(join(root, `locales/${locale.code}.json`), 'utf8')),
]))

const t = (locale, key) => {
  const value = key.split('.').reduce((node, part) => node?.[part], catalogs[locale])
  if (typeof value !== 'string') throw new Error(`Missing message ${locale}:${key}`)
  return value
}

const esc = value => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')

const format = (template, values) => template.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? `{${key}}`)

// Literal carriage returns are normalized by the HTML parser; character references are not.
const escDescription = value => esc(value).replaceAll('\r', '&#13;')

export function renderDescription(description, annotations, context = 'description') {
  if (!Array.isArray(annotations)) throw new Error(`${context}: annotations must be an array`)
  const ranges = []
  for (const annotation of annotations) {
    if (!annotation || typeof annotation !== 'object' || Array.isArray(annotation)) {
      throw new Error(`${context}: annotation must be an object`)
    }
    for (const key of Object.keys(annotation)) {
      if (!['text', 'lang', 'occurrence'].includes(key)) throw new Error(`${context}: unknown annotation property ${key}`)
    }
    const { text, lang, occurrence } = annotation
    if (typeof text !== 'string' || text.length === 0) throw new Error(`${context}: annotation text must be a nonempty string`)
    if (typeof lang !== 'string' || !lang) throw new Error(`${context}: invalid language tag`)
    try {
      Intl.getCanonicalLocales(lang)
    } catch {
      throw new Error(`${context}: invalid language tag ${JSON.stringify(lang)}`)
    }
    if (occurrence !== undefined && (!Number.isSafeInteger(occurrence) || occurrence < 0)) {
      throw new Error(`${context}: occurrence must be a nonnegative integer`)
    }
    const matches = []
    for (let start = description.indexOf(text); start !== -1; start = description.indexOf(text, start + 1)) {
      matches.push(start)
    }
    if (!matches.length) throw new Error(`${context}: annotation text ${JSON.stringify(text)} has no match`)
    if (occurrence !== undefined && occurrence >= matches.length) {
      throw new Error(`${context}: occurrence ${occurrence} is out of range for ${JSON.stringify(text)}`)
    }
    for (const start of occurrence === undefined ? matches : [matches[occurrence]]) {
      const end = start + text.length
      const splitsPair = index => index > 0 && index < description.length
        && description.charCodeAt(index - 1) >= 0xD800 && description.charCodeAt(index - 1) <= 0xDBFF
        && description.charCodeAt(index) >= 0xDC00 && description.charCodeAt(index) <= 0xDFFF
      if (splitsPair(start) || splitsPair(end)) throw new Error(`${context}: annotation splits a Unicode character`)
      ranges.push({ start, end, lang })
    }
  }
  ranges.sort((a, b) => a.start - b.start || a.end - b.end)
  const merged = []
  for (const range of ranges) {
    const previous = merged.at(-1)
    if (previous && range.start < previous.end) throw new Error(`${context}: overlapping annotations`)
    if (previous && range.start === previous.end && range.lang === previous.lang) previous.end = range.end
    else merged.push({ ...range })
  }
  let offset = 0
  let html = ''
  for (const range of merged) {
    html += escDescription(description.slice(offset, range.start))
    html += `<span lang="${esc(range.lang)}">${escDescription(description.slice(range.start, range.end))}</span>`
    offset = range.end
  }
  return html + escDescription(description.slice(offset))
}

function descriptionHtml() {
  return new Map(locales.map(({ code }) => {
    const path = join(root, `content/description-languages/${code}.json`)
    const annotations = JSON.parse(readFileSync(path, 'utf8'))
    if (!annotations || typeof annotations !== 'object' || Array.isArray(annotations)) {
      throw new Error(`${code}: description annotations must be an object`)
    }
    for (const id of Object.keys(annotations)) {
      if (!ids.has(id)) throw new Error(`${code}: unknown entry ${id} in description annotations`)
    }
    const descriptions = new Map(entries.map(entry => [
      entry.id,
      renderDescription(t(code, `entries.${entry.id}.description`), Object.hasOwn(annotations, entry.id) ? annotations[entry.id] : [], `${code}:${entry.id}`),
    ]))
    return [code, descriptions]
  }))
}

// The intended and misread strings are often in the sign's own language, not
// the page language. Declaring it lets the browser pick the right CJK face.
const sampleLang = (value, entry) => {
  if (/\p{Script=Hangul}/u.test(value)) return 'ko'
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(value)) return 'ja'
  if (!/\p{Script=Han}/u.test(value)) return ''
  if (['zh-Hans', 'zh-Hant', 'ja', 'ko'].includes(entry.titleLang)) return entry.titleLang
  if (entry.language === 'chinese') return 'zh-Hans'
  if (entry.language === 'korean') return 'ko'
  return 'ja'
}

const langAttr = (value, field, entry, code) => {
  // Direction labels are translated per page; anything unchanged from English
  // is the quoted sign text and can be in another language.
  const lang = value === t('en', `entries.${entry.id}.${field}`)
    ? sampleLang(value, entry)
    : code
  return lang ? ` lang="${lang}"` : ''
}

const ids = new Set()
for (const [index, entry] of entries.entries()) {
  if (ids.has(entry.id)) throw new Error(`Duplicate entry id: ${entry.id}`)
  if (entry.number !== index + 1) throw new Error(`Entry ${entry.id} is out of order`)
  if (!kindKeys.includes(entry.kind)) throw new Error(`Unknown kind on ${entry.id}: ${entry.kind}`)
  if (!langOrder.includes(entry.language)) throw new Error(`Unknown language on ${entry.id}: ${entry.language}`)
  ids.add(entry.id)
}

function langLinks(locale, prefix) {
  return locales.map(target => {
    const current = target.code === locale.code
    const href = current ? './' : `${prefix}${target.path}`
    return `<a href="${esc(href)}" hreflang="${target.code}" lang="${target.code}"${current ? ' aria-current="page"' : ''}>${esc(target.label)}</a>`
  }).join('')
}

const siteBrand = code => t(code, 'meta.brand')

export function structuredData(locale) {
  const pageUrl = `${site}/${locale.path}`
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${site}/`,
        url: `${site}/`,
        name: siteBrand(locale.code),
        description: t(locale.code, 'meta.description'),
        inLanguage: locale.code,
        license: 'https://creativecommons.org/publicdomain/zero/1.0/',
        publisher: {
          '@type': 'Organization',
          name: 'Glyph Atlas',
          url: 'https://glyphatlas.org/',
        },
      },
      {
        '@type': 'CollectionPage',
        '@id': pageUrl,
        url: pageUrl,
        name: t(locale.code, 'meta.title'),
        description: t(locale.code, 'meta.description'),
        inLanguage: locale.code,
        isPartOf: { '@id': `${site}/` },
        mainEntity: {
          '@type': 'ItemList',
          numberOfItems: entries.length,
          itemListElement: entries.map(entry => ({
            '@type': 'ListItem',
            position: entry.number,
            url: `${pageUrl}#${entry.id}`,
            name: entry.title,
            description: t(locale.code, `entries.${entry.id}.description`),
            image: `${site}/${entry.image.src}`,
          })),
        },
      },
    ],
  }
}

function head(locale, prefix) {
  const alternates = locales.map(target =>
    `<link rel="alternate" hreflang="${target.code}" href="${site}/${target.path}">`).join('\n')
  const ogAlternates = locales
    .filter(target => target.code !== locale.code)
    .map(target => `<meta property="og:locale:alternate" content="${target.ogLocale}">`)
    .join('\n')
  const jsonLd = JSON.stringify(structuredData(locale)).replaceAll('<', '\\u003c')

  return `<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(t(locale.code, 'meta.title'))}</title>
<meta name="description" content="${esc(t(locale.code, 'meta.description'))}">
<link rel="canonical" href="${site}/${locale.path}">
${alternates}
<link rel="alternate" hreflang="x-default" href="${site}/">
<link rel="icon" href="${prefix}favicon.ico" sizes="16x16 32x32 48x48">
<link rel="icon" href="${prefix}assets/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="${prefix}assets/apple-touch-icon.png" sizes="180x180">
<link rel="manifest" href="./site.webmanifest">
<meta name="theme-color" content="#f7f6f4">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(siteBrand(locale.code))}">
<meta property="og:title" content="${esc(t(locale.code, 'meta.title'))}">
<meta property="og:description" content="${esc(t(locale.code, 'meta.description'))}">
<meta property="og:url" content="${site}/${locale.path}">
<meta property="og:image" content="${site}/assets/icon-512.png">
<meta property="og:image:width" content="512">
<meta property="og:image:height" content="512">
<meta property="og:image:alt" content="${esc(t(locale.code, 'meta.title'))}">
<meta property="og:locale" content="${locale.ogLocale}">
${ogAlternates}
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${esc(t(locale.code, 'meta.title'))}">
<meta name="twitter:description" content="${esc(t(locale.code, 'meta.description'))}">
<meta name="twitter:image" content="${site}/assets/icon-512.png">
<script type="application/ld+json">${jsonLd}</script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Space+Mono:wght@400;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="${prefix}style.css">`
}

function card(entry, locale, descriptions) {
  const code = locale.code
  const tags = [entry.language, entry.kind]
  const tagsHtml = tags
    .map(tag => `<span>${esc(t(code, `tags.${tag}`))}</span>`)
    .join('')
  const creditParts = entry.credit.label.split(' VIA ')
  const creditLabel = creditParts.length === 2
    ? format(esc(t(code, 'credits.via')), { a: esc(creditParts[0]), b: esc(creditParts[1]) })
    : esc(entry.credit.label)
  const creditName = entry.credit.href
    ? `<a href="${esc(entry.credit.href)}">${creditLabel} ↗</a>`
    : creditLabel
  const credit = format(esc(t(code, `credits.${entry.credit.role}`)), {
    name: creditName,
  })
  const reading = entry.reading
    ? `<a href="${esc(entry.reading)}">${esc(t(code, 'reading'))} ↗</a>`
    : ''
  const imageInner = `<img src="${localePrefix(code)}${esc(entry.image.src)}" alt="${esc(t(code, `entries.${entry.id}.alt`))}" loading="lazy"><span class="image-index">${String(entry.number).padStart(2, '0')} / ${esc(t(code, `types.${entry.type}`))}</span>`
  const image = entry.image.href
    ? `<a class="card-image" href="${esc(entry.image.href)}">${imageInner}<span class="image-link">↗</span></a>`
    : `<div class="card-image">${imageInner}</div>`
  const intended = t(code, `entries.${entry.id}.intended`)
  const misread = t(code, `entries.${entry.id}.misread`)

  return `<article id="${esc(entry.id)}" class="card" data-lang="${entry.language}" data-kind="${entry.kind}" data-keywords="${esc(entry.keywords)}">
${image}
<div class="card-content">
<div class="tags">${tagsHtml}</div>
<h3 lang="${entry.titleLang}">${esc(entry.title)}</h3>
<div class="direction"><span class="dir"><span>${esc(t(code, 'labels.intended'))}</span><b${langAttr(intended, 'intended', entry, code)}>${esc(intended)}</b></span><span class="dir-arrow">→</span><span class="dir"><span>${esc(t(code, 'labels.misread'))}</span><b${langAttr(misread, 'misread', entry, code)}>${esc(misread)}</b></span></div>
<p>${descriptions.get(code).get(entry.id)}</p>
<div class="card-footer"><span>${credit}</span>${reading}</div>
</div>
</article>`
}

const heart = 'M12 21s-8.5-5.1-8.5-11.3A4.7 4.7 0 0 1 12 6.9a4.7 4.7 0 0 1 8.5 2.8C20.5 15.9 12 21 12 21Z'

function sponsorButton(code, prefix, place) {
  return `<button type="button" class="sponsor sponsor-${place}" aria-label="${esc(t(code, 'sponsor.label'))}" aria-haspopup="dialog" aria-controls="sponsor-dialog"><span class="sponsor-face" aria-hidden="true"><img src="${prefix}assets/sponsor-face.webp" alt="" width="26" height="26"><svg viewBox="0 0 24 24"><path d="${heart}"/></svg></span><span class="sponsor-label">${esc(t(code, 'sponsor.label'))}</span></button>`
}

// The author's portrait, what a tip pays for, then three steps that end at the Ko-fi and OFUSE buttons.
function sponsorDialog(code, prefix) {
  const steps = [t(code, 'sponsor.step1'), t(code, 'sponsor.step2'), t(code, 'sponsor.step3')].map(step => `<li>${esc(step)}</li>`).join('')
  const tip = (name, href, mark, width, height, note) => `<a class="sponsor-tip sponsor-${name}" href="${href}" target="_blank" rel="noreferrer"><img class="sponsor-mark" src="${prefix}assets/brand/${mark}" alt="" width="${width}" height="${height}"><span class="sponsor-copy"><strong>${esc(name === 'kofi' ? 'Ko-fi' : 'OFUSE')}</strong><small>${esc(note)}</small></span><svg class="sponsor-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6"/></svg></a>`
  const kofi = tip('kofi', 'https://ko-fi.com/mkpoli', 'kofi-symbol.svg', 34, 27, t(code, 'sponsor.kofi'))
  const ofuse = tip('ofuse', 'https://ofuse.me/mkpoli', 'ofuse-icon.svg', 26, 28, t(code, 'sponsor.ofuse'))
  const tips = code === 'ja' ? ofuse + kofi : kofi + ofuse
  return `<dialog id="sponsor-dialog" class="sponsor-dialog" aria-labelledby="sponsor-title">
<header><h2 id="sponsor-title">${esc(t(code, 'sponsor.label'))}</h2><button type="button" class="sponsor-close" aria-label="${esc(t(code, 'sponsor.close'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header>
<div class="sponsor-sheet">
<div class="sponsor-hero" aria-hidden="true"><span class="sponsor-portrait"><img src="${prefix}assets/sponsor-portrait.webp" alt="" width="112" height="112" loading="lazy"><svg viewBox="0 0 24 24"><path d="${heart}"/><ellipse cx="7.6" cy="9.6" rx="1.5" ry="2.1" transform="rotate(-30 7.6 9.6)"/></svg></span><span class="sponsor-spark">✦</span><span class="sponsor-spark">✦</span><span class="sponsor-spark">✦</span></div>
<p class="sponsor-lead">${esc(t(code, 'sponsor.lead'))}</p>
<p class="sponsor-ask">${esc(t(code, 'sponsor.ask'))}</p>
<section class="sponsor-how"><h3>${esc(t(code, 'sponsor.howTo'))}</h3><ol role="list">${steps}</ol></section>
<div class="sponsor-tips">${tips}</div>
<a class="sponsor-company" href="mailto:mkpoli@mkpo.li?subject=Sponsorship%20on%20writing-fails.mkpo.li"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18v12H3zM3 7l9 6 9-6"/></svg><span class="sponsor-copy"><strong>${esc(t(code, 'sponsor.company'))}</strong><small>${esc(t(code, 'sponsor.companyHint'))}</small></span></a>
<script type="module" src="https://supporters.mkpo.li/roll.js"></script>
<supporters-roll class="sponsor-roll" label="${esc(t(code, 'sponsor.supporters'))}" anonymous="${esc(t(code, 'sponsor.anonymous'))}"></supporters-roll>
<p class="sponsor-thanks">${esc(t(code, 'sponsor.thanks'))}</p>
</div>
</dialog>`
}

function localePrefix(code) {
  return code === 'en' ? '' : '../'
}

function page(locale, descriptions) {
  const prefix = localePrefix(locale.code)
  const code = locale.code
  const localBrand = siteBrand(code)
  const topbarBrand = localBrand === brand ? '<span>writing<br><b>fails.</b></span>' : `<span><b>${esc(localBrand)}</b></span>`
  const footerBrand = localBrand === brand ? 'writing <b>fails.</b>' : `<b>${esc(localBrand)}</b>`
  const kindCounts = Object.fromEntries(kindKeys.map(key => [
    key,
    entries.filter(entry => entry.kind === key).length,
  ]))
  const kindFilters = [
    `<button class="active" aria-pressed="true" data-facet="all" data-filter="all">${esc(t(code, 'filters.all')).replace('{count}', `<span>${entries.length}</span>`)}</button>`,
    ...kindKeys.map(key => `<button aria-pressed="false" data-facet="kind" data-filter="${key}">${esc(t(code, `filters.${key}`))}<span>${kindCounts[key]}</span></button>`),
  ].join('')
  const langFilters = [
    `<span class="filter-label">${esc(t(code, 'filters.langLabel'))}</span>`,
    ...langKeys.map(key => `<button aria-pressed="false" data-facet="lang" data-filter="${key}">${esc(t(code, `filters.${key}`))}</button>`),
  ].join('')

  return `<!doctype html>
<html lang="${code}">
<head>
${head(locale, prefix)}
</head>
<body>
<header class="topbar">
<a class="brand" href="#top"><span class="brandmark">文<span>↘</span></span>${topbarBrand}</a>
<div class="topbar-right">
${sponsorButton(code, prefix, 'topbar')}
<nav class="langs" aria-label="${esc(t(code, 'langs.label'))}">${langLinks(locale, prefix)}</nav>
<nav class="nav" aria-label="${esc(t(code, 'nav.label'))}"><a href="#collection">${esc(t(code, 'nav.collection'))}</a><a class="submit" href="${submitUrl}">${esc(t(code, 'nav.submit'))} <span>↗</span></a></nav>
</div>
</header>
<main id="top">
<section id="collection" class="collection">
<div class="section-heading"><div><h1>${esc(localBrand)}</h1><p>${esc(t(code, 'hero.tagline'))}</p>${sponsorButton(code, prefix, 'heading')}</div></div>
<div class="toolbar">
<div class="filters" role="group" aria-label="${esc(t(code, 'filters.label'))}">${kindFilters}</div>
<div class="toolbar-end">
<div class="filters filters-lang" role="group" aria-label="${esc(t(code, 'filters.langLabel'))}">${langFilters}</div>
<label class="search"><span>⌕</span><input id="search" type="search" placeholder="${esc(t(code, 'search.placeholder'))}" aria-label="${esc(t(code, 'search.label'))}"><span class="search-key">/</span></label>
</div>
</div>
<div class="cards">
${entries.map(entry => card(entry, locale, descriptions)).join('\n')}
</div>
<div class="cards-sentinel" aria-hidden="true" hidden></div>
<p class="gallery-status sr-only" role="status" aria-live="polite" data-template="${esc(t(code, 'gallery.status'))}"></p>
<p class="empty" hidden>${esc(t(code, 'empty'))}</p>
</section>
</main>
<nav class="related" aria-label="${esc(t(code, 'footer.related'))}"><h2>${esc(t(code, 'footer.related'))}</h2><a href="https://glyphatlas.org/${code}">${esc(t(code, 'footer.atlas'))} ↗</a><a href="https://rare.glyphatlas.org/${code}">${esc(t(code, 'footer.compendium'))} ↗</a><a href="https://moji.mkpo.li/${galleryLocales.has(code) ? `${code}/` : ''}">${esc(t(code, 'footer.gallery'))} ↗</a><a href="https://chat.glyphatlas.org/#/room/#writing-fails:glyphatlas.org">${esc(t(code, 'footer.chat'))} ↗</a></nav>
<footer><span>${format(esc(t(code, 'footer.license')), { cc0: '<a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0</a>' })}</span><a class="footer-brand" href="#top">${footerBrand}</a><span></span><a href="#top">${esc(t(code, 'footer.backToTop'))}</a></footer>
${sponsorDialog(code, prefix)}
<script src="${prefix}script.js"></script>
</body>
</html>
`
}

function webManifest(locale) {
  return `${JSON.stringify({
    id: '/',
    name: t(locale.code, 'meta.title'),
    short_name: siteBrand(locale.code),
    description: t(locale.code, 'meta.description'),
    lang: locale.code,
    start_url: `/${locale.path}`,
    scope: '/',
    display: 'standalone',
    background_color: '#f7f6f4',
    theme_color: '#f7f6f4',
    icons: [
      { src: '/assets/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/assets/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/assets/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }, null, 2)}\n`
}

function redirectPage(targetPath) {
  const targetUrl = `${site}/${targetPath}`
  return `<!doctype html>
<html lang="zh-Hans">
<head>
<meta charset="utf-8">
<title>Redirecting…</title>
<meta name="robots" content="noindex">
<link rel="canonical" href="${targetUrl}">
<meta http-equiv="refresh" content="0; url=../${targetPath}">
<script>location.replace('../${targetPath}' + location.search + location.hash)</script>
</head>
<body>
<p>Redirecting to <a href="../${targetPath}">${targetUrl}</a>…</p>
</body>
</html>
`
}

function build() {
  const descriptions = descriptionHtml()
  for (const locale of locales) {
    const dir = join(root, locale.path)
    mkdirSync(dir, { recursive: true })

    writeFileSync(join(dir, 'index.html'), page(locale, descriptions))
    console.log(`wrote ${locale.path || './'}index.html`)

    writeFileSync(join(dir, 'site.webmanifest'), webManifest(locale))
    console.log(`wrote ${locale.path || './'}site.webmanifest`)
  }

  const legacyZhDir = join(root, 'zh')
  mkdirSync(legacyZhDir, { recursive: true })
  writeFileSync(join(legacyZhDir, 'index.html'), redirectPage('zh-Hans/'))
  console.log('wrote zh/index.html (redirect)')

  const alternateLinks = [
    ...locales.map(target => ({ lang: target.code, href: `${site}/${target.path}` })),
    { lang: 'x-default', href: `${site}/` },
  ]
    .map(alternate => `    <xhtml:link rel="alternate" hreflang="${alternate.lang}" href="${alternate.href}"/>`)
    .join('\n')
  const urls = locales
    .map(locale => `  <url>\n    <loc>${site}/${locale.path}</loc>\n${alternateLinks}\n  </url>`)
    .join('\n')

  writeFileSync(join(root, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls}
</urlset>
`)
  console.log('wrote sitemap.xml')

  writeFileSync(join(root, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${site}/sitemap.xml\n`)
  console.log('wrote robots.txt')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) build()
