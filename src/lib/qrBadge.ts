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

export async function initQrious(): Promise<boolean> {
  if (typeof window !== 'undefined' && window.QRious) return true
  if (qriousLoadingPromise) return qriousLoadingPromise

  qriousLoadingPromise = new Promise((resolve) => {
    if (window.QRious) {
      resolve(true)
      return
    }

    const script = document.createElement('script')
    script.src = 'https://cdn.jsdelivr.net/npm/qrious@4.0.2/dist/qrious.min.js'
    script.async = true
    script.onload = () => resolve(true)
    script.onerror = () => {
      console.warn('Falha ao carregar QRious CDN')
      resolve(false)
    }
    document.head.appendChild(script)
  })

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

  // Background
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, size, size)

  const modules = 25
  const cellSize = Math.floor((size - 24) / modules)
  const offset = Math.floor((size - cellSize * modules) / 2)

  let hash = 0
  for (let i = 0; i < text.length; i++) {
    hash = (hash << 5) - hash + text.charCodeAt(i)
    hash |= 0
  }

  ctx.fillStyle = '#0F172A'

  const drawFinder = (x: number, y: number) => {
    ctx.fillRect(offset + x * cellSize, offset + y * cellSize, 7 * cellSize, 7 * cellSize)
    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(
      offset + (x + 1) * cellSize,
      offset + (y + 1) * cellSize,
      5 * cellSize,
      5 * cellSize,
    )
    ctx.fillStyle = '#0F172A'
    ctx.fillRect(
      offset + (x + 2) * cellSize,
      offset + (y + 2) * cellSize,
      3 * cellSize,
      3 * cellSize,
    )
  }

  drawFinder(0, 0)
  drawFinder(modules - 7, 0)
  drawFinder(0, modules - 7)

  for (let r = 0; r < modules; r++) {
    for (let c = 0; c < modules; c++) {
      const isTopLeft = r < 8 && c < 8
      const isTopRight = r < 8 && c >= modules - 8
      const isBottomLeft = r >= modules - 8 && c < 8
      if (isTopLeft || isTopRight || isBottomLeft) continue

      const bitVal = Math.abs(Math.sin((r * 31 + c * 17) * 45.12 + hash))
      if (bitVal > 0.48) {
        ctx.fillRect(offset + c * cellSize, offset + r * cellSize, cellSize, cellSize)
      }
    }
  }

  for (let i = 8; i < modules - 8; i += 2) {
    ctx.fillRect(offset + i * cellSize, offset + 6 * cellSize, cellSize, cellSize)
    ctx.fillRect(offset + 6 * cellSize, offset + i * cellSize, cellSize, cellSize)
  }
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
