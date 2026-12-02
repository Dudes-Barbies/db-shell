import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { BookOpen, ChevronLeft, ChevronRight, Folder, Link as LinkIcon, ListTodo, LoaderCircle, Newspaper, Search, User, Workflow, Wrench, X } from './icons'
import { highlightParts, queryTokens } from './textSearch'
import {
  SEARCH_GROUP_LABELS,
  SEARCH_GROUP_ORDER,
  searchLocal,
  type RemoteSearch,
  type SearchGroup,
  type SearchItem,
} from './globalSearchData'

export interface GlobalSearchProps {
  /** Místní položky (dlaždice, složky, mini nástroje) - hledají se hned v prohlížeči. */
  items?: SearchItem[]
  /** Hledání v platformě (procesy, Bible, struktura, úkoly, aktuality), viz platformSearch(). */
  remote?: RemoteSearch
  /**
   * Jak vypadá spouštěč: `icon` = lupa v kroužku vedle avatara (AppHeader),
   * `field` = pole s nápisem Hledat (plátno homepage), `fab` = kulaté tlačítko
   * nad burgerem (telefon, FloatingMenu).
   */
  variant?: 'icon' | 'field' | 'fab'
  /**
   * Zkratka Cmd/Ctrl+K (všude) a / (jen pole na plátně homepage - v appkách
   * má / vlastní hledání stránky, např. Procesy). Výchozí zapnuto kromě
   * `fab` (ať se neregistrují dvakrát).
   */
  shortcut?: boolean
  className?: string
  /** Volitelný blok pod výsledky (připraveno pro „Zeptat se AI“). */
  extra?: (query: string) => ReactNode
}

const MIN_QUERY = 2
const DEBOUNCE_MS = 200

const GROUP_ICONS: Record<SearchGroup, typeof Search> = {
  tiles: Folder,
  process: Workflow,
  inside: BookOpen,
  position: User,
  tools: Wrench,
  task: ListTodo,
  news: Newspaper,
}

