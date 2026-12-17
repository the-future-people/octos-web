// src/components/attendant/AttendantWork.jsx
// The Work tab: front-desk jobs the attendants do themselves.
//
// Online orders for photocopies, printing, binding, passport photos and the
// rest of the instant work land here instead of with the coordinator. Each
// job goes: Take it → check (the file opened, the order matches) → Start →
// Done. Done tells the customer it's ready and puts it in Handover.
//
// "Problem with this job" holds it while the customer is asked (message
// them from the Inbox), and Resume picks it up again. Only the attendant
// who took a job can move it; everyone sees who has what.
//
// Pays at the counter (24 Nov 2026): Octos took the order on WhatsApp and the
// customer pays when they collect. Each has a pickup code. Printed ahead for
// customers we know, otherwise printed when they arrive. When they come
// (they scan the counter QR, or press "They're here"), print it if it isn't
// yet and send it to the cashier. Not collected by closing, it moves to
// Waiting for collection for a week; then Octos cancels it.
//
// Redesigned 17 Dec 2026, from mocks Khofi tidied with us:
//   Find an order   one box for a pickup code, a name or a phone number,
//                   across every list here and the collection shelf
//   Mine            one grid, every column lined up: stage · job · due ·
//                   action · arrow. Only the job needing input opens; jobs
//                   being done or held act from their row
//   side column     To take, Pays at the counter, With others: one grid
//                   too: marker · job · one same-width button
//   Waiting for collection, underneath

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  LATE_MINUTES, clock, deskQuery, errorText, finishDeskJob, getShelf, holdDeskJob, markHere,
  minutesSince, money, needsHands, openDeskFile, resumeDeskJob, sendToCashier, startDeskJob, takeDeskJob,
} from '../../api/desk'

const RED = '#CC0000'

const CHECK_TEXT = {
  file_opened:   'File looks right',
  order_matches: 'Matches what was paid',
}

// ── Icons: one thin line set ─────────────────────────────────────────────

const PATHS = {
  mine:    <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18" /></>,
  inbox:   <><path d="M22 12h-6l-2 3h-4l-2-3H2" /><path d="M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z" /></>,
  wallet:  <><path d="M20 7H5a2 2 0 0 1 0-4h13v4" /><path d="M3 5v14a2 2 0 0 0 2 2h15V7" /><path d="M16 14h.01" /></>,
  users:   <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6" /></>,
  box:     <><path d="M21 8 12 3 3 8l9 5z" /><path d="M3 8v8l9 5 9-5V8M12 13v8" /></>,
  check:   <><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V3h6v1M9 13l2 2 4-4" /></>,
  printer: <><path d="M6 9V3h12v6" /><rect x="3" y="9" width="18" height="8" rx="2" /><path d="M6 14h12v7H6z" /></>,
  pause:   <><circle cx="12" cy="12" r="9" /><path d="M10 9v6M14 9v6" /></>,
  clock:   <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  globe:   <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>,
  wa:      <><path d="M3.5 20.5 5 16a8.5 8.5 0 1 1 3 3z" /><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1.2-1.3-1.8-1-1 .8a4 4 0 0 1-2-2l.8-1-1-1.8z" /></>,
  store:   <><path d="M3 9 4.5 4h15L21 9M3 9v11h18V9M3 9h18M9 20v-6h6v6" /></>,
  phone:   <path d="M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.6a2 2 0 0 1-.5 2.1L8 9.7a16 16 0 0 0 6.3 6.3l1.3-1.3a2 2 0 0 1 2.1-.5c.8.3 1.7.6 2.6.7a2 2 0 0 1 1.7 2z" />,
  file:    <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M9 13h6M9 17h4" /></>,
  play:    <path d="m7 4 13 8-13 8z" />,
  cash:    <><rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /><path d="M6 12h.01M18 12h.01" /></>,
  resume:  <><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></>,
  arrow:   <path d="M5 12h14M13 6l6 6-6 6" />,
  here:    <><circle cx="9" cy="8" r="4" /><path d="M2 21a7 7 0 0 1 14 0M16 11l2 2 4-4" /></>,
  flag:    <path d="M4 22V4M4 4h13l-2 4 2 4H4" />,
  done:    <path d="M20 6 9 17l-5-5" />,
  search:  <><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></>,
  down:    <path d="m6 9 6 6 6-6" />,
}

