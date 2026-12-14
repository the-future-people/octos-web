// src/components/eye/Statement.jsx
// The investor statement, in the Eye's Money lens (14 Dec 2026): the same PDF
// as Reports & Filing, for the branch the Eye is looking at, or the owner's
// own branch when it is looking wider. A statement covers one branch.
import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { downloadBranchStatement } from '../../api/bm'
import { saveFile } from '../../api/saveFile'
import { useAuth } from '../../context/AuthContext'
import { C } from './theme'
import { Pane } from './ui'

const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function ranges(now = new Date()) {
  const y = now.getFullYear(), m = now.getMonth()
  return [
    ['This month', new Date(y, m, 1), now],
    ['Last month', new Date(y, m - 1, 1), new Date(y, m, 0)],
    ['This year', new Date(y, 0, 1), now],
    ['Last year', new Date(y - 1, 0, 1), new Date(y - 1, 11, 31)],
  ].map(([label, a, b]) => [label, iso(a), iso(b)])
}

export default function Statement({ nav, scopeName }) {
  const { user } = useAuth()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [error, setError] = useState('')

  const onBranch = nav.scope.startsWith('branch:')
  const branchId = onBranch ? nav.scope.split(':')[1] : null
  const branchName = onBranch ? scopeName : (user?.branch_detail?.name || 'your branch')

  const make = useMutation({
    mutationFn: () => downloadBranchStatement(from, to, branchId),
    onSuccess: res => saveFile(`${branchName.replace(/\s+/g, '-')}-statement-${from}-to-${to}.pdf`,
                               new Blob([res.data], { type: 'application/pdf' })),
    onError: async err => {
      // The answer came as a PDF-shaped blob; a refusal is JSON inside it.
      let detail = ''
      try { detail = JSON.parse(await err.response?.data?.text?.())?.detail || '' } catch { /* not JSON */ }
      setError(detail || 'Could not make the statement.')
    },
  })

  const go = () => {
    if (!from || !to) return setError('Pick a start and an end.')
    if (from > to) return setError('The start comes after the end.')
    setError('')
    make.mutate()
  }

  const field = 'w-full mt-1 rounded-lg px-2 py-2 text-[16px] sm:text-[12.5px] outline-none'
  const fieldStyle = { background: C.raised, border: `1px solid ${C.border}`, color: C.text, colorScheme: 'dark' }

  return (
    <Pane title={`INVESTOR STATEMENT · ${branchName.toUpperCase()}`} className="sm:col-span-2">
      <div className="text-[11.5px] mb-2" style={{ color: C.text2 }}>
        For a bank, an investor or a partner: takings, jobs, customers and how people paid.
        {!onBranch && <span style={{ color: C.muted }}> Open a branch to make its statement instead.</span>}
      </div>
      <div className="flex flex-wrap gap-1.5 mb-2">
        {ranges().map(([label, a, b]) => {
          const on = from === a && to === b
          return (
            <button key={label} type="button" onClick={() => { setFrom(a); setTo(b); setError('') }}
                    className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold"
                    style={{ background: on ? C.gold : C.raised, color: on ? '#141414' : C.text2,
                             border: `1px solid ${on ? C.gold : C.border}` }}>{label}</button>
          )
        })}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[9.5px] font-bold tracking-[.6px]" style={{ color: C.muted }}>FROM
          <input type="date" value={from} onChange={e => setFrom(e.target.value)} className={field} style={fieldStyle} />
        </label>
        <label className="text-[9.5px] font-bold tracking-[.6px]" style={{ color: C.muted }}>TO
          <input type="date" value={to} onChange={e => setTo(e.target.value)} className={field} style={fieldStyle} />
        </label>
      </div>
      {error && <div className="mt-2 text-[11.5px]" style={{ color: C.red }}>{error}</div>}
      <button type="button" onClick={go} disabled={make.isPending}
              className="w-full mt-2.5 py-2 rounded-lg text-[12.5px] font-bold disabled:opacity-50"
              style={{ background: C.gold, color: '#141414' }}>
        {make.isPending ? 'Making the statement…' : 'Download statement'}
      </button>
      <div className="mt-2 text-[10.5px]" style={{ color: C.faint }}>
        Keep it as you would any private business paper.
      </div>
    </Pane>
  )
}
