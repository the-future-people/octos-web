// src/components/attendant/AttendantOverview.jsx
//
// The attendant's Today screen (redesigned 15 Dec 2026, from Khofi's newer
// design). Light and calm, with the loud things where the eye goes first:
//
//   left    the greeting (her streak), four tiles (jobs today against her
//           usual, waiting to pay, in progress, ready or done), who just
//           scanned in, Incoming (front-desk orders nobody has taken: the
//           loudest thing on the page, pulsing), and My jobs today, filtered
//           by where each job is
//   right   New job (greys and locks once recording closes), My shift
//           (opened, new jobs until, sign off by, with a countdown), Needs
//           you, and quick actions
//
// Sign-off stays where it was: the banner above every page and the rail
// under the top bar. Data: GET /api/v1/jobs/attendant/today/ every 30s, and
// the front-desk queue the Work tab and its badge share. Reaching her usual
// sets off confetti, once a day.
import { useEffect, useRef, useState, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../../context/AuthContext'
import { todayQuery } from '../../api/today'
import { deskQuery, needsHands, takeDeskJob, errorText } from '../../api/desk'
import QuickPriceCheck from './QuickPriceCheck'
import Confetti from './Confetti'

const RED = '#CC0000'

// ── Little helpers ───────────────────────────────────────────────────────

const money = n => Number(n || 0).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function clock(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  const h = d.getHours()
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}

function minutesSince(iso, now) {
  return iso ? Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000)) : 0
}