function Icon({ name, size = 16, className = '', width = 1.9 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width}
      strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden="true">
      {PATHS[name]}
    </svg>
  )
}

const TILE = {
  red:   'bg-[rgba(204,0,0,0.09)] text-[#CC0000]',
  amber: 'bg-[#FEF4E2] text-[#B45309]',
  blue:  'bg-[#EAF1FE] text-[#2563EB]',
  grey:  'bg-[var(--today-chip)] text-[var(--text-2)]',
}

function SectionHead({ icon, tone, title, count, note, pulse = false, className = '' }) {
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <span className={`w-7 h-7 rounded-lg grid place-items-center ${TILE[tone]} ${pulse ? 'work-pulse' : ''}`}>
        <Icon name={icon} size={15} />
      </span>
      <h2 className="text-[14px] font-extrabold text-[var(--text)]">{title}</h2>
      {count != null && (
        <span className="rounded-full bg-[var(--today-chip)] px-1.5 text-[11px] font-bold text-[var(--text-2)]">{count}</span>
      )}
      {note && <span className="ml-auto text-[11px] text-[var(--text-3)]">{note}</span>}
    </div>
  )
}

// ── Little helpers ───────────────────────────────────────────────────────

function useDeskAction(fn) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['deskQueue'] })
      queryClient.invalidateQueries({ queryKey: ['deskShelf'] })
      queryClient.invalidateQueries({ queryKey: ['jobs'] })
      queryClient.invalidateQueries({ queryKey: ['attendantToday'] })
    },
  })
}

// Where it came from, as an icon: the server says "WhatsApp order…",
// "Print Octos order…", or the counter channel.
function SourceIcon({ source }) {
  const s = (source || '').toLowerCase()
  if (s.startsWith('whatsapp')) return <Icon name="wa" size={13} className="text-[#16A34A]" />
  if (s.startsWith('print octos')) return <Icon name="globe" size={13} className="text-[var(--text-3)]" />
  return <Icon name="store" size={13} className="text-[var(--text-3)]" />
}

const sourceWord = source => {
  const s = (source || '').toLowerCase()
  return s.startsWith('whatsapp') ? 'WhatsApp' : s.startsWith('print octos') ? 'Print Octos' : source
}

const Sep = () => <span className="text-[#C4C7CF] mx-1" aria-hidden="true">·</span>

