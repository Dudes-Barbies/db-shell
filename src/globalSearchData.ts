// Data globálního hledání: typy výsledků, hledání v místních položkách
// (dlaždice, složky, mini nástroje) a dotaz na edge funkci global-search
// (procesy, Bible, aktuality, struktura, moje úkoly). Komponenta
// GlobalSearch o oprávněních nic neví - appka jí předá jen to, co
// uživatel smí vidět (místní položky z RLS, zbytek filtruje server).
import { normalize, queryTokens, tokenScore } from './textSearch'

export type SearchGroup = 'tiles' | 'process' | 'inside' | 'position' | 'tools' | 'task' | 'news'

export interface SearchItem {
  /** Unikátní v rámci skupiny. */
  id: string
  group: SearchGroup
  title: string
  /** Druhý řádek - složka, oblast, cesta v Bibli, pozice. */
  subtitle?: string
  /** Úryvek kolem shody v textu. */
  snippet?: string
  /** Kam vede; složka bez odkazu se otevře přímo v okně hledání (children). */
  href?: string
  /** Otevřít v nové záložce (odkazy dlaždic mimo platformu). */
  newTab?: boolean
  /** Obsah složky - po kliknutí se ukáže v okně hledání. */
  children?: SearchItem[]
}

export const SEARCH_GROUP_LABELS: Record<SearchGroup, string> = {
  tiles: 'Složky a záložky',
  process: 'Procesy',
  inside: 'Bible',
  position: 'Struktura',
  tools: 'Mini nástroje',
  task: 'Moje úkoly',
  news: 'Aktuality',
}

export const SEARCH_GROUP_ORDER: SearchGroup[] = ['tiles', 'process', 'inside', 'position', 'tools', 'task', 'news']

export const MAX_LOCAL_RESULTS = 8

/** Hledání v místních položkách - název má větší váhu než podtitulek (složka). */
export function searchLocal(query: string, items: SearchItem[]): SearchItem[] {
  const tokens = queryTokens(query)
  if (tokens.length === 0) return []
  const whole = tokens.join(' ')
  const byGroup = new Map<SearchGroup, { item: SearchItem; score: number }[]>()
  for (const item of items) {
    const title = normalize(item.title)
    const subtitle = normalize(item.subtitle ?? '')
    let score = 0
    let all = true
    for (const token of tokens) {
      const best = Math.max(tokenScore(token, title, 10), tokenScore(token, subtitle, 3))
      if (best === 0) {
        all = false
        break
      }
      score += best
    }
    if (!all) continue
    if (title.startsWith(whole)) score += 15
    const list = byGroup.get(item.group) ?? []
    list.push({ item, score })
    byGroup.set(item.group, list)
  }
  return [...byGroup.values()].flatMap((list) =>
    list
      .sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title, 'cs'))
      .slice(0, MAX_LOCAL_RESULTS)
      .map((x) => x.item),
  )
}

// --- dotaz na platformu (edge funkce global-search) ----------------------

export type RemoteSearch = (query: string, signal: AbortSignal) => Promise<SearchItem[]>

interface RemoteResult {
  type: 'process' | 'inside' | 'news' | 'position' | 'task'
  id: string
  title: string
  subtitle?: string
  snippet?: string
  app: 'platform' | 'plan'
  path: string
}

export interface PlatformSearchConfig {
  /** URL Supabase projektu platformy (VITE_INTERNAL_PLATFORM_SUPABASE_URL). */
  supabaseUrl: string
  /** Adresa platformy, např. https://dudesandbarbies.online/platform (bez lomítka na konci). */
  platformUrl: string
  /** Adresa Plánu aktivit, např. https://dudesandbarbies.online/plan. */
  planUrl: string
  /** Aktuální central-auth access token (při každém dotazu, kvůli obnově). */
  getAccessToken: () => string | null | Promise<string | null>
}

export class SearchError extends Error {}

/** Hledání v platformě přes edge funkci global-search - pro prop `remote` komponenty GlobalSearch. */
export function platformSearch(config: PlatformSearchConfig): RemoteSearch {
  const base = { platform: config.platformUrl.replace(/\/$/, ''), plan: config.planUrl.replace(/\/$/, '') }
  return async (query, signal) => {
    const token = await config.getAccessToken()
    if (!token) throw new SearchError('Nejsi přihlášený.')
    const res = await fetch(`${config.supabaseUrl}/functions/v1/global-search?q=${encodeURIComponent(query)}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal,
    })
    const body = (await res.json().catch(() => ({}))) as { results?: RemoteResult[]; error?: string }
    if (!res.ok) throw new SearchError(body.error ?? 'Hledání se nepovedlo.')
    return (body.results ?? []).map((r) => ({
      id: r.id,
      group: r.type,
      title: r.title,
      subtitle: r.subtitle,
      snippet: r.snippet,
      href: `${base[r.app]}${r.path}`,
    }))
  }
}

// --- místní položky sdílené mezi appkami ------------------------------------
// Dlaždice a složky skládá homepage (oddělení, sdílené skupiny, osobní) -
// ostatní appky na stejné doméně si poslední stav přečtou odsud, ať tu
// logiku nemusí opakovat. Klíč je po uživatelích, při odhlášení se maže.

const INDEX_PREFIX = 'db-search:items:'

export function writeSearchIndex(userId: string, items: SearchItem[]) {
  try {
    localStorage.setItem(INDEX_PREFIX + userId, JSON.stringify(items))
  } catch {
    // Plné úložiště / soukromý režim - hledání jede jen bez dlaždic.
  }
}

export function readSearchIndex(userId: string | null | undefined): SearchItem[] {
  if (!userId) return []
  try {
    const raw = localStorage.getItem(INDEX_PREFIX + userId)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(parsed) ? (parsed as SearchItem[]) : []
  } catch {
    return []
  }
}

/** Při odhlášení - smaže uložené položky všech uživatelů na tomhle zařízení. */
export function clearSearchIndex() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(INDEX_PREFIX)) localStorage.removeItem(key)
    }
  } catch {
    // nic
  }
}
