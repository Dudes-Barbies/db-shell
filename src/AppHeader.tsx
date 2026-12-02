import { AccountMenu, type AccountMenuProps } from './AccountMenu'
import { FloatingMenu } from './FloatingMenu'
import { GlobalSearch, type GlobalSearchProps } from './GlobalSearch'
import { HomeIcon } from './HomeIcon'
import { NavPills } from './NavPills'
import type { NavItem } from './internalPlatformNav'

export interface AppHeaderProps {
  /** Kam vede logo - homepage (appka dodává svou znalost, kde homepage žije). */
  logoHref: string
  /** Bílé logo D&B (wordmark) z appky's /public - komponenta soubor nenosí s sebou. */
  logoSrc: string
  /** Obsahová navigace (Procesy, Bible, Struktura, Plán aktivit...) - appka si ji sama vyfiltruje podle oprávnění a spočítá `active`. */
  navItems: NavItem[]
  account: AccountMenuProps
  /** Tlačítko Domů (domeček) - kam vede; výchozí = logoHref. */
  homeHref?: string
  /** Uživatel je právě na homepage (zvýraznit domeček). */
  homeActive?: boolean
  /**
   * Globální vyhledávání - když je, lupa vedle avatara (desktop) a kulaté
   * tlačítko nad burgerem (telefon). Appka ho předá jen uživatelům
   * s oprávněním homepage.search.
   */
  search?: Omit<GlobalSearchProps, 'variant'>
}

/**
 * Jednotná hlavička D&B appek (redesign 2026-10, podle klasického vzhledu
 * homepage): modrá lišta, bílé logo vlevo, obsahová navigace jako pilulky,
 * iniciály s menu účtu vpravo. Na telefonu se navigace přesune do plovoucí
 * bubliny vpravo dole (FloatingMenu).
 */
export function AppHeader({ logoHref, logoSrc, navItems, account, homeHref, homeActive, search }: AppHeaderProps) {
  return (
    <>
      <header className="db-appheader">
        <div className="db-appheader__inner">
          <a className="db-appheader__logo" href={logoHref}>
            <img src={logoSrc} alt="Dudes & Barbies" />
          </a>
          {/* Domů - vždy vidět, i na telefonu (pilulky jsou tam v bublině).
              Domeček a pilulky jsou spolu vpravo; co se nevejde, je pod „…“. */}
          <div className="db-appheader__right">
            <a
              className={`db-appheader__home${homeActive ? ' is-active' : ''}`}
              href={homeHref ?? logoHref}
              aria-label="Domů"
              title="Domů"
              aria-current={homeActive ? 'page' : undefined}
            >
              <HomeIcon />
            </a>
            {navItems.length > 0 && <NavPills items={navItems} />}
          </div>
          {search && <GlobalSearch {...search} variant="icon" className="db-search-icon--desktop" />}
          <AccountMenu {...account} />
        </div>
      </header>
      <FloatingMenu
        items={navItems}
        className="db-fab--mobile-only"
        search={search ? <GlobalSearch {...search} variant="fab" shortcut={false} /> : undefined}
      />
    </>
  )
}
