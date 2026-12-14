import type { PlexServer } from '../api/client'
import { t } from '../i18n'

export function ServerList({ servers, onSelect }: { servers: PlexServer[]; onSelect: (s: PlexServer) => void }) {
  return (
    <>
      <p style={{ marginBottom: 14, color: 'var(--muted)', fontSize: 14 }}>{t('login.selectServer')}</p>
      {servers.map(s => (
        <button
          key={s.client_identifier}
          className="btn btn-ghost"
          style={{ width: '100%', justifyContent: 'space-between', marginBottom: 8 }}
          onClick={() => onSelect(s)}
        >
          <span>{s.name}</span>
          {s.owned && <span style={{ fontSize: 11, color: 'var(--success)' }}>{t('login.owned')}</span>}
        </button>
      ))}
    </>
  )
}
