import { useState } from 'react'
import { getHomeUsers, getServers, selectServer, triggerScan, type PlexServer } from '../api/client'
import type { HomeUser, Me } from '../api/types'
import { t } from '../i18n'
import { ProfilePicker } from './ProfilePicker'

// Neu laden statt Cache leeren: nach einem Wechsel darf nichts vom Vorgaenger sichtbar bleiben
const restart = () => window.location.assign('/')

export function AccountSwitch({ user }: { user: Me }) {
  const [profiles, setProfiles] = useState<HomeUser[] | null>(null)
  const [servers, setServers] = useState<PlexServer[] | null>(null)
  const [error, setError] = useState(false)
  const jwt = localStorage.getItem('pmmx_token') ?? ''

  const load = (action: () => Promise<void>) => {
    setError(false)
    action().catch(() => setError(true))
  }

  const pickServer = (s: PlexServer) => load(async () => {
    await selectServer(s.name, s.client_identifier)
    // die Bibliothek stammt vom alten Server
    if (user.full_access && s.name !== user.server_name) await triggerScan('full')
    restart()
  })

  return (
    <>
      {user.can_switch_profile && (
        <button className="btn btn-ghost" onClick={() => load(async () => {
          setServers(null)
          setProfiles(await getHomeUsers(jwt))
        })}>
          {t('acc.profile')}
        </button>
      )}
      {profiles && (
        <div>
          <ProfilePicker users={profiles} jwt={jwt} onDone={next => {
            localStorage.setItem('pmmx_token', next)
            restart()
          }} />
        </div>
      )}

      {!user.home_profile && (
        <button className="btn btn-ghost" onClick={() => load(async () => {
          setProfiles(null)
          setServers(await getServers())
        })}>
          {t('acc.server')}
        </button>
      )}
      {servers && (
        <div className="action-stack">
          {user.full_access && <div className="page-sub">{t('acc.scanHint')}</div>}
          {servers.map(s => (
            <button key={s.client_identifier} onClick={() => pickServer(s)}
              className={`btn ${s.name === user.server_name ? 'btn-primary' : 'btn-ghost'}`}>
              {s.name}
            </button>
          ))}
        </div>
      )}

      {error && <p role="alert" style={{ color: 'var(--danger)', fontSize: 13 }}>{t('req.error')}</p>}
    </>
  )
}
