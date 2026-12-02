import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Pause, Play, Repeat, Trophy, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../api/client'
import { api, queryKeys } from '../api/endpoints'
import type { LeaderboardEntry, PerformanceResponse, RecurringBuyResponse, RecurringFrequency } from '../api/types'
import { AssetSelect } from '../components/AssetSelect'
import { CountUp } from '../components/CountUp'
import { RateChart } from '../components/RateChart'
import { Button, Card, ErrorAlert, Field, Segmented, Select } from '../components/ui'
import { currencyName, decimalsOf } from '../lib/currencies'
import { formatAmount, formatDateTime, formatMoney, formatPercent, formatRate } from '../lib/format'

const RANGES = [
  { value: 7, label: '7D' },
  { value: 30, label: '30D' },
  { value: 90, label: '90D' },
  { value: 365, label: '1Y' },
]

const FREQUENCIES: { value: RecurringFrequency; label: string; every: string }[] = [
  { value: 'DAILY', label: 'Daily', every: 'every day' },
  { value: 'WEEKLY', label: 'Weekly', every: 'every week' },
  { value: 'BIWEEKLY', label: 'Every 2 weeks', every: 'every 2 weeks' },
  { value: 'MONTHLY', label: 'Monthly', every: 'every month' },
]

const usd = (value: number) => formatMoney(value, 'USD')
const usdAxis = (value: number) =>
  value.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: value >= 1000 ? 0 : 2 })

/** "+$123.45" / "−$12.00" */
function signedUsd(value: number) {
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  return `${sign}${usd(Math.abs(value))}`
}

function tone(value: number | null) {
  if (value === null || value === 0) return 'text-ink-300'
  return value > 0 ? 'text-accent-300' : 'text-rose-300'
}

/** Invalidate everything a trade can change. */
function useInvalidateWallet() {
  const queryClient = useQueryClient()
  return () => {
    for (const key of [queryKeys.wallet, queryKeys.transactions, queryKeys.performance, queryKeys.leaderboard, queryKeys.recurringBuys]) {
      void queryClient.invalidateQueries({ queryKey: key })
    }
  }
}

export function PortfolioPage() {
  const [days, setDays] = useState(30)
  const performance = useQuery({
    queryKey: queryKeys.performanceDays(days),
    queryFn: () => api.performance(days),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
    refetchInterval: 30_000,
    placeholderData: (previous) => previous,
  })

  const noWallet = performance.error instanceof ApiError && performance.error.status === 404

  return (
    <div className="stagger flex flex-col gap-8">
      <header>
        <p className="eyebrow">Portfolio</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Performance and auto-invest</h1>
        <p className="mt-2 max-w-2xl text-sm text-ink-400">
          Profit and loss on every position, recurring buys that average into the market on a schedule, and how you rank against
          other traders.
        </p>
      </header>

      {noWallet ? (
        <Card>
          <p className="text-ink-300">
            Open your demo wallet on the{' '}
            <Link to="/" className="font-medium text-accent-300 hover:underline">
              dashboard
            </Link>{' '}
            to track performance.
          </p>
        </Card>
      ) : performance.isError ? (
        <ErrorAlert>{performance.error.message}</ErrorAlert>
      ) : (
        <>
          <PerformanceCard data={performance.data} days={days} onDays={setDays} />
          <PositionsCard data={performance.data} />
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
            <AutoInvestSection />
            <LeaderboardCard />
          </div>
        </>
      )}
    </div>
  )
}

// --- Performance ---

function PerformanceCard({ data, days, onDays }: { data?: PerformanceResponse; days: number; onDays: (days: number) => void }) {
  const points = data?.history.map((p) => ({ date: p.date, rate: p.value })) ?? []
  const first = points[0]?.rate
  const last = points[points.length - 1]?.rate
  const rangeChange = first && last ? ((last - first) / first) * 100 : null

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-ink-400">Portfolio value</p>
          {data ? (
            <p className="mt-1 font-display text-4xl font-semibold tracking-tight">
              <CountUp value={data.totalValue} format={usd} />
            </p>
          ) : (
            <div className="mt-2 h-10 w-48 animate-pulse rounded-lg bg-ink-800" />
          )}
          {data && (
            <p className={clsx('mt-1 text-sm font-medium', tone(data.pnl))}>
              {signedUsd(data.pnl)} {data.pnlPercent !== null && `(${formatPercent(data.pnlPercent)})`}
              <span className="font-normal text-ink-400"> all time</span>
            </p>
          )}
        </div>
        <Segmented label="Chart range" options={RANGES} value={days} onChange={onDays} />
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="Deposited" value={data ? usd(data.netDeposits) : null} />
        <Stat label="Cash" value={data ? usd(data.cash) : null} />
        <Stat label="Realized P&L" value={data ? signedUsd(data.realizedPnl) : null} className={data ? tone(data.realizedPnl) : undefined} />
        <Stat label="Unrealized P&L" value={data ? signedUsd(data.unrealizedPnl) : null} className={data ? tone(data.unrealizedPnl) : undefined} />
      </dl>

      <div className="mt-6">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 text-xs text-ink-400">
          <span>Today’s holdings valued at each day’s close</span>
          {rangeChange !== null && <span className={clsx('font-medium', tone(rangeChange))}>{formatPercent(rangeChange)} over {RANGES.find((r) => r.value === days)?.label}</span>}
        </div>
        {!data ? (
          <div className="h-[240px] animate-pulse rounded-lg bg-ink-800" />
        ) : points.length < 2 ? (
          <p className="py-16 text-center text-sm text-ink-400">Price history is unavailable right now.</p>
        ) : (
          <RateChart points={points} pair="Portfolio" valueName="value" formatValue={usdAxis} height={240} />
        )}
      </div>
    </Card>
  )
}

