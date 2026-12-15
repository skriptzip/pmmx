import { AnimatePresence, motion } from 'framer-motion'
import { Clapperboard, ExternalLink, Film, Loader2, RefreshCw, Search, TriangleAlert, Tv, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { apiBase } from '../api/server'
import { getLibraryMovies, getLibraryShows, getMissingEpisodes, getSettings, refreshShow } from '../api/client'
import type { LibraryMovie, LibraryShow, MissingEpisode, StreamingService } from '../api/types'
import { PosterProviders, ProviderLogos, TYPE_LABEL } from '../components/ProviderLogos'
import { useProgressive } from '../hooks/useProgressive'
import { locale, t } from '../i18n'
import { isLowQuality, qualityLabel } from '../quality'

const TMDB = 'https://image.tmdb.org/t/p'
const TMDB_LOGO = `${TMDB}/w45`

// Eigenes Plex-Poster fuer Titel in der Bibliothek, TMDb als Fallback (und fuer alles, was fehlt).
// Kleines Bild fuer das Raster, grosses nur auf dichten Displays. Spart Daten und Speicher auf dem Handy.
function usePoster(item: { poster_path: string | null; plex_key: number | null }, grid = false) {
  const [failed, setFailed] = useState(0)
  const sources: ((w: number) => string)[] = []
  if (item.plex_key != null) {
    const token = encodeURIComponent(localStorage.getItem('pmmx_token') ?? '')
    sources.push(w => `${apiBase()}/library/poster/${item.plex_key}?w=${w}&token=${token}`)
  }
  if (item.poster_path) sources.push(w => `${TMDB}/w${w}${item.poster_path}`)
  const make = sources[failed]
  const img = !make ? null
    : grid ? { src: make(185), srcSet: `${make(185)} 185w, ${make(342)} 342w`, sizes: '(min-width: 900px) 176px, (min-width: 520px) 140px, 33vw' }
    : { src: make(342) }
  return { img, onError: () => setFailed(f => f + 1) }
}

// Sperrt das Scrollen der Seite hinter einem offenen Detailfenster
function useBodyLock() {
  useEffect(() => {
    document.body.classList.add('modal-open')
    return () => document.body.classList.remove('modal-open')
  }, [])
}

type MovieFilter = 'all' | 'present' | 'missing' | 'upcoming' | 'streamable' | 'low'
type ShowFilter  = 'all' | 'complete' | 'incomplete' | 'upcoming' | 'streamable' | 'low'

const MOVIE_FILTERS: { label: string; value: MovieFilter }[] = [
  { label: t('common.everything'), value: 'all' },
  { label: t('common.present'), value: 'present' },
  { label: t('common.missing'), value: 'missing' },
  { label: t('common.soon'), value: 'upcoming' },
  { label: t('common.available'), value: 'streamable' },
]

const SHOW_FILTERS: { label: string; value: ShowFilter }[] = [
  { label: t('common.everything'), value: 'all' },
  { label: t('lib.complete'), value: 'complete' },
  { label: t('lib.incomplete'), value: 'incomplete' },
  { label: t('common.soon'), value: 'upcoming' },
  { label: t('common.available'), value: 'streamable' },
]

const pad = (n: number) => String(n).padStart(2, '0')

// Aufloesung der besten Version, mit Warnung unterhalb der eingestellten Schwelle
function QualityBadge({ quality, className }: { quality: number | null; className: string }) {
  const { data } = useQuery({ queryKey: ['settings'], queryFn: getSettings })
  if (!quality) return null
  const min = data?.min_quality ?? 0
  const low = isLowQuality(quality, min)
  const hint = low ? t('lib.lowQuality', { q: qualityLabel(min) }) : undefined
  return (
    <span className={`${className}${low ? ' low' : ''}`} title={hint}>
      {low && <TriangleAlert size={11} aria-label={hint} />}
      {qualityLabel(quality)}
    </span>
  )
}

// ─── Movie poster ────────────────────────────────────────────────────────────

function PosterItem({ movie, onClick }: { movie: LibraryMovie; onClick: () => void }) {
  const { img, onError } = usePoster(movie, true)

  return (
    <div className="poster-item clickable" onClick={onClick}>
      {img ? (
        <img {...img} alt={movie.title} loading="lazy" decoding="async" onError={onError} />
      ) : (
        <div className="poster-placeholder">{movie.title}</div>
      )}
      {movie.status !== 'present' && <div className={`poster-overlay ${movie.status}`} />}
      {(movie.status === 'missing' || movie.status === 'upcoming') && (
        <div className={`poster-badge ${movie.status}`}>
          {movie.status === 'missing' ? t('common.missing') : t('common.soon')}
        </div>
      )}
      <PosterProviders services={movie.streaming_services} />
      <QualityBadge quality={movie.quality} className="poster-badge quality-badge" />
      <div className="poster-title-bar">
        {movie.title}{movie.year ? ` (${movie.year})` : ''}
      </div>
    </div>
  )
}

// ─── Movie detail panel ──────────────────────────────────────────────────────

function MovieDetailPanel({ movie, onClose }: { movie: LibraryMovie; onClose: () => void }) {
  const { img, onError } = usePoster(movie)
  const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 900
  useBodyLock()

  const grouped =movie.streaming_services.reduce<Record<string, StreamingService[]>>((acc, s) => {
    acc[s.type] = [...(acc[s.type] ?? []), s]
    return acc
  }, {})
  const typeOrder: StreamingService['type'][] = ['flatrate', 'rent', 'buy']

  return (
    <>
      <motion.div
        className="detail-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
      />
      <motion.div
        className="detail-panel"
        initial={isDesktop ? { opacity: 0, scale: 0.96 } : { y: '100%' }}
        animate={isDesktop ? { opacity: 1, scale: 1 } : { y: 0 }}
        exit={isDesktop ? { opacity: 0, scale: 0.96 } : { y: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 300 }}
      >
        <div className="detail-panel-handle" />

        {/* Header */}
        <div className="detail-panel-header">
          {img ? (
            <img className="detail-panel-poster" {...img} alt={movie.title} onError={onError} />
          ) : (
            <div className="detail-panel-poster"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, color: 'var(--muted)', padding: 8, borderRadius: 6, background: 'var(--surface)' }}>
              {movie.title}
            </div>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="detail-title">
              {movie.title}{movie.year ? ` (${movie.year})` : ''}
            </div>
            {movie.collection_name && (
              <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 6 }}>
                {movie.collection_name}
              </div>
            )}
            <span className={`badge badge-${movie.status}`}>
              {movie.status === 'missing' ? t('common.missing') : movie.status === 'upcoming' ? t('common.soon') : movie.status === 'streamable' ? t('common.available') : t('common.present')}
            </span>
            <QualityBadge quality={movie.quality} className="quality-inline" />
          </div>
          <button className="detail-close" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        {/* Provider list */}
        <div className="detail-panel-body">
          {movie.streaming_services.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--muted)', fontSize: 14 }}>
              {t('lib.noStreaming')}
            </div>
          ) : (
            typeOrder.map(type => {
              const list = grouped[type]
              if (!list?.length) return null
              return (
                <div key={type}>
                  <div className="season-header">{TYPE_LABEL[type]}</div>
                  {list.map(s => (
                    <a
                      key={s.provider_id}
                      href={s.watch_link || '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="provider-row"
                      onClick={e => !s.watch_link && e.preventDefault()}
                    >
                      {s.logo_path ? (
                        <img className="provider-logo"
                          src={`${TMDB_LOGO}${s.logo_path}`}
                          alt={s.name} />
                      ) : (
                        <div className="provider-logo"
                          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: 'var(--muted)' }}>
                          ?
                        </div>
                      )}
                      <span className="provider-name">{s.name}</span>
                      <span className={`provider-type-label ${type}`}>{TYPE_LABEL[type]}</span>
                      <ExternalLink size={14} color="var(--muted)" style={{ flexShrink: 0 }} />
                    </a>
                  ))}
                </div>
              )
            })
          )}
        </div>
      </motion.div>
    </>
  )
}

