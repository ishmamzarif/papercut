const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
export const MOD = mac ? '⌘' : 'Ctrl'
export const isMod = (e: KeyboardEvent | React.KeyboardEvent) => (mac ? e.metaKey : e.ctrlKey)

/** Shortcuts while reading. */
export const SHORTCUTS: [string[], string][] = [
  [[`${MOD} F`], 'Search in the document'],
  [['←', '→'], 'Previous or next page'],
  [['G'], 'Go to a page'],
  [['+', '−', '0'], 'Zoom in, zoom out, fit the width'],
  [['F'], 'Full screen'],
  [['H', 'U', 'S', 'C'], 'Highlight, underline, strike through or comment on the selected text'],
  [['N'], 'Place a sticky note'],
  [['D'], 'Draw'],
  [['['], 'Previous note'],
  [[']'], 'Next note'],
  [['Delete'], 'Delete the selected note'],
  [[`${MOD} Z`, `${MOD} Shift Z`], 'Undo or redo a change to notes'],
  [['Esc'], 'Put the tool away'],
]

export const isTyping = (e: Event) => {
  const t = e.target as HTMLElement | null
  return !!t?.closest?.('input, textarea, select, [contenteditable="true"], dialog')
}
