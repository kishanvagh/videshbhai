import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { TrendingUp, Calendar, Users, Check, X, FileText, Search } from 'lucide-react';
import TopBar from '../../components/Layout/TopBar';
import { PageLoader } from '../../components/UI/LoadingSpinner';
import { getProfitReport } from '../../api/reports';
import { getParties } from '../../api/parties';
import { formatCurrency, formatINR, formatDate } from '../../utils/formatters';

export default function Profit() {
  const todayStr = new Date().toISOString().split('T')[0];
  const [tillDate, setTillDate] = useState(todayStr);
  const [startDate, setStartDate] = useState('');
  const [selectedPartyIds, setSelectedPartyIds] = useState([]); // [] = All Parties
  const [partySearch, setPartySearch] = useState('');

  const { data: partiesRes } = useQuery({
    queryKey: ['parties-sales-profit'],
    queryFn: () => getParties({ limit: 500 }),
  });

  const allParties = partiesRes?.data?.data?.parties || partiesRes?.data?.parties || [];
  const salesParties = allParties.filter((p) => !p.partyType || p.partyType === 'sales');

  const { data: profitRes, isLoading, refetch } = useQuery({
    queryKey: ['profit-view', tillDate, startDate, selectedPartyIds.join(',')],
    queryFn: () => {
      const params = {};
      if (tillDate) params.tillDate = tillDate;
      if (startDate) params.startDate = startDate;
      if (selectedPartyIds.length > 0) params.parties = selectedPartyIds.join(',');
      return getProfitReport(params);
    },
    staleTime: 0,
  });

  const rd = profitRes?.data?.data ?? profitRes?.data ?? {};
  const profitByCurrency = rd.profitByCurrency || {};
  const profitByParty = rd.profitByParty || [];
  const salesList = rd.sales || [];

  const toggleParty = (id) => {
    setSelectedPartyIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const filteredPartyOptions = salesParties.filter((p) =>
    !partySearch.trim() || p.name.toLowerCase().includes(partySearch.trim().toLowerCase())
  );

  return (
    <div className="pb-12">
      <TopBar
        title="Profit"
        subtitle="Estimated profit till any date across all or selected parties"
      />

      <div className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto">
        {/* Filters Card */}
        <div className="card space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-4">
              <div>
                <label className="label flex items-center gap-1.5">
                  <Calendar size={13} className="text-gold-600" />
                  Profit Till Date
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={tillDate}
                    onChange={(e) => setTillDate(e.target.value)}
                    className="input w-44 text-sm"
                  />
                  {tillDate && (
                    <button
                      type="button"
                      onClick={() => setTillDate('')}
                      className="text-xs font-medium text-slate-500 hover:text-slate-800 underline"
                    >
                      All Time
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="label">From Date (Optional)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="input w-44 text-sm"
                  />
                  {startDate && (
                    <button
                      type="button"
                      onClick={() => setStartDate('')}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                      aria-label="Clear start date"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => refetch()}
              className="btn-primary text-xs py-2.5 px-4"
            >
              <TrendingUp size={15} /> Refresh Profit
            </button>
          </div>

          {/* Party Selection (All / Single / Multiple) */}
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <Users size={15} className="text-gold-600" />
                <span className="text-xs font-semibold text-slate-700 uppercase tracking-wide">
                  Select Parties ({selectedPartyIds.length === 0 ? 'All Parties' : `${selectedPartyIds.length} Selected`})
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search party..."
                    value={partySearch}
                    onChange={(e) => setPartySearch(e.target.value)}
                    className="input pl-8 py-1.5 px-2.5 text-xs w-44"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPartyIds(salesParties.map((p) => p._id))}
                  className="text-xs font-semibold text-gold-700 hover:text-gold-800 px-2 py-1 rounded-lg hover:bg-gold-50 transition-colors"
                >
                  Select All
                </button>
                {selectedPartyIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedPartyIds([])}
                    className="text-xs font-semibold text-slate-500 hover:text-red-600 px-2 py-1 rounded-lg hover:bg-red-50 transition-colors"
                  >
                    Clear (Show All)
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto py-1">
              {filteredPartyOptions.length === 0 ? (
                <span className="text-xs text-slate-400">No sales parties found.</span>
              ) : (
                filteredPartyOptions.map((p) => {
                  const selected = selectedPartyIds.includes(p._id);
                  return (
                    <button
                      key={p._id}
                      type="button"
                      onClick={() => toggleParty(p._id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${
                        selected
                          ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-white'
                      }`}
                    >
                      {selected && <Check size={12} className="text-gold-400" />}
                      {p.name}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {isLoading ? (
          <PageLoader />
        ) : (
          <>
            {/* Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {Object.keys(profitByCurrency).length > 0 ? (
                Object.entries(profitByCurrency).map(([curr, stats]) => (
                  <div key={curr} className="card relative overflow-hidden">
                    <div className="absolute inset-x-0 top-0 h-1 bg-emerald-500" />
                    <p className="text-xs font-semibold text-emerald-700 uppercase tracking-wide">
                      Est. Profit ({curr})
                    </p>
                    <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
                      {formatCurrency(stats.totalProfit, curr)}
                    </p>
                    <p className="text-xs text-slate-500 mt-1.5 tabular-nums">
                      On Sales: <span className="font-semibold text-slate-700">{formatCurrency(stats.totalSales, curr)}</span> ({stats.count} invoices)
                    </p>
                  </div>
                ))
              ) : (
                <div className="card relative overflow-hidden">
                  <div className="absolute inset-x-0 top-0 h-1 bg-slate-200" />
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Est. Profit</p>
                  <p className="text-2xl font-bold text-slate-400 mt-2 tabular-nums">0.00</p>
                  <p className="text-xs text-slate-400 mt-1.5">No sales in selected range</p>
                </div>
              )}

              {(rd.totalProfitINR || 0) > 0 && (
                <div className="card relative overflow-hidden">
                  <div className="absolute inset-x-0 top-0 h-1 bg-blue-500" />
                  <p className="text-xs font-semibold text-blue-700 uppercase tracking-wide">Est. Profit (INR)</p>
                  <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">{formatINR(rd.totalProfitINR || 0)}</p>
                  <p className="text-xs text-slate-500 mt-1.5 tabular-nums">
                    Home Sales: {formatINR(rd.totalSalesINR || 0)}
                  </p>
                </div>
              )}

              <div className="card relative overflow-hidden">
                <div className="absolute inset-x-0 top-0 h-1 bg-gold-500" />
                <p className="text-xs font-semibold text-gold-700 uppercase tracking-wide">Scope Summary</p>
                <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
                  {rd.totalInvoices ?? salesList.length} Invoices
                </p>
                <p className="text-xs text-slate-500 mt-1.5">
                  {profitByParty.length} {profitByParty.length === 1 ? 'Party' : 'Parties'} •{' '}
                  {tillDate ? `Till ${formatDate(tillDate)}` : 'All Time'}
                </p>
              </div>
            </div>

            {/* Party-Wise Profit Table */}
            <div className="card">
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
                <h2 className="text-sm sm:text-base font-semibold text-slate-900 flex items-center gap-2">
                  <Users size={17} className="text-gold-600" />
                  Party-Wise Profit Breakdown
                </h2>
                <span className="text-xs font-medium text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full tabular-nums">
                  {profitByParty.length} parties
                </span>
              </div>

              <div className="table-shell">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50/80">
                    <tr>
                      <th className="th-cell">Party</th>
                      <th className="th-cell">Country</th>
                      <th className="th-cell text-right">Invoices</th>
                      <th className="th-cell text-right">Total Sales</th>
                      <th className="th-cell text-right text-emerald-700">Estimated Profit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {profitByParty.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-10 text-center text-slate-400 text-sm">
                          No profit data found for the selected date and party filters.
                        </td>
                      </tr>
                    ) : (
                      profitByParty.map((p, idx) => (
                        <tr key={p._id || idx} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-3 font-semibold text-slate-900">
                            {p.party?.name || 'Unknown'}
                          </td>
                          <td className="py-3 px-3 text-slate-500">{p.party?.country || '—'}</td>
                          <td className="py-3 px-3 text-right font-medium tabular-nums">{p.count}</td>
                          <td className="py-3 px-3 text-right tabular-nums">
                            {Object.entries(p.byCurrency || {}).map(([curr, v]) => (
                              <div key={curr} className="text-xs font-medium text-slate-700">
                                {formatCurrency(v.totalSales, curr)}
                              </div>
                            ))}
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums">
                            {Object.entries(p.byCurrency || {}).map(([curr, v]) => (
                              <div key={curr} className="text-xs font-bold text-emerald-700">
                                {formatCurrency(v.totalProfit, curr)}
                              </div>
                            ))}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Invoice-Wise Profit Table */}
            <div className="card">
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
                <h2 className="text-sm sm:text-base font-semibold text-slate-900 flex items-center gap-2">
                  <FileText size={17} className="text-gold-600" />
                  Invoice-Wise Profit Details
                </h2>
                <span className="text-xs font-medium text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full tabular-nums">
                  {salesList.length} invoices
                </span>
              </div>

              <div className="table-shell">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50/80">
                    <tr>
                      <th className="th-cell">Date</th>
                      <th className="th-cell">Invoice #</th>
                      <th className="th-cell">Party</th>
                      <th className="th-cell">Product</th>
                      <th className="th-cell text-right">Sale Amount</th>
                      <th className="th-cell text-right text-emerald-700">Est. Profit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {salesList.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-slate-400 text-sm">
                          No invoices found.
                        </td>
                      </tr>
                    ) : (
                      salesList.map((s) => {
                        const curr = (s.foreignCurrency && s.foreignCurrency !== 'INR' && s.saleAmountForeign > 0)
                          ? s.foreignCurrency
                          : 'INR';
                        const saleAmt = curr === 'INR' ? s.saleAmountINR : s.saleAmountForeign;
                        const profitAmt = curr === 'INR' ? (s.estimatedProfitINR || 0) : (s.estimatedProfitForeign || 0);
                        return (
                          <tr key={s._id} className="hover:bg-slate-50/80 transition-colors">
                            <td className="py-3 px-3 text-xs text-slate-500 whitespace-nowrap">{formatDate(s.saleDate)}</td>
                            <td className="py-3 px-3 font-mono text-xs font-medium text-blue-700 whitespace-nowrap">{s.invoiceNumber}</td>
                            <td className="py-3 px-3 font-medium text-slate-900">{s.party?.name || 'Unknown'}</td>
                            <td className="py-3 px-3 text-slate-700">{s.productName}</td>
                            <td className="py-3 px-3 text-right font-medium text-slate-800 tabular-nums whitespace-nowrap">{formatCurrency(saleAmt, curr)}</td>
                            <td className="py-3 px-3 text-right font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                              {formatCurrency(profitAmt, curr)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