function minutesWord(m) {
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ''}`
}

function Due({ iso }) {
  if (!iso) return <div className="text-right text-[12px] text-[var(--text-3)]">—</div>
  const diff = Math.round((new Date(iso).getTime() - Date.now()) / 60000)
  const late = diff < 0
  return (
    <div className={`sm:text-right leading-tight ${late ? 'text-[#B42318]' : ''}`}>
      <div className="flex items-center sm:justify-end gap-1 text-[12.5px] font-bold">
        <Icon name="clock" size={12} className={late ? '' : 'text-[var(--text-3)]'} />
        <span className={late ? '' : 'text-[var(--text)]'}>{clock(iso)}</span>
      </div>
      <div className={`text-[10.5px] ${late ? 'font-semibold' : 'text-[var(--text-3)]'}`}>
        {late ? `${minutesWord(-diff)} late` : `in ${minutesWord(diff)}`}
      </div>
    </div>
  )
}

const BUTTON = {
  red:   'text-white border-[#CC0000] bg-[#CC0000] hover:brightness-95',
  green: 'text-white border-[#067647] bg-[#067647] hover:bg-[#05603A]',
  light: 'text-[var(--text)] border-[var(--border)] bg-[var(--panel)] hover:border-[var(--text-3)]',
}

function Button({ kind = 'light', icon, iconAfter, children, onClick, disabled, className = '' }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className={`h-[34px] w-full px-2 rounded-[9px] border inline-flex items-center justify-center gap-1.5
        text-[12px] font-bold whitespace-nowrap transition disabled:opacity-40 ${BUTTON[kind]} ${className}`}>
      {icon && <Icon name={icon} size={13} />}
      {children}
      {iconAfter && <Icon name={iconAfter} size={13} />}
    </button>
  )
}

const failedOf = ms => ms.find(m => m.isError)
const busyOf = ms => ms.some(m => m.isPending)

// ── Mine ─────────────────────────────────────────────────────────────────

const STAGE = {
  check: { label: 'Check', icon: 'check',   cls: 'bg-[rgba(204,0,0,0.08)] text-[#CC0000]' },
  doing: { label: 'Doing', icon: 'printer', cls: 'bg-[#EAF1FE] text-[#2563EB]' },
  held:  { label: 'Held',  icon: 'pause',   cls: 'bg-[#FEF4E2] text-[#B45309]' },
}

const stageOf = j => (j.held ? 'held' : j.work_state === 'IN_PRODUCTION' ? 'doing' : 'check')

// Stage · job · due · action · arrow. On a phone: stage and job, then due
// and action on the line under.
const ROW = 'grid grid-cols-[72px_minmax(0,1fr)] sm:grid-cols-[72px_minmax(0,1fr)_92px_168px_18px] gap-x-3.5 items-center'

function Spec({ lines }) {
  return (
    <span className="text-[12.5px] text-[var(--text)]">
      {lines.map((l, i) => (
        <span key={i}>
          {i > 0 && <Sep />}
          {l.addon ? '+ ' : ''}{l.name}
          {((l.quantity > 1 && !/\d\s*pcs/i.test(l.name)) || l.pages > 1) && (
            <span className="text-[var(--text-3)]">
              {l.quantity > 1 && !/\d\s*pcs/i.test(l.name) ? ` × ${l.quantity}` : ''}{l.pages > 1 ? ` · ${l.pages} pages` : ''}
            </span>
          )}
        </span>
      ))}
    </span>
  )
}

function MineRow({ job, checks, problems, open, onToggle }) {
  const [ticked, setTicked] = useState({})
  const [reporting, setReporting] = useState(false)
  const [outcome, setOutcome] = useState(problems[0]?.value || '')
  const [note, setNote] = useState('')
  const start   = useDeskAction(() => startDeskJob(job.id, checks.filter(c => ticked[c])))
  const finish  = useDeskAction(() => finishDeskJob(job.id))
  const hold    = useDeskAction(() => holdDeskJob(job.id, outcome, note))
  const resume  = useDeskAction(() => resumeDeskJob(job.id))
  const cashier = useDeskAction(() => sendToCashier(job.id))
  const all = [start, finish, hold, resume, cashier]
  const failed = failedOf(all)
  const busy = busyOf(all)

  const stage = stageOf(job)
  const st = STAGE[stage]
  const counter = job.counter
  const allTicked = checks.every(c => ticked[c])
  const extra = job.lines.filter(l => !l.addon).length - 1
  const heldWhy = job.held && ((problems.find(p => p.value === job.held.finding) || {}).label || 'Held')

  const action = stage === 'check'
    ? <Button kind="red" icon="play" onClick={() => start.mutate()} disabled={!allTicked || busy}>
        {start.isPending ? 'Starting…' : 'Start'}
      </Button>
    : stage === 'held'
    ? <Button icon="resume" onClick={() => resume.mutate()} disabled={busy}>
        {resume.isPending ? 'Resuming…' : 'Resume'}
      </Button>
    : counter?.here
    ? <Button kind="green" icon="cash" onClick={() => cashier.mutate()} disabled={busy}>
        {cashier.isPending ? 'Sending…' : `To cashier · ${Number(counter.owes).toFixed(2)}`}
      </Button>
    : <Button kind="green" icon="done" onClick={() => finish.mutate()} disabled={busy}>
        {finish.isPending ? 'Finishing…' : counter ? 'Printed: tell them' : 'Done: tell them'}
      </Button>

  return (
    <div className={`border-t border-[var(--border)] first:border-t-0 ${open ? 'bg-[var(--bg)]' : ''}`}>
      <div className={`${ROW} px-4 py-[11px] gap-y-2`}>
        <span className={`h-6 rounded-[7px] inline-flex items-center justify-center gap-1 text-[11px] font-extrabold ${st.cls}`}>
          <Icon name={st.icon} size={12} />{st.label}
        </span>
        <button type="button" onClick={onToggle} className="min-w-0 text-left">
          <span className="block text-[13.5px] font-bold text-[var(--text)] truncate">
            {job.title}{extra > 0 && <span className="text-[var(--text-3)] font-semibold"> +{extra}</span>}
          </span>
          <span className="flex items-center text-[11.5px] text-[var(--text-3)] min-w-0">
            <span className="truncate shrink-0 max-w-[45%]">{job.customer}</span>
            <Sep />
            <SourceIcon source={job.source} />
            {stage === 'held' ? (
              <><Sep /><Icon name="flag" size={12} className="text-[#B45309] mr-1" />
                <span className="truncate text-[#93370D]">{job.held.note || heldWhy}</span></>
            ) : counter?.here ? (
              <><Sep /><span className="inline-flex items-center gap-1 font-bold text-[#067647] truncate">
                <Icon name="here" size={12} />Here now · {counter.code}</span></>
            ) : counter ? (
              <><Sep /><span className="truncate">code {counter.code} · owes {money(counter.owes)}</span></>
            ) : job.phone ? (
              <><Sep /><Icon name="phone" size={12} className="mr-1" /><span className="truncate">{job.phone}</span></>
            ) : null}
          </span>
        </button>
        <div className="col-start-2 sm:col-start-auto flex sm:block items-center gap-3">
          <Due iso={job.promise} />
        </div>
        <div className="col-span-2 sm:col-span-1">{action}</div>
        <button type="button" onClick={onToggle} aria-label={open ? 'Close' : 'Open'} aria-expanded={open}
          className="hidden sm:grid place-items-center text-[var(--text-3)] hover:text-[var(--text)]">
          <Icon name="down" size={15} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {open && (
        <div className={`${ROW} px-4 pb-3.5 items-start`}>
          <span className="hidden sm:block" />
          <div className="col-span-2 sm:col-span-2 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Spec lines={job.lines} />
              <div className="flex flex-wrap gap-1.5">
                {job.files.length === 0
                  ? <span className="text-[11.5px] text-[var(--text-3)]">No file with this order</span>
                  : job.files.map(f => (
                    <button key={f.id} type="button" onClick={() => openDeskFile(f)}
                      className="h-7 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] inline-flex items-center gap-1.5
                        text-[12px] font-semibold text-[var(--text)] max-w-[260px] hover:border-[var(--text-3)]">
                      <Icon name="file" size={14} className="text-[#CC0000]" />
                      <span className="truncate">{f.name}</span>{f.pages ? <span className="shrink-0">· {f.pages} p</span> : null}
                    </button>
                  ))}
              </div>
            </div>
            {job.notes && <div className="mt-1.5 text-[11.5px] text-[var(--text-2)]">“{job.notes}”</div>}

            {stage === 'check' && !reporting && (
              <div className="flex flex-wrap gap-2 mt-2.5">
                {checks.map(c => (
                  <label key={c} className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[12px] cursor-pointer select-none
                    ${ticked[c] ? 'border-[#ABEFC6] bg-[#F3FBF6] text-[#067647]' : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)]'}`}>
                    <input type="checkbox" className="w-4 h-4 accent-[#16A34A]" checked={!!ticked[c]}
                      onChange={e => setTicked(t => ({ ...t, [c]: e.target.checked }))} />
                    {CHECK_TEXT[c] || c.replace('_', ' ')}
                  </label>
                ))}
              </div>
            )}

            {stage === 'held' && (
              <div className="mt-2.5 rounded-lg bg-[#FFF8EB] border border-[#FCE3B4] px-3 py-2 text-[12.5px] text-[#93370D]">
                <b>{heldWhy}</b>{job.held.note ? ` · ${job.held.note}` : ''}
                <div className="text-[11.5px] mt-0.5">Message the customer from the Inbox, then resume when they answer.</div>
              </div>
            )}

            {reporting && (
              <div className="mt-2.5 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-3 space-y-2">
                <div className="text-[12.5px] font-bold text-[var(--text)]">What's wrong?</div>
                <select value={outcome} onChange={e => setOutcome(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] text-[16px] sm:text-[13px] text-[var(--text)]">
                  {problems.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
                </select>
                <textarea value={note} onChange={e => setNote(e.target.value)} rows={2}
                  placeholder="What you found, in a few words (the BM and the next person will read this)"
                  className="w-full px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--panel)] text-[16px] sm:text-[13px] text-[var(--text)]" />
                <div className="text-[11.5px] text-[var(--text-3)]">The job is held until you resume it. Message the customer from the Inbox.</div>
                <div className="flex gap-2 max-w-[300px]">
                  <Button kind="red" icon="pause" onClick={() => hold.mutate(undefined, { onSuccess: () => setReporting(false) })}
                    disabled={!outcome || !note.trim() || busy}>
                    {hold.isPending ? 'Holding…' : 'Hold it'}
                  </Button>
                  <Button onClick={() => setReporting(false)} disabled={busy}>Back</Button>
                </div>
              </div>
            )}
          </div>
          <div className="col-span-2 sm:col-span-1 flex justify-center pt-1">
            {stage !== 'held' && !reporting && (
              <button type="button" onClick={() => setReporting(true)} disabled={busy}
                className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--text-3)] underline underline-offset-[3px] hover:text-[var(--text)]">
                <Icon name="flag" size={12} />Problem with this job
              </button>
            )}
          </div>
          <span className="hidden sm:block" />
        </div>
      )}

      {failed && (
        <div className="mx-4 mb-3 rounded-lg bg-red-50 text-red-800 text-[12px] font-semibold px-3 py-2">
          {errorText(failed.error, 'That did not go through. Try again.')}
        </div>
      )}
    </div>
  )
}

