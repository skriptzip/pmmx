import type { HomeUser, MediaRequest, SearchResult, LibraryMovie, LibraryShow, Me, MissingAudio, MissingEpisode, MissingMovie, ScanProgress, ScanRun, Status, UserSettings } from './types'

import { apiBase } from './server'

function getToken(): string | null {
  return localStorage.getItem('pmmx_token')
}

async function req<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken()
  const res = await fetch(`${apiBase()}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`${res.status}: ${text}`)
  }
  return res.json() as Promise<T>
}

// Auth
export const createPlexPin = () =>
  req<{ pin_id: number; code: string; client_id: string; auth_url: string }>('/auth/plex/pin', { method: 'POST' })

export interface PlexServer {
  name: string
  owned: boolean
  client_identifier: string
}

export const pollPlexPin = (pinId: number, code: string, clientId: string) =>
  req<{ status: 'pending' } | { status: 'authorized'; jwt: string; servers: PlexServer[] } | { status: 'expired' }>(
    `/auth/plex/poll/${pinId}?code=${encodeURIComponent(code)}&client_id=${encodeURIComponent(clientId)}`
  )

export const selectServer = (server_name: string, server_client_id: string) =>
  req('/auth/plex/server', {
    method: 'PATCH',
    body: JSON.stringify({ server_name, server_client_id }),
  })

export const getServers = () => req<PlexServer[]>('/auth/servers')

export const getMe = () => req<Me>('/auth/me')

// Missing
export const getMissingMovies = (status: Status | 'all' = 'all') =>
  req<MissingMovie[]>(`/missing/movies?status=${status}`)

export const getMissingEpisodes = (status: Status | 'all' = 'all', showId?: number) =>
  req<MissingEpisode[]>(`/missing/episodes?status=${status}${showId ? `&show_tmdb_id=${showId}` : ''}`)

export const getMissingAudio = () => req<MissingAudio[]>('/missing/audio')

// Library
export const getLibraryMovies = (status = 'all') =>
  req<LibraryMovie[]>(`/library/movies?status=${status}`)

export const getLibraryShows = (status = 'all') =>
  req<LibraryShow[]>(`/library/shows?status=${status}`)

// Scan
export const triggerScan = (scan_type: 'full' | 'availability' | 'plex' = 'full') =>
  req('/scan/trigger', { method: 'POST', body: JSON.stringify({ scan_type }) })

// Re-checks one show against Plex only; TMDb data comes from the cache unless refreshTmdb is set
export const refreshShow = (tmdbId: number, refreshTmdb = false) =>
  req<LibraryShow>(`/scan/show/${tmdbId}?refresh_tmdb=${refreshTmdb}`, { method: 'POST' })

export const getScanStatus = () => req<ScanRun[]>('/scan/status')

export const getScanProgress = () => req<ScanProgress | null>('/scan/progress')

// Settings
export const getSettings = () => req<UserSettings>('/settings')

export const updateSettings = (settings: Partial<UserSettings> & { notification_config?: Record<string, string | undefined> }) =>
  req('/settings', { method: 'PUT', body: JSON.stringify(settings) })

// Plex Home. Waehrend der Profilwahl liegt das Token nicht im Speicher, deshalb wird es mitgegeben.
const bearer = (jwt: string) => ({ Authorization: `Bearer ${jwt}` })

export const getHomeUsers = (jwt: string) => req<HomeUser[]>('/auth/home/users', { headers: bearer(jwt) })

export const switchHomeUser = (jwt: string, id: number, pin: string) =>
  req<{ jwt: string }>('/auth/home/switch', { method: 'POST', body: JSON.stringify({ id, pin }), headers: bearer(jwt) })

// Requests
export const searchTitles = (q: string, lang: string) =>
  req<SearchResult[]>(`/requests/search?q=${encodeURIComponent(q)}&lang=${lang}`)

export const getRequests = () => req<MediaRequest[]>('/requests')

export const createRequest = (tmdb_id: number, media_type: 'movie' | 'tv', lang: string) =>
  req(`/requests?lang=${lang}`, { method: 'POST', body: JSON.stringify({ tmdb_id, media_type }) })

export const withdrawRequest = (id: number) => req(`/requests/${id}`, { method: 'DELETE' })

export const decideRequest = (id: number, status: 'approved' | 'declined') =>
  req(`/requests/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) })
