// src/components/bm/BillSheet.jsx
//
// Bill it: pay later (3 Dec 2026). Work that goes out now and is paid later:
// a company we know, too busy to come and pay, or a quote whose work is done
// and gone (Mr. Dwumfour's). The manager or owner bills it; the customer gets
// the invoice on WhatsApp, due in 7 days (company policy). Without a credit
// account it needs a reason, and the owner is told. With one, it must fit
// the limit. Used by the job page (computer and phone) and the Proformas tab.
//   kind 'job'      GET/POST /api/v1/jobs/<id>/bill/
//   kind 'proforma' GET/POST /api/v1/jobs/proformas/<id>/bill/
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import client from '../../api/client'

const money = n => `GHS ${Number(n || 0).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const longDay = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
const url = (kind, id) => (kind === 'proforma' ? `/api/v1/jobs/proformas/${id}/bill/` : `/api/v1/jobs/${id}/bill/`)

export default function BillSheet({ kind = 'job', id, title, onClose, onDone }) {
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')
  const [said, setSaid] = useState('')

  const { data: s, isLoading, error } = useQuery({
    queryKey: ['bill-sheet', kind, id],
    queryFn: () => client.get(url(kind, id)).then(r => r.data),
    staleTime: 0,
  })

  const bill = useMutation({
    mutationFn: () => client.post(url(kind, id), { reason: reason.trim() }).then(r => r.data),
    onSuccess: data => {
      const jobId = kind === 'job' ? id : data?.job?.id
      for (const key of [['job-file', jobId], ['job-invoices', jobId], ['cashierBalances'], ['proformas'],
                         ['paymentQueue'], ['jobs']]) {
        queryClient.invalidateQueries({ queryKey: key })
      }
      onDone?.(data)
      onClose()
    },
    onError: err => setSaid(err?.response?.data?.detail || 'That did not work. Try again.'),
  })

  if (!s) {
    return createPortal(
      <div className="fixed inset-0 z-[10000] grid place-items-center bg-black/40 p-4" onClick={onClose}>
        <div className="bg-[var(--panel)] rounded-2xl p-6 text-sm text-[var(--text-3)]">
          {isLoading ? 'Loading…' : error?.response?.data?.detail || 'This could not be loaded.'}
        </div>
      </div>, document.body)
  }

  const needsReason = s.needs_reason && !s.problem
  const ready = !s.problem && (!s.needs_reason || reason.trim().length > 0) && !bill.isPending
  const go = () => {
    setSaid('')
    if (s.needs_reason && !reason.trim()) { setSaid('Say in a line why they are paying later.'); return }
    bill.mutate()
  }

  return createPortal(
    <div className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center bg-black/40 sm:p-4" onClick={onClose}>
      <div role="dialog" aria-label="Bill it: pay later" onClick={e => e.stopPropagation()}
        className="w-full sm:max-w-md bg-[var(--panel)] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden animate-slideUp">
        <div className="flex items-center gap-2 px-5 py-4 border-b border-[var(--border)]">
          <div className="min-w-0">
            <div className="text-[15px] font-black text-[var(--text)]">Bill it: pay later</div>
            <div className="text-[12px] text-[var(--text-3)] truncate">{title || s.ref}</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="ml-auto w-9 h-9 rounded-full grid place-items-center text-[var(--text-3)] hover:bg-[var(--bg)]">✕</button>
        </div>

        <div className="px-5 py-4 space-y-3.5 max-h-[75vh] overflow-y-auto">
          <div className="rounded-xl bg-[var(--bg)] px-4 py-3 text-[13.5px] space-y-1.5">
            <div className="flex justify-between gap-3"><span className="text-[var(--text-2)]">Bill to</span><span className="font-bold text-right">{s.bill_to}</span></div>
            {s.phone && <div className="flex justify-between gap-3"><span className="text-[var(--text-2)]">Invoice goes to</span><span className="font-mono">{s.phone}</span></div>}
            <div className="flex justify-between gap-3"><span className="text-[var(--text-2)]">Amount</span><span className="font-mono font-bold">{money(s.amount)}</span></div>
            <div className="flex justify-between gap-3"><span className="text-[var(--text-2)]">Due</span><span className="font-bold text-right">{longDay(s.due_date)} <span className="font-normal text-[var(--text-3)]">· {s.due_days} days</span></span></div>
          </div>

          {s.problem ? (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-800">{s.problem}</div>
          ) : s.credit_account ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[13px] text-emerald-900">
              <b>Credit account.</b> {s.credit_words}
            </div>
          ) : (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[13px] text-amber-900">
              <b>No credit account.</b> Say why they are paying later. The owner is told.
            </div>
          )}

          {needsReason && (
            <div>
              <label htmlFor="bill-reason" className="block text-[11px] font-extrabold tracking-wider text-[var(--text-2)] mb-1.5">WHY THEY PAY LATER</label>
              <textarea id="bill-reason" rows={2} maxLength={300} value={reason} onChange={e => setReason(e.target.value)}
                placeholder="e.g. Company we know, paying by Friday"
                className="w-full px-3 py-2.5 rounded-xl border border-black/15 text-[16px] leading-snug resize-none focus:outline-none focus:border-[var(--text)]" />
            </div>
          )}

          <div className="text-[12.5px] text-[var(--text-2)]">
            <div className="font-bold text-[var(--text)] mb-1">What happens</div>
            <ul className="space-y-1 list-disc pl-4">
              <li>The job is marked done and handed over, and shows as owed.</li>
              <li>It leaves the cashier's queue. When they pay, the cashier takes it from Balances, in parts or whole.</li>
              <li>They get the invoice on WhatsApp (or by SMS if WhatsApp can't reach them).</li>
              <li>On the due date, if it's unpaid, Octos reminds them once and tells you.</li>
            </ul>
          </div>

          {said && <div className="text-[13px] font-semibold text-red-600">{said}</div>}
        </div>

        <div className="flex gap-2 px-5 py-3 border-t border-[var(--border)]">
          <button type="button" onClick={onClose} className="h-11 px-4 rounded-xl border border-black/15 text-[14px] font-bold">Cancel</button>
          <button type="button" onClick={go} disabled={!ready}
            className="flex-1 h-11 rounded-xl bg-[var(--text)] text-white text-[14px] font-bold disabled:opacity-40">
            {bill.isPending ? 'Billing…' : `Bill ${money(s.amount)} · due ${new Date(`${s.due_date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}`}
          </button>
        </div>
      </div>
    </div>, document.body)
}