function Mine({ jobs, checks, problems }) {
  // Only the job needing input opens by itself: the first one to check.
  const [openId, setOpenId] = useState(undefined)
  const firstToCheck = jobs.find(j => stageOf(j) === 'check')?.id
  const current = openId === undefined ? firstToCheck : openId
  return (
    <section>
      <SectionHead icon="mine" tone="red" title="Mine" count={jobs.length} note="Only you can move these" className="mb-2 px-0.5" />
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] overflow-hidden">
        {jobs.length === 0 ? (
          <div className="px-5 py-8 text-center">
            <div className="text-[13.5px] font-bold text-[var(--text)]">Nothing on your plate</div>
            <div className="text-[12px] text-[var(--text-3)] mt-0.5">Take an order from To take to start it.</div>
          </div>
        ) : (
          <>
            <div className={`${ROW} hidden sm:grid px-4 py-2 border-b border-[var(--border)] text-[9.5px] font-extrabold tracking-[.7px] uppercase text-[var(--text-3)]`}>
              <span>Stage</span><span>Job</span><span className="text-right">Due</span><span /><span />
            </div>
            {jobs.map(j => (
              <MineRow key={j.id} job={j} checks={checks} problems={problems}
                open={current === j.id} onToggle={() => setOpenId(current === j.id ? null : j.id)} />
            ))}
          </>
        )}
      </div>
    </section>
  )
}