function waited(min) {
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min`
  return `${Math.floor(min / 60)} h ${min % 60} min`
}

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function useNow(ms) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

// A number that counts up to its new value instead of jumping.
function CountUp({ value, duration = 700 }) {
  const still = reducedMotion()
  const [moving, setShown] = useState(0)
  const from = useRef(0)
  useEffect(() => {
    const target = Number(value || 0)
    if (still) { from.current = target; return }
    const start = performance.now(), begin = from.current
    let frame
    const step = t => {
      const p = Math.min(1, (t - start) / duration)
      setShown(begin + (target - begin) * (1 - Math.pow(1 - p, 3)))
      if (p < 1) frame = requestAnimationFrame(step)
      else from.current = target
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [value, duration, still])
  return Math.round(still ? Number(value || 0) : moving).toLocaleString('en-GH')
}

const Icon = ({ children, size = 20, width = 1.8, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width}
    strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden>{children}</svg>
)

const card = 'rounded-2xl border border-[var(--border)] bg-[var(--panel)]'

// ── Greeting ─────────────────────────────────────────────────────────────

function Hello({ user, me, closed }) {
  const now = useNow(60_000)
  const hour = new Date(now).getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const name = me?.first_name || user?.first_name || ''
  return (
    <div className="today-rise">
      <h1 className="text-[20px] sm:text-[22px] leading-tight font-extrabold tracking-tight text-[var(--text)]">
        {greeting}, {name} <span aria-hidden>👋</span>
      </h1>
      <p className="text-[13px] text-[var(--text-2)] mt-0.5">
        {closed
          ? 'Good day’s work. Hand over what’s ready, then sign off.'
          : me?.streak > 0
            ? <>🔥 <b className="text-[var(--text)]">{me.streak}-day streak</b> hitting your usual. Keep it going.</>
            : 'Let’s keep jobs moving.'}
      </p>
    </div>
  )
}

// ── The four tiles ───────────────────────────────────────────────────────

const TILE_TONES = {
  red:   ['rgba(204,0,0,0.09)', RED],
  amber: ['rgba(245,158,11,0.14)', '#B45309'],
  blue:  ['rgba(37,99,235,0.11)', '#2563EB'],
  green: ['rgba(22,163,74,0.12)', '#16A34A'],
}

function Tile({ tone, icon, value, label, children, delay }) {
  const [bg, fg] = TILE_TONES[tone]
  return (
    <div className={`today-rise ${card} px-3 py-2.5 flex items-center gap-2.5 min-w-0`} style={{ animationDelay: `${delay}ms` }}>
      <span className="w-8 h-8 rounded-lg grid place-items-center shrink-0" style={{ background: bg, color: fg }}>
        <Icon size={16}>{icon}</Icon>
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[18px] leading-none font-extrabold text-[var(--text)] tabular-nums"><CountUp value={value} /></div>
        <div className="text-[11.5px] text-[var(--text-2)] mt-0.5 leading-tight truncate">{label}</div>
        {children}
      </div>
    </div>
  )
}

function Tiles({ me }) {
  const st = me.stages || {}
  const target = Math.max(me.target || 1, 1)
  const reached = me.total >= target
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
      <Tile tone="red" delay={40} value={me.total} label="Jobs today"
        icon={<><path d="m12 2 9 5-9 5-9-5z" /><path d="m3 12 9 5 9-5M3 17l9 5 9-5" /></>}>
        <div className="mt-1.5 h-1 rounded-full bg-[var(--today-chip)] overflow-hidden" title={`Your usual: ${me.target}`}>
          <div className="h-full rounded-full" style={{ width: `${Math.min(100, (me.total / target) * 100)}%`,
            background: reached ? '#16A34A' : RED, transition: 'width 1s ease' }} />
        </div>
        <div className="text-[10px] text-[var(--text-3)] mt-0.5 truncate">{reached ? 'Usual reached 🎉' : `Your usual: ${me.target}`}</div>
      </Tile>
      <Tile tone="amber" delay={80} value={st.to_pay} label="Waiting to pay"
        icon={<><rect x="2" y="6" width="20" height="13" rx="2" /><path d="M2 10h20M6 15h3" /></>} />
      <Tile tone="blue" delay={120} value={st.in_progress} label="In progress"
        icon={<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>} />
      <Tile tone="green" delay={160} value={(st.ready || 0) + (st.done || 0)} label="Ready or done"
        icon={<><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>} />
    </div>
  )
}

// ── Someone just scanned in ──────────────────────────────────────────────

function ScanIn({ scans, closed, onStartJob, onOpenChat }) {
  const [hidden, setHidden] = useState(() => new Set())
  const showing = (scans || []).filter(s => !hidden.has(s.id)).slice(0, 2)
  if (!showing.length) return null
  return (
    <div className="space-y-2">
      {showing.map(s => (
        <div key={s.id} className="today-slide relative flex flex-wrap items-center gap-3 rounded-xl border p-3 pr-10"
          style={{ borderColor: 'rgba(22,163,74,0.35)', background: 'rgba(22,163,74,0.07)' }}>
          <span className="w-9 h-9 rounded-full grid place-items-center bg-[#16A34A] text-white shrink-0">
            <Icon size={17} width={2.2}><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" />
              <rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 14h3v3M21 14v7h-7" /></Icon>
          </span>
          <div className="min-w-[180px] flex-1">
            <div className="text-[14px] text-[var(--text)]">
              <b>{s.name}</b> just scanned in{s.verified && <span title="Scanned the signed counter code" className="text-[#16A34A]"> ✓</span>}
            </div>
            <div className="text-[12px] text-[var(--text-3)]">
              {s.visits_this_month > 0 ? `${ordinal(s.visits_this_month)} visit this month` : 'First visit this month'} · {clock(s.at)}
            </div>
          </div>
          <div className="flex gap-2 w-full sm:w-auto pl-12 sm:pl-0">
            <button disabled={closed} onClick={() => onStartJob(s)}
              className="h-9 px-3.5 rounded-[10px] text-white text-[13px] font-bold disabled:opacity-40" style={{ background: RED }}>Start their job</button>
            <button onClick={() => onOpenChat(s.conversation_id)}
              className="h-9 px-3.5 rounded-[10px] border border-[var(--border)] bg-[var(--panel)] text-[13px] font-semibold text-[var(--text)]">Their chat</button>
          </div>
          <button onClick={() => setHidden(h => new Set(h).add(s.id))} aria-label="Dismiss"
            className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full grid place-items-center text-[var(--text-3)] hover:text-[var(--text)]">✕</button>
        </div>
      ))}
    </div>
  )
}

// ── Incoming: front-desk orders nobody has taken ────────────────────────

// The line as the Work tab names it ("A4 B&W Printing 1-sided — 40 pcs"),
// with "+2 more" when there are other services.
function orderLine(j) {
  const lines = (j.lines || []).filter(l => !l.addon)
  if (!lines.length) return j.title
  return `${lines[0].name}${lines.length > 1 ? ` +${lines.length - 1} more` : ''}`
}

// Its own name when it has one ("Contract copies"), else the service.
function orderName(j) {
  const line = orderLine(j) || ''
  const title = (j.title || '').trim()
  const own = title && !line.toLowerCase().includes(title.toLowerCase()) && !title.toLowerCase().includes((j.lines?.[0]?.name || '').toLowerCase())
  return own ? { name: title, detail: line } : { name: line, detail: '' }
}

function Incoming({ onNavigate }) {
  const now = useNow(30_000)
  const queryClient = useQueryClient()
  const { data } = useQuery(deskQuery)
  const [error, setError] = useState('')
  const take = useMutation({
    mutationFn: takeDeskJob,
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['deskQueue'] }); onNavigate('work') },
    onError: e => setError(errorText(e, 'Could not take it. Someone may have just taken it.')),
  })
  const waiting = (data?.jobs || []).filter(needsHands)
    .sort((a, b) => new Date(a.landed_at) - new Date(b.landed_at))
  if (!waiting.length) return null

  return (
    <section className={`today-incoming rounded-2xl border-[1.5px] bg-[var(--panel)] p-4`}
      style={{ borderColor: RED }} aria-live="polite">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-2">
        <span className="relative flex w-2.5 h-2.5">
          <span className="absolute inset-0 rounded-full animate-ping" style={{ background: RED, opacity: 0.5 }} />
          <span className="relative w-2.5 h-2.5 rounded-full" style={{ background: RED }} />
        </span>
        <h2 className="text-[16px] font-extrabold tracking-tight text-[var(--text)]">Incoming</h2>
        <span className="text-[12px] text-[var(--text-3)] sm:ml-auto">Front-desk orders · take one to start</span>
      </div>
      {error && <div className="text-[12.5px] text-[#B42318] mb-1">{error}</div>}
      {waiting.slice(0, 4).map(j => {
        const mins = minutesSince(j.landed_at, now)
        const paid = j.payment_state === 'SETTLED'
        const { name, detail } = orderName(j)
        return (
          <div key={j.id} className="today-slide flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-2 py-2.5 border-t border-[var(--border)]">
            <div className="min-w-0 flex-1 basis-full sm:basis-auto">
              <div className="text-[13.5px] font-bold text-[var(--text)] truncate">{j.customer} · {name}</div>
              <div className="text-[12px] text-[var(--text-2)] truncate">
                {detail ? `${detail} · ` : ''}{j.source}{j.counter?.code ? ` · pickup code ${j.counter.code}` : ''}
              </div>
            </div>
            <span className="text-[11px] font-bold rounded-md px-2 py-0.5 whitespace-nowrap"
              style={paid ? { background: 'rgba(22,163,74,0.12)', color: '#16A34A' }
                          : { background: 'rgba(245,158,11,0.14)', color: '#B45309' }}>
              {paid ? `Paid GHS ${money(j.paid)}` : j.counter ? 'Pays at the counter' : 'Not paid yet'}
            </span>
            <span className="text-[12px] font-bold whitespace-nowrap tabular-nums"
              style={{ color: mins >= 5 ? RED : 'var(--text-3)' }}>{waited(mins)}</span>
            <button onClick={() => { setError(''); take.mutate(j.id) }} disabled={take.isPending}
              className="ml-auto sm:ml-0 h-8 px-3.5 rounded-lg text-white text-[12.5px] font-bold disabled:opacity-60"
              style={{ background: RED }}>
              {take.isPending && take.variables === j.id ? 'Taking…' : 'Take it'}
            </button>
          </div>
        )
      })}
      {waiting.length > 4 && (
        <button onClick={() => onNavigate('work')} className="mt-1 text-[13px] font-semibold text-[var(--text-2)] hover:text-[var(--text)]">
          {waiting.length - 4} more in Work →
        </button>
      )}
    </section>
  )
}

// ── My jobs today ────────────────────────────────────────────────────────

const STAGE = {
  to_pay:      { label: 'Waiting to pay', bg: 'rgba(245,158,11,0.14)', fg: '#B45309' },
  in_progress: { label: 'In progress',    bg: 'rgba(37,99,235,0.11)',  fg: '#2563EB' },
  ready:       { label: 'Ready',          bg: 'rgba(22,163,74,0.12)',  fg: '#16A34A' },
  done:        { label: 'Done',           bg: 'var(--today-chip)',     fg: 'var(--text-3)' },
}

const FILTERS = [
  ['all', 'All', () => true],
  ['to_pay', 'To pay', j => j.stage === 'to_pay'],
  ['in_progress', 'In progress', j => j.stage === 'in_progress'],
  ['ready', 'Ready', j => j.stage === 'ready'],
  ['done', 'Done', j => j.stage === 'done'],
]

const SHOWN = 8

// Its own name first when it has one ("Contract copies · A4 B&W Printing"),
// otherwise just the service.
function jobName(j) {
  const service = j.service || j.what || ''
  const title = (j.title || '').trim()
  const same = !title || service.toLowerCase().includes(title.toLowerCase()) || title.toLowerCase().includes(service.toLowerCase())
  return same ? service : `${title} · ${service}`
}

function JobIcon({ service }) {
  const s = (service || '').toLowerCase()
  const path = /lamin/.test(s) ? <><path d="m12 2 9 5-9 5-9-5z" /><path d="m3 12 9 5 9-5" /></>
    : /bind/.test(s) ? <><rect x="6" y="3" width="12" height="18" rx="1" /><path d="M9 7h1M9 11h1M9 15h1" /></>
    : /passport/.test(s) ? <><rect x="5" y="3" width="14" height="18" rx="2" /><circle cx="12" cy="10" r="3" /><path d="M8 18a4 4 0 0 1 8 0" /></>
    : /scan/.test(s) ? <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10" />
    : /typ/.test(s) ? <><rect x="2" y="6" width="20" height="12" rx="2" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /></>
    : <><path d="M6 9V2h12v7" /><rect x="3" y="9" width="18" height="8" rx="2" /><path d="M6 14h12v8H6z" /></>
  return (
    <span className="w-8 h-8 rounded-lg bg-[var(--today-chip)] grid place-items-center text-[var(--text-2)] shrink-0">
      <Icon size={16}>{path}</Icon>
    </span>
  )
}

function MyJobs({ jobs, onNavigate }) {
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState(null)
  const [all, setAll] = useState(false)
  const words = (search || '').trim().toLowerCase()
  const test = FILTERS.find(f => f[0] === filter)[2]
  const list = jobs.filter(test).filter(j => !words || `${j.who} ${j.service} ${j.what}`.toLowerCase().includes(words))
  const shown = all ? list : list.slice(0, SHOWN)

  return (
    <section className={`today-rise ${card} p-4`} style={{ animationDelay: '120ms' }}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-2">
        <h2 className="text-[16px] font-extrabold tracking-tight text-[var(--text)] mr-1">My jobs today</h2>
        <div className="flex flex-wrap gap-1.5 order-3 sm:order-none basis-full sm:basis-auto">
          {FILTERS.map(([key, label, f]) => {
            const n = jobs.filter(f).length
            if (key !== 'all' && !n) return null
            const on = filter === key
            return (
              <button key={key} onClick={() => { setFilter(key); setAll(false) }}
                className={`h-7 px-2.5 rounded-full text-[12px] font-semibold transition-colors
                  ${on ? 'text-white' : 'bg-[var(--today-chip)] text-[var(--text-2)] hover:text-[var(--text)]'}`}
                style={on ? { background: RED } : undefined}>
                {label} ({n})
              </button>
            )
          })}
        </div>
        <button onClick={() => setSearch(s => (s === null ? '' : null))} aria-label="Search my jobs"
          className={`ml-auto w-8 h-8 rounded-lg border grid place-items-center transition-colors
            ${search !== null ? 'border-[var(--text-3)] text-[var(--text)]' : 'border-[var(--border)] text-[var(--text-2)]'}`}>
          <Icon size={15}><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></Icon>
        </button>
      </div>
      {search !== null && (
        <input autoFocus value={search} onChange={e => setSearch(e.target.value)} placeholder="A name or a service"
          className="w-full h-9 mb-2 px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[16px] sm:text-[14px] text-[var(--text)] outline-none focus:border-[var(--text-3)]" />
      )}

      {jobs.length === 0 ? (
        <p className="text-[13px] text-[var(--text-3)] py-5 text-center">Your first job of the day will show up here.</p>
      ) : list.length === 0 ? (
        <p className="text-[13px] text-[var(--text-3)] py-5 text-center">Nothing here.</p>
      ) : (
        <div>
          {shown.map((j, idx) => {
            const st = STAGE[j.stage] || STAGE.in_progress
            return (
              <button key={j.id} onClick={() => onNavigate('my-jobs')}
                className="today-slide w-full flex items-center gap-3 py-2 border-t border-[var(--border)] text-left hover:bg-[var(--today-chip)] rounded-sm"
                style={{ animationDelay: `${160 + Math.min(idx, 8) * 40}ms` }}>
                <JobIcon service={j.service} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-bold text-[var(--text)] truncate">{jobName(j)}</span>
                  <span className="block text-[11.5px] text-[var(--text-3)] truncate">
                    <b className="font-semibold text-[var(--text-2)]">{j.from_chat && '💬 '}{j.who}</b> · {j.source} · {clock(j.at)}
                  </span>
                </span>
                <span className="hidden md:block w-10 text-right text-[12.5px] font-semibold text-[var(--text-2)] tabular-nums shrink-0">
                  {j.quantity ? `×${j.quantity}` : ''}
                </span>
                <span className="hidden sm:block w-[84px] text-right text-[12.5px] font-bold text-[var(--text)] tabular-nums shrink-0">GHS {money(j.amount)}</span>
                <span className="w-[108px] flex justify-end shrink-0">
                  <span className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-bold whitespace-nowrap"
                    style={{ background: st.bg, color: st.fg }}>
                    <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'currentColor' }} />{st.label}
                  </span>
                </span>
              </button>
            )
          })}
          {list.length > SHOWN && (
            <button onClick={() => setAll(a => !a)}
              className="w-full pt-2.5 border-t border-[var(--border)] text-[12px] font-semibold text-[var(--text-2)] hover:text-[var(--text)]">
              {all ? 'Show fewer' : `Show all ${list.length}`}
            </button>
          )}
        </div>
      )}
    </section>
  )
}

// ── New job ──────────────────────────────────────────────────────────────

function NewJobButton({ closed, closesAt, onNewJob }) {
  if (closed) {
    return (
      <div aria-disabled="true" className="today-rise w-full rounded-xl py-2.5 flex items-center justify-center gap-3 bg-[var(--today-chip)] text-[var(--text-3)]">
        <Icon size={17}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></Icon>
        <span className="text-left leading-tight">
          <span className="block text-[14px] font-bold">New job</span>
          <span className="block text-[11px]">Recording closed{closesAt ? ` at ${clock(closesAt)}` : ''}</span>
        </span>
      </div>
    )
  }
  return (
    <button onClick={onNewJob}
      className="today-rise w-full rounded-xl h-11 flex items-center justify-center gap-2 text-white text-[15px] font-bold
        active:scale-[0.99] transition-[filter,transform] hover:brightness-95 shadow-[0_8px_18px_-10px_rgba(204,0,0,0.75)]"
      style={{ background: RED }}>
      <Icon size={18} width={2.4}><path d="M12 5v14M5 12h14" /></Icon>
      New job
    </button>
  )
}

// ── My shift ─────────────────────────────────────────────────────────────

function MyShift({ shift, closed }) {
  const now = useNow(1000)
  if (!shift) return null
  const start = new Date(shift.opens).getTime()
  const end = new Date(shift.sign_off).getTime()
  const closes = new Date(shift.recording_closes).getTime()
  const span = Math.max(end - start, 1)
  const at = t => Math.min(100, Math.max(0, ((t - start) / span) * 100))
  const toRecord = Math.max(0, closes - now)
  const toSignOff = Math.max(0, end - now)
  const evening = closed || toRecord === 0
  const left = evening ? toSignOff : toRecord
  const h = Math.floor(left / 3_600_000), m = Math.floor(left / 60_000) % 60
  const span_ = `${h ? `${h} h ` : ''}${m} min`
  const tight = left < 30 * 60_000

  return (
    <section className={`today-rise ${card} p-4`} style={{ animationDelay: '60ms' }}>
      <h3 className="flex items-center gap-2 text-[14px] font-extrabold text-[var(--text)]">
        <Icon size={16}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Icon>My shift
      </h3>
      <div className="relative h-1.5 rounded-full bg-[var(--today-chip)] mt-3 mb-2.5">
        <div className="absolute inset-y-0 left-0 rounded-full"
          style={{ width: `${at(now)}%`, background: evening ? '#F59E0B' : RED, transition: 'width 1s linear' }} />
        <span className="absolute -top-1 w-0.5 h-3.5 rounded bg-[var(--text)]" style={{ left: `${at(closes)}%` }}
          title={`New jobs until ${clock(shift.recording_closes)}`} />
      </div>
      <div className="grid grid-cols-3 text-[10.5px] text-[var(--text-3)]">
        <div>Opened<b className="block text-[12.5px] text-[var(--text)]">{clock(shift.opens)}</b></div>
        <div className="text-center">New jobs until<b className="block text-[12.5px] text-[var(--text)]">{clock(shift.recording_closes)}</b></div>
        <div className="text-right">Sign off by<b className="block text-[12.5px] text-[var(--text)]">{clock(shift.sign_off)}</b></div>
      </div>
      <div className="mt-2.5 rounded-lg px-2.5 py-1.5 text-[12px]"
        style={evening ? { background: 'rgba(245,158,11,0.13)', color: '#92400E' }
                       : { background: 'var(--today-chip)', color: 'var(--text-2)' }}>
        {left === 0
          ? 'Past the sign-off time'
          : <><b style={{ color: evening ? '#B45309' : tight ? RED : 'var(--text)' }}>{span_}</b> left to {evening ? 'sign off' : 'record jobs'}</>}
      </div>
    </section>
  )
}

// ── Needs you ────────────────────────────────────────────────────────────

const URGENT_MINUTES = 5

function needItems(needs, now) {
  const items = []
  const { pickups, chats, drafts } = needs || {}
  if (pickups?.count) {
    items.push({
      key: 'pickups', to: 'collect', tone: '#16A34A',
      title: `${pickups.count} ready for handover`,
      sub: pickups.oldest_ready_at ? `Oldest ready since ${clock(pickups.oldest_ready_at)}` : 'Waiting at the counter',
      icon: <><path d="M6 7h12l1 13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z" /><path d="M9 10V6a3 3 0 0 1 6 0v4" /></>,
    })
  }
  if (chats?.count) {
    const m = minutesSince(chats.since, now)
    items.push({
      key: 'chats', to: 'inbox', chatId: chats.first_id, urgent: m >= URGENT_MINUTES, tone: RED,
      title: chats.count === 1 ? 'Octos passed you a chat' : `Octos passed you ${chats.count} chats`,
      sub: `${chats.first_name}${chats.since ? ` · waiting ${waited(m)}` : ''}`,
      icon: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
    })
  }
  if (drafts?.count) {
    items.push({
      key: 'drafts', to: 'drafts', tone: '#71717A',
      title: `${drafts.count} draft${drafts.count === 1 ? '' : 's'} to finish`,
      sub: drafts.first ? `${drafts.first.who}: ${drafts.first.what}` : 'Saved when New job was closed',
      icon: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></>,
    })
  }
  return items
}

function NeedsYou({ needs, onNavigate, onOpenChat }) {
  const now = useNow(30_000)
  const items = needItems(needs, now)
  return (
    <section className={`today-rise ${card} p-4`} style={{ animationDelay: '100ms' }}>
      <h3 className="flex items-center gap-2 text-[14px] font-extrabold text-[var(--text)]">
        <Icon size={16} className="text-[#CC0000]"><path d="M13 2 3 14h9l-1 8 10-12h-9z" /></Icon>Needs you
        {items.length > 0 && (
          <span className="ml-auto min-w-[18px] h-[18px] px-1 rounded-full text-white text-[10.5px] font-bold grid place-items-center"
            style={{ background: RED }}>{items.length}</span>
        )}
      </h3>
      {items.length === 0 ? (
        <div className="flex items-center gap-2.5 mt-2.5 rounded-xl border border-[var(--border)] px-3 py-2">
          <span className="w-7 h-7 rounded-lg grid place-items-center text-white bg-[#16A34A] shrink-0">
            <Icon size={13} width={3}><path d="M20 6 9 17l-5-5" /></Icon>
          </span>
          <div>
            <div className="text-[12.5px] font-bold text-[var(--text)]">All clear</div>
            <div className="text-[11.5px] text-[var(--text-3)]">Nothing is waiting on you.</div>
          </div>
        </div>
      ) : items.map(i => (
        <button key={i.key} onClick={() => (i.chatId ? onOpenChat(i.chatId) : onNavigate(i.to))}
          className={`today-slide w-full flex items-center gap-2.5 mt-2.5 rounded-xl border px-3 py-2 text-left transition-colors
            ${i.urgent ? 'today-urgent border-[rgba(204,0,0,0.35)]' : 'border-[var(--border)] hover:bg-[var(--today-chip)]'}`}>
          <span className="w-8 h-8 rounded-lg grid place-items-center shrink-0"
            style={{ background: `${i.tone}1F`, color: i.tone }}>
            <Icon size={16}>{i.icon}</Icon>
          </span>
          <span className="min-w-0 flex-1">
            <span className={`block text-[13px] font-bold ${i.urgent ? 'text-[#B42318]' : 'text-[var(--text)]'}`}>{i.title}</span>
            <span className="block text-[11.5px] text-[var(--text-2)] truncate">{i.sub}</span>
          </span>
          <Icon size={14} width={2.2} className="text-[var(--text-3)]"><path d="m9 18 6-6-6-6" /></Icon>
        </button>
      ))}
    </section>
  )
}

// ── Quick actions ────────────────────────────────────────────────────────

function PriceCheckWindow({ onClose }) {
  useEffect(() => {
    const esc = e => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  return createPortal(
    <div className="fixed inset-0 z-[9990] bg-black/40 flex items-start sm:items-center justify-center p-4 pt-20 sm:pt-4"
      onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="relative w-full max-w-md">
        <button onClick={onClose} aria-label="Close"
          className="absolute -top-10 right-0 w-8 h-8 rounded-full bg-white/90 text-[#16181D] grid place-items-center">✕</button>
        <QuickPriceCheck />
      </div>
    </div>,
    document.body,
  )
}

function QuickActions({ onRegisterCustomer, onNavigate }) {
  const [pricing, setPricing] = useState(false)
  const actions = [
    ['Register customer', onRegisterCustomer, <><circle cx="10" cy="8" r="4" /><path d="M2 21a8 8 0 0 1 16 0M19 5v4M17 7h4" /></>],
    ['Hand over a job', () => onNavigate('collect'), <><path d="M6 7h12l1 13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z" /><path d="M9 10V6a3 3 0 0 1 6 0v4" /></>],
    ['Check a price', () => setPricing(true), <><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3M9 11h4M11 9v4" /></>],
    ['Price list', () => onNavigate('services'), <><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z" /><circle cx="7.5" cy="7.5" r="1.5" /></>],
  ]
  return (
    <section className={`today-rise ${card} p-4`} style={{ animationDelay: '140ms' }}>
      <h3 className="text-[14px] font-extrabold text-[var(--text)]">Quick actions</h3>
      <div className="grid grid-cols-2 gap-2 mt-2.5">
        {actions.map(([label, go, icon]) => (
          <button key={label} onClick={go}
            className="rounded-xl border border-[var(--border)] px-2 py-2.5 flex flex-col items-center gap-1.5 text-[12px] font-semibold
              text-[var(--text)] hover:bg-[var(--today-chip)] active:scale-[0.98] transition-[background,transform]">
            <Icon size={16} className="text-[var(--text-2)]">{icon}</Icon>
            {label}
          </button>
        ))}
      </div>
      {pricing && <PriceCheckWindow onClose={() => setPricing(false)} />}
    </section>
  )
}

// ── Confetti, once a day ─────────────────────────────────────────────────

function useTargetConfetti(me, userId) {
  const [show, setShow] = useState(false)
  useEffect(() => {
    if (!me || !userId || me.total < me.target) return
    const key = `octos.confetti.${userId}.${new Date().toDateString()}`
    try {
      if (localStorage.getItem(key)) return
      localStorage.setItem(key, '1')
    } catch { /* private window: it may show again */ }
    const t = setTimeout(() => setShow(true), 900)
    return () => clearTimeout(t)
  }, [me, userId])
  const done = useCallback(() => setShow(false), [])
  return [show, done]
}

// ── The screen ───────────────────────────────────────────────────────────

function Skeleton() {
  return (
    <div className="p-4 sm:p-5 grid lg:grid-cols-[minmax(0,1fr)_280px] gap-4">
      <div className="space-y-4">
        <div className="h-16 w-72 rounded-xl bg-[var(--panel)] animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {[0, 1, 2, 3].map(i => <div key={i} className="h-16 rounded-[18px] bg-[var(--panel)] animate-pulse" />)}
        </div>
        <div className="h-72 rounded-[18px] bg-[var(--panel)] animate-pulse" />
      </div>
      <div className="space-y-4">
        <div className="h-16 rounded-2xl bg-[var(--panel)] animate-pulse" />
        <div className="h-40 rounded-[18px] bg-[var(--panel)] animate-pulse" />
      </div>
    </div>
  )
}

export default function AttendantOverview({
  onNavigate, onNewJob, onRegisterCustomer, onOpenChat, onStartChatJob, recordingClosed = false,
}) {
  const { user } = useAuth()
  const { data, isError } = useQuery(todayQuery)
  const now = useNow(15_000)
  const [confetti, confettiDone] = useTargetConfetti(data?.me, user?.id)

  if (!data) {
    if (isError) return <div className="p-6 text-sm text-[var(--text-3)]">Today could not load. It will try again in a moment.</div>
    return <Skeleton />
  }

  const { me, needs, jobs, shift, scans } = data
  const closed = recordingClosed || !!(shift && now >= new Date(shift.recording_closes).getTime())
  const startJob = s => onStartChatJob?.({ conversationId: s.conversation_id, customerId: s.customer_id, name: s.name, phone: s.phone })

  // Two columns on a wide screen. On a phone, one: New job straight after the
  // greeting, then whatever is arriving, then the rest.
  return (
    <div className="min-h-full bg-[var(--bg)] p-4 sm:p-5">
      <div className="flex flex-col gap-3 lg:grid lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-4 lg:items-start">
        <div className="contents lg:flex lg:flex-col lg:gap-3 lg:min-w-0">
          <div className="order-1 lg:order-none"><Hello user={user} me={me} closed={closed} /></div>
          <div className="order-4 lg:order-none"><Tiles me={me} /></div>
          <div className="order-3 lg:order-none empty:hidden"><ScanIn scans={scans} closed={closed} onStartJob={startJob} onOpenChat={onOpenChat} /></div>
          <div className="order-3 lg:order-none empty:hidden"><Incoming onNavigate={onNavigate} /></div>
          <div className="order-6 lg:order-none"><MyJobs jobs={jobs || []} onNavigate={onNavigate} /></div>
        </div>
        <div className="contents lg:flex lg:flex-col lg:gap-3 lg:min-w-0">
          <div className="order-2 lg:order-none"><NewJobButton closed={closed} closesAt={shift?.recording_closes} onNewJob={onNewJob} /></div>
          <div className="order-7 lg:order-none"><MyShift shift={shift} closed={closed} /></div>
          <div className="order-5 lg:order-none"><NeedsYou needs={needs} onNavigate={onNavigate} onOpenChat={onOpenChat} /></div>
          <div className="order-8 lg:order-none"><QuickActions onRegisterCustomer={onRegisterCustomer} onNavigate={onNavigate} /></div>
        </div>
      </div>
      {confetti && <Confetti onDone={confettiDone} />}
    </div>
  )
}
