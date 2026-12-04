// src/components/bm/billing.js
// Bill it: pay later (3 Dec 2026), the small helpers the job pages share.
// Kept apart from BillSheet.jsx: a component file exports only components.

// Whether the job page offers "Bill it: pay later": the manager or owner, on
// a job with money owed that isn't billed yet. The server has the last word.
export const billable = file => !!file && file.may_bill && !file.bill
  && parseFloat(file.facts?.balance || 0) > 0 && file.states?.payment?.code !== 'SETTLED'

// "Billed · due Thu 10 Dec", or "Billed · 3 days overdue".
export const billWords = bill => (bill.overdue_days > 0
  ? `Billed · ${bill.overdue_days} day${bill.overdue_days > 1 ? 's' : ''} overdue`
  : `Billed · due ${new Date(`${bill.due_date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}`)
