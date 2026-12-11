// src/components/bm/FromFiles.jsx
//
// A job or an invoice from a folder of files (10 Dec 2026, Khofi's flash
// drive). The counter drops the files, or the whole folder, and Octos counts
// each one: every page as it prints, and which pages are in colour. One row
// a file. "For all files" sets how they print (as found, all black and
// white, all colour), the papers and the copies at once; any row can then be
// changed on its own (filesBar.js: a row follows the bar until changed).
//
// The counting and the prices are the server's (jobs/files/count/ and
// jobs/files/quote/). Pages can't be typed, except for Excel, whose pages
// Octos can't know. The rows live in New Job, so they stay while another
// item (binding, lamination) is added.

import { useRef, useState } from 'react'
import client from '../../api/client'
import { MODES, isColourService, pageServices, settingsOf } from './filesBar'

const ACCEPT = '.pdf,.doc,.docx,.odt,.rtf,.ppt,.pptx,.odp,.xls,.xlsx,.xlsm,.ods,.csv,.png,.jpg,.jpeg,.gif,.webp,.bmp,.tif,.tiff'
// What a flash drive carries besides the customer's files: Word's lock files,
// the system's own. Left out quietly.
const NOISE = /^(~\$|\.)|^(thumbs\.db|desktop\.ini)$|\.(lnk|tmp|ini|db)$/i
const AT_ONCE = 2
const BW_SQ = '#c9c9c6'
const COL_SQ = '#ea7a2c'
const FIELD = `h-9 px-2.5 text-[13px] bg-white border border-black/15 rounded-xl outline-none focus:border-zinc-900`
const LABEL = 'flex flex-col gap-1 text-[11px] font-semibold text-[var(--text-2)]'
const COLS = 'grid grid-cols-[minmax(0,1fr)_48px_44px_48px_60px_70px_28px] gap-2'

const extOf = name => (name.split('.').pop() || '').toUpperCase().slice(0, 4)

// Every file in a dropped folder, however deep.
async function filesIn(entry) {
  if (entry.isFile) return new Promise(done => entry.file(f => done([f]), () => done([])))
  if (!entry.isDirectory) return []
  const reader = entry.createReader()
  const all = []
  for (;;) {
    const batch = await new Promise(done => reader.readEntries(done, () => done([])))
    if (!batch.length) break
    all.push(...batch)
  }
  return (await Promise.all(all.map(filesIn))).flat()
}

