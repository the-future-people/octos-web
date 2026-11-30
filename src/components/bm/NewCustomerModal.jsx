// src/components/bm/NewCustomerModal.jsx
//
// Registering a customer, at the counter's pace.
//
// The number comes first. It is checked as it is typed, and looked up the
// moment it is a real one: if the customer is already here, the form says
// so before anyone types a name, and "Use this customer" picks them
// instead. Then who they are; then anything optional. Light headings
// rather than boxes, so the whole form is short; the title sets the
// gender (still changeable); Enter registers; "Register another after
// this" keeps the form open for a group.
//
// A business on a person's number (30 Nov 2026): when the number typed for a
// business is already a person's, the form offers to register the business
// with them as its rep. The number stays theirs; the business uses it.

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createCustomer, lookupCustomer, getCustomers, registerBusinessOnNumber } from '../../api/bm'
import JobSuccessOverlay from '../shared/JobSuccessOverlay'
import PhoneInput from '../shared/PhoneInput'
import { invalidateAfterCustomerRegistered } from '../../api/invalidations'
import usePhone from '../../hooks/usePhone'

// The phone's look (18 Nov 2026): white grouped cards, 16px text so iOS
// never zooms into a field.
const P_SECTION = 'px-5 pt-5 pb-1.5 text-[13px] font-semibold uppercase tracking-[0.04em] text-[#8A8A8E]'
const P_CARD = 'mx-4 rounded-[16px] bg-white border border-black/[0.04] shadow-[0_3px_12px_rgba(17,24,39,0.05)] overflow-hidden'
const P_FIELD = 'w-full h-[48px] px-4 bg-transparent text-[16px] text-[#1C1C1E] outline-none placeholder:text-[#A1A1AA]'
const P_PHONE = '[&_input]:!text-[16px] [&_input]:!py-3 [&>div]:!rounded-[12px] [&>div]:!bg-[#F2F2F4] [&>div]:!border-transparent'

const LABEL = 'block text-[11px] font-semibold text-[var(--text-2)] mb-1'
const INPUT = `w-full px-3 py-2.5 text-sm bg-[var(--bg)] border border-[var(--border)] rounded-xl
               outline-none focus:border-[var(--border-dark)] transition-colors`
const OPT = <span className="font-normal text-[var(--text-3)]"> (optional)</span>
const REQ = <span className="text-[var(--red-text)]"> *</span>

const TYPES = [
  { value: 'INDIVIDUAL', label: 'Individual', sub: 'A person', tint: 'bg-indigo-100 text-indigo-700',
    icon: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></> },
  { value: 'BUSINESS', label: 'Business', sub: 'Company / firm', tint: 'bg-sky-100 text-sky-700',
    icon: <><path d="M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16" /><path d="M15 9h4a1 1 0 0 1 1 1v11M8 8h3M8 12h3M8 16h3M3 21h18" /></> },
  { value: 'INSTITUTION', label: 'Institution', sub: 'School / org', tint: 'bg-violet-100 text-violet-700',
    icon: <><path d="M2 9l10-5 10 5-10 5z" /><path d="M6 11v5c3 2 9 2 12 0v-5M22 9v5" /></> },
]

const GENDER_FROM_TITLE = { MR: 'MALE', MRS: 'FEMALE', MS: 'FEMALE' }

const BLANK = {
  title: 'MR', first_name: '', last_name: '', gender: 'MALE', date_of_birth: '',
  phone: '', secondary_phone: '', email: '', company_name: '', customer_type: 'INDIVIDUAL',
  institution_subtype: '', notes: '', address: '',
}

function useLookup() {
  const [status, setStatus] = useState(null)   // null | 'checking' | { found, customer }
  const timer = useRef(null)
  const abort = useRef(null)
  const lookup = phone => {
    clearTimeout(timer.current)
    abort.current?.abort()
    setStatus('checking')
    timer.current = setTimeout(async () => {
      const controller = new AbortController()
      abort.current = controller
      try {
        const res = await lookupCustomer({ phone, signal: controller.signal })
        setStatus({ found: true, customer: res.data })
      } catch (err) {
        if (err.name === 'CanceledError' || err.code === 'ERR_CANCELED') return
        setStatus(err.response?.status === 404 ? { found: false } : null)
      }
    }, 350)
  }
  const reset = () => { clearTimeout(timer.current); abort.current?.abort(); setStatus(null) }
  useEffect(() => () => { clearTimeout(timer.current); abort.current?.abort() }, [])
  return { status, lookup, reset }
}