// ── The side column: marker · job · one same-width button ───────────────

const SIDE_ROW = 'grid grid-cols-[46px_minmax(0,1fr)_112px] gap-x-3 items-center px-3.5 py-2 border-t border-[var(--border)]'

function Marker({ children, tone = 'grey' }) {
  const cls = {
    grey: 'bg-[var(--bg)] text-[var(--text)]',
    late: 'bg-[rgba(204,0,0,0.08)] text-[#CC0000]',
  }[tone]
  return <div className={`h-10 rounded-[9px] flex flex-col items-center justify-center leading-none ${cls}`}>{children}</div>
}

function RowText({ title, sub, extra }) {
  return (
    <div className="min-w-0">
      <div className="text-[13px] font-bold text-[var(--text)] truncate">{title}</div>
      <div className="flex items-center text-[11.5px] text-[var(--text-3)] min-w-0">{sub}</div>
      {extra}
    </div>
  )
}

function TakeRow({ job }) {
  const take = useDeskAction(() => takeDeskJob(job.id))
  const waited = minutesSince(job.landed_at)
  const late = waited >= LATE_MINUTES
  return (
    <div className={SIDE_ROW}>
      <Marker tone={late ? 'late' : 'grey'}>
        <b className="text-[15px] font-extrabold tabular-nums">{waited < 60 ? waited : Math.floor(waited / 60)}</b>
        <small className={`text-[9px] font-bold mt-0.5 ${late ? '' : 'text-[var(--text-3)]'}`}>{waited < 60 ? 'min' : 'h'}</small>
      </Marker>
      <RowText title={job.title}
        sub={<><SourceIcon source={job.source} /><span className="ml-1 truncate">{job.customer}</span>
          {job.counter?.here
            ? <><Sep /><span className="shrink-0 inline-flex items-center gap-1 font-bold text-[#067647]"><Icon name="here" size={12} />Here · {job.counter.code}</span></>
            : job.promise && <><Sep /><span className="shrink-0">{clock(job.promise)}</span></>}</>}
        extra={take.isError && <div className="text-[11px] font-semibold text-red-700">{errorText(take.error, 'Could not take it.')}</div>} />
      <Button kind="red" iconAfter="arrow" onClick={() => take.mutate()} disabled={take.isPending}>
        {take.isPending ? 'Taking…' : 'Take it'}
      </Button>
    </div>
  )
}