// all: the bar as it stands (filesBar.forAllOf); setAll: what was chosen in it.
export default function FromFiles({ rows, setRows, all, setAll: setBar, services, quoted, quoting, phone }) {
  const list = pageServices(services)
  const [over, setOver] = useState(false)
  const [open, setOpen] = useState(null)      // the row whose services are being changed
  const queue = useRef([])
  const running = useRef(0)
  const picker = useRef(null)
  const folderPicker = useRef(null)

  const patch = (key, change) => setRows(rs => rs.map(r => (r.key === key ? { ...r, ...change } : r)))

  async function send(key, file) {
    const form = new FormData()
    form.append('file', file)
    try {
      const { data } = await client.post('/api/v1/jobs/files/count/', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      patch(key, { state: 'ready', pagesFound: data.pages, colourFound: data.colour || [], ask: data.ask, token: data.token })
    } catch (err) {
      patch(key, { state: 'failed', error: err.response?.data?.detail || 'It couldn’t be counted. Remove it and drop it in again.' })
    }
  }
  function pump() {
    while (running.current < AT_ONCE && queue.current.length) {
      const { key, file } = queue.current.shift()
      running.current += 1
      send(key, file).finally(() => { running.current -= 1; pump() })
    }
  }
  function add(files) {
    const fresh = files.filter(f => !NOISE.test(f.name))
      .filter(f => !rows.some(r => r.name === f.name && r.size === f.size))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    if (!fresh.length) return
    const made = fresh.map(f => ({
      key: `${f.name}-${f.size}-${Math.random().toString(36).slice(2, 8)}`,
      name: f.name, size: f.size, ext: extOf(f.name), state: 'counting',
      // null: follows "For all files" until changed on this row.
      mode: null, copies: null, bw: null, colour: null, pages: '',
    }))
    setRows(rs => [...rs, ...made])
    made.forEach((r, i) => queue.current.push({ key: r.key, file: fresh[i] }))
    pump()
  }
  async function dropped(e) {
    e.preventDefault()
    setOver(false)
    const items = [...(e.dataTransfer.items || [])]
    const entries = items.map(i => i.webkitGetAsEntry?.()).filter(Boolean)
    if (entries.length) add((await Promise.all(entries.map(filesIn))).flat())
    else add([...(e.dataTransfer.files || [])])
  }
  // A choice for all files changes every file as it is made (10 Dec 2026:
  // choosing and then pressing Apply looked as if nothing happened): each
  // row lets go of its own choice of that and follows the bar again.
  const setAll = change => {
    setBar(f => ({ ...f, ...change }))
    const followed = Object.fromEntries(Object.keys(change).map(k => [k, null]))
    setRows(rs => rs.map(r => ({ ...r, ...followed })))
  }
  // A row's own choice; choosing what the bar says makes it follow the bar again.
  const setRow = (key, field, value) => patch(key, { [field]: value === all[field] ? null : value })
  const own = (r, field) => r[field] !== null && r[field] !== undefined
  const remove = key => setRows(rs => rs.filter(r => r.key !== key))

  // A service's name with its version, so one product's versions can be told apart.
  const serviceName = s => (s.variant_label && !s.name.toLowerCase().includes(s.variant_label.toLowerCase())
    ? `${s.name} · ${s.variant_label}` : s.name)
  const nameOf = id => { const s = list.find(x => x.id === id); return s ? serviceName(s) : 'Choose paper' }
  const serviceSelect = (value, colour, onChange, label) => (
    <select value={value ?? ''} aria-label={label} onChange={e => onChange(e.target.value ? Number(e.target.value) : null)}
            className={`${FIELD} ${phone ? 'text-[16px] h-11' : ''} max-w-[220px]`}>
      <option value="">Choose…</option>
      {list.filter(s => isColourService(s) === colour).map(s => <option key={s.id} value={s.id}>{serviceName(s)}</option>)}
      {list.filter(s => isColourService(s) !== colour).length > 0 && (
        <optgroup label={colour ? 'Black and white' : 'Colour'}>
          {list.filter(s => isColourService(s) !== colour).map(s => <option key={s.id} value={s.id}>{serviceName(s)}</option>)}
        </optgroup>
      )}
    </select>
  )

  // One row's facts: what Octos found and what it costs.
  const facts = r => {
    const q = r.token ? quoted[r.token] : null
    const mode = settingsOf(r, all).mode
    const colourList = mode === 'bw' ? [] : mode === 'colour' ? null : (r.colourFound || [])
    const strip = r.pagesFound
      ? Array.from({ length: Math.min(r.pagesFound, 60) }, (_, i) => (colourList === null || colourList.includes(i + 1) ? COL_SQ : BW_SQ))
      : []
    const mixed = mode === 'found' && (r.colourFound || []).length > 0 && r.colourFound.length < r.pagesFound
    return { q, strip, mixed }
  }
  const status = r => {
    if (r.state === 'counting') return <span className="text-[var(--text-2)]">Counting pages…</span>
    if (r.state === 'failed') return <span className="text-red-700 font-semibold">{r.error}</span>
    if (r.ask && !parseInt(r.pages)) return <span className="text-[#9a3412] font-semibold">Excel: type the pages it prints to</span>
    const q = r.token ? quoted[r.token] : null
    if (q?.error) return <span className="text-red-700 font-semibold">{q.error}</span>
    return null
  }
  const stripView = (r, f) => (
    <div className="flex flex-wrap items-center gap-[2px] mt-1">
      {f.strip.map((c, i) => <span key={i} className="w-[6px] h-[9px] rounded-[1.5px]" style={{ background: c }} />)}
      {r.pagesFound > 60 && <span className="text-[11px] text-[var(--text-2)] ml-1">+{r.pagesFound - 60}</span>}
      {f.mixed && <span className="text-[11px] text-[#9a3412] ml-1.5">colour p. {r.colourFound.slice(0, 8).join(', ')}{r.colourFound.length > 8 ? '…' : ''}</span>}
      <span className="text-[11px] ml-1.5">{status(r)}</span>
    </div>
  )
  const copiesBox = r => (
    <input type="number" inputMode="numeric" min={1} value={settingsOf(r, all).copies} aria-label={`Copies of ${r.name}`}
           onChange={e => setRow(r.key, 'copies', Math.max(1, parseInt(e.target.value) || 1))}
           className={`w-14 h-8 text-center rounded-[9px] border outline-none focus:border-zinc-900 ${phone ? 'text-[16px] h-10 w-16' : 'text-[13px]'}
                       ${own(r, 'copies') ? 'border-zinc-900' : 'border-black/15'}`} />
  )
  const pagesBox = r => (
    <input type="number" inputMode="numeric" min={1} value={r.pages} placeholder="?" aria-label={`Pages of ${r.name}`}
           onChange={e => patch(r.key, { pages: e.target.value.replace(/\D/g, '') })}
           className={`w-14 h-8 text-right px-1.5 rounded-[9px] border outline-none ${phone ? 'text-[16px] h-10' : 'text-[13px]'}
                       ${r.pages ? 'border-black/15' : 'border-[#ea7a2c] bg-[#fff6ef]'}`} />
  )
  const modeSelect = r => (
    <select value={settingsOf(r, all).mode} aria-label={`Print ${r.name} as`} onChange={e => setRow(r.key, 'mode', e.target.value)}
            className={`${FIELD} ${phone ? 'text-[16px] h-10' : 'h-8 text-[12px] px-2'} ${own(r, 'mode') ? '!border-zinc-900' : ''}`}>
      {MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  )
  const servicesEditor = r => (
    <div className="flex flex-wrap items-end gap-2.5 px-3.5 py-2.5 bg-black/[0.025] border-b border-black/[0.06]">
      <label className={LABEL}>Black-and-white pages on{serviceSelect(settingsOf(r, all).bw, false, v => setRow(r.key, 'bw', v), `Black and white for ${r.name}`)}</label>
      <label className={LABEL}>Colour pages on{serviceSelect(settingsOf(r, all).colour, true, v => setRow(r.key, 'colour', v), `Colour for ${r.name}`)}</label>
      <button type="button" onClick={() => setOpen(null)} className="h-9 px-3 text-[13px] font-semibold rounded-xl border border-black/15 bg-white">Done</button>
    </div>
  )
  // What this file prints on, by name: the paper of the pages it has.
  const setupWords = r => {
    const q = r.token ? quoted[r.token] : null
    const { mode, bw, colour } = settingsOf(r, all)
    const hasColour = mode === 'colour' || (mode === 'found' && (q ? q.colour > 0 : (r.colourFound || []).length > 0))
    const hasBw = mode === 'bw' || (mode === 'found' && (q ? q.bw > 0 : (r.colourFound || []).length < (r.pagesFound || 1)))
    return [hasBw && nameOf(bw), hasColour && nameOf(colour)].filter(Boolean).join(' + ') || nameOf(bw)
  }
  // Which papers any file uses: one no file uses is greyed in the bar.
  const uses = rows.reduce((u, r) => {
    const mode = settingsOf(r, all).mode
    const colours = (r.colourFound || []).length
    return {
      bw: u.bw || mode === 'bw' || (mode === 'found' && (r.ask || colours < (r.pagesFound || 1))),
      colour: u.colour || mode === 'colour' || (mode === 'found' && colours > 0),
    }
  }, { bw: false, colour: false })

  const totals = rows.reduce((t, r) => {
    const q = r.token ? quoted[r.token] : null
    if (!q || q.error) return t
    const copies = settingsOf(r, all).copies
    return { bw: t.bw + q.bw * copies, colour: t.colour + q.colour * copies }
  }, { bw: 0, colour: 0 })
  const counting = rows.filter(r => r.state === 'counting').length

  return (
    <div className="flex flex-col gap-3 min-h-full">
      <div onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={dropped}
           className={`rounded-2xl border-[1.5px] border-dashed px-4 py-3 flex flex-wrap items-center gap-3 transition-colors
                       ${over ? 'border-zinc-900 bg-black/[0.04]' : 'border-black/25 bg-[#fafaf9]'}`}>
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
             strokeLinejoin="round" aria-hidden="true" className="text-[var(--text-2)] shrink-0">
          <path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
        </svg>
        <div className="flex-1 min-w-[200px]">
          <div className="text-[13px] font-semibold">{rows.length ? 'Drop more files, or another folder' : 'Drop the customer’s files, or the whole flash-drive folder'}</div>
          <div className="text-[12px] text-[var(--text-2)]">Word, PDF, PowerPoint and pictures are counted page by page. Excel asks you for its pages.</div>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => picker.current?.click()}
                  className="h-9 px-3.5 text-[13px] rounded-xl border border-black/15 bg-white hover:border-black/30">Choose files</button>
          {!phone && (
            <button type="button" onClick={() => folderPicker.current?.click()}
                    className="h-9 px-3.5 text-[13px] rounded-xl border border-black/15 bg-white hover:border-black/30">Choose a folder</button>
          )}
        </div>
        <input ref={picker} type="file" multiple accept={ACCEPT} className="hidden"
               onChange={e => { add([...e.target.files]); e.target.value = '' }} />
        <input ref={folderPicker} type="file" multiple webkitdirectory="" className="hidden"
               onChange={e => { add([...e.target.files]); e.target.value = '' }} />
      </div>

      {rows.length > 0 && (
        <div className="flex flex-wrap items-end gap-2.5 px-3 py-2.5 rounded-2xl bg-black/[0.035]">
          <div className="text-[12px] font-semibold self-center mr-1">For all files</div>
          <label className={LABEL}>Print as
            <select value={all.mode} aria-label="Print all files as" onChange={e => setAll({ mode: e.target.value })}
                    className={`${FIELD} ${phone ? 'text-[16px] h-11' : ''}`}>
              {MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className={`${LABEL} ${uses.bw ? '' : 'opacity-50'}`}>Black and white on{serviceSelect(all.bw, false, v => setAll({ bw: v }), 'Black and white for all files')}</label>
          <label className={`${LABEL} ${uses.colour ? '' : 'opacity-50'}`}>Colour on{serviceSelect(all.colour, true, v => setAll({ colour: v }), 'Colour for all files')}</label>
          <label className={LABEL}>Copies
            <input type="number" inputMode="numeric" min={1} value={all.copies}
                   onChange={e => setAll({ copies: Math.max(1, parseInt(e.target.value) || 1) })}
                   className={`${FIELD} w-16 ${phone ? 'text-[16px] h-11' : ''}`} />
          </label>
          <div className="text-[11px] text-[var(--text-2)] self-center ml-auto max-w-[180px]">Changes every file at once. Then change any one file below.</div>
        </div>
      )}

      {rows.length > 0 && !phone && (
        <div className="border border-black/10 rounded-2xl overflow-x-auto bg-white">
          <div className="min-w-[560px]">
            <div className={`${COLS} px-3.5 py-2 text-[11px] font-semibold text-[var(--text-2)] bg-[#fafaf9] border-b border-black/[0.08]`}>
              <div>File · every page counted</div><div className="text-right">Pages</div>
              <div className="text-right">B&amp;W</div><div className="text-right">Colour</div><div className="text-center">Copies</div>
              <div className="text-right">Amount</div><div />
            </div>
            {rows.map(r => {
              const f = facts(r)
              return (
                <div key={r.key}>
                  <div className={`${COLS} px-3.5 py-2 items-center border-b border-black/[0.06] text-[13px]`}>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-[5px] bg-black/[0.06] text-[var(--text-2)]">{r.ext}</span>
                        <span className="truncate font-medium" title={r.name}>{r.name}</span>
                      </div>
                      {stripView(r, f)}
                      {r.state === 'ready' && (
                        <div className="flex items-center gap-2 mt-1.5">
                          {modeSelect(r)}
                          <button type="button" onClick={() => setOpen(open === r.key ? null : r.key)}
                                  className="text-left text-[11px] text-blue-700 truncate">{setupWords(r)}</button>
                        </div>
                      )}
                    </div>
                    <div className="text-right tabular-nums">{r.ask ? pagesBox(r) : (r.pagesFound ?? '…')}</div>
                    <div className="text-right tabular-nums text-[var(--text-2)]">{f.q && !f.q.error ? f.q.bw || '' : ''}</div>
                    <div className="text-right tabular-nums font-semibold text-[#9a3412]">{f.q && !f.q.error ? f.q.colour || '' : ''}</div>
                    <div className="flex justify-center">{r.state !== 'failed' && copiesBox(r)}</div>
                    <div className="text-right tabular-nums font-semibold" style={{ opacity: quoting ? 0.45 : 1 }}>
                      {f.q && !f.q.error ? f.q.total : '—'}
                    </div>
                    <button type="button" onClick={() => remove(r.key)} aria-label={`Remove ${r.name}`}
                            className="w-7 h-7 grid place-items-center rounded-lg text-[var(--text-2)] hover:bg-black/[0.05]">
                      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                    </button>
                  </div>
                  {open === r.key && servicesEditor(r)}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {rows.length > 0 && phone && (
        <div className="flex flex-col gap-2">
          {rows.map(r => {
            const f = facts(r)
            return (
              <div key={r.key} className="bg-white rounded-[16px] px-3.5 py-3 border border-black/[0.06]">
                <div className="flex items-start gap-2">
                  <span className="text-[10px] font-bold px-1.5 py-0.5 mt-0.5 rounded-[5px] bg-black/[0.06] text-[var(--text-2)]">{r.ext}</span>
                  <span className="flex-1 min-w-0 text-[15px] font-semibold break-words">{r.name}</span>
                  <button type="button" onClick={() => remove(r.key)} className="text-[14px] font-semibold text-[#D70015]">Remove</button>
                </div>
                {stripView(r, f)}
                {r.state === 'ready' && (
                  <div className="flex flex-wrap items-center gap-2.5 mt-2.5">
                    {modeSelect(r)}
                    {r.ask && <label className="flex items-center gap-1.5 text-[14px]">Pages {pagesBox(r)}</label>}
                    <label className="flex items-center gap-1.5 text-[14px]">Copies {copiesBox(r)}</label>
                    <span className="ml-auto text-[16px] font-bold tabular-nums" style={{ opacity: quoting ? 0.45 : 1 }}>
                      {f.q && !f.q.error ? `GHS ${f.q.total}` : '—'}
                    </span>
                  </div>
                )}
                {f.q && !f.q.error && (
                  <div className="text-[13px] text-[var(--text-2)] mt-1">
                    {r.pagesFound ?? r.pages} pages{f.q.colour ? ` · ${f.q.bw} B&W, ${f.q.colour} colour` : ''}
                    {' · '}<button type="button" onClick={() => setOpen(open === r.key ? null : r.key)} className="text-blue-700">{setupWords(r)}</button>
                  </div>
                )}
                {open === r.key && <div className="mt-2 -mx-3.5">{servicesEditor(r)}</div>}
              </div>
            )
          })}
        </div>
      )}

      {rows.length > 0 && (
        <div className="text-[12px] text-[var(--text-2)]">
          {rows.length} file{rows.length === 1 ? '' : 's'}
          {counting ? ` · counting ${counting}` : ''}
          {totals.bw ? ` · ${totals.bw} black-and-white pages` : ''}
          {totals.colour ? ` · ${totals.colour} colour pages` : ''}
          {' '}to print, copies included. The files go with the job to the operator.
        </div>
      )}
    </div>
  )
}
