import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export const pct = (v: number, digits = 1) => `${(v * 100).toFixed(digits)}%`
export const signedPct = (v: number, digits = 1) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(digits)}%`
/** Difference between two shares, in percentage points: 0.12 -> "+12.0 pts". */
export const signedPts = (v: number, digits = 1) => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(digits)} pts`
export const day = (d: number) => `Day ${String(d).padStart(2, '0')}`

/** A link only when it is http(s); anything else, such as a javascript: URL from crafted saved data, gives undefined. */
export const safeUrl = (url: string | undefined) => (url && /^https?:\/\//i.test(url) ? url : undefined)