// ─── Show poster ─────────────────────────────────────────────────────────────

function ShowPosterItem({ show, onClick }: { show: LibraryShow; onClick: () => void }) {
  const { img, onError } = usePoster(show, true)
  const pct = show.episodes_total > 0
    ? (show.episodes_present / show.episodes_total) * 100
    : 100
  const pureMissing = Math.max(0, show.missing_count - show.upcoming_count - show.streamable_count)
  const overlay = pureMissing > 0 ? 'missing' : show.streamable_count > 0 ? 'streamable' : 'upcoming'

  return (
    <div className="poster-cell">
      <div className="poster-item clickable" onClick={onClick}>
        {img ? (
          <img {...img} alt={show.title} loading="lazy" decoding="async" onError={onError} />
        ) : (
          <div className="poster-placeholder">{show.title}</div>
        )}
        {show.status === 'incomplete' && <div className={`poster-overlay ${overlay}`} />}
        {(pureMissing > 0 || show.upcoming_count > 0 || show.quality_min) && (
          <div className="poster-badges">
            <QualityBadge quality={show.quality_min} className="poster-badge quality-badge" />
            {pureMissing > 0 && <div className="poster-badge missing">{t('lib.nMissing', { n: pureMissing })}</div>}
            {show.upcoming_count > 0 && <div className="poster-badge upcoming">{t('lib.nSoon', { n: show.upcoming_count })}</div>}
          </div>
        )}
        <PosterProviders services={show.streaming_services} />
        <div className="poster-title-bar">
          {show.title}{show.year ? ` (${show.year})` : ''}
        </div>
      </div>
      {show.status === 'incomplete' && (
        <div className="episode-bar" style={{ marginTop: 4 }}>
          <div className="episode-bar-fill incomplete" style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  )
}

// ─── Collection section ───────────────────────────────────────────────────────

function CollectionSection({ name, movies, onSelect }: {
  name: string
  movies: LibraryMovie[]
  onSelect: (m: LibraryMovie) => void
}) {
  const missing = movies.filter(m => m.status !== 'present').length
  return (
    <div>
      <div className="collection-head">
        <span className="section-header" style={{ margin: 0 }}>{name} ({movies.length})</span>
        {missing > 0 && <span className="badge badge-missing">{t('lib.nMissing', { n: missing })}</span>}
      </div>
      <div className="poster-grid">
        {movies.map(m => <PosterItem key={m.id} movie={m} onClick={() => onSelect(m)} />)}
      </div>
    </div>
  )
}

// ─── Show detail panel ────────────────────────────────────────────────────────

function ShowDetailPanel({ show, onClose, onUpdated }: {
  show: LibraryShow
  onClose: () => void
  onUpdated: (show: LibraryShow) => void
}) {
  const { img, onError } = usePoster(show)
  const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 900
  const queryClient = useQueryClient()
  useBodyLock()

  // Liest nur diese Serie neu aus Plex, ohne vollständigen Scan
  const refresh = useMutation({
    mutationFn: () => refreshShow(show.tmdb_id),
    onSuccess: updated => {
      onUpdated(updated)
      queryClient.invalidateQueries({ queryKey: ['library-shows'] })
      queryClient.invalidateQueries({ queryKey: ['show-missing-episodes', show.tmdb_id] })
      queryClient.invalidateQueries({ queryKey: ['missing-episodes'] })
      queryClient.invalidateQueries({ queryKey: ['missing-audio'] })
    },
  })

  const { data: episodes = [], isLoading } = useQuery({
    queryKey: ['show-missing-episodes', show.tmdb_id],
    queryFn: () => getMissingEpisodes('all', show.tmdb_id),
  })

  const seasons = episodes.reduce<Record<number, MissingEpisode[]>>((acc, ep) => {
    acc[ep.season_number] = [...(acc[ep.season_number] ?? []), ep]
    return acc
  }, {})
  const sortedSeasons = Object.entries(seasons)
    .sort(([a], [b]) => Number(a) - Number(b))
  const panelClass = `detail-panel${show.missing_count > 0 ? ' tall' : ''}`

  return (
    <>
      <motion.div
        className="detail-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
      />
      <motion.div
        className={panelClass}
        initial={isDesktop ? { opacity: 0, scale: 0.96 } : { y: '100%' }}
        animate={isDesktop ? { opacity: 1, scale: 1 } : { y: 0 }}
        exit={isDesktop ? { opacity: 0, scale: 0.96 } : { y: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 300 }}
      >
        <div className="detail-panel-handle" />

        {/* Header */}
        <div className="detail-panel-header">
          {img ? (
            <img className="detail-panel-poster" {...img} alt={show.title} onError={onError} />
          ) : (
            <div className="detail-panel-poster"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, color: 'var(--muted)', padding: 8, borderRadius: 6, background: 'var(--surface)' }}>
              {show.title}
            </div>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="detail-title">
              {show.title}{show.year ? ` (${show.year})` : ''}
            </div>
            <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 6 }}>
              {t('lib.episodesPresent', { a: show.episodes_present, b: show.episodes_total })}
            </div>
            {show.quality_min && show.quality_max && (
              <div style={{ fontSize: 13, marginBottom: 6 }}>
                {t('lib.quality', { q: '' })}
                <QualityBadge quality={show.quality_min} className="quality-inline" />
                {show.quality_max !== show.quality_min && ` – ${qualityLabel(show.quality_max)}`}
              </div>
            )}
            {show.missing_count > 0
              ? <span className="badge badge-missing">{t('lib.nMissingPl', { n: show.missing_count })}</span>
              : <span style={{ fontSize: 12, color: 'var(--success)', fontWeight: 600 }}>{t('lib.completeCheck')}</span>
            }
            <div style={{ marginTop: 8 }}>
              <button className="btn btn-ghost btn-sm" onClick={() => refresh.mutate()} disabled={refresh.isPending}>
                <RefreshCw size={13} className={refresh.isPending ? 'icon-spin' : undefined} />
                {refresh.isPending ? t('lib.checking') : t('lib.refresh')}
              </button>
              {refresh.isError && (
                <div style={{ fontSize: 12, color: 'var(--danger)', marginTop: 4 }}>
                  {t('lib.refreshFailed')}
                </div>
              )}
            </div>
          </div>
          <button className="detail-close" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        {show.streaming_services.length > 0 && (
          <div className="detail-panel-body">
            <div className="season-header">
              {t('lib.availableAt')}{show.streamable_count > 0 ? t('lib.nEpisodes', { n: show.streamable_count }) : ''}
            </div>
            <ProviderLogos services={show.streaming_services} />
          </div>
        )}

        {/* Season / episode list */}
        <div className="detail-panel-body">
          {isLoading && <div className="loading-line">{t('common.loading')}</div>}

          {!isLoading && episodes.length === 0 && (
            <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--muted)', fontSize: 14 }}>
              {t('lib.noMissingEpisodes')}
            </div>
          )}

          {sortedSeasons.map(([season, eps]) => (
            <div key={season} style={{ marginBottom: 8 }}>
              <div className="season-header">{t('lib.season', { n: season })}</div>
              {[...eps]
                .sort((a, b) => a.episode_number - b.episode_number)
                .map(ep => (
                  <div key={ep.id} className="ep-row">
                    <span className="ep-code">S{pad(ep.season_number)}E{pad(ep.episode_number)}</span>
                    <span className="ep-title">{ep.episode_title || '–'}</span>
                    <span className={`badge badge-${ep.status}`} style={{ flexShrink: 0 }}>
                      {ep.status === 'missing' ? t('common.missing') : ep.status === 'upcoming' ? t('common.soon') : t('common.available')}
                    </span>
                  </div>
                ))}
            </div>
          ))}
        </div>
      </motion.div>
    </>
  )
}

