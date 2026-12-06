import sharp from "sharp"

/**
 * Converts an uploaded logo (PNG/JPEG/SVG/WebP, any colours) into a fax-safe
 * image: pure black on white, trimmed to its ink, at a pixel size that maps to
 * ~300 dpi in the cover sheet's logo box.
 *
 * A fax is transmitted as a 1-bit image at ~200 dpi. Colour or grey logos are
 * thresholded by the sending fax engine, so light tints (lavender, sky blue,
 * lime green) vanish and mid tones break into speckle. Doing the threshold
 * ourselves — every visible, non-near-white pixel becomes solid black — gives
 * a predictable mark that looks identical on screen and on the receiving end.
 *
 * Logos often build their mark from touching shapes told apart only by colour
 * (Premier Health's four circles). Turned solid black those shapes would merge
 * into one blob, so where two clearly different colours meet, the lighter side
 * is cut back to leave a thin white gap (~0.9pt as printed).
 */

// Logo box on the cover sheet, in PDF points (72/in). Shared with cover-sheet.ts.
export const LOGO_BOX = { width: 252, height: 66 } // 3.5in x 0.92in

const TARGET_DPI = 300
const WORK_PX = 1500 // working resolution; small rasters are upscaled to this

// A pixel is ink when it is mostly opaque and not close to white. 0.86 keeps
// light brand tints (e.g. #c9a8e8 lavender, luminance ~0.72) as solid marks.
const INK_LUMINANCE_MAX = 0.86
const INK_ALPHA_MIN = 0.5
// Colours further apart than this (RGB distance) are treated as separate shapes.
const SEPARATE_COLOR_DIST = 48
const GAP_PT = 0.9

const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]

/** Size (in points) the logo will be drawn at inside LOGO_BOX. */
export function fitLogo(pxW: number, pxH: number): { width: number; height: number } {
  const scale = Math.min(LOGO_BOX.width / pxW, LOGO_BOX.height / pxH)
  return { width: pxW * scale, height: pxH * scale }
}

export async function toFaxSafeLogo(input: Uint8Array): Promise<Uint8Array | null> {
  try {
    const { data, info } = await sharp(Buffer.from(input), { density: 600 })
      .ensureAlpha()
      .resize({ width: WORK_PX, height: WORK_PX, fit: "inside", kernel: "lanczos3" })
      .raw()
      .toBuffer({ resolveWithObject: true })

    const { width, height } = info
    const n = width * height
    const ink = new Uint8Array(n)
    const lum = new Float32Array(n)
    let minX = width, minY = height, maxX = -1, maxY = -1
    for (let p = 0, i = 0; p < n; p++, i += 4) {
      const a = data[i + 3] / 255
      const l = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255
      lum[p] = l
      if (a >= INK_ALPHA_MIN && l <= INK_LUMINANCE_MAX) {
        ink[p] = 1
        const x = p % width, y = (p / width) | 0
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
    if (maxX < 0) return null // nothing visible

    const cropW = maxX - minX + 1
    const cropH = maxY - minY + 1

    // Gap radius in working pixels, from the size the logo will be printed at.
    const pxPerPt = cropW / fitLogo(cropW, cropH).width
    const r = Math.max(1, Math.round(GAP_PT * pxPerPt))
    const maxDist2 = SEPARATE_COLOR_DIST * SEPARATE_COLOR_DIST

    const mono = Buffer.alloc(n, 255)
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const p = y * width + x
        if (!ink[p]) continue
        let cut = false
        const i = p * 4
        for (const [dx, dy] of DIRS) {
          for (let d = 1; d <= r && !cut; d++) {
            const nx = x + dx * d, ny = y + dy * d
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) break
            const q = ny * width + nx
            if (!ink[q]) continue
            const j = q * 4
            const dr = data[i] - data[j], dg = data[i + 1] - data[j + 1], db = data[i + 2] - data[j + 2]
            if (dr * dr + dg * dg + db * db > maxDist2 && lum[p] > lum[q]) cut = true
          }
          if (cut) break
        }
        if (!cut) mono[p] = 0
      }
    }

    const drawn = fitLogo(cropW, cropH)
    const png = await sharp(mono, { raw: { width, height, channels: 1 } })
      .extract({ left: minX, top: minY, width: cropW, height: cropH })
      .resize({
        width: Math.round((drawn.width / 72) * TARGET_DPI),
        height: Math.round((drawn.height / 72) * TARGET_DPI),
        fit: "fill",
        kernel: "lanczos3",
      })
      // Re-threshold after resampling so edges stay hard black/white.
      .threshold(128)
      .png({ palette: true, colours: 2, compressionLevel: 9 })
      .toBuffer()
    return new Uint8Array(png)
  } catch {
    return null
  }
}
