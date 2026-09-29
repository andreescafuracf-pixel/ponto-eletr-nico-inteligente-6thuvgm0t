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

const JSQR_CDN = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js'

export async function initQrScanner(): Promise<boolean> {
  if (qrScriptLoaded && window.jsQR) return true
  if (qrLoadingPromise) return qrLoadingPromise

  qrLoadingPromise = new Promise((resolve) => {
    if (window.jsQR) {
      qrScriptLoaded = true
      resolve(true)
      return
    }

    const script = document.createElement('script')
    script.src = JSQR_CDN
    script.async = true
    script.onload = () => {
      qrScriptLoaded = true
      resolve(true)
    }
    script.onerror = () => {
      console.warn('Falha ao carregar jsQR CDN')
      resolve(false)
    }
    document.head.appendChild(script)
  })

  return qrLoadingPromise
}

export function isQrScannerReady(): boolean {
  return qrScriptLoaded && !!window.jsQR
}