function CounterDot({ job }) {
  const done = job.work_state === 'DONE'
  const [text, cls] = job.counter.here
    ? ['Here now', 'text-[#067647]']
    : done ? ['Printed, waiting', 'text-[#5925DC]']
    : job.counter.print_ahead ? ['Print ahead', 'text-[#175CD3]']
    : ['Print on arrival', 'text-[#B54708]']
  return (
    <div className={`inline-flex items-center gap-1.5 text-[11px] font-bold ${cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full bg-current ${job.counter.here ? 'animate-pulse' : ''}`} />{text}
    </div>
  )
}

function CounterRow({ job }) {
  const here = useDeskAction(() => markHere(job.id))
  const cashier = useDeskAction(() => sendToCashier(job.id))
  const take = useDeskAction(() => takeDeskJob(job.id))
  const failed = failedOf([here, cashier, take])
  const done = job.work_state === 'DONE'
  return (
    <div className={SIDE_ROW}>
      <Marker><b className="text-[14px] font-extrabold tracking-[.5px] tabular-nums">{job.counter.code}</b></Marker>
      <RowText title={job.title}
        sub={<><span className="truncate">{job.customer}</span><Sep />
          <b className="font-bold text-[var(--text)] shrink-0">{money(job.counter.owes)}</b></>}
        extra={<>
          <CounterDot job={job} />
          {failed && <div className="text-[11px] font-semibold text-red-700">{errorText(failed.error, 'That did not go through.')}</div>}
        </>} />
      {done || job.taken_by
        ? <Button kind="green" icon="cash" onClick={() => cashier.mutate()} disabled={cashier.isPending}>
            {cashier.isPending ? 'Sending…' : 'To cashier'}
          </Button>
        : job.counter.here
        ? <Button kind="red" iconAfter="arrow" onClick={() => take.mutate()} disabled={take.isPending}>
            {take.isPending ? 'Taking…' : 'Take it'}
          </Button>
        : <Button icon="here" onClick={() => here.mutate()} disabled={here.isPending}>
            {here.isPending ? 'Marking…' : "They're here"}
          </Button>}
    </div>
  )
}

