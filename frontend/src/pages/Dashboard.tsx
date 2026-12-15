import { useEffect, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { AlertTriangle, Check, HardDrive, Loader2, Search, X } from 'lucide-react'
import { getLibraryMovies, getLibraryShows, getMissingAudio, getMissingEpisodes, getMissingMovies, getScanProgress, getScanStatus, getSettings, triggerScan } from '../api/client'
import type { Me, ScanProgress } from '../api/types'
import { dateLocale, t } from '../i18n'
import { isLowQuality, qualityLabel } from '../quality'

function ProgressBar({ value, total }: { value: number; total: number }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0
  return (
    <div style={{ background: 'var(--surface-alt, #222)', borderRadius: 4, height: 6, overflow: 'hidden', marginTop: 4 }}>
      <motion.div
        style={{ height: '100%', background: 'var(--accent)', borderRadius: 4 }}
        initial={{ width: 0 }}
        animate={{ width: `${pct}%` }}
        transition={{ ease: 'easeOut', duration: 0.3 }}
      />
    </div>
  )
}

function stageName(stage: ScanProgress['stage']) {
  const map: Record<ScanProgress['stage'], string> = {
    starting: t('dash.stage.starting'),
    plex: t('dash.stage.plex'),
    movies: t('dash.stage.movies'),
    series: t('dash.stage.series'),
    audio: t('dash.stage.audio'),
    availability: t('dash.stage.availability'),
    done: t('dash.stage.done'),
  }
  return map[stage] ?? stage
}

function ScanProgressCard({ progress }: { progress: ScanProgress }) {
  return (
    <motion.div
      className="card"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
    >
      <div style={{ fontWeight: 600, marginBottom: 10, color: 'var(--accent)', display: 'flex', alignItems: 'center', gap: 8 }}>
        <Loader2 size={15} className="icon-spin" /> {stageName(progress.stage)}
      </div>

      {/* immer beide Balken und die Titelzeile, damit die Karte waehrend des Scans nicht waechst */}
      <div style={{ marginBottom: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--muted)' }}>
          <span>{t('common.movies')}</span>
          <span>{progress.movies_checked} / {progress.movies_total}</span>
        </div>
        <ProgressBar value={progress.movies_checked} total={progress.movies_total} />
      </div>

      <div style={{ marginBottom: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--muted)' }}>
          <span>{t('common.series')}</span>
          <span>{progress.shows_checked} / {progress.shows_total}</span>
        </div>
        <ProgressBar value={progress.shows_checked} total={progress.shows_total} />
      </div>

      <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {progress.current_item || '\u00a0'}
      </div>
    </motion.div>
  )
}

export function Dashboard({ user }: { user: Me }) {
  const movies = useQuery({ queryKey: ['missing-movies'], queryFn: () => getMissingMovies() })
  const episodes = useQuery({ queryKey: ['missing-episodes'], queryFn: () => getMissingEpisodes() })
  const audio = useQuery({ queryKey: ['missing-audio'], queryFn: getMissingAudio })
  const scans = useQuery({ queryKey: ['scan-status'], queryFn: getScanStatus, refetchInterval: 5000 })

  const settings = useQuery({ queryKey: ['settings'], queryFn: getSettings })
  const minQuality = settings.data?.min_quality ?? 0
  const libMovies = useQuery({ queryKey: ['library-movies', 'all'], queryFn: () => getLibraryMovies(), enabled: minQuality > 0 })
  const libShows = useQuery({ queryKey: ['library-shows', 'all'], queryFn: () => getLibraryShows(), enabled: minQuality > 0 })
  const lowCards = minQuality === 0 ? [] : [
    { to: '/library?low=movies', label: t('dash.lowMovies', { q: qualityLabel(minQuality) }),
      value: libMovies.data?.filter(m => isLowQuality(m.quality, minQuality)).length ?? '–' },
    { to: '/library?low=shows', label: t('dash.lowShows', { q: qualityLabel(minQuality) }),
      value: libShows.data?.filter(s => isLowQuality(s.quality_min, minQuality)).length ?? '–' },
  ]

  const latestScan = scans.data?.[0]
  const isScanning = latestScan?.status === 'running'

  const progress = useQuery({
    queryKey: ['scan-progress'],
    queryFn: getScanProgress,
    refetchInterval: isScanning ? 1000 : false,
    enabled: isScanning,
  })

  const streamable = [
    ...(movies.data?.filter(m => m.status === 'streamable') ?? []),
    ...(episodes.data?.filter(e => e.status === 'streamable') ?? []),
  ].length

  // Nach Ende eines Scans alle Listen neu laden (Bibliothek, Fehlendes, Audio)
  const queryClient = useQueryClient()
  const wasScanning = useRef(false)
  useEffect(() => {
    if (wasScanning.current && !isScanning) queryClient.invalidateQueries()
    wasScanning.current = isScanning
  }, [isScanning, queryClient])

  const handleScan = async (type: 'full' | 'plex') => {
    await triggerScan(type)
    scans.refetch()
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">{t('dash.title')}</h1>
          {user.server_name && <div className="page-sub">{user.server_name}</div>}
        </div>
        {user.thumb && (
          <img src={user.thumb} alt="" style={{ width: 38, height: 38, borderRadius: '50%', objectFit: 'cover' }} />
        )}
      </div>

      {/* erst mit den Einstellungen steht fest, ob es 4 oder 6 Kacheln sind */}
      {settings.isLoading ? <div className="loading-line">{t('common.loading')}</div> : <>
      <div className="stat-grid" style={{ marginBottom: 14 }}>
        {[
          { label: t('dash.missingMovies'), value: movies.data?.filter(m => m.status !== 'upcoming').length ?? '–', accent: 'var(--danger)' },
          { label: t('dash.missingEpisodes'), value: episodes.data?.filter(e => e.status !== 'upcoming').length ?? '–', accent: 'var(--danger)' },
          { label: t('dash.upcoming'), value: (movies.data?.filter(m => m.status === 'upcoming').length ?? 0) + (episodes.data?.filter(e => e.status === 'upcoming').length ?? 0), accent: 'var(--warning)' },
          { label: t('dash.streamable'), value: streamable, accent: 'var(--streamable)' },
        ].map(stat => (
          <div key={stat.label} className="stat-card" style={{ ['--stat-color' as string]: stat.accent }}>
            <div className="stat-value">{stat.value}</div>
            <div className="stat-label">{stat.label}</div>
          </div>
        ))}
        {lowCards.map(card => (
          <Link key={card.to} to={card.to} className="stat-card"
            style={{ ['--stat-color' as string]: 'var(--warning)', textDecoration: 'none', color: 'inherit' }}>
            <div className="stat-value">{card.value}</div>
            <div className="stat-label">{card.label}</div>
          </Link>
        ))}
      </div>

      <div className="dash-grid">
      <div className="card">
      <div className="action-stack">
      <button
        className="btn btn-primary"
        onClick={() => handleScan('full')}
        disabled={isScanning}
      >
        {isScanning
          ? <><Loader2 size={15} className="icon-spin" /> {t('dash.scanRunning')}</>
          : <><Search size={15} /> {t('dash.scanStart')}</>}
      </button>

      <button
        className="btn btn-ghost"
        onClick={() => handleScan('plex')}
        disabled={isScanning}
        title={t('dash.rescanTitle')}
      >
        <HardDrive size={15} /> {t('dash.rescanPlex')}
      </button>
      </div>

      {latestScan && (
        <div style={{ fontSize: 12, color: 'var(--muted)', textAlign: 'center', marginTop: 14 }}>
          {t('dash.lastScan')} {latestScan.started_at ? new Date(latestScan.started_at).toLocaleString(dateLocale) : '–'}
          {' · '}
          <span style={{ color: latestScan.status === 'completed' ? 'var(--success)' : latestScan.status === 'failed' ? 'var(--danger)' : 'var(--muted)' }}>
            {latestScan.status === 'completed'
              ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Check size={12} /> {t('dash.scanDone')}</span>
              : latestScan.status === 'failed'
              ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><X size={12} /> {t('dash.scanFailed')}</span>
              : <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Loader2 size={12} className="icon-spin" /> {t('dash.scanRunningShort')}</span>}
          </span>
        </div>
      )}
      </div>

      <div>
      {isScanning && progress.data && (
        <ScanProgressCard progress={progress.data} />
      )}

      {audio.data && audio.data.length > 0 && (
        <div className="card">
          <span style={{ color: 'var(--warning)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6, marginRight: 6 }}>
            <AlertTriangle size={14} /> {t('dash.filesCount', { n: audio.data.length })}
          </span>
          <span style={{ color: 'var(--muted)', fontSize: 13 }}>{t('dash.withMissingLangs')}</span>
        </div>
      )}
      </div>
      </div>
      </>}
    </div>
  )
}
