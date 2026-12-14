import { useState } from 'react'
import { switchHomeUser } from '../api/client'
import type { HomeUser } from '../api/types'
import { t } from '../i18n'

const PIN_LENGTH = 4

// Profilwahl wie in Plex: Name antippen, bei geschuetzten Profilen vier Ziffern, Absenden automatisch
export function ProfilePicker({ users, jwt, onDone }: {
  users: HomeUser[]; jwt: string; onDone: (jwt: string) => void
}) {
  const [profile, setProfile] = useState<HomeUser | null>(null)
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const name = (u: HomeUser) => (u.self ? t('login.me') : u.name)

  const pick = async (user: HomeUser, userPin: string) => {
    setError('')
    setBusy(true)
    try {
      onDone((await switchHomeUser(jwt, user.id, userPin)).jwt)
    } catch (e) {
      setError(t(String(e).includes('429') ? 'login.errLocked' : 'login.errProfile'))
      setPin('')
      setBusy(false)
    }
  }

  const type = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, PIN_LENGTH)
    setPin(digits)
    if (digits.length === PIN_LENGTH) pick(profile!, digits)
  }

  return (
    <>
      <p style={{ marginBottom: 14, color: 'var(--muted)', fontSize: 14, textAlign: 'center' }}>
        {profile ? t('login.pinFor', { name: profile.self ? profile.name : name(profile) }) : t('login.who')}
      </p>
      {profile ? (
        <>
          <div className="pin">
            {/* readOnly statt disabled: so bleibt der Fokus nach einer falschen PIN im Feld */}
            <input type="password" inputMode="numeric" autoComplete="off" autoFocus readOnly={busy}
              aria-label={t('login.pinFor', { name: profile.name })}
              value={pin} onChange={e => type(e.target.value)} />
            {Array.from({ length: PIN_LENGTH }, (_, i) => (
              <span key={i} aria-hidden className={`pin-box${i === pin.length ? ' active' : ''}`}>
                {i < pin.length ? '•' : ''}
              </span>
            ))}
          </div>
          <button type="button" className="btn btn-ghost btn-block" style={{ justifyContent: 'center' }}
            onClick={() => { setProfile(null); setPin(''); setError('') }}>
            {t('login.cancel')}
          </button>
        </>
      ) : (
        users.map(u => (
          <button key={u.id} className={`btn ${u.self ? 'btn-primary' : 'btn-ghost'} btn-block`} disabled={busy}
            style={{ justifyContent: 'center', marginBottom: 8 }}
            onClick={() => (u.protected ? setProfile(u) : pick(u, ''))}>
            {name(u)}
          </button>
        ))
      )}
      {error && <p role="alert" style={{ marginTop: 12, color: 'var(--danger)', fontSize: 13, textAlign: 'center' }}>{error}</p>}
    </>
  )
}