const initials = name => (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('')

function OtherRow({ job }) {
  const [label, icon, cls] = job.held
    ? ['Held', 'pause', 'bg-[#FEF4E2] text-[#B45309]']
    : job.work_state === 'IN_PRODUCTION'
    ? ['Doing', 'printer', 'bg-[#EAF1FE] text-[#2563EB]']
    : ['Checking', 'check', 'bg-[var(--today-chip)] text-[var(--text-2)]']
  return (
    <div className={SIDE_ROW}>
      <div className="w-[34px] h-[34px] justify-self-center rounded-full bg-[#EAF1FE] text-[#2563EB] grid place-items-center text-[11px] font-extrabold"
        title={job.taken_by}>{initials(job.taken_by)}</div>
      <RowText title={job.title} sub={<><span className="truncate">{job.customer}</span><Sep /><span className="truncate">{(job.taken_by || '').split(' ')[0]}</span></>} />
      <span className={`h-[26px] rounded-[7px] inline-flex items-center justify-center gap-1 text-[11px] font-extrabold ${cls}`}>
        <Icon name={icon} size={12} />{label}
      </span>
    </div>
  )
}

function SideCard({ children, hot = false }) {
  return (
    <section className={`rounded-2xl bg-[var(--panel)] pt-1 pb-1.5 ${hot
      ? 'border-[1.5px] border-[#CC0000] shadow-[0_0_0_4px_rgba(204,0,0,0.07)]'
      : 'border border-[var(--border)]'}`}>
      {children}
    </section>
  )
}

// ── Waiting for collection ───────────────────────────────────────────────

function Shelf({ search }) {
  const [open, setOpen] = useState(false)
  const [own, setOwn] = useState('')
  const q = search || own
  const { data, isLoading } = useQuery({
    queryKey: ['deskShelf', q], queryFn: () => getShelf(q), staleTime: 15_000,
  })
  const jobs = data?.jobs || []
  const showing = open || !!search
  return (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--panel)]">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={showing}
        className="w-full flex items-center gap-3 px-4 py-3 text-left">
        <span className={`w-[34px] h-[34px] rounded-[9px] grid place-items-center ${TILE.grey}`}><Icon name="box" size={16} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-extrabold text-[var(--text)]">
            Waiting for collection{!q && data ? ` · ${jobs.length}` : ''}
          </span>
          <span className="block text-[11.5px] text-[var(--text-3)] truncate">
            Pays-at-counter orders not collected by closing. Kept {data?.days || 7} days, then Octos cancels them.
          </span>
        </span>
        <span className="h-8 px-3 rounded-lg border border-[var(--border)] grid place-items-center text-[12px] font-bold text-[var(--text-2)]">
          {showing ? 'Hide' : 'Show'}
        </span>
      </button>
      {showing && (
        <div className="px-4 pb-3">
          {!search && (
            <input value={own} onChange={e => setOwn(e.target.value)} inputMode="search" placeholder="Code, name or phone number"
              className="w-full h-9 px-3 mb-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[16px] sm:text-[13px] text-[var(--text)] outline-none focus:border-[var(--text-3)]" />
          )}
          {isLoading && <div className="py-2 text-[12px] text-[var(--text-3)]">Looking…</div>}
          {!isLoading && jobs.length === 0 && (
            <div className="py-2 text-[12px] text-[var(--text-3)]">{q ? 'Nothing on the shelf matches that.' : 'Nothing on the shelf.'}</div>
          )}
          <div className="-mx-3.5 sm:max-w-[620px]">{jobs.map(j => <ShelfRow key={j.id} job={j} />)}</div>
        </div>
      )}
    </section>
  )
}

