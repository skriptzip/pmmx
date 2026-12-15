import { useState } from 'react'
import { createPortal } from 'react-dom'
import { getHomeUsers, getServers, selectServer, triggerScan, type PlexServer } from '../api/client'
import type { HomeUser, Me } from '../api/types'
import { t } from '../i18n'
import { AuthScreen } from './AuthScreen'
import { ProfilePicker } from './ProfilePicker'
import { ServerList } from './ServerList'

// Neu laden statt Cache leeren: nach einem Wechsel darf nichts vom Vorgaenger sichtbar bleiben
const restart = () => window.location.assign('/')

export function AccountSwitch({ user, small }: { user: Me; small?: boolean }) {
  const button = `btn btn-ghost${small ? ' btn-sm' : ''}`
  const [profiles, setProfiles] = useState<HomeUser[] | null>(null)
  const [servers, setServers] = useState<PlexServer[] | null>(null)
  const [error, setError] = useState(false)
  const jwt = localStorage.getItem('pmmx_token') ?? ''

  const load = (action: () => Promise<void>) => {
    setError(false)
    action().catch(() => setError(true))
  }

  const close = () => { setProfiles(null); setServers(null); setError(false) }

  const pickServer = (s: PlexServer) => load(async () => {
    await selectServer(s.name, s.client_identifier)
    // die Bibliothek stammt vom alten Server
    if (user.full_access && s.name !== user.server_name) await triggerScan('full')
    restart()
  })

  const failed = error && <p role="alert" style={{ color: 'var(--danger)', fontSize: 13, marginTop: 12 }}>{t('req.error')}</p>

  return (
    <>
      {user.can_switch_profile && (
        <button className={button} onClick={() => load(async () => setProfiles(await getHomeUsers(jwt)))}>
          {t('acc.profile')}
        </button>
      )}
      {!user.home_profile && (
        <button className={button} onClick={() => load(async () => setServers(await getServers()))}>
          {t('acc.server')}
        </button>
      )}

      {(profiles || servers) ? createPortal(
        <dialog className="auth-dialog" ref={d => { if (d && !d.open) d.showModal() }} onClose={close}>
          <AuthScreen>
            {profiles && (
              <ProfilePicker users={profiles} jwt={jwt} onDone={next => {
                localStorage.setItem('pmmx_token', next)
                restart()
              }} />
            )}
            {servers && (
              <>
                <ServerList servers={servers} onSelect={pickServer} />
                {user.full_access && <div className="page-sub">{t('acc.scanHint')}</div>}
              </>
            )}
            {failed}
            <button className="btn btn-ghost btn-block" style={{ justifyContent: 'center', marginTop: 16 }} onClick={close}>
              {t('login.cancel')}
            </button>
          </AuthScreen>
        </dialog>,
        document.body,
      ) : failed}
    </>
  )
}