function Stat({ label, value, className }: { label: string; value: string | null; className?: string }) {
  return (
    <div className="rounded-xl border border-ink-800 bg-ink-950/40 px-4 py-3">
      <dt className="text-xs text-ink-400">{label}</dt>
      <dd className={clsx('mt-1 font-mono text-sm font-semibold', className)}>
        {value ?? <span className="inline-block h-4 w-20 animate-pulse rounded bg-ink-800" />}
      </dd>
    </div>
  )
}

function PositionsCard({ data }: { data?: PerformanceResponse }) {
  return (
    <Card className="p-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ink-800 px-6 py-4">
        <h2 className="font-semibold">Positions</h2>
        <p className="text-xs text-ink-400">Average-cost basis, in USD</p>
      </div>
      {!data ? (
        <div className="m-6 h-24 animate-pulse rounded-lg bg-ink-800" />
      ) : data.positions.length === 0 ? (
        <p className="px-6 py-8 text-center text-sm text-ink-400">
          All cash for now.{' '}
          <Link to="/trade" className="font-medium text-accent-300 hover:underline">
            Make a trade
          </Link>{' '}
          or set up a recurring buy below.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead className="text-left text-xs text-ink-400">
              <tr>
                <th scope="col" className="px-6 py-3 font-medium">Asset</th>
                <th scope="col" className="px-3 py-3 text-right font-medium">Amount</th>
                <th scope="col" className="px-3 py-3 text-right font-medium">Avg cost</th>
                <th scope="col" className="px-3 py-3 text-right font-medium">Cost basis</th>
                <th scope="col" className="px-3 py-3 text-right font-medium">Value</th>
                <th scope="col" className="px-6 py-3 text-right font-medium">P&L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-800">
              {data.positions.map((p) => (
                <tr key={p.asset} className="transition-colors hover:bg-ink-800/40">
                  <th scope="row" className="px-6 py-3 text-left font-normal">
                    <span className="font-mono font-semibold">{p.asset}</span>
                    <span className="ml-2 text-xs text-ink-400">{currencyName(p.asset)}</span>
                  </th>
                  <td className="px-3 py-3 text-right font-mono">{formatAmount(p.amount, p.asset)}</td>
                  <td className="px-3 py-3 text-right font-mono text-ink-300">{p.averageCost !== null ? `$${formatRate(p.averageCost)}` : '—'}</td>
                  <td className="px-3 py-3 text-right font-mono text-ink-300">{usd(p.costBasis)}</td>
                  <td className="px-3 py-3 text-right font-mono">{usd(p.value)}</td>
                  <td className={clsx('px-6 py-3 text-right font-mono', tone(p.pnl))}>
                    {signedUsd(p.pnl)}
                    {p.pnlPercent !== null && <span className="ml-1.5 text-xs">{formatPercent(p.pnlPercent)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

// --- Auto-invest ---

function AutoInvestSection() {
  const invalidate = useInvalidateWallet()
  const plans = useQuery({ queryKey: queryKeys.recurringBuys, queryFn: api.recurringBuys, refetchInterval: 60_000 })
  const action = useMutation({
    mutationFn: ({ id, kind }: { id: number; kind: 'pause' | 'resume' | 'cancel' }) => api.recurringBuyAction(id, kind),
    onSettled: invalidate,
  })

  const list = plans.data ?? []
  const live = list.filter((p) => p.status !== 'CANCELLED')
  const cancelled = list.filter((p) => p.status === 'CANCELLED')

  return (
    <section aria-label="Auto-invest" className="grid gap-6 lg:grid-cols-[20rem_minmax(0,1fr)] xl:grid-cols-1 2xl:grid-cols-[20rem_minmax(0,1fr)]">
      <NewPlanForm onCreated={invalidate} />
      <Card className="p-0">
        <div className="flex items-baseline justify-between gap-2 border-b border-ink-800 px-6 py-4">
          <h2 className="font-semibold">Recurring buys</h2>
          <p className="text-xs text-ink-400">{live.length} running</p>
        </div>
        {plans.isPending && <div className="m-6 h-16 animate-pulse rounded-lg bg-ink-800" />}
        {plans.isError && (
          <div className="p-6">
            <ErrorAlert>{plans.error.message}</ErrorAlert>
          </div>
        )}
        {action.isError && (
          <div className="px-6 pt-4">
            <ErrorAlert>{action.error.message}</ErrorAlert>
          </div>
        )}
        {plans.data &&
          (list.length === 0 ? (
            <p className="px-6 py-8 text-center text-sm text-ink-400">
              No recurring buys yet. Buying a fixed amount on a schedule (dollar-cost averaging) smooths out the price you pay.
            </p>
          ) : (
            <ul className="divide-y divide-ink-800">
              {[...live, ...cancelled].map((p) => (
                <PlanRow
                  key={p.id}
                  plan={p}
                  busy={action.isPending && action.variables?.id === p.id}
                  onAction={(kind) => action.mutate({ id: p.id, kind })}
                />
              ))}
            </ul>
          ))}
      </Card>
    </section>
  )
}

function PlanRow({ plan: p, busy, onAction }: { plan: RecurringBuyResponse; busy: boolean; onAction: (kind: 'pause' | 'resume' | 'cancel') => void }) {
  const every = FREQUENCIES.find((f) => f.value === p.frequency)?.every ?? p.frequency.toLowerCase()
  // Average price paid, in `from` per 1 `to` (e.g. $ per BTC)
  const averagePrice = p.averageRate ? 1 / p.averageRate : null
  return (
    <li className={clsx('flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-3', p.status === 'CANCELLED' && 'opacity-60')}>
      <Repeat className={clsx('size-4 shrink-0', p.status === 'ACTIVE' ? 'text-accent-300' : 'text-ink-400')} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm">
          Buy <span className="font-mono font-semibold">{p.to}</span> with{' '}
          <span className="font-mono">{formatMoney(p.amount, p.from)}</span> {every}
          {p.status !== 'ACTIVE' && (
            <span className="ml-2 rounded bg-ink-700 px-1.5 py-0.5 text-[11px] font-semibold text-ink-300 uppercase">{p.status.toLowerCase()}</span>
          )}
        </p>
        <p className="mt-0.5 text-xs text-ink-400">
          {p.executions} {p.executions === 1 ? 'buy' : 'buys'} · {formatAmount(p.totalReceived, p.to)} {p.to} for {formatMoney(p.totalSpent, p.from)}
          {averagePrice !== null && ` · avg ${formatRate(averagePrice)} ${p.from}`}
          {p.status === 'ACTIVE' && p.nextRunAt && ` · next ${formatDateTime(p.nextRunAt)}`}
        </p>
        {p.lastError && p.status !== 'CANCELLED' && <p className="mt-0.5 text-xs text-rose-300">Last run skipped: {p.lastError}</p>}
      </div>
      {p.status !== 'CANCELLED' && (
        <div className="flex gap-1">
          {p.status === 'ACTIVE' ? (
            <PlanButton icon={Pause} label="Pause" disabled={busy} onClick={() => onAction('pause')} />
          ) : (
            <PlanButton icon={Play} label="Resume" disabled={busy} onClick={() => onAction('resume')} />
          )}
          <PlanButton icon={X} label="Cancel" disabled={busy} onClick={() => onAction('cancel')} />
        </div>
      )}
    </li>
  )
}

function PlanButton({ icon: Icon, label, disabled, onClick }: { icon: typeof X; label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-ink-300 hover:bg-ink-700 hover:text-ink-100 disabled:opacity-50"
    >
      <Icon className="size-3.5" aria-hidden />
      {label}
    </button>
  )
}

function NewPlanForm({ onCreated }: { onCreated: () => void }) {
  const [to, setTo] = useState('BTC')
  const [from, setFrom] = useState('USD')
  const [amountText, setAmountText] = useState('100')
  const [frequency, setFrequency] = useState<RecurringFrequency>('WEEKLY')

  const create = useMutation({
    mutationFn: api.createRecurringBuy,
    onSuccess: () => {
      onCreated()
      setAmountText('')
    },
  })
  const fieldErrors = create.error instanceof ApiError ? create.error.fieldErrors : {}
  const amount = Number(amountText)
  const decimals = decimalsOf(from)
  const tooPrecise = amountText.includes('.') && amountText.split('.')[1]!.length > decimals
  const valid = from !== to && amountText !== '' && Number.isFinite(amount) && amount > 0 && !tooPrecise

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (valid) create.mutate({ from, to, amount, frequency })
  }

  return (
    <Card>
      <h2 className="flex items-center gap-2 font-semibold">
        <Repeat className="size-4 text-accent-300" aria-hidden />
        Auto-invest
      </h2>
      <p className="mt-1 text-xs text-ink-400">The first buy happens now, then on schedule at the market price.</p>
      <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4" noValidate>
        {create.isError && Object.keys(fieldErrors).length === 0 && <ErrorAlert>{create.error.message}</ErrorAlert>}
        <AssetSelect label="Buy" value={to} onChange={(e) => { setTo(e.target.value); create.reset() }} />
        <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
          <Field
            label="Amount each time"
            inputMode="decimal"
            value={amountText}
            onChange={(e) => { setAmountText(e.target.value.trim()); create.reset() }}
            error={fieldErrors.amount ?? (tooPrecise ? `At most ${decimals} decimal places` : undefined)}
          />
          <AssetSelect label="Pay with" value={from} onChange={(e) => { setFrom(e.target.value); create.reset() }} />
        </div>
        <Select label="How often" value={frequency} onChange={(e) => setFrequency(e.target.value as RecurringFrequency)}>
          {FREQUENCIES.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </Select>
        {from === to && <p className="text-xs text-rose-300">Choose two different assets.</p>}
        <Button type="submit" loading={create.isPending} disabled={!valid}>
          Start recurring buy
        </Button>
        {create.isSuccess && (
          <p role="status" className="text-xs text-accent-300">
            First buy done: {formatAmount(create.data.totalReceived, create.data.to)} {create.data.to}.
          </p>
        )}
      </form>
    </Card>
  )
}

// --- Leaderboard ---

function LeaderboardCard() {
  const board = useQuery({ queryKey: queryKeys.leaderboard, queryFn: api.leaderboard, refetchInterval: 30_000 })
  const data = board.data
  const youInTop = data?.top.some((e) => e.you)

  return (
    <Card className="self-start p-0">
      <div className="flex items-baseline justify-between gap-2 border-b border-ink-800 px-6 py-4">
        <h2 className="flex items-center gap-2 font-semibold">
          <Trophy className="size-4 text-accent-300" aria-hidden />
          Leaderboard
        </h2>
        {data && <p className="text-xs text-ink-400">{data.traders.toLocaleString('en-US')} {data.traders === 1 ? 'trader' : 'traders'} · live prices</p>}
      </div>
      {board.isPending && <div className="m-6 h-40 animate-pulse rounded-lg bg-ink-800" />}
      {board.isError && (
        <div className="p-6">
          <ErrorAlert>{board.error.message}</ErrorAlert>
        </div>
      )}
      {data && (
        <ol className="divide-y divide-ink-800">
          {data.top.map((e) => (
            <LeaderRow key={e.rank} entry={e} />
          ))}
          {data.you && !youInTop && (
            <>
              <li aria-hidden className="px-6 py-1 text-center text-xs text-ink-600">
                ···
              </li>
              <LeaderRow entry={data.you} />
            </>
          )}
        </ol>
      )}
      <p className="border-t border-ink-800 px-6 py-3 text-xs text-ink-400">Ranked by return on deposits. Names are shortened.</p>
    </Card>
  )
}

function LeaderRow({ entry: e }: { entry: LeaderboardEntry }) {
  return (
    <li className={clsx('flex items-center gap-3 px-6 py-2.5 text-sm', e.you && 'bg-accent-500/10')}>
      <span
        className={clsx(
          'grid size-6 shrink-0 place-items-center rounded-full font-mono text-xs font-semibold',
          e.rank <= 3 ? 'bg-accent-500/20 text-accent-300' : 'text-ink-400',
        )}
      >
        {e.rank}
      </span>
      <span className="min-w-0 flex-1 truncate">
        {e.name}
        {e.you && <span className="ml-2 rounded bg-accent-500/20 px-1.5 py-0.5 text-[11px] font-semibold text-accent-300 uppercase">you</span>}
      </span>
      {e.topAsset && <span className="hidden font-mono text-xs text-ink-400 sm:inline">{e.topAsset}</span>}
      <span className={clsx('w-20 text-right font-mono text-sm font-semibold', tone(e.returnPercent))}>{formatPercent(e.returnPercent)}</span>
    </li>
  )
}