// Odkaz z místních dat (localStorage) - pustit jen http(s) a cesty na webu.
function safeHref(href: string | undefined): string | null {
  if (!href) return null
  if (href.startsWith('/') && !href.startsWith('//')) return href
  try {
    const url = new URL(href, window.location.href)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

function Highlight({ text, tokens }: { text: string; tokens: string[] }) {
  return (
    <>
      {highlightParts(text, tokens).map((p, i) => (p.match ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
    </>
  )
}

/**
 * Globální vyhledávání - spouštěč (lupa / pole / tlačítko) a okno s výsledky
 * po skupinách. Na telefonu přes celou obrazovku. Šipky + Enter, Esc zavře.
 */
export function GlobalSearch({ items = [], remote, variant = 'icon', shortcut, className, extra }: GlobalSearchProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => {
    setOpen(false)
    triggerRef.current?.focus()
  }, [])

  const withShortcut = shortcut ?? variant !== 'fab'
  const withSlash = variant === 'field'
  useEffect(() => {
    if (!withShortcut) return
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const typing = !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen(true)
      } else if (withSlash && e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        setOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [withShortcut, withSlash])

  const trigger =
    variant === 'field' ? (
      <button ref={triggerRef} type="button" className={`db-search-field${className ? ` ${className}` : ''}`} onClick={() => setOpen(true)}>
        <Search size={18} aria-hidden />
        <span>Hledat</span>
        <kbd aria-hidden>/</kbd>
      </button>
    ) : (
      <button
        ref={triggerRef}
        type="button"
        className={`${variant === 'fab' ? 'db-search-fab' : 'db-search-icon'}${className ? ` ${className}` : ''}`}
        aria-label="Hledat"
        title={variant === 'icon' ? 'Hledat (⌘K)' : 'Hledat'}
        onClick={() => setOpen(true)}
      >
        <Search size={variant === 'fab' ? 24 : 20} aria-hidden />
      </button>
    )

  return (
    <>
      {trigger}
      {open && createPortal(<SearchDialog items={items} remote={remote} onClose={close} extra={extra} />, document.body)}
    </>
  )
}

function SearchDialog({
  items,
  remote,
  onClose,
  extra,
}: {
  items: SearchItem[]
  remote?: RemoteSearch
  onClose: () => void
  extra?: (query: string) => ReactNode
}) {
  const [query, setQuery] = useState('')
  const [remoteState, setRemoteState] = useState<{ query: string; items: SearchItem[]; error: string | null }>({
    query: '',
    items: [],
    error: null,
  })
  const [loading, setLoading] = useState(false)
  const [active, setActive] = useState(0)
  // Otevřená složka (dlaždice) - místo výsledků se ukáže její obsah.
  const [folder, setFolder] = useState<SearchItem | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const cacheRef = useRef(new Map<string, SearchItem[]>())

  const trimmed = query.trim()
  const tokens = useMemo(() => queryTokens(trimmed), [trimmed])
  const ready = trimmed.length >= MIN_QUERY

  useEffect(() => {
    inputRef.current?.focus()
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])

  // Platforma s prodlevou, starší dotaz se zruší. Výsledky dotazů si okno
  // pamatuje, ať mazání písmen nečeká znovu na síť.
  useEffect(() => {
    if (!remote || !ready) {
      setLoading(false)
      return
    }
    const hit = cacheRef.current.get(trimmed)
    if (hit) {
      setRemoteState({ query: trimmed, items: hit, error: null })
      setLoading(false)
      return
    }
    setLoading(true)
    const ctrl = new AbortController()
    const timer = window.setTimeout(() => {
      remote(trimmed, ctrl.signal)
        .then((found) => {
          cacheRef.current.set(trimmed, found)
          setRemoteState({ query: trimmed, items: found, error: null })
        })
        .catch((err: unknown) => {
          if (ctrl.signal.aborted) return
          setRemoteState({ query: trimmed, items: [], error: err instanceof Error ? err.message : 'Hledání se nepovedlo.' })
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setLoading(false)
        })
    }, DEBOUNCE_MS)
    return () => {
      window.clearTimeout(timer)
      ctrl.abort()
    }
  }, [remote, ready, trimmed])

  const results = useMemo(() => {
    if (!ready) return []
    const local = searchLocal(trimmed, items)
    // Výsledky platformy ze staršího dotazu nechat vidět, dokud nedorazí nové
    // (méně blikání), ale jen když nový dotaz starý prodlužuje.
    const stale = remoteState.query && trimmed.startsWith(remoteState.query) ? remoteState.items : []
    const fromRemote = remoteState.query === trimmed ? remoteState.items : stale
    const all = [...local, ...fromRemote]
    return SEARCH_GROUP_ORDER.flatMap((group) => all.filter((r) => r.group === group))
  }, [ready, trimmed, items, remoteState])

  const shown = folder ? (folder.children ?? []) : results

  useEffect(() => {
    setActive(0)
    setFolder(null)
  }, [trimmed])
  useEffect(() => setActive(0), [folder])

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const openItem = (item: SearchItem) => {
    if (item.children && !item.href) {
      setFolder(item)
      inputRef.current?.focus()
      return
    }
    const href = safeHref(item.href)
    if (!href) return
    if (item.newTab) {
      window.open(href, '_blank', 'noopener,noreferrer')
      onClose()
    } else {
      window.location.assign(href)
    }
  }

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      if (folder) setFolder(null)
      else onClose()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((i) => Math.min(i + 1, shown.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter' && shown[active]) {
      e.preventDefault()
      openItem(shown[active])
    } else if (e.key === 'Backspace' && folder && query === '') {
      setFolder(null)
    }
  }

  const remoteError = remoteState.query === trimmed ? remoteState.error : null
  let index = -1

  const renderItem = (item: SearchItem, i: number, Icon: typeof Search) => {
    const isFolder = !!item.children && !item.href
    return (
      <a
        key={`${item.group}:${item.id}`}
        id={`${listId}-${i}`}
        data-index={i}
        role="option"
        aria-selected={i === active}
        className={`db-search__item${i === active ? ' is-active' : ''}`}
        href={safeHref(item.href) ?? undefined}
        target={item.newTab ? '_blank' : undefined}
        rel={item.newTab ? 'noopener noreferrer' : undefined}
        tabIndex={-1}
        onMouseMove={() => setActive(i)}
        onClick={(e) => {
          if (!isFolder && (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0)) return
          e.preventDefault()
          openItem(item)
        }}
      >
        <Icon size={18} aria-hidden className="db-search__item-icon" />
        <span className="db-search__item-text">
          <span className="db-search__item-title">
            <Highlight text={item.title} tokens={folder ? [] : tokens} />
          </span>
          {item.subtitle && <span className="db-search__item-sub">{item.subtitle}</span>}
          {item.snippet && (
            <span className="db-search__item-snippet">
              <Highlight text={item.snippet} tokens={tokens} />
            </span>
          )}
        </span>
        {isFolder && <ChevronRight size={18} aria-hidden className="db-search__item-more" />}
      </a>
    )
  }

  return (
    <div className="db-search" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="db-search__dialog" role="dialog" aria-modal="true" aria-label="Hledat" onKeyDown={onKeyDown}>
        <div className="db-search__bar">
          <Search size={20} aria-hidden className="db-search__bar-icon" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Hledat složky, procesy, Bibli, lidi…"
            aria-label="Hledat"
            role="combobox"
            aria-expanded={shown.length > 0}
            aria-controls={listId}
            aria-activedescendant={shown[active] ? `${listId}-${active}` : undefined}
            maxLength={100}
            autoComplete="off"
            enterKeyHint="search"
          />
          {loading && <LoaderCircle size={18} aria-label="Hledám" className="db-search__spinner" />}
          <button type="button" className="db-search__close" aria-label="Zavřít" onClick={onClose}>
            <X size={20} aria-hidden />
          </button>
        </div>

        <div className="db-search__results" id={listId} role="listbox" ref={listRef} aria-label="Výsledky">
          {folder && (
            <section className="db-search__group" role="group" aria-label={folder.title}>
              <button type="button" className="db-search__back" onClick={() => setFolder(null)}>
                <ChevronLeft size={18} aria-hidden />
                <span>{folder.title}</span>
              </button>
              {shown.map((item, i) => renderItem(item, i, item.children ? Folder : LinkIcon))}
              {shown.length === 0 && <p className="db-search__hint">Složka je prázdná.</p>}
            </section>
          )}
          {!folder && !ready && <p className="db-search__hint">Napiš aspoň dvě písmena.</p>}
          {!folder &&
            ready &&
            SEARCH_GROUP_ORDER.map((group) => {
              const inGroup = results.filter((r) => r.group === group)
              if (inGroup.length === 0) return null
              const Icon = GROUP_ICONS[group]
              return (
                <section key={group} className="db-search__group" role="group" aria-label={SEARCH_GROUP_LABELS[group]}>
                  <h3>{SEARCH_GROUP_LABELS[group]}</h3>
                  {inGroup.map((item) => renderItem(item, (index += 1), group === 'tiles' && !item.children ? LinkIcon : Icon))}
                </section>
              )
            })}
          {!folder && ready && !loading && results.length === 0 && !remoteError && (
            <p className="db-search__hint">Nic jsem nenašel. Zkus jiné slovo.</p>
          )}
          {!folder && remoteError && <p className="db-search__error">{remoteError}</p>}
          {!folder && ready && extra?.(trimmed)}
        </div>
      </div>
    </div>
  )
}
