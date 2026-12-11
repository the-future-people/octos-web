// src/components/bm/filesBar.js
//
// What "For all files" and each file's own row mean together (11 Dec 2026).
// A row follows the bar for anything it hasn't been told otherwise: its print
// mode (as found, all B&W, all colour), its papers and its copies are null
// until changed on that row. So choosing in the bar changes every file that
// follows it, a row changed by hand keeps its own choice, and a file dropped
// before the price list had loaded still gets the bar's paper (a row once
// stuck at "Choose…" for colour while the bar said A4 Colour).

export const MODES = [['found', 'As found'], ['bw', 'All B&W'], ['colour', 'All colour']]

// Services priced by the page from a file: what a file can be printed on.
export const pageServices = services => services.filter(s =>
  s.is_active && !s.addon_only && s.requires_file_upload && (s.spec_template || []).some(f => f.key === 'pages'))
export const isColourService = s => !!s?.smart_defaults?.is_color || /colou?r/i.test(s?.name || '')

// The usual: A4, one side, black and white or colour.
function defaultServices(list) {
  const score = (s, colour) => (isColourService(s) === colour ? 4 : 0) + (/a4/i.test(s.name) ? 2 : 0)
    + (/both|2-sided|front and back|two/i.test(`${s.name} ${s.variant_label || ''}`) ? 0 : 1)
  const best = colour => [...list].sort((a, b) => score(b, colour) - score(a, colour))[0]
  const bw = best(false)
  const colour = best(true)
  return { bw: bw && !isColourService(bw) ? bw.id : null, colour: colour && isColourService(colour) ? colour.id : null }
}

export const ALL_START = { mode: 'found', bw: null, colour: null, copies: 1 }

// The bar as it stands: what was chosen, else the usual paper.
export function forAllOf(all, services) {
  const usual = defaultServices(pageServices(services))
  return { mode: all.mode || 'found', bw: all.bw ?? usual.bw, colour: all.colour ?? usual.colour, copies: all.copies || 1 }
}

// One file's settings: its own where changed, the bar's otherwise.
export function settingsOf(row, all) {
  return { mode: row.mode ?? all.mode, bw: row.bw ?? all.bw, colour: row.colour ?? all.colour, copies: row.copies ?? all.copies }
}
