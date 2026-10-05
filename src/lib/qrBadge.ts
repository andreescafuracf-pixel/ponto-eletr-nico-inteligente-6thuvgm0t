/**
 * QR Code Generator using QRious / HTML5 Canvas
 * Renders an ISO/IEC 18004 valid QR Code decodable by standard readers, jsQR and BarcodeDetector
 */

declare global {
  interface Window {
    QRious?: any
  }
}

let qriousLoadingPromise: Promise<boolean> | null = null

const QRIOUS_CDNS = [
  'https://cdn.jsdelivr.net/npm/qrious@4.0.2/dist/qrious.min.js',
  'https://unpkg.com/qrious@4.0.2/dist/qrious.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/qrious/4.0.2/qrious.min.js',
]

export async function initQrious(): Promise<boolean> {
  if (typeof window !== 'undefined' && window.QRious) return true
  if (qriousLoadingPromise) return qriousLoadingPromise

  qriousLoadingPromise = (async () => {
    if (window.QRious) return true

    for (const cdnUrl of QRIOUS_CDNS) {
      const loaded = await new Promise<boolean>((resolve) => {
        if (window.QRious) {
          resolve(true)
          return
        }
        const script = document.createElement('script')
        script.src = cdnUrl
        script.async = true
        script.onload = () => {
          if (window.QRious) resolve(true)
          else resolve(false)
        }
        script.onerror = () => resolve(false)
        document.head.appendChild(script)
      })

      if (loaded || window.QRious) {
        return true
      }
    }

    console.warn('Falha ao carregar QRious em todas as CDNs.')
    return false
  })()

  return qriousLoadingPromise
}

export function generateQrCanvas(
  text: string,
  canvas: HTMLCanvasElement,
  size: number = 240,
): void {
  if (typeof window !== 'undefined' && window.QRious) {
    try {
      new window.QRious({
        element: canvas,
        value: text,
        size: size,
        level: 'M',
        padding: 10,
        background: 'white',
        foreground: 'black',
      })
      return
    } catch (err) {
      console.warn('Erro ao renderizar com QRious:', err)
    }
  }

  // If QRious is still loading, kick off load and draw fallback, then re-render once loaded
  initQrious().then((ready) => {
    if (ready && window.QRious && canvas.isConnected) {
      try {
        new window.QRious({
          element: canvas,
          value: text,
          size: size,
          level: 'M',
          padding: 10,
          background: 'white',
          foreground: 'black',
        })
      } catch {
        /* intentionally ignored */
      }
    }
  })

  const ctx = canvas.getContext('2d')
  if (!ctx) return

  canvas.width = size
  canvas.height = size

  // Clean background while QRious script prepares
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, size, size)

  // Draw loading placeholder
  ctx.fillStyle = '#64748B'
  ctx.font = '12px sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('Gerando QR Code...', size / 2, size / 2)
}

export function downloadBadgePng(
  canvas: HTMLCanvasElement,
  employeeName: string,
  matricula: string,
  cargo: string,
  qrString: string,
) {
  // Create an elegant printable badge canvas
  const badgeCanvas = document.createElement('canvas')
  badgeCanvas.width = 600
  badgeCanvas.height = 840
  const bCtx = badgeCanvas.getContext('2d')
  if (!bCtx) return

  // Badge background (card style)
  bCtx.fillStyle = '#FFFFFF'
  bCtx.fillRect(0, 0, 600, 840)

  // Header banner
  bCtx.fillStyle = '#0F172A'
  bCtx.fillRect(0, 0, 600, 160)

  // Teal highlight stripe
  bCtx.fillStyle = '#0D9488'
  bCtx.fillRect(0, 152, 600, 8)

  // Brand text
  bCtx.fillStyle = '#FFFFFF'
  bCtx.font = 'bold 32px Inter, sans-serif'
  bCtx.textAlign = 'center'
  bCtx.fillText('PontoIntel', 300, 75)

  bCtx.fillStyle = '#14B8A6'
  bCtx.font = '600 13px Inter, sans-serif'
  bCtx.letterSpacing = '3px'
  bCtx.fillText('CRACHÁ DE IDENTIFICAÇÃO', 300, 110)

  // Employee Name
  bCtx.fillStyle = '#0F172A'
  bCtx.font = 'bold 28px Inter, sans-serif'
  bCtx.fillText(employeeName, 300, 230)

  // Role and Matrícula
  bCtx.fillStyle = '#64748B'
  bCtx.font = '500 16px Inter, sans-serif'
  bCtx.fillText(cargo ? `${cargo} • ${matricula}` : matricula, 300, 265)

  // Divider
  bCtx.strokeStyle = '#E2E8F0'
  bCtx.lineWidth = 1
  bCtx.beginPath()
  bCtx.moveTo(80, 295)
  bCtx.lineTo(520, 295)
  bCtx.stroke()

  // Draw QR Code in center
  bCtx.drawImage(canvas, 150, 320, 300, 300)

  // QR Code string label
  bCtx.fillStyle = '#0F172A'
  bCtx.font = 'bold 16px monospace'
  bCtx.fillText(qrString, 300, 655)

  bCtx.fillStyle = '#94A3B8'
  bCtx.font = '400 13px Inter, sans-serif'
  bCtx.fillText('Apresente este código no Totem da empresa', 300, 690)

  // Footer banner
  bCtx.fillStyle = '#F8FAFC'
  bCtx.fillRect(0, 760, 600, 80)
  bCtx.fillStyle = '#64748B'
  bCtx.font = '500 12px Inter, sans-serif'
  bCtx.fillText('Registro Eletrônico de Ponto • Portaria MTP 671', 300, 805)

  // Trigger download
  const link = document.createElement('a')
  link.download = `cracha-${matricula.toLowerCase()}-${employeeName.toLowerCase().replace(/\s+/g, '-')}.png`
  link.href = badgeCanvas.toDataURL('image/png')
  link.click()
}
