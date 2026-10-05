/**
 * Face detection & embedding engine
 * Supports:
 * - Loading face-api weights (ssdMobilenetv1 / tinyFaceDetector / faceLandmark68Net / faceRecognitionNet)
 * - Computing 128-d embedding from video or image canvas
 * - Blink detection (eye aspect ratio EAR from 68 facial landmarks)
 * - Cosine similarity calculation (128-d or truncated from 1536)
 */

declare global {
  interface Window {
    faceapi?: any
  }
}

let faceApiLoaded = false
let faceApiLoadingPromise: Promise<boolean> | null = null

// CDN source for pre-built face-api.js bundle
const FACE_API_CDN = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.12/dist/face-api.js'
const MODELS_URL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.12/model'

export async function initFaceApi(): Promise<boolean> {
  if (faceApiLoaded && window.faceapi) return true
  if (faceApiLoadingPromise) return faceApiLoadingPromise

  faceApiLoadingPromise = (async () => {
    try {
      if (!window.faceapi) {
        // Dynamically load script if not present
        await new Promise<void>((res, rej) => {
          const script = document.createElement('script')
          script.src = FACE_API_CDN
          script.async = true
          script.onload = () => res()
          script.onerror = () => rej(new Error('Falha ao carregar face-api CDN'))
          document.head.appendChild(script)
        })
      }

      if (window.faceapi) {
        // Load tiny face detector and landmarks and recognition models
        await Promise.all([
          window.faceapi.nets.tinyFaceDetector.loadFromUri(MODELS_URL),
          window.faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODELS_URL),
          window.faceapi.nets.faceRecognitionNet.loadFromUri(MODELS_URL),
        ])
        faceApiLoaded = true
        return true
      } else {
        return false
      }
    } catch (err) {
      console.warn('face-api init notice:', err)
      return false
    }
  })()
  return faceApiLoadingPromise
}

export function isFaceApiReady(): boolean {
  return faceApiLoaded && !!window.faceapi
}

/**
 * Calculates Eye Aspect Ratio (EAR) from 6 eye landmarks:
 * p1..p6 where p1 and p4 are eye corners, p2,p3 are top, p5,p6 are bottom
 */
export function calculateEyeAspectRatio(eye: Array<{ x: number; y: number }>): number {
  if (!eye || eye.length < 6) return 0.3
  const d_vertical_1 = Math.hypot(eye[1].x - eye[5].x, eye[1].y - eye[5].y)
  const d_vertical_2 = Math.hypot(eye[2].x - eye[4].x, eye[2].y - eye[4].y)
  const d_horizontal = Math.hypot(eye[0].x - eye[3].x, eye[0].y - eye[3].y)
  if (d_horizontal === 0) return 0.3
  return (d_vertical_1 + d_vertical_2) / (2.0 * d_horizontal)
}

/**
 * Normalizes an embedding that may arrive as a JSON string, array, or object.
 * Parses strings, ensures numeric values, and can truncate trailing padding zeros
 * beyond standard 128 dimensions or preserve as needed.
 */
export function parseEmbedding(vec: unknown): number[] {
  if (!vec) return []

  let rawArray: unknown[] = []

  if (Array.isArray(vec)) {
    rawArray = vec
  } else if (typeof vec === 'string') {
    const trimmed = vec.trim()
    if (!trimmed || trimmed === '[]' || trimmed === '{}') return []
    try {
      const parsed = JSON.parse(trimmed)
      if (Array.isArray(parsed)) {
        rawArray = parsed
      } else if (parsed && typeof parsed === 'object') {
        rawArray = Object.values(parsed)
      }
    } catch {
      // If it's a comma-separated list like "0.1, -0.2, ..."
      if (trimmed.includes(',')) {
        rawArray = trimmed
          .replace(/[[\]]/g, '')
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean)
      }
    }
  } else if (typeof vec === 'object') {
    rawArray = Object.values(vec as Record<string, unknown>)
  }

  // Filter non-numeric and parse float
  const numeric: number[] = []
  for (let i = 0; i < rawArray.length; i++) {
    const num = Number(rawArray[i])
    numeric.push(Number.isFinite(num) ? num : 0)
  }

  // If vector is padded (e.g. 1536 dims padded with zeros after 128 dims),
  // we can keep the 128 core dims if the rest are all zeroes, or keep up to 128
  // when comparing with face-api.
  return numeric
}

/**
 * Cosine similarity between two vectors.
 * If either vector is 1536-long with trailing zero-padding, it is evaluated on the 128 descriptor dimensions.
 */
export function cosineSimilarity(vecA: number[] | unknown, vecB: number[] | unknown): number {
  const normAArr = Array.isArray(vecA) ? (vecA as number[]) : parseEmbedding(vecA)
  const normBArr = Array.isArray(vecB) ? (vecB as number[]) : parseEmbedding(vecB)

  if (!normAArr.length || !normBArr.length) return 0
  const len = Math.min(normAArr.length, normBArr.length, 128)
  if (len < 16) return 0

  let dotProduct = 0
  let normA = 0
  let normB = 0
  for (let i = 0; i < len; i++) {
    const a = normAArr[i] || 0
    const b = normBArr[i] || 0
    dotProduct += a * b
    normA += a * a
    normB += b * b
  }
  if (normA === 0 || normB === 0) return 0
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB))
}

/**
 * Checks if a stored embedding is a valid, non-zero biometric descriptor.
 * Accepts arrays or JSON strings, handles up to 1536 dims (evaluating core 128 dims).
 */
export function isValidEmbedding(vec?: unknown): boolean {
  if (!vec) return false
  const arr = Array.isArray(vec) ? (vec as number[]) : parseEmbedding(vec)
  if (!arr || arr.length < 16) return false
  const checkLen = Math.min(arr.length, 128)
  let sumSq = 0
  for (let i = 0; i < checkLen; i++) {
    const val = arr[i] || 0
    sumSq += val * val
  }
  return sumSq > 0.001
}

/**
 * Detect face and extract 128-d embedding from an HTMLVideoElement or HTMLCanvasElement
 */
export async function detectFaceAndDescriptor(
  input: HTMLVideoElement | HTMLCanvasElement,
): Promise<{
  box?: { x: number; y: number; width: number; height: number }
  descriptor?: number[]
  landmarks?: any
  leftEyeEar?: number
  rightEyeEar?: number
} | null> {
  if (!window.faceapi || !faceApiLoaded) {
    return null
  }

  try {
    const options = new window.faceapi.TinyFaceDetectorOptions({
      inputSize: 224,
      scoreThreshold: 0.5,
    })

    const detection = await window.faceapi
      .detectSingleFace(input, options)
      .withFaceLandmarks(true)
      .withFaceDescriptor()

    if (!detection) return null

    const box = detection.detection.box
    const desc = Array.from(detection.descriptor as Float32Array)
    const landmarks = detection.landmarks

    let leftEyeEar = 0.3
    let rightEyeEar = 0.3

    if (landmarks) {
      const leftEye = landmarks.getLeftEye()
      const rightEye = landmarks.getRightEye()
      leftEyeEar = calculateEyeAspectRatio(leftEye)
      rightEyeEar = calculateEyeAspectRatio(rightEye)
    }

    return {
      box: { x: box.x, y: box.y, width: box.width, height: box.height },
      descriptor: desc,
      landmarks,
      leftEyeEar,
      rightEyeEar,
    }
  } catch (err) {
    console.warn('Erro na detecção facial:', err)
    return null
  }
}
