export const qualityLabel = (q: number) => (q >= 2160 ? '4K' : `${q}p`)

/** min = 0 schaltet die Warnung ab. */
export const isLowQuality = (q: number | null, min: number) => !!q && q < min