// ─── Library page ─────────────────────────────────────────────────────────────

export function Library() {
  // ?low=movies|shows kommt von den Kacheln der Uebersicht
  const lowParam = useSearchParams()[0].get('low')
  const [tab, setTab] = useState<'movies' | 'shows'>(lowParam === 'shows' ? 'shows' : 'movies')
  const [movieFilter, setMovieFilter] = useState<MovieFilter>(lowParam === 'movies' ? 'low' : 'all')
  const [showFilter, setShowFilter] = useState<ShowFilter>(lowParam === 'shows' ? 'low' : 'all')
  const minQuality = useQuery({ queryKey: ['settings'], queryFn: getSettings }).data?.min_quality ?? 0
  // "low" kennt der Server nicht: alles laden und hier filtern
  const movieStatus = movieFilter === 'low' ? 'all' : movieFilter
  const showStatus = showFilter === 'low' ? 'all' : showFilter
  const [search, setSearch] = useState('')
  const [selectedShow, setSelectedShow] = useState<LibraryShow | null>(null)
  const [selectedMovie, setSelectedMovie] = useState<LibraryMovie | null>(null)

  const moviesQ = useQuery({
    queryKey: ['library-movies', movieStatus],
    queryFn: () => getLibraryMovies(movieStatus),
    enabled: tab === 'movies',
  })

  const showsQ = useQuery({
    queryKey: ['library-shows', showStatus],
    queryFn: () => getLibraryShows(showStatus),
    enabled: tab === 'shows',
  })

  const q = search.trim().toLowerCase()
  const filteredMovies = (moviesQ.data ?? []).filter(m =>
    (movieFilter !== 'low' || isLowQuality(m.quality, minQuality)) &&
    (!q || m.title.toLowerCase().includes(q) || (m.collection_name ?? '').toLowerCase().includes(q))
  )
  const filteredShows = (showsQ.data ?? []).filter(s =>
    (showFilter !== 'low' || isLowQuality(s.quality_min, minQuality)) &&
    (!q || s.title.toLowerCase().includes(q))
  )

  const movieGroups = filteredMovies.reduce<Record<string, LibraryMovie[]>>((acc, m) => {
    const key = m.collection_name ?? '—'
    acc[key] = [...(acc[key] ?? []), m]
    return acc
  }, {})

  // Kollektionen mit nur einem Film landen im gemeinsamen Raster, sonst gibt es viele Mini-Abschnitte
  const collections = Object.entries(movieGroups).filter(([k, ms]) => k !== '—' && ms.length > 1)
  const standalone = Object.entries(movieGroups)
    .filter(([k, ms]) => k === '—' || ms.length <= 1)
    .flatMap(([, ms]) => ms)
    .sort((a, b) => a.title.localeCompare(b.title, locale))

  // Schrittweises Rendern: bei grossen Bibliotheken nicht alle Poster auf einmal bauen
  const total = tab === 'movies' ? filteredMovies.length : filteredShows.length
  const { count, hasMore, sentinelRef } = useProgressive(total, `${tab}|${movieFilter}|${showFilter}|${q}`)
  let budget = count
  const take = <T,>(list: T[]) => {
    const part = list.slice(0, Math.max(0, budget))
    budget -= part.length
    return part
  }
  const visibleCollections = collections.map(([name, ms]) => [name, take(ms)] as const).filter(([, ms]) => ms.length > 0)
  const visibleStandalone = take(standalone)
  const visibleShows = filteredShows.slice(0, count)

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">{t('lib.title')}</h1>
        <div className="segmented">
          {(['movies', 'shows'] as const).map(tabId => (
            <button key={tabId} className={tab === tabId ? 'active' : ''} onClick={() => setTab(tabId)}>
              {tabId === 'movies'
                ? <><Film size={14} /> {t('common.movies')}</>
                : <><Tv size={14} /> {t('common.series')}</>}
            </button>
          ))}
        </div>
      </div>

      <div className="sticky-bar">
      <div className="search-box">
        <input type="text"
          placeholder={tab === 'movies' ? t('lib.searchMovie') : t('lib.searchShow')}
          value={search} onChange={e => setSearch(e.target.value)} />
        <span className="search-icon"><Search size={16} /></span>
        {search && (
          <button className="search-clear" onClick={() => setSearch('')} aria-label="Clear">
            <X size={16} />
          </button>
        )}
      </div>

      {tab === 'movies' ? (
        <div className="filter-row">
          {MOVIE_FILTERS.map(f => (
            <button key={f.value} className={`filter-chip${movieFilter === f.value ? ' active' : ''}`}
              onClick={() => setMovieFilter(f.value)}>
              {f.label}
            </button>
          ))}
          {minQuality > 0 && (
            <button className={`filter-chip${movieFilter === 'low' ? ' active' : ''}`}
              onClick={() => setMovieFilter('low')}>
              {t('lib.filterLow', { q: qualityLabel(minQuality) })}
            </button>
          )}
        </div>
      ) : (
        <div className="filter-row">
          {SHOW_FILTERS.map(f => (
            <button key={f.value} className={`filter-chip${showFilter === f.value ? ' active' : ''}`}
              onClick={() => setShowFilter(f.value)}>
              {f.label}
            </button>
          ))}
          {minQuality > 0 && (
            <button className={`filter-chip${showFilter === 'low' ? ' active' : ''}`}
              onClick={() => setShowFilter('low')}>
              {t('lib.filterLow', { q: qualityLabel(minQuality) })}
            </button>
          )}
        </div>
      )}
      </div>

      {/* Movies tab */}
      {tab === 'movies' && (
        <>

          {moviesQ.isLoading && <div className="loading-line">{t('common.loading')}</div>}
          {!moviesQ.isLoading && filteredMovies.length === 0 && (
            <div className="empty-state">
              <div className="icon"><Clapperboard size={48} /></div>
              <p>{movieFilter === 'low'
                ? t('lib.noLow')
                : <>{t('lib.noMovies1')}<br />{t('lib.scanHint')}</>}</p>
            </div>
          )}

          {visibleCollections.map(([name, movies]) => (
            <CollectionSection key={name} name={name} movies={movies} onSelect={setSelectedMovie} />
          ))}

          {visibleStandalone.length > 0 && (
            <div>
              {collections.length > 0 && (
                <div className="section-header" style={{ marginTop: 24 }}>
                  {t('lib.moreMovies', { n: standalone.length })}
                </div>
              )}
              <div className="poster-grid">
                {visibleStandalone.map(m => <PosterItem key={m.id} movie={m} onClick={() => setSelectedMovie(m)} />)}
              </div>
            </div>
          )}
        </>
      )}

      {/* Shows tab */}
      {tab === 'shows' && (
        <>
          {showsQ.isLoading && <div className="loading-line">{t('common.loading')}</div>}
          {!showsQ.isLoading && filteredShows.length === 0 && (
            <div className="empty-state">
              <div className="icon"><Tv size={48} /></div>
              <p>{showFilter === 'low'
                ? t('lib.noLow')
                : <>{t('lib.noShows1')}<br />{t('lib.scanHint')}</>}</p>
            </div>
          )}
          {visibleShows.length > 0 && (
            <div className="poster-grid">
              {visibleShows.map(s => (
                <ShowPosterItem key={s.id} show={s} onClick={() => setSelectedShow(s)} />
              ))}
            </div>
          )}
        </>
      )}

      {hasMore && <div ref={sentinelRef} className="load-more"><Loader2 size={16} className="icon-spin" /></div>}

      {/* Show detail panel */}
      <AnimatePresence>
        {selectedShow && (
          <ShowDetailPanel show={selectedShow} onClose={() => setSelectedShow(null)} onUpdated={setSelectedShow} />
        )}
      </AnimatePresence>

      {/* Movie detail panel */}
      <AnimatePresence>
        {selectedMovie && (
          <MovieDetailPanel movie={selectedMovie} onClose={() => setSelectedMovie(null)} />
        )}
      </AnimatePresence>
    </div>
  )
}
