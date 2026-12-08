/**
 * Thank-you props for Longlight Supporters (persist/supporter.ts): a wall
 * calendar on the pier between the window and the door, a round "Thank you"
 * sticker on the window glass, and a brass service bell on the counter.
 * Looks only. They are real-time objects on top of the baked shop (the bake
 * stays the same for everyone), built from code and canvas textures, so
 * nothing new is downloaded. Positions are in the bake's coordinates
 * (bake/layout.json: counter top 0.94, front wall's inner face at z 4.0).
 */
import * as THREE from 'three'

const CLAY = '#D97757'
const PURPLE = '#7B3FC4'
const SLATE = '#141413'
const IVORY = '#FAF9F5'
const LILAC = '#B48CE8'
const FONT = "'Space Grotesk', system-ui, sans-serif"

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')
  if (g) draw(g)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/** A December page: a canal at dusk over the month's grid, "Longlight Interactive" on the strip. */
function calendarTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 384, (g) => {
    g.fillStyle = IVORY
    g.fillRect(0, 0, 256, 384)
    // the picture: a dusk sky over a row of roofs and the canal
    const sky = g.createLinearGradient(0, 18, 0, 170)
    sky.addColorStop(0, '#3b2a6e')
    sky.addColorStop(0.55, PURPLE)
    sky.addColorStop(1, CLAY)
    g.fillStyle = sky
    g.fillRect(14, 18, 228, 152)
    g.fillStyle = SLATE
    const roofs = [0, 30, 22, 40, 18, 34, 26, 44, 20, 36, 24]
    g.beginPath()
    g.moveTo(14, 170)
    roofs.forEach((h, i) => {
      const x = 14 + (i * 228) / (roofs.length - 1)
      g.lineTo(x, 132 - h)
      g.lineTo(x + 228 / (roofs.length - 1) - 4, 132 - h)
    })
    g.lineTo(242, 170)
    g.closePath()
    g.fill()
    g.fillStyle = '#e8b56a'
    for (let i = 0; i < 14; i++) g.fillRect(24 + ((i * 53) % 210), 108 + ((i * 17) % 18), 4, 5)
    g.fillStyle = '#2a2350'
    g.fillRect(14, 150, 228, 20)
    g.fillStyle = 'rgba(232,181,106,0.5)'
    for (let i = 0; i < 6; i++) g.fillRect(30 + i * 36, 158 + (i % 2) * 4, 18, 2)
    // the strip
    g.fillStyle = SLATE
    g.font = `700 17px ${FONT}`
    g.textAlign = 'center'
    g.fillText('LONGLIGHT INTERACTIVE', 128, 196)
    g.fillStyle = CLAY
    g.font = `700 22px ${FONT}`
    g.fillText('ДЕКАБРЬ · December', 128, 224)
    // the grid: seven columns, five rows
    g.font = `500 14px ${FONT}`
    for (let d = 1; d <= 31; d++) {
      const cell = d + 1 // the month starts on a Tuesday
      const col = cell % 7
      const row = Math.floor(cell / 7)
      g.fillStyle = col === 0 ? CLAY : SLATE
      g.fillText(String(d), 28 + col * 33.3, 254 + row * 25)
    }
    // a lilac star on the solstice, circled in pencil
    g.strokeStyle = LILAC
    g.lineWidth = 2.5
    g.beginPath()
    g.arc(28 + 2 * 33.3 + 1, 254 + 3 * 25 - 5, 12, 0, Math.PI * 2)
    g.stroke()
  })
}

/** A round window sticker: "Спасибо! Thank you" and a star, Longlight Supporter round the rim. */
function stickerTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, (g) => {
    g.clearRect(0, 0, 256, 256)
    g.fillStyle = PURPLE
    g.beginPath()
    g.arc(128, 128, 124, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = IVORY
    g.lineWidth = 5
    g.beginPath()
    g.arc(128, 128, 110, 0, Math.PI * 2)
    g.stroke()
    g.fillStyle = CLAY
    g.beginPath()
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5
      const r = i % 2 ? 13 : 30
      g.lineTo(128 + Math.cos(a) * r, 78 + Math.sin(a) * r)
    }
    g.closePath()
    g.fill()
    g.fillStyle = IVORY
    g.textAlign = 'center'
    g.font = `700 34px ${FONT}`
    g.fillText('Спасибо!', 128, 148)
    g.font = `700 26px ${FONT}`
    g.fillText('Thank you', 128, 180)
    g.font = `500 15px ${FONT}`
    g.fillStyle = LILAC
    g.fillText('LONGLIGHT SUPPORTER', 128, 212)
  })
}

/** A classic brass service bell: dark base, brass dome, plunger. Origin on the counter top. */
function bell(): THREE.Group {
  const grp = new THREE.Group()
  const brass = new THREE.MeshStandardMaterial({ color: '#c9a24a', roughness: 0.22, metalness: 1 })
  const base = new THREE.MeshStandardMaterial({ color: '#1b1612', roughness: 0.4, metalness: 0.2 })
  const lathe = (pts: [number, number][], mat: THREE.Material): THREE.Mesh =>
    new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 40), mat)
  grp.add(lathe([[0, 0], [0.041, 0], [0.044, 0.003], [0.044, 0.010], [0.040, 0.013], [0, 0.013]], base))
  const dome: [number, number][] = [[0.0385, 0.012]]
  for (let i = 0; i <= 16; i++) {
    const a = (i / 16) * (Math.PI / 2)
    dome.push([Math.max(0.0005, 0.037 * Math.cos(a) ** 0.85), 0.013 + 0.03 * Math.sin(a)])
  }
  grp.add(lathe(dome, brass))
  grp.add(lathe([[0.003, 0.042], [0.0026, 0.05], [0.003, 0.054]], brass))
  grp.add(lathe([[0, 0.052], [0.0075, 0.052], [0.009, 0.054], [0.0086, 0.057], [0.006, 0.059], [0, 0.0595]], brass))
  return grp
}

export function buildSupporterProps(): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group()
  group.name = 'supporter-props'
  const textures: THREE.Texture[] = []

  // Calendar: on the pier between the window and the door (x 0.5..1.1), hung on a brass pin.
  const calTex = calendarTexture()
  textures.push(calTex)
  const cal = new THREE.Mesh(
    new THREE.PlaneGeometry(0.34, 0.51),
    new THREE.MeshStandardMaterial({ map: calTex, roughness: 0.85 }),
  )
  cal.position.set(0.8, 2.05, 3.985)
  cal.rotation.y = Math.PI // face into the shop
  group.add(cal)

  // Sticker: low on the window glass by the pier, printed to read from inside.
  const stTex = stickerTexture()
  textures.push(stTex)
  const sticker = new THREE.Mesh(
    new THREE.CircleGeometry(0.11, 48),
    new THREE.MeshStandardMaterial({ map: stTex, roughness: 0.6, transparent: true, alphaTest: 0.5 }),
  )
  sticker.position.set(0.2, 1.12, 3.955)
  sticker.rotation.y = Math.PI
  group.add(sticker)

  // Bell: on the counter top, just right of the mat as the player sees it.
  const b = bell()
  b.position.set(-0.335, 0.945, -2.05) // clear of the biggest item on the mat (MAT_MAX 0.42 m)
  group.add(b)

  return {
    group,
    dispose() {
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose()
          ;(o.material as THREE.Material).dispose()
        }
      })
      for (const t of textures) t.dispose()
    },
  }
}
