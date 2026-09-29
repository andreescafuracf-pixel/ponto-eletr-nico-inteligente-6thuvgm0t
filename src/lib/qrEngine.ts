/**
 * Browser-based QR code decoding using jsQR or html5-qrcode fallback
 */

declare global {
  interface Window {
    Html5Qrcode?: any
    jsQR?: any
  }
}

let qrScriptLoaded = false

export async function initQrScanner(): Promise<boolean> {
  if (qrScriptLoaded && (window.Html5Qrcode || window.jsQR)) return true

  return new Promise((resolve) => {
    // Inject html5-qrcode
    const script = document.createElement('script')
    script.src = 'https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js'
    script.async = true
    script.onload = () => {
      qrScriptLoaded = true
      resolve(true)
    }
    script.onerror = () => {
      console.warn('Falha ao carregar html5-qrcode CDN')
      resolve(false)
    }
    document.head.appendChild(script)
  })
}
