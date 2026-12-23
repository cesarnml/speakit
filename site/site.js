// Shared by index.html and docs.html.

// ── The SpeakIt mark, drawn inline so its wave can move ──
const BUBBLE = 'M12 9h40a8 8 0 0 1 8 8v22a8 8 0 0 1-8 8H29l-11 9v-9h-6a8 8 0 0 1-8-8V17a8 8 0 0 1 8-8z'
let mkN = 0
document.querySelectorAll('.mk').forEach(el => {
  const id = 'mkc' + (++mkN), mode = el.dataset.mode
  const off = mode === 'off', ink = mode === 'ink', filled = mode !== 'hover' && !ink
  const color = off ? '#5E5E5E' : ink ? 'currentColor' : '#13A08F', line = filled ? (off ? '#B8B8B8' : '#FFFFFF') : color
  const bubble = filled
    ? `<path d="${BUBBLE}" fill="${color}"/>`
    : `<path d="${BUBBLE}" fill="none" stroke="${color}" stroke-width="5" stroke-linejoin="round"/>`
  const wave = off
    ? `<path d="M16 28h32" stroke="${line}" stroke-width="5" stroke-linecap="round"/>`
    : `<g clip-path="url(#${id})"><path class="wv" d="M-2 28q4.25-8 8.5 0t8.5 0t8.5 0t8.5 0t8.5 0t8.5 0t8.5 0" fill="none" stroke="${line}" stroke-width="5" stroke-linecap="round"/></g>`
  el.innerHTML = `<svg viewBox="0 0 64 64" aria-hidden="true"><defs><clipPath id="${id}"><rect x="12.5" y="16" width="39" height="24" rx="4"/></clipPath></defs>${bubble}${wave}</svg>`
})

// ── One clip plays at a time ──
let clip = null
function setClip(a) { clip = a }
function stopClip() {
  if (!clip) return
  const a = clip
  clip = null
  a.pause()
  a.onended?.()
}
document.querySelectorAll('[data-clip]').forEach(b => b.addEventListener('click', () => {
  const again = b.getAttribute('aria-pressed') === 'true'
  stopClip()
  if (again) return // a second click stops it
  const a = new Audio(b.dataset.clip)
  setClip(a)
  b.setAttribute('aria-pressed', 'true')
  a.onended = () => { b.setAttribute('aria-pressed', 'false'); if (clip === a) clip = null }
  a.play().catch(() => a.onended())
}))

// ── Copy buttons ──
document.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied' }
  catch { b.textContent = 'Select and copy' }
  setTimeout(() => (b.textContent = 'Copy'), 1600)
}))

// ── Vercel Web Analytics: cookieless page counts. Skipped on the GitHub Pages copy, which has no such script. ──
if (location.hostname.endsWith('.vercel.app')) {
  const s = document.createElement('script')
  s.defer = true
  s.src = '/_vercel/insights/script.js'
  document.head.append(s)
}
