// Sdílené hledání v textu (globální hledání, Procesy, Bible): nezáleží na
// diakritice ani velikosti písmen ("zamestnanec" najde "Zaměstnanec"),
// stačí začátek slova ("onboa" najde "onboarding") a snese i jinou
// koncovku. Kopie pro edge funkce: db-internal-platform-oz
// supabase/functions/_shared/textSearch.ts - DRŽ V SOULADU.

/** Malá písmena bez diakritiky - pro porovnání i pro hledání pozic. */
export function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

export function queryTokens(query: string): string[] {
  return normalize(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
}

// Čeština skloňuje ("zaměstnanec" × "zaměstnance", "faktura" × "faktury") -
// delší slovo se zkusí i bez jedné/dvou posledních písmen (jen jako začátek
// slova a s nižší váhou).
export function tokenStems(token: string): string[] {
  const stems: string[] = []
  if (token.length >= 5) stems.push(token.slice(0, -1))
  if (token.length >= 6) stems.push(token.slice(0, -2))
  return stems
}

const atWordStart = (text: string, i: number) => i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1])

function findAtWordStart(text: string, token: string): boolean {
  for (let i = text.indexOf(token); i >= 0; i = text.indexOf(token, i + 1)) {
    if (atWordStart(text, i)) return true
  }
  return false
}

/**
 * Body za token v jednom poli: začátek slova = plná váha, uvnitř slova
 * polovina, shoda jen kmenem (jiná koncovka) 0.7.
 */
export function tokenScore(token: string, text: string, weight: number): number {
  if (findAtWordStart(text, token)) return weight
  // Uvnitř slova jen od 3 znaků, jinak by "a" našlo skoro všechno.
  if (token.length >= 3 && text.includes(token)) return weight / 2
  if (tokenStems(token).some((stem) => findAtWordStart(text, stem))) return weight * 0.7
  return 0
}

/**
 * Části textu k zvýraznění shod (bez ohledu na diakritiku). NFD normalizace
 * mění délku řetězce, proto se pozice hledají znak po znaku na normalizované
 * kopii, kde každý původní znak odpovídá právě jednomu znaku.
 */
export function highlightParts(text: string, tokens: string[]): { text: string; match: boolean }[] {
  if (!text || tokens.length === 0) return [{ text, match: false }]
  const chars = [...text]
  // Znak mimo BMP (emoji) by po normalizaci měl délku 2 - nahradí se mezerou.
  const norm = chars.map((c) => {
    const n = normalize(c)
    return n.length === 1 ? n : ' '
  })
  const flat = norm.join('')
  const marked = new Array<boolean>(chars.length).fill(false)
  const mark = (needle: string, wordStartOnly: boolean) => {
    let found = false
    for (let i = flat.indexOf(needle); i >= 0; i = flat.indexOf(needle, i + 1)) {
      if (wordStartOnly && !atWordStart(flat, i)) continue
      for (let k = i; k < i + needle.length; k++) marked[k] = true
      found = true
    }
    return found
  }
  for (const token of tokens) {
    // Stejné pořadí jako tokenScore: celé slovo, pak kmen bez koncovky.
    if (mark(token, token.length < 3)) continue
    tokenStems(token).some((stem) => mark(stem, true))
  }
  const parts: { text: string; match: boolean }[] = []
  chars.forEach((c, i) => {
    const last = parts[parts.length - 1]
    if (last && last.match === marked[i]) last.text += c
    else parts.push({ text: c, match: marked[i] })
  })
  return parts
}

/** Výřez textu kolem první shody (pro náhled výsledku), jinak začátek textu. */
export function snippetAround(text: string, tokens: string[], max = 120): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean
  const flat = normalize(clean)
  let at = -1
  for (const token of tokens) {
    for (const needle of [token, ...tokenStems(token)]) {
      const i = flat.indexOf(needle)
      if (i >= 0 && (at < 0 || i < at)) at = i
      if (i >= 0) break
    }
  }
  if (at < 0) return clean.slice(0, max) + '…'
  // Česká písmena s diakritikou se normalizují na jeden znak, takže pozice
  // v `flat` odpovídá pozici v `clean` (u emoji se může mírně posunout).
  const start = Math.max(0, Math.min(at - 30, clean.length - max))
  const startAtWord = start === 0 ? 0 : clean.indexOf(' ', start) + 1 || start
  return (startAtWord > 0 ? '…' : '') + clean.slice(startAtWord, startAtWord + max) + (startAtWord + max < clean.length ? '…' : '')
}
