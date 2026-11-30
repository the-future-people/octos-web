// src/components/bm/Customers.jsx
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getCustomers, getCreditAccountsBM, getWalletBalancesBM } from '../../api/bm'
import NewCustomerModal from './NewCustomerModal'
import CustomerProfileModal from './CustomerProfileModal'
import usePhone from '../../hooks/usePhone'
import CustomersPhone from './CustomersPhone'

function timeAgo(dateStr) {
  if (!dateStr) return '—'
  const diff = Math.floor((Date.now() - new Date(dateStr)) / 86400000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  if (diff < 30)  return `${diff}d ago`
  if (diff < 365) return `${Math.floor(diff/30)}mo ago`
  return `${Math.floor(diff/365)}y ago`
}

function toTitleCase(str) {
  if (!str) return str
  return str.toLowerCase().replace(/\b\w/g, c => c.toUpperCase())
}

const TIER_COLORS = {
  VIP:     'bg-amber-50 text-amber-700 border-amber-200',
  PREMIUM: 'bg-blue-50 text-blue-700 border-blue-200',
  REGULAR: 'bg-zinc-50 text-zinc-600 border-zinc-200',
}

const TYPE_COLORS = {
  INDIVIDUAL:  'bg-[var(--bg)] text-[var(--text-3)] border-[var(--border)]',
  BUSINESS:    'bg-blue-50 text-blue-700 border-blue-200',
  INSTITUTION: 'bg-violet-50 text-violet-700 border-violet-200',
}

function fmtGhs(amount) {
  return `GHS ${parseFloat(amount || 0).toLocaleString('en-GH', { minimumFractionDigits: 2 })}`
}

// Credit and wallet are opposite exposures — money owed to the branch and
// money the branch holds for a customer — and are never netted against each
// other. This is a position to read, not a counter to work: settlement and
// reactivation both happen through the cashier, and an account clears its
// own suspension automatically once the balance reaches zero.
function BalancesPanel() {
  const { data: creditData, isLoading: creditLoading } = useQuery({
    queryKey: ['bmCreditAccounts'],
    queryFn:  () => getCreditAccountsBM().then(r => r.data),
    staleTime: 30_000,
  })

  const { data: walletData, isLoading: walletLoading } = useQuery({
    queryKey: ['bmWalletBalances'],
    queryFn:  () => getWalletBalancesBM().then(r => r.data),
    staleTime: 30_000,
  })

  const accounts = Array.isArray(creditData) ? creditData : (creditData?.results || [])
  const wallets  = Array.isArray(walletData) ? walletData : []

  const owing     = accounts.filter(a => parseFloat(a.current_balance || 0) > 0)
  const suspended = owing.filter(a => a.status === 'SUSPENDED')
  const current   = owing.filter(a => a.status !== 'SUSPENDED')

  const totalOwed = owing.reduce((s, a) => s + parseFloat(a.current_balance || 0), 0)
  const totalHeld = wallets.reduce((s, w) => s + parseFloat(w.balance || 0), 0)

  if (creditLoading || walletLoading) {
    return (
      <div className="space-y-2">
        {[1,2,3].map(i => (
          <div key={i} className="h-16 bg-[var(--panel)] border border-[var(--border)]
            rounded-xl animate-pulse" />
        ))}
      </div>
    )
  }

  return (
    <div className="space-y-5">

      <div className="grid grid-cols-2 gap-3">
        <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl px-4 py-3">
          <div className="text-[10px] font-bold text-[var(--text-3)] uppercase tracking-wider mb-1">
            Owed to the branch
          </div>
          <div className="font-mono font-black text-xl text-[var(--amber-text)]">
            {fmtGhs(totalOwed)}
          </div>
          <div className="text-[10px] text-[var(--text-3)] mt-0.5">
            across {owing.length} account{owing.length !== 1 ? 's' : ''}
            {suspended.length > 0 ? ` · ${suspended.length} suspended` : ''}
          </div>
        </div>

        <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl px-4 py-3">
          <div className="text-[10px] font-bold text-[var(--text-3)] uppercase tracking-wider mb-1">
            Held for customers
          </div>
          <div className="font-mono font-black text-xl text-[var(--text)]">
            {fmtGhs(totalHeld)}
          </div>
          <div className="text-[10px] text-[var(--text-3)] mt-0.5">
            {wallets.length} wallet{wallets.length !== 1 ? 's' : ''}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">

        <section className="rounded-2xl border border-[var(--amber-border)]
          bg-[var(--amber-bg)] overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--amber-border)]">
            <h3 className="text-sm font-bold text-[var(--amber-text)]">Outstanding credit</h3>
            <p className="text-[11px] text-[var(--amber-text)] opacity-70 mt-0.5">
              Settled at the counter — an account clears its own suspension once paid
            </p>
          </div>
          <div className="p-3 space-y-2 max-h-[420px] overflow-y-auto">
            {owing.length === 0 ? (
              <p className="text-xs text-[var(--text-3)] py-6 text-center">Nothing outstanding</p>
            ) : (
              <>
                {current.map(a => <CreditRow key={a.id} account={a} />)}
                {suspended.length > 0 && (
                  <>
                    <div className="flex items-center gap-2 pt-3 pb-1">
                      <span className="text-[10px] font-bold text-[var(--red-text)]
                        uppercase tracking-wider">
                        Suspended — past terms
                      </span>
                      <div className="flex-1 h-px bg-[var(--red-border)]" />
                    </div>
                    {suspended.map(a => <CreditRow key={a.id} account={a} suspended />)}
                  </>
                )}
              </>
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-[var(--border)]
          bg-[var(--panel)] overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border)]">
            <h3 className="text-sm font-bold text-[var(--text)]">Wallet credit held</h3>
            <p className="text-[11px] text-[var(--text-3)] mt-0.5">
              Expires after six months without activity
            </p>
          </div>
          <div className="p-3 space-y-2 max-h-[420px] overflow-y-auto">
            {wallets.length === 0 ? (
              <p className="text-xs text-[var(--text-3)] py-6 text-center">No balances held</p>
            ) : (
              wallets.map(w => (
                <div key={w.customer_id}
                  className="bg-[var(--bg)] border border-[var(--border)] rounded-xl
                    px-4 py-3 flex items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-sm text-[var(--text)] truncate">
                      {w.name}
                    </div>
                    <div className="text-xs text-[var(--text-3)] mt-0.5 truncate">
                      {w.company_name || w.phone}
                    </div>
                  </div>
                  <div className="font-mono font-bold text-sm text-[var(--text)] shrink-0">
                    {fmtGhs(w.balance)}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

      </div>
    </div>
  )
}

function CreditRow({ account, suspended = false }) {
  return (
    <div className={`border rounded-xl px-4 py-3 flex items-center gap-4
      ${suspended
        ? 'bg-[var(--red-bg)] border-[var(--red-border)]'
        : 'bg-[var(--panel)] border-[var(--border)]'}`}>
      <div className="flex-1 min-w-0">
        <div className="font-semibold text-sm text-[var(--text)] truncate">
          {account.customer_name}
        </div>
        <div className="text-xs text-[var(--text-3)] mt-0.5 truncate">
          {account.organisation_name || account.account_type}
          {account.payment_terms ? ` · ${account.payment_terms}-day terms` : ''}
        </div>
      </div>
      <div className="text-right shrink-0">
        <div className="font-mono font-bold text-sm text-[var(--amber-text)]">
          {fmtGhs(account.current_balance)}
        </div>
        <div className="text-[10px] text-[var(--text-3)] mt-0.5">
          of {fmtGhs(account.credit_limit)}
        </div>
      </div>
    </div>
  )
}


export default function Customers() {
  // Phones get their own page (18 Nov 2026).
  if (usePhone()) return <CustomersPhone />
  return <CustomersComputer />
}

function CustomersComputer() {
  const [tab,             setTab]             = useState('all')
  const [search,          setSearch]          = useState('')
  const [page,            setPage]            = useState(1)
  const [profileId,       setProfileId]       = useState(null)   // which customer's profile is open
  const [showNewCustomer, setShowNewCustomer] = useState(false)

  const { data, isLoading } = useQuery({
    enabled: tab !== 'balances',
    queryKey: ['customers', tab, search, page],
    queryFn:  () => getCustomers({
      search,
      page,
      page_size: 15,
      ...(tab === 'individuals'  ? { customer_type: 'INDIVIDUAL'  } : {}),
      ...(tab === 'businesses'   ? { customer_type: 'BUSINESS'    } : {}),
      ...(tab === 'institutions' ? { customer_type: 'INSTITUTION' } : {}),
    }).then(r => r.data),
    staleTime: 30_000,
    placeholderData: (previousData) => previousData,
  })

  const customers  = Array.isArray(data) ? data : (data?.results || [])
  const count      = data?.count || 0
  const totalPages = Math.ceil(count / 15)

  return (
    <div className="p-5 sm:p-6">

      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-bold text-[var(--text)]">Customers</h2>
          <p className="text-xs text-[var(--text-3)] mt-0.5">
            {count} registered customers
          </p>
        </div>
        <button
          onClick={() => setShowNewCustomer(true)}
          className="px-4 py-2 bg-[var(--text)] text-white text-sm font-bold
            rounded-xl hover:opacity-90 transition-opacity flex items-center gap-2">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="2.5">
            <line x1="12" y1="5" x2="12" y2="19"/>
            <line x1="5" y1="12" x2="19" y2="12"/>
          </svg>
          New Customer
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 mb-4 bg-black/5 p-1 rounded-xl">
        {[
          { key: 'all',          label: 'All'          },
          { key: 'individuals',  label: 'Individuals'  },
          { key: 'businesses',   label: 'Businesses'   },
          { key: 'institutions', label: 'Institutions' },
          { key: 'balances',     label: 'Balances'     },
        ].map(t => (
          <button key={t.key}
            onClick={() => { setTab(t.key); setPage(1) }}
            className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-colors
              ${tab === t.key
                ? 'bg-[var(--panel)] text-[var(--text)] shadow-sm'
                : 'text-[var(--text-3)] hover:text-[var(--text-2)]'
              }`}>
            {t.label}
          </button>
        ))}
      </div>

      {/* Search */}
      <div className="mb-4">
        <input
          type="text"
          value={search}
          onChange={e => { setSearch(e.target.value); setPage(1) }}
          placeholder="Search by name, phone or company..."
          className="w-full px-3 py-2.5 bg-[var(--panel)] border border-[var(--border)]
            rounded-lg text-sm text-[var(--text)] outline-none
            focus:border-[var(--border-dark)] transition-colors"
        />
      </div>

      {/* List */}
      {tab === 'balances' ? (
        <BalancesPanel />
      ) : isLoading && !data ? (
        <div className="space-y-2">
          {[1,2,3,4,5].map(i => (
            <div key={i} className="h-16 bg-[var(--panel)] border border-[var(--border)]
              rounded-xl animate-pulse" />
          ))}
        </div>
      ) : customers.length === 0 ? (
        <div className="bg-[var(--panel)] border border-[var(--border)] rounded-2xl
          flex flex-col items-center justify-center py-16">
          <p className="text-sm font-semibold text-[var(--text-2)]">No customers found</p>
          <p className="text-xs text-[var(--text-3)] mt-1">Try a different search term</p>
        </div>
      ) : (
        <>
          {/* Table header */}
          <div className="hidden sm:grid grid-cols-12 px-4 py-2 mb-1
            text-[10px] font-bold text-[var(--text-3)] uppercase tracking-wider">
            <span className="col-span-4">Customer</span>
            <span className="col-span-2">Phone</span>
            <span className="col-span-2">Type</span>
            <span className="col-span-1 text-center">Visits</span>
            <span className="col-span-1 text-center">Tier</span>
            <span className="col-span-2 text-right">Since</span>
          </div>

          <div className="space-y-1.5">
            {customers.map(c => (
              <div key={c.id}
                onClick={() => setProfileId(c.id)}
                className="bg-[var(--panel)] border border-[var(--border)] rounded-xl
                  px-4 py-3 cursor-pointer hover:border-[var(--border-dark)]
                  transition-colors">

                {/* Mobile */}
                <div className="flex items-center justify-between sm:hidden">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-[var(--text)] truncate">
                      {toTitleCase(c.customer_type === 'INDIVIDUAL' ? c.full_name : (c.company_name || c.full_name))}
                    </div>
                    <div className="text-xs text-[var(--text-3)] mt-0.5">
                      {c.customer_type !== 'INDIVIDUAL' && c.full_name ? `Rep: ${toTitleCase(c.full_name)} · ` : ''}{c.phone || c.contact_phone}
                    </div>
                    {c.affiliation_name && c.affiliation_active && (
                      <div className="inline-flex items-center gap-1 mt-1 px-1.5 py-0.5
                        bg-blue-50 border border-blue-200 rounded text-[10px] font-semibold text-blue-700">
                        <svg width="9" height="9" viewBox="0 0 24 24" fill="none"
                          stroke="currentColor" strokeWidth="2.5">
                          <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
                        </svg>
                        {c.affiliation_name}
                      </div>
                    )}
                  </div>
                  <div className="text-right shrink-0 ml-3">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded border
                      ${TIER_COLORS[c.tier] || TIER_COLORS.REGULAR}`}>
                      {c.tier}
                    </span>
                    <div className="text-[10px] text-[var(--text-3)] mt-1">
                      {c.visit_count} visits
                    </div>
                  </div>
                </div>

                {/* Desktop */}
                <div className="hidden sm:grid grid-cols-12 items-center">
                  <div className="col-span-4 min-w-0">
                    <div className="text-sm font-semibold text-[var(--text)] truncate">
                      {toTitleCase(c.customer_type === 'INDIVIDUAL' ? c.full_name : (c.company_name || c.full_name))}
                    </div>
                    {c.customer_type !== 'INDIVIDUAL' && c.full_name && (
                      <div className="text-[10px] text-[var(--text-3)] truncate mt-0.5">
                        Rep: {toTitleCase(c.full_name)}
                      </div>
                    )}
                    {c.affiliation_name && c.affiliation_active && (
                      <div className="inline-flex items-center gap-1 mt-1 px-1.5 py-0.5
                        bg-blue-50 border border-blue-200 rounded text-[10px] font-semibold text-blue-700">
                        <svg width="9" height="9" viewBox="0 0 24 24" fill="none"
                          stroke="currentColor" strokeWidth="2.5">
                          <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
                        </svg>
                        {c.affiliation_name}
                      </div>
                    )}
                  </div>
                  <div className="col-span-2 text-xs text-[var(--text-2)] font-mono">
                    {c.phone || (c.contact_phone ? `${c.contact_phone} (rep’s)` : '')}
                  </div>
                  <div className="col-span-2">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded border
                      ${TYPE_COLORS[c.customer_type] || TYPE_COLORS.INDIVIDUAL}`}>
                      {c.customer_type}
                    </span>
                  </div>
                  <div className="col-span-1 text-center">
                    <span className="font-mono text-sm font-bold text-[var(--text)]">
                      {c.visit_count}
                    </span>
                  </div>
                  <div className="col-span-1 text-center">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded border
                      ${TIER_COLORS[c.tier] || TIER_COLORS.REGULAR}`}>
                      {c.tier}
                    </span>
                  </div>
                  <div className="col-span-2 text-right text-xs text-[var(--text-3)]">
                    {timeAgo(c.created_at)}
                  </div>
                </div>

              </div>
            ))}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between mt-4">
              <span className="text-xs text-[var(--text-3)]">
                Page {page} of {totalPages} · {count} customers
              </span>
              <div className="flex gap-2">
                <button
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="px-3 py-1.5 text-xs font-semibold bg-[var(--panel)]
                    border border-[var(--border)] rounded-lg disabled:opacity-40
                    hover:border-[var(--border-dark)] transition-colors">
                  ← Prev
                </button>
                <button
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages}
                  className="px-3 py-1.5 text-xs font-semibold bg-[var(--panel)]
                    border border-[var(--border)] rounded-lg disabled:opacity-40
                    hover:border-[var(--border-dark)] transition-colors">
                  Next →
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* New customer modal */}
      {showNewCustomer && (
        <NewCustomerModal
          onClose={() => setShowNewCustomer(false)}
          onSuccess={() => setShowNewCustomer(false)}
        />
      )}

      {/* Customer profile drawer — rendered outside the list so it overlays everything */}
      {profileId && (
        <CustomerProfileModal
          customerId={profileId}
          onClose={() => setProfileId(null)}
        />
      )}

    </div>
  )
}