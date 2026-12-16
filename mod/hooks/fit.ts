// What the band leaves out when it is short of room. Pieces go one at a time, least needed first:
// the report flag, the voice's name, the reply picker, the SayIt head, the panel button, the speed,
// the bar, the time. The bar narrows first of all, and goes only once it would be under half its
// width. The wordmark and the play controls always stay.

export type Piece = 'report' | 'voice' | 'picker' | 'sayit' | 'panel' | 'speed' | 'bar' | 'time'

/** The order pieces go in when room runs short. */
export const LEAVE_OUT_ORDER: readonly Piece[] = ['report', 'voice', 'picker', 'sayit', 'panel', 'speed', 'bar', 'time']

/**
 * The pieces left out, given the band's width (`room`, in cells; null before it is known: nothing
 * goes), the width the pieces that always stay need, and each optional piece's width (absent: not
 * drawn anyway).
 */
export function leftOut(room: number | null, kept: number, widths: Partial<Record<Piece, number>>): Set<Piece> {
  const out = new Set<Piece>()
  if (room === null) return out
  let need = kept + Object.values(widths).reduce((a, b) => a + (b ?? 0), 0)
  for (const piece of LEAVE_OUT_ORDER) {
    if (need <= room) break
    const w = widths[piece]
    if (w === undefined) continue
    out.add(piece)
    need -= w
  }
  return out
}
