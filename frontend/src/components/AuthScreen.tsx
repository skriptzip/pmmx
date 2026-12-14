import { motion } from 'framer-motion'
import { t } from '../i18n'

// Die Karte der Anmeldung, auch fuer Profil- und Serverwechsel
export function AuthScreen({ children }: { children: React.ReactNode }) {
  return (
    <div style={{
      minHeight: '100dvh',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24,
    }}>
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        style={{
          width: '100%',
          maxWidth: 360,
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 16,
          padding: 32,
          textAlign: 'center',
        }}
      >
        <div style={{ marginBottom: 12 }}>
          <img src="/icon.svg" alt="" width={72} height={72} style={{ borderRadius: 16 }} />
        </div>
        <h1 style={{ fontSize: 24, fontWeight: 700, marginBottom: 6 }}>pmmx</h1>
        <p style={{ color: 'var(--muted)', fontSize: 14, marginBottom: 28 }}>
          {t('login.subtitle')}
        </p>
        {children}
      </motion.div>
    </div>
  )
}