function ShelfRow({ job }) {
  const here = useDeskAction(() => markHere(job.id))
  return (
    <div className={SIDE_ROW}>
      <Marker><b className="text-[14px] font-extrabold tracking-[.5px] tabular-nums">{job.counter.code}</b></Marker>
      <RowText title={job.title}
        sub={<><span className="truncate">{job.customer}</span><Sep /><b className="font-bold text-[var(--text)] shrink-0">{money(job.counter.owes)}</b>
          <Sep /><span className="shrink-0">cancels {new Date(job.cancels_on).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</span></>}
        extra={here.isError && <div className="text-[11px] font-semibold text-red-700">{errorText(here.error, 'That did not go through.')}</div>} />
      <Button icon="here" onClick={() => here.mutate()} disabled={here.isPending}>
        {here.isPending ? 'Bringing…' : "They're here"}
      </Button>
    </div>
  )
}

// ── The page ─────────────────────────────────────────────────────────────

function matches(job, words) {
  if (!words) return true
  const digits = words.replace(/\D/g, '')
  const hay = `${job.title} ${job.customer} ${job.job_number} ${job.counter?.code || ''}`.toLowerCase()
  const phone = (job.phone || '').replace(/\D/g, '')
  return hay.includes(words) || (digits.length >= 3 && phone.includes(digits.replace(/^0/, '')))
}

export default function AttendantWork() {
  const { data, isLoading } = useQuery(deskQuery)
  const [search, setSearch] = useState('')
  const words = search.trim().toLowerCase()
  const checks = data?.checks || []
  const problems = data?.problems || []

  const lists = useMemo(() => {
    const jobs = (data?.jobs || []).filter(j => matches(j, words))
    // Pays-at-counter orders with nothing to do until the customer comes:
    // printed already, or printed when they arrive and they haven't.
    const atCounter = jobs.filter(j => j.counter && (j.work_state === 'DONE' || (!j.taken_by && !needsHands(j))))
    const rest = jobs.filter(j => !atCounter.includes(j))
    const order = (a, b) => new Date(a.landed_at) - new Date(b.landed_at)
    return {
      total: (data?.jobs || []).length,
      waiting: rest.filter(j => !j.taken_by).sort(order),
      mine: rest.filter(j => j.taken_is_me),
      others: rest.filter(j => j.taken_by && !j.taken_is_me),
      atCounter,
    }
  }, [data, words])

  return (
    <div className="px-4 sm:px-5 py-5 bg-[var(--bg)] min-h-full">
      <div className="flex flex-col sm:flex-row sm:items-end gap-3 mb-4">
        <div>
          <h1 className="text-[22px] font-extrabold tracking-tight text-[var(--text)]">Work</h1>
          <p className="text-[13px] text-[var(--text-2)]">Front-desk orders from Print Octos and WhatsApp. Take one, check it, do it, done.</p>
        </div>
        <label className="sm:ml-auto sm:w-[340px] relative">
          <Icon name="search" size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-3)]" />
          <input value={search} onChange={e => setSearch(e.target.value)} inputMode="search"
            placeholder="Find an order: pickup code, name or phone"
            className="w-full h-[38px] pl-9 pr-3 rounded-[10px] border border-[var(--border)] bg-[var(--panel)] text-[16px] sm:text-[13px]
              text-[var(--text)] outline-none focus:border-[var(--text-3)]" />
        </label>
      </div>

      {isLoading && <div className="text-[13px] text-[var(--text-3)]">Loading…</div>}

      {!isLoading && (
        <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
          <div className="order-2 lg:order-none min-w-0">
            <Mine jobs={lists.mine} checks={checks} problems={problems} />
          </div>

          <div className="contents lg:flex lg:flex-col lg:gap-3.5">
            <div className="order-1 lg:order-none">
              <SideCard hot={lists.waiting.length > 0}>
                <SectionHead icon="inbox" tone="red" title="To take" count={lists.waiting.length}
                  note={lists.waiting.length ? 'Oldest first' : null} pulse={lists.waiting.length > 0} className="px-3.5 pt-2.5 pb-2" />
                {lists.waiting.length === 0
                  ? <div className="px-3.5 pb-2 pt-0.5 text-[12px] text-[var(--text-3)]">
                      {words ? 'No order to take matches that.' : 'Nothing waiting. You’ll hear the next one arrive.'}
                    </div>
                  : lists.waiting.map(j => <TakeRow key={j.id} job={j} />)}
              </SideCard>
            </div>

            {lists.atCounter.length > 0 && (
              <div className="order-3 lg:order-none">
                <SideCard>
                  <SectionHead icon="wallet" tone="amber" title="Pays at the counter" count={lists.atCounter.length} className="px-3.5 pt-2.5 pb-2" />
                  {lists.atCounter.map(j => <CounterRow key={j.id} job={j} />)}
                </SideCard>
              </div>
            )}

            {lists.others.length > 0 && (
              <div className="order-4 lg:order-none">
                <SideCard>
                  <SectionHead icon="users" tone="blue" title="With others" count={lists.others.length} className="px-3.5 pt-2.5 pb-2" />
                  {lists.others.map(j => <OtherRow key={j.id} job={j} />)}
                </SideCard>
              </div>
            )}
          </div>

          <div className="order-5 lg:col-span-2">
            <Shelf search={words} />
          </div>
        </div>
      )}
    </div>
  )
}
