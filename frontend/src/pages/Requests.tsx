import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Film, Tv } from 'lucide-react'
import { useState } from 'react'
import { createRequest, decideRequest, getRequests, searchTitles, withdrawRequest } from '../api/client'
import type { Me, SearchResult } from '../api/types'
import { AccountSwitch } from '../components/AccountSwitch'
import { ProviderLogos } from '../components/ProviderLogos'
import { dateLocale, t } from '../i18n'

const BADGE = { pending: 'upcoming', approved: 'streamable', declined: 'missing', available: 'present' } as const

function StateBadge({ status }: { status: NonNullable<SearchResult['status']> }) {
  return (
    <span className={`badge badge-${BADGE[status]}`}>
      {status === 'available' ? t('common.present') : t(`req.${status}`)}
    </span>
  )
}

function Row({ item, sub, extra, children }: {
  item: Omit<SearchResult, 'status'>; sub?: string; extra?: React.ReactNode; children: React.ReactNode
}) {
  const Icon = item.media_type === 'movie' ? Film : Tv
  return (
    <div className="card row">
      {item.poster_path
        ? <img src={`https://image.tmdb.org/t/p/w92${item.poster_path}`} alt="" width={46} height={69} loading="lazy" style={{ borderRadius: 6, objectFit: 'cover' }} />
        : <Icon size={46} />}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{item.title}</div>
        <div className="page-sub">
          {item.media_type === 'movie' ? t('common.movies') : t('common.series')}
          {item.year ? ` · ${item.year}` : ''}
          {sub ? ` · ${sub}` : ''}
        </div>
        {extra}
      </div>
      {children}
    </div>
  )
}

export function Requests({ user, onLogout }: { user: Me; onLogout: () => void }) {
  const qc = useQueryClient()
  const [input, setInput] = useState('')
  const [query, setQuery] = useState('')

  // Nutzer-ID im Key: nach einem Profilwechsel darf nichts vom Vorgaenger erscheinen
  const list = useQuery({ queryKey: ['requests', user.id], queryFn: getRequests })
  const search = useQuery({
    queryKey: ['request-search', user.id, query],
    queryFn: () => searchTitles(query, dateLocale),
    enabled: query.length >= 2,
  })

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['requests'] })
    qc.invalidateQueries({ queryKey: ['request-search'] })
  }
  const add = useMutation({
    mutationFn: (r: SearchResult) => createRequest(r.tmdb_id, r.media_type, dateLocale),
    onSettled: refresh,
  })
  const decide = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 'approved' | 'declined' }) => decideRequest(id, status),
    onSettled: refresh,
  })
  const withdraw = useMutation({ mutationFn: withdrawRequest, onSettled: refresh })

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">{t('req.title')}</h1>
        {!user.full_access && (
          <div className="chip-row">
            <AccountSwitch user={user} small />
            <button className="btn btn-ghost btn-danger btn-sm" onClick={onLogout}>{t('set.logout')}</button>
          </div>
        )}
      </div>

      <form className="row" style={{ marginBottom: 12 }} onSubmit={e => { e.preventDefault(); setQuery(input.trim()) }}>
        <input type="text" value={input} placeholder={t('req.search')} aria-label={t('req.search')}
          onChange={e => { setInput(e.target.value); if (!e.target.value) setQuery('') }} />
        <button className="btn btn-primary" disabled={input.trim().length < 2}>{t('req.go')}</button>
      </form>

      {(search.isError || list.isError || add.isError || decide.isError || withdraw.isError) && (
        <p style={{ color: 'var(--danger)', fontSize: 13 }}>{t('req.error')}</p>
      )}

      {query.length >= 2 && (
        <>
          {search.isLoading && <div className="loading-line">{t('common.loading')}</div>}
          {search.data?.length === 0 && <div className="loading-line">{t('req.none')}</div>}
          {search.data?.map(r => (
            <Row key={`${r.media_type}-${r.tmdb_id}`} item={r}>
              {r.status
                ? <StateBadge status={r.status} />
                : <button className="btn btn-primary btn-sm" disabled={add.isPending} onClick={() => add.mutate(r)}>
                    {t('req.request')}
                  </button>}
            </Row>
          ))}
          <div className="section-header">{t('req.title')}</div>
        </>
      )}

      {list.data?.length === 0 && <div className="loading-line">{t('req.empty')}</div>}
      {list.data?.map(r => (
        <Row key={r.id} item={r} sub={user.is_admin ? r.username : undefined}
          extra={r.streaming_services && (r.streaming_services.length
            ? <ProviderLogos services={r.streaming_services} />
            : <div className="page-sub">{t('lib.noStreaming')}</div>)}>
          <StateBadge status={r.status} />
          {r.mine && (r.status === 'pending' || r.status === 'approved') && (
            <button className="btn btn-ghost btn-sm" disabled={withdraw.isPending} onClick={() => withdraw.mutate(r.id)}>
              {t('req.withdraw')}
            </button>
          )}
          {user.is_admin && r.status !== 'available' && (
            <div className="chip-row">
              {r.status !== 'approved' && (
                <button className="btn btn-ghost btn-sm" onClick={() => decide.mutate({ id: r.id, status: 'approved' })}>
                  {t('req.approve')}
                </button>
              )}
              {r.status !== 'declined' && (
                <button className="btn btn-ghost btn-sm" onClick={() => decide.mutate({ id: r.id, status: 'declined' })}>
                  {t('req.decline')}
                </button>
              )}
            </div>
          )}
        </Row>
      ))}
    </div>
  )
}
