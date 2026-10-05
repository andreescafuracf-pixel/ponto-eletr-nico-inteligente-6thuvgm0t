/**
 * Browser-based QR code decoding using jsQR or html5-qrcode fallback
 */

declare global {
  interface Window {
    Html5Qrcode?: any
    jsQR?: any
    QRious?: any
  }
}

let qrScriptLoaded = false
let qrLoadingPromise: Promise<boolean> | null = null

const JSQR_CDNS = [
  'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js',
  'https://unpkg.com/jsqr@1.4.0/dist/jsQR.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jsQR/1.4.0/jsQR.min.js',
]

export async function initQrScanner(): Promise<boolean> {
  if (typeof window !== 'undefined' && window.jsQR) {
    qrScriptLoaded = true
    return true
  }
  if (qrLoadingPromise) return qrLoadingPromise

  qrLoadingPromise = (async () => {
    if (window.jsQR) {
      qrScriptLoaded = true
      return true
    }

    for (const cdnUrl of JSQR_CDNS) {
      const loaded = await new Promise<boolean>((resolve) => {
        if (window.jsQR) {
          resolve(true)
          return
        }
        const script = document.createElement('script')
        script.src = cdnUrl
        script.async = true
        script.onload = () => {
          if (window.jsQR) {
            qrScriptLoaded = true
            resolve(true)
          } else {
            resolve(false)
          }
        }
        script.onerror = () => resolve(false)
        document.head.appendChild(script)
      })

      if (loaded || window.jsQR) {
        qrScriptLoaded = true
        return true
      }
    }

    console.warn('Falha ao carregar jsQR de todas as CDNs configuradas.')
    return false
  })()

  return qrLoadingPromise
}

export function isQrScannerReady(): boolean {
  return !!(typeof window !== 'undefined' && window.jsQR)
}
