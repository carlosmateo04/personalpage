'use client'

import { useEffect } from 'react'

/** Lets the installed app open without a connection. */
export function InstallSupport() {
  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator)
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // The app works without it. It only will not open offline.
      })
  }, [])
  return null
}