const nameOf = c => (c.customer_type === 'INDIVIDUAL'
  ? [c.title, c.first_name, c.last_name].filter(Boolean).join(' ')
  : c.company_name || [c.first_name, c.last_name].filter(Boolean).join(' '))

/**
 * onClose, onSuccess   as before
 * onUseExisting        optional (customer) => void: "Use this customer" picks
 *                      them; without it, the form only says they are here.
 */
export default function NewCustomerModal({ onClose, onSuccess, onUseExisting }) {
  const queryClient = useQueryClient()
  const phone = usePhone()
  const [form, setForm] = useState(BLANK)
  const [phoneCheck, setPhoneCheck] = useState({ valid: false, problem: '' })
  const [altCheck, setAltCheck] = useState({ valid: true, problem: '', text: '' })
  const [genderTouched, setGenderTouched] = useState(false)
  const [another, setAnother] = useState(false)
  const [justDone, setJustDone] = useState('')
  const [formKey, setFormKey] = useState(0)          // fresh phone fields after "another"
  const [error, setError] = useState('')
  const [successName, setSuccessName] = useState(null)
  const { status: phoneStatus, lookup, reset: resetLookup } = useLookup()

  const [affQuery, setAffQuery] = useState('')
  const [affResults, setAffResults] = useState([])
  const [affiliation, setAffiliation] = useState(null)
  const affTimer = useRef(null)

  const isIndividual = form.customer_type === 'INDIVIDUAL'
  const orgWord = form.customer_type === 'BUSINESS' ? 'Business' : 'Institution'
  // The number is a person's, and this is a business: it may borrow theirs.
  const [borrow, setBorrow] = useState(null)
  const [borrowRole, setBorrowRole] = useState('REP')
  const lender = !isIndividual && phoneStatus?.found && phoneStatus.customer.customer_type === 'INDIVIDUAL'
    ? phoneStatus.customer : null
  const borrowing = !!(borrow && lender && borrow.id === lender.id)
  const ownNumber = () => { setBorrow(null); resetLookup(); set('phone', ''); setPhoneCheck({ valid: false, problem: '' }); setFormKey(k => k + 1) }

  const set = (key, val) => setForm(f => ({ ...f, [key]: val }))
  const setTitle = title => setForm(f => ({
    ...f, title,
    // The title suggests the gender, until someone chooses it themselves.
    ...(genderTouched || !GENDER_FROM_TITLE[title] ? {} : { gender: GENDER_FROM_TITLE[title] }),
  }))

  const onPhone = (number, meta) => {
    set('phone', number)
    setPhoneCheck(meta)
    if (meta.valid) lookup(number)
    else resetLookup()
  }

  const searchAff = q => {
    setAffQuery(q)
    clearTimeout(affTimer.current)
    if (q.trim().length < 2) { setAffResults([]); return }
    affTimer.current = setTimeout(async () => {
      try {
        const res = await getCustomers({ search: q, page_size: 6 })
        const list = Array.isArray(res.data) ? res.data : (res.data?.results || [])
        setAffResults(list.filter(c => c.customer_type === 'BUSINESS' || c.customer_type === 'INSTITUTION'))
      } catch { setAffResults([]) }
    }, 350)
  }

  const { mutate, isPending } = useMutation({
    mutationFn: payload => (payload.on_number ? registerBusinessOnNumber(payload.on_number, payload) : createCustomer(payload)),
    onSuccess: res => {
      invalidateAfterCustomerRegistered(queryClient)
      const name = nameOf(res.data) || 'Customer'
      if (another) {
        // Ready for the next one: same kind of customer, a clean form.
        setForm({ ...BLANK, customer_type: form.customer_type })
        setGenderTouched(false); setAffiliation(null); setAffQuery(''); setBorrow(null); setBorrowRole('REP')
        setPhoneCheck({ valid: false, problem: '' }); setAltCheck({ valid: true, problem: '', text: '' })
        resetLookup(); setFormKey(k => k + 1)
        setJustDone(name)
      } else {
        setSuccessName(name)
      }
    },
    onError: err => {
      const d = err.response?.data
      setError(d?.detail || (typeof d === 'object'
        ? Object.entries(d).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${Array.isArray(v) ? v[0] : v}`).join(' · ')
        : 'That didn’t save. Try again.'))
    },
  })

  function submit(e) {
    e?.preventDefault()
    setError('')
    if (borrowing) {
      if (!form.company_name.trim()) return setError(`Enter the ${orgWord.toLowerCase()}’s name.`)
      if (!form.address.trim()) return setError(`Enter the ${orgWord.toLowerCase()}’s address.`)
      return mutate({ on_number: borrow.id, company_name: form.company_name, address: form.address,
                      customer_type: form.customer_type, institution_subtype: form.institution_subtype,
                      email: form.email, role: borrowRole })
    }
    if (lender) return setError(`This is ${nameOf(lender)}’s number: choose how to register the ${orgWord.toLowerCase()}.`)
    if (!phoneCheck.valid) return setError(phoneCheck.problem || 'Enter their phone number.')
    if (phoneStatus === 'checking') return setError('One moment: checking the number…')
    if (phoneStatus?.found) return setError('This number is already registered.')
    if (altCheck.text?.trim() && !altCheck.valid) return setError(`Second number: ${altCheck.problem || 'check it.'}`)
    if (!isIndividual && !form.company_name.trim()) return setError(`Enter the ${orgWord.toLowerCase()}’s name.`)
    if (!isIndividual && !form.address.trim()) return setError(`Enter the ${orgWord.toLowerCase()}’s address.`)
    if (!form.first_name.trim()) return setError(isIndividual ? 'Enter their first name.' : 'Enter the contact person’s first name.')
    const payload = { ...form }
    if (!payload.date_of_birth) delete payload.date_of_birth
    if (affiliation) payload.affiliation = affiliation.id
    mutate(payload)
  }

  const close = () => { resetLookup(); onClose() }

  // ── The phone (18 Nov 2026), in the Overview's look ─────────────
  // The same form, as an iOS sheet: the kind of customer as a switch, then
  // white grouped cards (the number first, who they are, anything optional),
  // and Register in red at the foot, with "another after this" as a switch.
  const phoneSheet = phone && createPortal(
    <form onSubmit={submit} className="ios fixed inset-0 z-[9999] flex flex-col animate-slideUp" style={{ background: '#F6F6F8' }}>
      <div className="ios-bar shrink-0" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="h-[50px] px-2 grid grid-cols-[1fr_auto_1fr] items-center">
          <button type="button" onClick={close} className="justify-self-start text-[17px] text-[#D70015] px-2">Cancel</button>
          <span className="text-[16px] font-semibold text-[#111]">New customer</span><span />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto pb-6">
        {justDone && (
          <div className="mx-4 mt-3 px-3.5 py-2.5 rounded-[14px] bg-[#E8F8EE] text-[14px] text-[#15803D] font-medium">
            {justDone} registered. Ready for the next one.
          </div>
        )}

        {/* The kind of customer */}
        <div className="mx-4 mt-3 p-[3px] rounded-[12px] bg-black/[0.06] flex" role="radiogroup" aria-label="Kind of customer">
          {TYPES.map(t => {
            const on = form.customer_type === t.value
            return (
              <button key={t.value} type="button" role="radio" aria-checked={on} onClick={() => set('customer_type', t.value)}
                className={`flex-1 h-[36px] rounded-[9px] inline-flex items-center justify-center gap-1.5 text-[14px] font-semibold
                  ${on ? 'bg-white text-[#111] shadow-[0_2px_6px_rgba(0,0,0,0.10)]' : 'text-[#3A3A3C]'}`}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4" aria-hidden="true">{t.icon}</svg>
                {t.value === 'INDIVIDUAL' ? 'Person' : t.label}
              </button>
            )
          })}
        </div>

        {/* The number first: checked as it is typed */}
        <div className={P_SECTION}>Their number</div>
        <div className={`${P_CARD} px-4 py-3`}>
          <PhoneInput key={`p${formKey}`} value={form.phone} onChange={onPhone} autoFocus className={P_PHONE} />
          {phoneStatus === 'checking' && <p className="m-0 mt-2 text-[13px] text-[#8A8A8E]">Checking whether they’re already here…</p>}
          {phoneStatus?.found === false && <p className="m-0 mt-2 text-[13px] font-semibold text-[#15803D]">New number: carry on</p>}
          {lender && (
            <div className="mt-3 px-3.5 py-3 rounded-[14px] bg-[#EEF2FF]">
              <div className="text-[12.5px] font-semibold text-[#3730A3]">This number is a person’s</div>
              <div className="text-[15px] text-[#1E1B4B] mt-0.5">
                <b>{nameOf(lender)}</b>. {borrowing
                  ? `The ${orgWord.toLowerCase()} uses their number, with them as its contact.`
                  : `Register the ${orgWord.toLowerCase()} with them as its rep? The number stays theirs.`}
              </div>
              {borrowing ? (
                <button type="button" onClick={() => setBorrow(null)} className="mt-2 text-[15px] font-semibold text-[#3730A3]">Undo</button>
              ) : (
                <div className="mt-2.5 flex flex-col gap-2">
                  <button type="button" onClick={() => setBorrow(lender)}
                    className="w-full h-[44px] rounded-[12px] bg-[#1C1C1E] text-white text-[15px] font-semibold">Yes, with them as rep</button>
                  <button type="button" onClick={ownNumber}
                    className="w-full h-[44px] rounded-[12px] bg-white text-[#3730A3] text-[15px] font-semibold">Use the {orgWord.toLowerCase()}’s own number</button>
                  <button type="button" onClick={() => { if (onUseExisting) onUseExisting(lender); close() }}
                    className="w-full h-[44px] rounded-[12px] bg-white text-[#3730A3] text-[15px] font-semibold">
                    {onUseExisting ? 'It’s them: use their account' : 'It’s them: no need to register'}
                  </button>
                </div>
              )}
            </div>
          )}
          {phoneStatus?.found && !lender && (
            <div className="mt-3 px-3.5 py-3 rounded-[14px] bg-[#FFF2F2]">
              <div className="text-[12.5px] font-semibold text-[#B91C1C]">Already registered</div>
              <div className="text-[15.5px] font-semibold text-[#1C1C1E] truncate">{nameOf(phoneStatus.customer)}</div>
              <button type="button" onClick={() => { if (onUseExisting) onUseExisting(phoneStatus.customer); close() }}
                className="mt-2.5 w-full h-[40px] rounded-[12px] bg-[#1C1C1E] text-white text-[15px] font-semibold">
                {onUseExisting ? 'Use this customer' : 'No need to register'}
              </button>
            </div>
          )}
        </div>

        {/* Who they are */}
        <div className={P_SECTION}>{isIndividual ? 'Who they are' : `The ${orgWord.toLowerCase()}`}</div>
        <div className={`${P_CARD} divide-y divide-black/[0.06]`}>
          {!isIndividual && (
            <>
              <input value={form.company_name} onChange={e => set('company_name', e.target.value)} aria-label={`${orgWord} name`}
                placeholder={`${orgWord} name`} className={P_FIELD} />
              <input value={form.address} onChange={e => set('address', e.target.value)} aria-label="Address" placeholder="Address" className={P_FIELD} />
              {form.customer_type === 'INSTITUTION' && (
                <select value={form.institution_subtype} onChange={e => set('institution_subtype', e.target.value)} aria-label="Kind of institution"
                  className={`${P_FIELD} ${form.institution_subtype ? '' : 'text-[#8A8A8E]'}`}>
                  <option value="">Kind of institution (optional)</option>
                  <option value="SCHOOL">School</option><option value="UNIVERSITY">University</option>
                  <option value="HOSPITAL">Hospital</option><option value="GOVERNMENT">Government</option>
                  <option value="NGO">NGO</option><option value="CHURCH">Church</option><option value="OTHER">Other</option>
                </select>
              )}
            </>
          )}
          {!isIndividual && <div className="px-4 pt-3 pb-1 text-[12.5px] font-semibold text-[#8A8A8E]">Contact person</div>}
          {borrowing ? (
            <div className="flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block text-[16px] font-semibold text-[#1C1C1E] truncate">{nameOf(borrow)}</span>
                <span className="block text-[13px] text-[#8A8A8E]">From their account</span>
              </span>
              <select value={borrowRole} onChange={e => setBorrowRole(e.target.value)} aria-label="Their role"
                className="h-[36px] px-2 rounded-[9px] bg-[#F2F2F4] text-[16px] text-[#1C1C1E] outline-none">
                <option value="REP">Rep</option><option value="STAFF">Staff</option><option value="OWNER">Owner</option>
              </select>
            </div>
          ) : (<>
          <div className="flex items-center">
            <select value={form.title} onChange={e => setTitle(e.target.value)} aria-label="Title"
              className="h-[48px] pl-4 pr-1 bg-transparent text-[16px] text-[#1C1C1E] outline-none border-r border-black/[0.06]">
              <option value="MR">Mr</option><option value="MRS">Mrs</option><option value="MS">Ms</option>
              <option value="DR">Dr</option><option value="PROF">Prof</option><option value="OTHER">Other</option>
            </select>
            <input value={form.first_name} onChange={e => set('first_name', e.target.value)} aria-label="First name" placeholder="First name" className={P_FIELD} />
          </div>
          <input value={form.last_name} onChange={e => set('last_name', e.target.value)} aria-label="Last name" placeholder="Last name (optional)" className={P_FIELD} />
          </>)}
          {isIndividual && (
            <div className="flex items-center justify-between px-4 py-2">
              <span className="text-[16px] text-[#1C1C1E]">Gender</span>
              <div className="p-[2px] rounded-[9px] bg-black/[0.06] flex" role="radiogroup" aria-label="Gender">
                {[['MALE', 'Male'], ['FEMALE', 'Female']].map(([v, t]) => (
                  <button key={v} type="button" role="radio" aria-checked={form.gender === v} onClick={() => { set('gender', v); setGenderTouched(true) }}
                    className={`h-[30px] px-4 rounded-[7px] text-[14px] font-semibold ${form.gender === v ? 'bg-white text-[#111] shadow-[0_1px_4px_rgba(0,0,0,0.10)]' : 'text-[#3A3A3C]'}`}>
                    {t}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Anything optional */}
        <div className={P_SECTION}>Optional</div>
        <div className={`${P_CARD} divide-y divide-black/[0.06]`}>
          <div className="px-4 py-2.5">
            <div className="text-[12.5px] text-[#8A8A8E] mb-1.5">Second number</div>
            <PhoneInput key={`s${formKey}`} value={form.secondary_phone} placeholder="054 123 4567" className={P_PHONE}
              onChange={(number, meta) => { set('secondary_phone', meta.text?.trim() ? number : ''); setAltCheck(meta) }} />
          </div>
          <input type="email" value={form.email} onChange={e => set('email', e.target.value)} aria-label="Email" placeholder="Email" className={P_FIELD} />
          {isIndividual && (
            <label className="flex items-center justify-between gap-3 px-4 h-[48px]">
              <span className="text-[16px] text-[#1C1C1E]">Date of birth</span>
              <input type="date" value={form.date_of_birth} onChange={e => set('date_of_birth', e.target.value)}
                max={new Date().toISOString().slice(0, 10)} className="bg-transparent text-[16px] text-[#1C1C1E] outline-none text-right" />
            </label>
          )}
          {isIndividual && (affiliation ? (
            <div className="flex items-center justify-between gap-3 px-4 h-[48px]">
              <span className="min-w-0"><span className="block text-[12.5px] text-[#8A8A8E]">Works with</span>
                <span className="block text-[16px] font-semibold truncate">{affiliation.company_name || affiliation.full_name}</span></span>
              <button type="button" onClick={() => setAffiliation(null)} className="text-[15px] font-semibold text-[#D70015]">Remove</button>
            </div>
          ) : (
            <div>
              <input value={affQuery} onChange={e => searchAff(e.target.value)} aria-label="Works with" placeholder="Works with a business or institution" className={P_FIELD} />
              {affResults.map(c => (
                <button key={c.id} type="button" onClick={() => { setAffiliation(c); setAffQuery(''); setAffResults([]) }}
                  className="w-full px-4 py-2.5 text-left border-t border-black/[0.06] active:bg-black/[0.04]">
                  <span className="block text-[15.5px] font-semibold truncate">{c.company_name || c.full_name}</span>
                  <span className="block text-[12.5px] text-[#8A8A8E]">{c.phone}</span>
                </button>
              ))}
            </div>
          ))}
          <textarea rows={2} value={form.notes} onChange={e => set('notes', e.target.value)} aria-label="Notes"
            placeholder="Notes: “always wants matte”…" className="w-full px-4 py-3 text-[16px] bg-transparent outline-none resize-none placeholder:text-[#A1A1AA]" />
        </div>
      </div>

      <div className="shrink-0 bg-white border-t border-black/[0.08] px-4 pt-2.5" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 10px)' }}>
        {error && <p className="m-0 mb-2 text-[14px] text-[#B91C1C]">{error}</p>}
        <label className="flex items-center justify-between mb-2.5">
          <span className="text-[15px] text-[#1C1C1E]">Register another after this</span>
          <button type="button" role="switch" aria-checked={another} onClick={() => setAnother(a => !a)}
            className="relative w-[51px] h-[31px] rounded-full shrink-0 transition-colors" style={{ background: another ? '#34C759' : '#E5E5EA' }}>
            <span className="absolute top-[2px] w-[27px] h-[27px] rounded-full bg-white shadow-[0_2px_4px_rgba(0,0,0,0.2)] transition-[left]" style={{ left: another ? 22 : 2 }} />
          </button>
        </label>
        <button type="submit" disabled={isPending} className="w-full h-[50px] rounded-[16px] text-white text-[16px] font-semibold disabled:opacity-50"
          style={{ background: 'linear-gradient(135deg,#EF1C2C 0%,#C8000F 100%)' }}>
          {isPending ? 'Registering…' : borrowing ? `Register ${orgWord.toLowerCase()}` : 'Register customer'}
        </button>
      </div>
    </form>,
    document.body,
  )

  const modal = phone ? phoneSheet : createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 p-4 animate-fadeIn">
      <form onSubmit={submit}
            className="bg-[var(--panel)] rounded-2xl shadow-2xl w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden animate-slideUp">

        <div className="flex items-center gap-3 px-6 py-4 border-b border-[var(--border)] shrink-0">
          <span className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-700 grid place-items-center">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                 strokeLinejoin="round" className="w-5 h-5" aria-hidden="true">
              <circle cx="10" cy="8" r="4" /><path d="M2 21a8 8 0 0 1 14-5.3M19 14v6M16 17h6" />
            </svg>
          </span>
          <div className="min-w-0">
            <div className="font-bold text-lg text-[var(--text)]">Register customer</div>
            <div className="text-xs text-[var(--text-3)]">Start with their number: we’ll check they’re not already here</div>
          </div>
          <button type="button" onClick={close} aria-label="Close"
                  className="ml-auto w-8 h-8 grid place-items-center rounded-full hover:bg-[var(--bg)] text-[var(--text-3)]">✕</button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 pt-4 pb-2">
          {justDone && (
            <div className="mb-3 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
              ✓ {justDone} registered. Ready for the next one.
            </div>
          )}

          {/* What kind of customer */}
          <div className="grid grid-cols-3 gap-2">
            {TYPES.map(t => {
              const on = form.customer_type === t.value
              return (
                <button key={t.value} type="button" onClick={() => set('customer_type', t.value)}
                        className={`flex items-center gap-2.5 p-2.5 rounded-xl border-[1.5px] text-left transition-colors
                                    ${on ? 'border-indigo-500 bg-indigo-50/60' : 'border-[var(--border)] hover:border-[var(--border-dark)]'}`}>
                  <span className={`w-8 h-8 rounded-lg grid place-items-center shrink-0 ${t.tint}`}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                         strokeLinejoin="round" className="w-4 h-4" aria-hidden="true">{t.icon}</svg>
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-bold text-[var(--text)]">{t.label}</span>
                    <span className="block text-[10.5px] text-[var(--text-3)] truncate">{t.sub}</span>
                  </span>
                </button>
              )
            })}
          </div>

          {/* How to reach them: the number first */}
          <p className="mt-5 mb-2 text-[10px] font-black tracking-widest uppercase text-[var(--text-3)]">How to reach them</p>
          <label className={LABEL}>Phone{REQ}</label>
          <PhoneInput key={`p${formKey}`} value={form.phone} onChange={onPhone} autoFocus />
          {phoneStatus === 'checking' && <p className="mt-1 text-[11px] text-[var(--text-3)]">Checking whether they’re already here…</p>}
          {phoneStatus?.found === false && <p className="mt-1 text-[11px] font-semibold text-emerald-700">New number: carry on</p>}
          {lender && (
            <div className="mt-2 px-3.5 py-3 rounded-xl bg-indigo-50 border border-indigo-200">
              <p className="text-[10px] font-black tracking-wider text-indigo-800 uppercase">This number is a person’s</p>
              <p className="mt-1 text-sm text-indigo-950">
                <b>{nameOf(lender)}</b> · Individual. {borrowing
                  ? `The ${orgWord.toLowerCase()} uses their number, with them as its contact.`
                  : `Register the ${orgWord.toLowerCase()} with them as its rep? The number stays theirs, and the ${orgWord.toLowerCase()} uses it as its contact.`}
              </p>
              {borrowing ? (
                <button type="button" onClick={() => setBorrow(null)} className="mt-2 text-xs font-bold text-indigo-700">Undo</button>
              ) : (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button type="button" onClick={() => setBorrow(lender)}
                          className="px-3 py-2 rounded-lg bg-[var(--text)] text-white text-xs font-bold">Yes, with them as rep</button>
                  <button type="button" onClick={ownNumber}
                          className="px-3 py-2 rounded-lg border border-indigo-200 bg-white text-indigo-800 text-xs font-bold">Use the {orgWord.toLowerCase()}’s own number</button>
                  <button type="button" onClick={() => { if (onUseExisting) onUseExisting(lender); close() }}
                          className="px-3 py-2 rounded-lg border border-indigo-200 bg-white text-indigo-800 text-xs font-bold">
                    {onUseExisting ? 'It’s them: use their account' : 'It’s them: no need to register'}
                  </button>
                </div>
              )}
            </div>
          )}
          {phoneStatus?.found && !lender && (
            <div className="mt-2 flex items-center gap-3 px-3 py-2.5 rounded-xl bg-[var(--red-bg)] border border-[var(--red-border)]">
              <div className="min-w-0">
                <p className="text-[10px] font-black tracking-wider text-[var(--red-text)] uppercase">Already registered</p>
                <p className="text-xs text-[var(--red-text)] truncate">
                  {nameOf(phoneStatus.customer)} · {{ INDIVIDUAL: 'Individual', BUSINESS: 'Business', INSTITUTION: 'Institution' }[phoneStatus.customer.customer_type] || phoneStatus.customer.customer_type}
                </p>
              </div>
              {onUseExisting ? (
                <button type="button" onClick={() => { onUseExisting(phoneStatus.customer); close() }}
                        className="ml-auto shrink-0 px-3 py-2 rounded-lg bg-[var(--text)] text-white text-xs font-bold">
                  Use this customer
                </button>
              ) : (
                <button type="button" onClick={close}
                        className="ml-auto shrink-0 px-3 py-2 rounded-lg border border-[var(--red-border)] text-[var(--red-text)] text-xs font-bold">
                  No need to register
                </button>
              )}
            </div>
          )}
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={LABEL}>Second number{OPT}</label>
              <PhoneInput key={`s${formKey}`} value={form.secondary_phone} placeholder="054 123 4567"
                          onChange={(number, meta) => { set('secondary_phone', meta.text?.trim() ? number : ''); setAltCheck(meta) }} />
            </div>
            <div>
              <label className={LABEL}>Email{OPT}</label>
              <input type="email" value={form.email} onChange={e => set('email', e.target.value)}
                     placeholder="email@example.com" className={INPUT} />
            </div>
          </div>

          {/* Who they are */}
          <p className="mt-5 mb-2 text-[10px] font-black tracking-widest uppercase text-[var(--text-3)]">Who they are</p>
          {!isIndividual && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
              <div>
                <label className={LABEL}>{orgWord} name{REQ}</label>
                <input value={form.company_name} onChange={e => set('company_name', e.target.value)}
                       placeholder={form.customer_type === 'BUSINESS' ? 'e.g. Piwak Construction Ltd' : 'e.g. University of Ghana'}
                       className={INPUT} />
              </div>
              <div>
                <label className={LABEL}>Address{REQ}</label>
                <input value={form.address} onChange={e => set('address', e.target.value)}
                       placeholder="e.g. 12 Osu Badu Street, Accra" className={INPUT} />
              </div>
              {form.customer_type === 'INSTITUTION' && (
                <div className="sm:col-span-2">
                  <label className={LABEL}>Kind of institution{OPT}</label>
                  <select value={form.institution_subtype} onChange={e => set('institution_subtype', e.target.value)} className={INPUT}>
                    <option value="">Choose…</option>
                    <option value="SCHOOL">School</option><option value="UNIVERSITY">University</option>
                    <option value="HOSPITAL">Hospital</option><option value="GOVERNMENT">Government</option>
                    <option value="NGO">NGO</option><option value="CHURCH">Church</option><option value="OTHER">Other</option>
                  </select>
                </div>
              )}
            </div>
          )}
          {borrowing ? (
            <div>
              <label className={LABEL}>Contact</label>
              <div className="flex items-center gap-3 px-3 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-[var(--text)] truncate">{nameOf(borrow)}</div>
                  <div className="text-[11px] text-[var(--text-3)]">From their account. If the {orgWord.toLowerCase()} gets its own line later, add it on the {orgWord.toLowerCase()}.</div>
                </div>
                <label htmlFor="borrow-role" className="text-[11px] text-[var(--text-3)]">Role</label>
                <select id="borrow-role" value={borrowRole} onChange={e => setBorrowRole(e.target.value)}
                        className="px-2 py-1.5 text-sm bg-[var(--panel)] border border-[var(--border)] rounded-lg">
                  <option value="REP">Rep</option><option value="STAFF">Staff</option><option value="OWNER">Owner</option>
                </select>
              </div>
            </div>
          ) : (
          <div className="grid grid-cols-[88px_1fr_1fr] gap-3">
            <div>
              <label className={LABEL}>Title</label>
              <select value={form.title} onChange={e => setTitle(e.target.value)} className={INPUT}>
                <option value="MR">Mr</option><option value="MRS">Mrs</option><option value="MS">Ms</option>
                <option value="DR">Dr</option><option value="PROF">Prof</option><option value="OTHER">Other</option>
              </select>
            </div>
            <div>
              <label className={LABEL}>{isIndividual ? 'First name' : 'Contact’s first name'}{REQ}</label>
              <input value={form.first_name} onChange={e => set('first_name', e.target.value)} placeholder="First name" className={INPUT} />
            </div>
            <div>
              <label className={LABEL}>{isIndividual ? 'Last name' : 'Contact’s last name'}</label>
              <input value={form.last_name} onChange={e => set('last_name', e.target.value)} placeholder="Last name" className={INPUT} />
            </div>
          </div>
          )}
          {isIndividual && (
            <>
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={LABEL}>Gender</label>
                  <div className="flex p-0.5 rounded-xl bg-[var(--bg)] border border-[var(--border)]">
                    {[['MALE', 'Male'], ['FEMALE', 'Female']].map(([v, t]) => (
                      <button key={v} type="button" onClick={() => { set('gender', v); setGenderTouched(true) }}
                              className={`flex-1 py-2 rounded-[10px] text-sm transition-colors
                                          ${form.gender === v ? 'bg-[var(--panel)] font-bold text-[var(--text)] shadow-sm' : 'text-[var(--text-3)]'}`}>
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className={LABEL}>Date of birth{OPT}</label>
                  <input type="date" value={form.date_of_birth} onChange={e => set('date_of_birth', e.target.value)}
                         max={new Date().toISOString().slice(0, 10)} className={INPUT} />
                </div>
              </div>
              <div className="mt-3">
                <label className={LABEL}>Works with or belongs to{OPT}</label>
                {affiliation ? (
                  <div className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-blue-50 border border-blue-200">
                    <span className="text-sm font-semibold text-blue-800 truncate">{affiliation.company_name || affiliation.full_name}</span>
                    <button type="button" onClick={() => setAffiliation(null)} className="text-blue-400 hover:text-blue-700 ml-2">✕</button>
                  </div>
                ) : (
                  <div className="relative">
                    <input value={affQuery} onChange={e => searchAff(e.target.value)}
                           placeholder="Search a business or institution…" className={INPUT} />
                    {affResults.length > 0 && (
                      <div className="absolute z-20 left-0 right-0 mt-1 rounded-xl border border-[var(--border)] bg-[var(--panel)] shadow-lg overflow-hidden">
                        {affResults.map(c => (
                          <button key={c.id} type="button"
                                  onClick={() => { setAffiliation(c); setAffQuery(''); setAffResults([]) }}
                                  className="w-full px-3 py-2 text-left hover:bg-[var(--bg)] border-b border-[var(--border)] last:border-0">
                            <span className="block text-sm font-semibold truncate">{c.company_name || c.full_name}</span>
                            <span className="block text-[11px] text-[var(--text-3)]">{c.customer_type} · {c.phone}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Notes */}
          <p className="mt-5 mb-2 text-[10px] font-black tracking-widest uppercase text-[var(--text-3)]">Notes</p>
          <textarea rows={2} value={form.notes} onChange={e => set('notes', e.target.value)}
                    placeholder="Anything worth knowing: “always wants matte”…" className={`${INPUT} resize-none`} />

          {error && (
            <div className="mt-3 px-3 py-2.5 rounded-xl bg-[var(--red-bg)] border border-[var(--red-border)] text-xs text-[var(--red-text)]">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center gap-3 px-6 py-3.5 border-t border-[var(--border)] shrink-0">
          <label className="flex items-center gap-2 text-xs text-[var(--text-2)] cursor-pointer select-none">
            <input type="checkbox" checked={another} onChange={e => setAnother(e.target.checked)} className="w-4 h-4 accent-indigo-600" />
            Register another after this
          </label>
          <button type="button" onClick={close}
                  className="ml-auto px-4 py-2.5 rounded-xl border border-[var(--border)] text-sm font-semibold text-[var(--text-2)]">
            Cancel
          </button>
          <button type="submit" disabled={isPending}
                  className="px-5 py-2.5 rounded-xl bg-[var(--text)] text-white text-sm font-bold disabled:opacity-40">
            {isPending ? 'Registering…' : borrowing ? `Register ${orgWord.toLowerCase()} ↵` : 'Register customer ↵'}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  )

  return (
    <>
      {modal}
      {successName && (
        <JobSuccessOverlay jobNumber={successName} message="Customer registered"
                           onDone={() => { setSuccessName(null); onSuccess?.(); onClose() }} />
      )}
    </>
  )
}