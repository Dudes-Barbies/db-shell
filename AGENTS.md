# AGENTS.md – db-shell

Instrukce pro AI asistenty a lidi. Odpovídej a piš česky.

Sdílený rám všech D&B appek: `AppHeader`, `AccountMenu`, `FloatingMenu`,
`StatusScreen`, `BackIcon`, `Placements`, pull-to-refresh, `Select`,
knihovna ikon `@db/shell/icons` (Lucide + vlastní).
Popis API v README. Appky si repo připínají na konkrétní commit.

## Zóna
**Celé repo je 🔴.** Změna tady mění hlavičku, menu a stavové obrazovky všech appek najednou. Smíš ji
udělat, ale před úpravou zvaž: které appky komponentu používají a projde build
každé? Mění se API nebo hodnota, na které appky stojí? Posun pinu v appce
přinese i všechny ostatní změny od minulého pinu. Co nemáš jisté, řekni
uživateli; v PR změnu označ (sekce Zóna) a vysvětli dopad. Nikdy nic
nenasazuj (push na `main`), výstupem práce je PR. Výjimka: správce
platformy (e-maily v `db-platform/.claude/hooks/guard.mjs`), tam se nic
neoznačuje.

Z tohohle repa se **používá**: v appkách vždy tyhle komponenty místo
vlastních kopií hlavičky, menu účtu a stavových obrazovek. Komponenty
o oprávněních ani routách nic neví, appka jim předá hotové položky.

Zásady celé platformy: repo `db-platform`, `docs/PRINCIPLES.md`
(https://github.com/Dudes-Barbies/db-platform/tree/main/docs).

## Postup změny (správce)
Malé, zpětně kompatibilní API. Commit na `main`, pak posun pinu
(`github:daniel-dudesandbarbies/db-shell#<sha>` nebo `git+https://…#<sha>`) v appkách, které změnu
potřebují, a build každé. Během vývoje lze balíček napojit lokálně
(`link:`), před nasazením vždy zpět na pin.
