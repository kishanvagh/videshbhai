import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Coins,
  ArrowUpRight,
  ArrowDownLeft,
  Users,
  ArrowLeftRight,
  Search
} from 'lucide-react';
import toast from 'react-hot-toast';
import TopBar from '../../components/Layout/TopBar';
import { PageLoader } from '../../components/UI/LoadingSpinner';
import { getDashboardSummary, getCurrencyPositions, getPartyTable } from '../../api/dashboard';
import { formatCurrency, formatINR, getCurrencySymbol } from '../../utils/formatters';

export default function Dashboard() {
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState(null);
  const [currencyPositions, setCurrencyPositions] = useState([]);
  const [salesOverview, setSalesOverview] = useState([]);
  const [exchangeOverview, setExchangeOverview] = useState([]);

  // Filters
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [showPartyOverview, setShowPartyOverview] = useState(true);
  const [onlyWithDues, setOnlyWithDues] = useState(false);
  const [partySearch, setPartySearch] = useState('');

  const fetchDashboardData = async () => {
    try {
      setLoading(true);
      const params = {};
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;

      const [summaryRes, fxRes, partyTableRes] = await Promise.all([
        getDashboardSummary(params),
        getCurrencyPositions(),
        getPartyTable(),
      ]);

      setSummary(summaryRes.data.data || summaryRes.data || {});

      const fxData = fxRes.data.data || fxRes.data || {};
      setCurrencyPositions(Array.isArray(fxData) ? fxData : fxData.holdings || []);

      const ptData = partyTableRes.data?.data || partyTableRes.data || {};
      if (Array.isArray(ptData.salesPartyOverview)) {
        setSalesOverview(ptData.salesPartyOverview);
      } else if (Array.isArray(ptData.rows)) {
        // Fallback derivation if backend hasn't been restarted yet
        setSalesOverview(
          ptData.rows.map((r) => ({
            party: r.party,
            toReceive: (r.balances || []).filter((b) => (b.outstanding || 0) > 0.01).map((b) => ({ currency: b.currency, amount: b.outstanding })),
            toGive: (r.balances || [])
              .flatMap((b) => [
                (b.payableDue || 0) > 0.01 ? { currency: b.currency, amount: b.payableDue, type: 'payable' } : null,
                (b.advance || 0) > 0.01 ? { currency: b.currency, amount: b.advance, type: 'advance' } : null,
              ])
              .filter(Boolean),
          }))
        );
      } else {
        setSalesOverview([]);
      }
      setExchangeOverview(Array.isArray(ptData.exchangePartyOverview) ? ptData.exchangePartyOverview : []);
    } catch (err) {
      console.error(err);
      toast.error('Failed to load dashboard data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, [startDate, endDate]);

  if (loading && !summary) {
    return <PageLoader />;
  }

  const q = partySearch.trim().toLowerCase();
  const filteredSalesOverview = salesOverview.filter((row) => {
    if (q && !row.party?.name?.toLowerCase().includes(q)) return false;
    const hasRecv = (row.toReceive || []).some((x) => (x.amount || 0) > 0.01);
    const hasGive = (row.toGive || []).some((x) => (x.amount || 0) > 0.01);
    if (onlyWithDues && !hasRecv && !hasGive) return false;
    return true;
  });

  const filteredExchangeOverview = exchangeOverview.filter((row) => {
    if (q && !row.party?.name?.toLowerCase().includes(q)) return false;
    const hasGive = (row.toGive || []).some((x) => (x.amount || 0) > 0.01);
    const hasRecv = (row.toReceive || []).some((x) => (x.amount || 0) > 0.01);
    if (onlyWithDues && !hasGive && !hasRecv) return false;
    return true;
  });

  // Aggregate totals for Sale Parties
  const saleReceiveTotals = {};
  const saleGiveTotals = {};
  filteredSalesOverview.forEach((r) => {
    r.toReceive.forEach((x) => {
      saleReceiveTotals[x.currency] = (saleReceiveTotals[x.currency] || 0) + x.amount;
    });
    r.toGive.forEach((x) => {
      saleGiveTotals[x.currency] = (saleGiveTotals[x.currency] || 0) + x.amount;
    });
  });

  // Aggregate totals for Exchange Parties
  const exGiveTotals = {};
  let exReceiveINRTotal = 0;
  const exReceiveForeignTotals = {};
  filteredExchangeOverview.forEach((r) => {
    r.toGive.forEach((x) => {
      exGiveTotals[x.currency] = (exGiveTotals[x.currency] || 0) + x.amount;
    });
    r.toReceive.forEach((x) => {
      if (x.currency === 'INR') {
        exReceiveINRTotal += x.amount;
      } else {
        exReceiveForeignTotals[x.currency] = (exReceiveForeignTotals[x.currency] || 0) + x.amount;
      }
    });
  });

  return (
    <div className="pb-12">
      <TopBar title="Dashboard" subtitle="Currency wallet holdings & party give/receive overview">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-1">
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="bg-transparent text-xs font-medium text-slate-700 focus:outline-none w-32"
            title="Start Date"
          />
          <span className="text-slate-400 text-xs">to</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="bg-transparent text-xs font-medium text-slate-700 focus:outline-none w-32"
            title="End Date"
          />
          {(startDate || endDate) && (
            <button
              onClick={() => { setStartDate(''); setEndDate(''); }}
              className="text-xs font-semibold text-gold-700 hover:text-gold-800 px-1.5 py-0.5 rounded-md hover:bg-gold-50 transition-colors"
            >
              Reset
            </button>
          )}
        </div>
      </TopBar>

      <div className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto">
        {/* Currency Holdings Panel */}
        <section className="card">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-gold-50 text-gold-700 ring-1 ring-gold-200/70">
                <Coins size={18} />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                  Currency Wallet (Foreign Holdings)
                </h2>
                <p className="text-xs text-slate-500">Live multi-currency treasury balances</p>
              </div>
            </div>
            <Link
              to="/rate-cut"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-xs font-semibold text-slate-700 hover:text-slate-900 transition-colors"
            >
              Open Rate-Cut <ArrowUpRight size={14} className="text-gold-600" />
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3.5">
            {currencyPositions && currencyPositions.length > 0 ? (
              currencyPositions.map((pos) => {
                const bal = parseFloat(pos.currentHolding ?? pos.currentBalance ?? pos.balance ?? 0);
                const isPositive = bal > 0;
                return (
                  <div
                    key={pos.currency}
                    className="group p-4 rounded-xl border border-slate-200/80 bg-slate-50/50 hover:bg-white hover:shadow-md transition-all duration-150"
                  >
                    <div className="flex items-center justify-between mb-2.5">
                      <span className="text-[11px] font-bold tracking-wider text-slate-700 px-2 py-0.5 bg-white rounded-md border border-slate-200/80 shadow-sm">
                        {pos.currency}
                      </span>
                      <span className="text-xs font-medium text-slate-400 font-mono">
                        {getCurrencySymbol(pos.currency)}
                      </span>
                    </div>
                    <p className={`text-lg font-bold tabular-nums tracking-tight ${isPositive ? 'text-slate-900' : 'text-slate-400'}`}>
                      {formatCurrency(bal, pos.currency)}
                    </p>
                    <div className="text-[11px] text-slate-500 mt-1.5 tabular-nums flex flex-wrap gap-x-2">
                      <span>Recv: {formatCurrency(pos.totalReceived || 0, pos.currency)}</span>
                      {(pos.totalGiven || 0) > 0 && (
                        <span>• Given: {formatCurrency(pos.totalGiven, pos.currency)}</span>
                      )}
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="col-span-full py-8 text-center text-sm text-slate-400">
                No foreign currency balances recorded yet.
              </div>
            )}
          </div>
        </section>

        {/* Party Overview Option */}
        <section className="card space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-slate-100 text-slate-700">
                <Users size={18} />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-slate-900">Party Overview</h2>
                <p className="text-xs text-slate-500">Summary of how much to give and how much to receive</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              {showPartyOverview && (
                <>
                  <div className="relative flex-1 sm:flex-initial">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Filter party..."
                      value={partySearch}
                      onChange={(e) => setPartySearch(e.target.value)}
                      className="input pl-8 py-1.5 text-xs w-full sm:w-44"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setOnlyWithDues((v) => !v)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                      onlyWithDues
                        ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:border-slate-300'
                    }`}
                  >
                    {onlyWithDues ? 'Showing Dues Only' : 'Show Dues Only'}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setShowPartyOverview((v) => !v)}
                className="btn-secondary text-xs py-1.5 px-3"
              >
                {showPartyOverview ? 'Hide Party Overview' : 'Show Party Overview'}
              </button>
            </div>
          </div>

          {showPartyOverview && (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
              {/* Section 1: Sale Parties */}
              <div className="rounded-2xl border border-slate-200/80 overflow-hidden bg-white shadow-sm">
                <div className="bg-gold-50/60 px-4 py-3.5 border-b border-gold-200/60 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Users size={15} className="text-gold-700" />
                    <h3 className="text-sm font-semibold text-slate-900">Sale Parties</h3>
                    <span className="text-[11px] font-semibold text-slate-600 bg-white px-2 py-0.5 rounded-full border border-gold-200/70 tabular-nums">
                      {filteredSalesOverview.length}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] tabular-nums">
                    <span className="text-emerald-700 font-semibold">
                      Receive:{' '}
                      {Object.keys(saleReceiveTotals).length > 0
                        ? Object.entries(saleReceiveTotals).map(([c, a]) => formatCurrency(a, c)).join(' + ')
                        : '0.00'}
                    </span>
                    {Object.keys(saleGiveTotals).length > 0 && (
                      <span className="text-amber-700 font-semibold">
                        Give: {Object.entries(saleGiveTotals).map(([c, a]) => formatCurrency(a, c)).join(' + ')}
                      </span>
                    )}
                  </div>
                </div>

                <div className="overflow-x-auto max-h-96">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50/90 sticky top-0 z-10 border-b border-slate-200/70 text-[11px] text-slate-500 uppercase tracking-wider">
                      <tr>
                        <th className="text-left py-2.5 px-4 font-semibold">Sale Party</th>
                        <th className="text-right py-2.5 px-4 font-semibold text-emerald-700">To Receive</th>
                        <th className="text-right py-2.5 px-4 font-semibold text-amber-700">To Give</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredSalesOverview.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="py-8 text-center text-xs text-slate-400">
                            {onlyWithDues ? 'No sale parties with pending dues.' : 'No sale parties found.'}
                          </td>
                        </tr>
                      ) : (
                        filteredSalesOverview.map((row) => (
                          <tr key={row.party._id} className="hover:bg-slate-50/80 transition-colors">
                            <td className="py-3 px-4 font-medium text-slate-800">
                              <Link to={`/parties/${row.party._id}`} className="hover:text-gold-700 hover:underline">
                                {row.party.name}
                              </Link>
                            </td>
                            <td className="py-3 px-4 text-right tabular-nums">
                              {row.toReceive.length === 0 ? (
                                <span className="text-xs text-slate-300">—</span>
                              ) : (
                                <div className="space-y-0.5">
                                  {row.toReceive.map((r) => (
                                    <div key={r.currency} className="font-semibold text-emerald-700 text-xs flex items-center justify-end gap-1">
                                      <ArrowDownLeft size={12} />
                                      {formatCurrency(r.amount, r.currency)}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right tabular-nums">
                              {row.toGive.length === 0 ? (
                                <span className="text-xs text-slate-300">—</span>
                              ) : (
                                <div className="space-y-0.5">
                                  {row.toGive.map((g, i) => (
                                    <div key={`${g.currency}-${i}`} className="font-semibold text-amber-700 text-xs flex items-center justify-end gap-1">
                                      <ArrowUpRight size={12} />
                                      {formatCurrency(g.amount, g.currency)}
                                      <span className="text-[10px] font-normal text-slate-400">
                                        ({g.type === 'advance' ? 'Adv' : 'Pay'})
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Section 2: Exchange Parties */}
              <div className="rounded-2xl border border-slate-200/80 overflow-hidden bg-white shadow-sm">
                <div className="bg-violet-50/60 px-4 py-3.5 border-b border-violet-200/60 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ArrowLeftRight size={15} className="text-violet-700" />
                    <h3 className="text-sm font-semibold text-slate-900">Exchange Parties</h3>
                    <span className="text-[11px] font-semibold text-slate-600 bg-white px-2 py-0.5 rounded-full border border-violet-200/70 tabular-nums">
                      {filteredExchangeOverview.length}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] tabular-nums">
                    <span className="text-amber-700 font-semibold">
                      Give:{' '}
                      {Object.keys(exGiveTotals).length > 0
                        ? Object.entries(exGiveTotals).map(([c, a]) => formatCurrency(a, c)).join(' + ')
                        : '0.00'}
                    </span>
                    <span className="text-emerald-700 font-semibold">
                      Receive: {formatINR(exReceiveINRTotal)}
                      {Object.keys(exReceiveForeignTotals).length > 0 && (
                        <span className="text-violet-700 ml-1">
                          + {Object.entries(exReceiveForeignTotals).map(([c, a]) => `${formatCurrency(a, c)} (Adv)`).join(' + ')}
                        </span>
                      )}
                    </span>
                  </div>
                </div>

                <div className="overflow-x-auto max-h-96">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50/90 sticky top-0 z-10 border-b border-slate-200/70 text-[11px] text-slate-500 uppercase tracking-wider">
                      <tr>
                        <th className="text-left py-2.5 px-4 font-semibold">Exchange Party</th>
                        <th className="text-right py-2.5 px-4 font-semibold text-amber-700">To Give (Currency)</th>
                        <th className="text-right py-2.5 px-4 font-semibold text-emerald-700">To Receive</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredExchangeOverview.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="py-8 text-center text-xs text-slate-400">
                            {onlyWithDues ? 'No exchange parties with pending dues.' : 'No exchange parties found.'}
                          </td>
                        </tr>
                      ) : (
                        filteredExchangeOverview.map((row) => (
                          <tr key={row.party._id} className="hover:bg-slate-50/80 transition-colors">
                            <td className="py-3 px-4 font-medium text-slate-800">
                              <Link to={`/parties/${row.party._id}`} className="hover:text-violet-700 hover:underline">
                                {row.party.name}
                              </Link>
                            </td>
                            <td className="py-3 px-4 text-right tabular-nums">
                              {row.toGive.length === 0 ? (
                                <span className="text-xs text-slate-300">—</span>
                              ) : (
                                <div className="space-y-0.5">
                                  {row.toGive.map((g) => (
                                    <div key={g.currency} className="font-semibold text-amber-700 text-xs flex items-center justify-end gap-1">
                                      <ArrowUpRight size={12} />
                                      {formatCurrency(g.amount, g.currency)}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right tabular-nums">
                              {row.toReceive.length === 0 ? (
                                <span className="text-xs text-slate-300">—</span>
                              ) : (
                                <div className="space-y-0.5">
                                  {row.toReceive.map((r, i) => (
                                    <div
                                      key={`${r.currency}-${i}`}
                                      className={`font-semibold text-xs flex items-center justify-end gap-1 ${
                                        r.currency === 'INR' ? 'text-emerald-700' : 'text-violet-700'
                                      }`}
                                    >
                                      <ArrowDownLeft size={12} />
                                      {r.currency === 'INR'
                                        ? formatINR(r.amount)
                                        : (
                                          <>
                                            {formatCurrency(r.amount, r.currency)}
                                            <span className="text-[10px] font-normal text-slate-400">(Adv)</span>
                                          </>
                                        )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
