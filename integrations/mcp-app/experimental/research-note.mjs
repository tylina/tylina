// Reproducible host-supplied example. This is test data, not retrieved research.
export const initialNote = `= Synthetic research note
For constant velocity, distance is $d = v t$.

Reference: #link("https://example.org/research-note")[Synthetic citation].

Manual observation: pending.
`
export const manualNote = initialNote.replace('pending.', 'recorded.')
export const updatedNote = manualNote.replace('recorded.', 'verified.')
const explanation = '\nHere, $v$ denotes velocity and $t$ denotes elapsed time.\n'
export function proposeNote(source) {
  return source === manualNote || source === updatedNote ? source + explanation : null
}
export const allowedNotes = [initialNote, manualNote, updatedNote, proposeNote(manualNote), proposeNote(updatedNote)]
