import { AnimatePresence, motion } from 'framer-motion'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPlexPin, getHomeUsers, getMe, pollPlexPin, selectServer, type PlexServer as Server } from '../api/client'
import type { HomeUser } from '../api/types'
import { ProfilePicker } from '../components/ProfilePicker'
import { AuthScreen } from '../components/AuthScreen'
import { ServerList } from '../components/ServerList'
import { t } from '../i18n'

type Stage = 'idle' | 'waiting' | 'server_select' | 'profile' | 'done'

// Store JWT in localStorage immediately so req() can use it before onLogin() is called.
function storeJwt(jwt: string) {
  try { localStorage.setItem('pmmx_token', jwt) } catch { /* */ }
}

export function Login({ onLogin }: { onLogin: (jwt: string) => void }) {
  const [stage, setStage] = useState<Stage>('idle')
  const [authUrl, setAuthUrl] = useState('')
  const [servers, setServers] = useState<Server[]>([])
  const [pendingJwt, setPendingJwt] = useState('')
  const [error, setError] = useState('')
  const [profiles, setProfiles] = useState<HomeUser[]>([])
  const afterServer = useRef<() => void>(() => {})
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const startLogin = useCallback(async () => {
    setError('')
    setStage('waiting')
    try {
      const { pin_id, code, client_id, auth_url } = await createPlexPin()
      setAuthUrl(auth_url)

      // Poll every 2 s until the user has logged in on plex.tv
      pollRef.current = setInterval(async () => {
        try {
          const res = await pollPlexPin(pin_id, code, client_id)
          if (res.status === 'expired') {
            clearInterval(pollRef.current!)
            setStage('idle')
            setError(t('login.errExpired'))
            return
          }
          if (res.status !== 'authorized') return

          clearInterval(pollRef.current!)

          // Fix: store JWT in localStorage NOW so selectServer() can send it
          storeJwt(res.jwt)
          setPendingJwt(res.jwt)

          const srvList = res.servers
          // Der Besitzer kann das Geraet an ein Plex-Home-Profil weitergeben
          const next = async () => {
            // erst nach der Serverwahl steht fest, ob man dessen Besitzer ist
            const me = await getMe().catch(() => null)
            const home = me?.is_admin && me.full_access ? await getHomeUsers(res.jwt).catch(() => []) : []
            // nur fragen, wenn es etwas zu waehlen oder eine eigene PIN gibt
            if (home.length > 1 || home[0]?.protected) {
              // sonst waere man nach einem Neuladen ohne PIN angemeldet
              try { localStorage.removeItem('pmmx_token') } catch { /* */ }
              setProfiles(home)
              setStage('profile')
            } else onLogin(res.jwt)
          }

          if (srvList.length <= 1) {
            if (srvList[0]) await selectServer(srvList[0].name, srvList[0].client_identifier ?? '')
            next()
          } else {
            afterServer.current = next
            setServers(srvList)
            setStage('server_select')
          }
        } catch {
          // keep polling
        }
      }, 2000)
    } catch {
      setStage('idle')
      setError(t('login.errPin'))
    }
  }, [onLogin])

  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current) }, [])

  const handleServerSelect = async (server: Server) => {
    setError('')
    try {
      // JWT is already in localStorage (stored above), so selectServer() is authenticated
      await selectServer(server.name, server.client_identifier ?? '')
      afterServer.current()
    } catch {
      setError(t('login.errServer'))
    }
  }

  return (
    <AuthScreen>
        <AnimatePresence mode="wait">
          {stage === 'idle' && (
            <motion.div key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <button
                className="btn btn-primary"
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={startLogin}
              >
                {t('login.button')}
              </button>
            </motion.div>
          )}

          {stage === 'waiting' && (
            <motion.div key="waiting" style={{ minHeight: 250 }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              {authUrl ? (
                <>
                  <p style={{ fontSize: 14, color: 'var(--muted)', marginBottom: 16, lineHeight: 1.6 }}>
                    {t('login.hint')}<br />
                    {t('login.hint2')}
                  </p>
                  {/* Link statt window.open — vermeidet Popup-Blocker */}
                  <a
                    href={authUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary"
                    style={{ display: 'flex', width: '100%', justifyContent: 'center', marginBottom: 20 }}
                  >
                    {t('login.link')}
                  </a>
                  <div style={{ display: 'flex', justifyContent: 'center', gap: 6, marginBottom: 20 }}>
                    {[0, 1, 2].map(i => (
                      <motion.div
                        key={i}
                        style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--accent)' }}
                        animate={{ opacity: [0.3, 1, 0.3] }}
                        transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.3 }}
                      />
                    ))}
                  </div>
                  <p style={{ fontSize: 12, color: 'var(--muted)' }}>{t('login.waiting')}</p>
                </>
              ) : (
                <p style={{ color: 'var(--muted)', fontSize: 14 }}>{t('login.creatingPin')}</p>
              )}
              <button
                className="btn btn-ghost"
                style={{ marginTop: 16, width: '100%', justifyContent: 'center', fontSize: 13 }}
                onClick={() => { clearInterval(pollRef.current!); setStage('idle') }}
              >
                {t('login.cancel')}
              </button>
            </motion.div>
          )}

          {stage === 'server_select' && (
            <motion.div key="select" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <ServerList servers={servers} onSelect={handleServerSelect} />
            </motion.div>
          )}

          {stage === 'profile' && (
            <motion.div key="profile" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <ProfilePicker users={profiles} jwt={pendingJwt} onDone={onLogin} />
            </motion.div>
          )}
        </AnimatePresence>

        {error && (
          <p style={{ marginTop: 16, color: 'var(--danger)', fontSize: 13 }}>{error}</p>
        )}
    </AuthScreen>
  )
}
