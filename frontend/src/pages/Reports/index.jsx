import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Download, TrendingUp, FileText, DollarSign, Clock, RefreshCw } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import toast from 'react-hot-toast';
import TopBar from '../../components/Layout/TopBar';
import { PageLoader } from '../../components/UI/LoadingSpinner';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { getSalesReport, getPaymentsReport, getOutstandingReport, getProfitReport, getExchangeReport, getMonthlyTrend, exportCSV } from '../../api/reports';
import { getParties } from '../../api/parties';

const REPORT_TYPES = [
  { key: 'sales', label: 'Sales Report', icon: TrendingUp, color: 'blue' },
  { key: 'payments', label: 'Payments Report', icon: DollarSign, color: 'green' },
  { key: 'outstanding', label: 'Outstanding Invoices', icon: Clock, color: 'amber' },
  { key: 'profit', label: 'Profit Report', icon: BarChart3, color: 'gold' },
  { key: 'exchange', label: 'Rate-Cut Report', icon: RefreshCw, color: 'purple' },
  { key: 'trend', label: 'Monthly Trend', icon: BarChart3, color: 'navy' },
];

export default function Reports() {
  const [reportType, setReportType] = useState('sales');
  const [filters, setFilters] = useState({ startDate: '', endDate: '', party: '', currency: '' });
  const [generated, setGenerated] = useState(false);
  const [fetchKey, setFetchKey] = useState(0);

  const { data: partiesData } = useQuery({ queryKey: ['parties-list'], queryFn: () => getParties({ limit: 200 }) });
  const parties = partiesData?.data?.data?.parties || partiesData?.data?.parties || [];

  const reportQuery = useQuery({
    queryKey: ['report', reportType, filters, fetchKey],
    queryFn: async () => {
      const params = { ...filters };
      if (reportType === 'sales') return getSalesReport(params);
      if (reportType === 'payments') return getPaymentsReport(params);
      if (reportType === 'outstanding') return getOutstandingReport(params);
      if (reportType === 'profit') return getProfitReport(params);
      if (reportType === 'exchange') return getExchangeReport(params);
      if (reportType === 'trend') return getMonthlyTrend({ months: 12 });
      return null;
    },
    enabled: generated,
    staleTime: 0,
  });

  const handleGenerate = () => {
    setFetchKey(k => k + 1);
    setGenerated(true);
  };

  const handleExport = async () => {
    try {
      const response = await exportCSV({ type: reportType === 'outstanding' ? 'outstanding' : reportType, ...filters });
      const url = URL.createObjectURL(response.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${reportType}-report.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('CSV downloaded');
    } catch {
      toast.error('Export failed');
    }
  };

  const respBody = reportQuery.data?.data;
  const rd = respBody?.data ?? respBody;

  return (
    <div className="pb-12">
      <TopBar title="Reports" subtitle="Generate and export multi-currency business reports" />

      <div className="p-4 sm:p-6 max-w-7xl mx-auto">
        <div className="flex flex-col lg:flex-row gap-5 lg:gap-6">
          {/* Report Selector (horizontal scroll on mobile/tablet, vertical rail on desktop) */}
          <div className="flex lg:flex-col gap-1.5 lg:w-60 flex-shrink-0 overflow-x-auto pb-1 lg:pb-0">
            {REPORT_TYPES.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                onClick={() => { setReportType(key); setGenerated(false); }}
                className={`px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium flex items-center gap-2.5 transition-all whitespace-nowrap ${
                  reportType === key
                    ? 'bg-slate-900 text-white shadow-sm font-semibold'
                    : 'bg-white lg:bg-transparent border border-slate-200/80 lg:border-0 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon size={16} className={reportType === key ? 'text-gold-400' : 'text-slate-400'} />
                {label}
              </button>
            ))}
          </div>

          {/* Main Content */}
          <div className="flex-1 min-w-0 space-y-5">
            {/* Filters */}
            <div className="card">
              <h3 className="text-sm font-semibold text-slate-900 mb-4 pb-3 border-b border-slate-100">
                Report Filters
              </h3>
              <div className="flex flex-wrap gap-3 items-end">
                <div className="w-full sm:w-auto">
                  <label className="label">Start Date</label>
                  <input
                    type="date"
                    value={filters.startDate}
                    onChange={e => setFilters(f => ({ ...f, startDate: e.target.value }))}
                    className="input w-full sm:w-40"
                  />
                </div>
                <div className="w-full sm:w-auto">
                  <label className="label">End Date</label>
                  <input
                    type="date"
                    value={filters.endDate}
                    onChange={e => setFilters(f => ({ ...f, endDate: e.target.value }))}
                    className="input w-full sm:w-40"
                  />
                </div>
                {reportType !== 'trend' && (
                  <div className="w-full sm:w-auto">
                    <label className="label">Party</label>
                    <select
                      value={filters.party}
                      onChange={e => setFilters(f => ({ ...f, party: e.target.value }))}
                      className="input w-full sm:w-48"
                    >
                      <option value="">All Parties</option>
                      {parties.map(p => <option key={p._id} value={p._id}>{p.name}</option>)}
                    </select>
                  </div>
                )}
                <button onClick={handleGenerate} className="btn-primary py-2">
                  Generate Report
                </button>
                {generated && reportType !== 'trend' && reportType !== 'profit' && (
                  <button onClick={handleExport} className="btn-secondary py-2">
                    <Download size={14} /> Export CSV
                  </button>
                )}
              </div>
            </div>

            {/* Results */}
            {!generated ? (
              <div className="card flex flex-col items-center justify-center py-14 text-slate-400">
                <div className="w-12 h-12 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center justify-center mb-3">
                  <FileText size={22} className="text-slate-400" />
                </div>
                <p className="text-sm font-medium text-slate-600">Select filters and click Generate Report</p>
              </div>
            ) : reportQuery.isLoading ? <PageLoader /> : (
              <div className="card">
                {/* Sales Report */}
                {reportType === 'sales' && rd && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 mb-5">
                      <div className="bg-blue-50/70 border border-blue-200/60 rounded-xl px-4 py-3.5 tabular-nums">
                        <p className="text-xs text-blue-700 font-semibold uppercase tracking-wide">Total Sales (USD)</p>
                        <p className="text-xl font-bold text-blue-950 mt-1">{formatCurrency(rd.summary?.totalForeign, 'USD')}</p>
                      </div>
                      <div className="bg-emerald-50/70 border border-emerald-200/60 rounded-xl px-4 py-3.5 tabular-nums">
                        <p className="text-xs text-emerald-700 font-semibold uppercase tracking-wide">Estimated Profit (USD)</p>
                        <p className="text-xl font-bold text-emerald-950 mt-1">{formatCurrency(rd.summary?.totalProfitForeign, 'USD')}</p>
                      </div>
                      <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-4 py-3.5 tabular-nums">
                        <p className="text-xs text-slate-600 font-semibold uppercase tracking-wide">Total Invoices</p>
                        <p className="text-xl font-bold text-slate-900 mt-1">{rd.summary?.count}</p>
                      </div>
                    </div>
                    <div className="table-shell">
                      <table className="w-full text-sm">
                        <thead className="bg-slate-50/80">
                          <tr>
                            <th className="th-cell">Invoice</th>
                            <th className="th-cell">Date</th>
                            <th className="th-cell">Party</th>
                            <th className="th-cell">Product</th>
                            <th className="th-cell text-right">Home Price</th>
                            <th className="th-cell text-right">Sale (USD)</th>
                            <th className="th-cell text-right">Profit (USD)</th>
                            <th className="th-cell">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {rd.sales?.map(s => (
                            <tr key={s._id} className="hover:bg-slate-50/80">
                              <td className="py-2.5 px-3 font-mono text-xs font-medium">{s.invoiceNumber}</td>
                              <td className="py-2.5 px-3 text-xs text-slate-500 whitespace-nowrap">{formatDate(s.saleDate)}</td>
                              <td className="py-2.5 px-3 font-medium text-slate-900">{s.party?.name}</td>
                              <td className="py-2.5 px-3 text-slate-700">{s.productName}</td>
                              <td className="py-2.5 px-3 text-right tabular-nums">{s.saleAmountINR > 0 ? formatCurrency(s.saleAmountINR, s.homePriceCurrency || 'INR') : '—'}</td>
                              <td className="py-2.5 px-3 text-right font-semibold tabular-nums">{s.saleAmountForeign > 0 ? formatCurrency(s.saleAmountForeign, s.foreignCurrency) : '—'}</td>
                              <td className="py-2.5 px-3 text-right font-semibold text-emerald-700 tabular-nums">{formatCurrency(s.estimatedProfitForeign || 0, s.foreignCurrency)}</td>
                              <td className="py-2.5 px-3">
                                <span
                                  className={`text-xs px-2.5 py-0.5 rounded-full font-medium ${
                                    s.status === 'settled' ? 'bg-emerald-50 text-emerald-700' :
                                    s.status === 'partial' ? 'bg-amber-50 text-amber-700' :
                                    'bg-blue-50 text-blue-700'
                                  }`}
                                >
                                  {s.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}

                {/* Payments Report */}
                {reportType === 'payments' && rd && (
                  <>
                    <div className="flex gap-3.5 mb-5 flex-wrap">
                      {Object.entries(rd.summary?.byCurrency || {}).map(([currency, amount]) => (
                        <div key={`recv-${currency}`} className="bg-emerald-50/70 border border-emerald-200/60 rounded-xl px-4 py-3.5 tabular-nums">
                          <p className="text-xs text-emerald-700 font-semibold uppercase tracking-wide">{currency} Received</p>
                          <p className="text-xl font-bold text-emerald-950 mt-1">{formatCurrency(amount, currency)}</p>
                        </div>
                      ))}
                      {Object.entries(rd.summary?.givenByCurrency || {}).map(([currency, amount]) => (
                        <div key={`give-${currency}`} className="bg-amber-50/70 border border-amber-200/60 rounded-xl px-4 py-3.5 tabular-nums">
                          <p className="text-xs text-amber-800 font-semibold uppercase tracking-wide">{currency} Given</p>
                          <p className="text-xl font-bold text-amber-950 mt-1">{formatCurrency(amount, currency)}</p>
                        </div>
                      ))}
                    </div>
                    <div className="table-shell">
                      <table className="w-full text-sm">
                        <thead className="bg-slate-50/80">
                          <tr>
                            <th className="th-cell">Date</th>
                            <th className="th-cell">Direction</th>
                            <th className="th-cell">Party</th>
                            <th className="th-cell text-right">Amount</th>
                            <th className="th-cell">Currency</th>
                            <th className="th-cell">Method</th>
                            <th className="th-cell">Reference</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {rd.payments?.map(p => (
                            <tr key={p._id} className="hover:bg-slate-50/80">
                              <td className="py-2.5 px-3 text-xs text-slate-500 whitespace-nowrap">{formatDate(p.paymentDate)}</td>
                              <td className="py-2.5 px-3">
                                <span
                                  className={`text-xs px-2.5 py-0.5 rounded-full font-medium ${
                                    p.direction === 'give' ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'
                                  }`}
                                >
                                  {p.direction === 'give' ? 'Give' : 'Receive'}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 font-medium text-slate-900">{p.party?.name}</td>
                              <td className={`py-2.5 px-3 text-right font-semibold tabular-nums ${p.direction === 'give' ? 'text-amber-700' : 'text-emerald-700'}`}>
                                {formatCurrency(p.amountReceived, p.currency)}
                              </td>
                              <td className="py-2.5 px-3 text-xs font-semibold text-slate-600">{p.currency}</td>
                              <td className="py-2.5 px-3 capitalize text-xs text-slate-600">{p.paymentMethod?.replace('_', ' ')}</td>
                              <td className="py-2.5 px-3 text-slate-400 text-xs font-mono">{p.bankReference || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}

                {/* Outstanding */}
                {reportType === 'outstanding' && rd && (
                  <>
                    {rd.invoices?.length === 0 ? (
                      <p className="text-center text-slate-400 py-8 text-sm">No outstanding foreign-currency invoices found.</p>
                    ) : (
                      <div className="table-shell">
                        <table className="w-full text-sm">
                          <thead className="bg-slate-50/80">
                            <tr>
                              <th className="th-cell">Invoice</th>
                              <th className="th-cell">Date</th>
                              <th className="th-cell">Party</th>
                              <th className="th-cell">Product</th>
                              <th className="th-cell text-right">Sale Amount</th>
                              <th className="th-cell text-right">Outstanding</th>
                              <th className="th-cell">Currency</th>
                              <th className="th-cell">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {rd.invoices?.map(({ sale, outstanding }) => (
                              <tr key={sale._id} className="hover:bg-slate-50/80">
                                <td className="py-2.5 px-3 font-mono text-xs">{sale.invoiceNumber}</td>
                                <td className="py-2.5 px-3 text-xs text-slate-500 whitespace-nowrap">{formatDate(sale.saleDate)}</td>
                                <td className="py-2.5 px-3 font-medium text-slate-900">{sale.party?.name}</td>
                                <td className="py-2.5 px-3 text-slate-700">{sale.productName}</td>
                                <td className="py-2.5 px-3 text-right tabular-nums">{formatCurrency(outstanding.totalSaleForeign, sale.foreignCurrency)}</td>
                                <td className="py-2.5 px-3 text-right text-amber-700 font-semibold tabular-nums">{formatCurrency(outstanding.outstandingForeign, sale.foreignCurrency)}</td>
                                <td className="py-2.5 px-3 font-semibold text-xs text-slate-600">{sale.foreignCurrency}</td>
                                <td className="py-2.5 px-3">
                                  <span
                                    className={`text-xs px-2.5 py-0.5 rounded-full font-medium ${
                                      sale.status === 'partial' ? 'bg-amber-50 text-amber-700' : 'bg-blue-50 text-blue-700'
                                    }`}
                                  >
                                    {sale.status}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}

                {/* Profit */}
                {reportType === 'profit' && rd && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 mb-5">
                      <div className="bg-emerald-50/70 border border-emerald-200/60 rounded-xl px-4 py-3.5 tabular-nums">
                        <p className="text-xs text-emerald-700 font-semibold uppercase tracking-wide">Total Est. Profit (Foreign)</p>
                        <p className="text-xl font-bold text-emerald-950 mt-1">{formatCurrency(rd.totalProfitUSD || 0, 'USD')}</p>
                        <p className="text-[11px] text-emerald-700 mt-1">Estimated — not realized cash profit</p>
                      </div>
                      <div className="bg-blue-50/70 border border-blue-200/60 rounded-xl px-4 py-3.5 tabular-nums">
                        <p className="text-xs text-blue-700 font-semibold uppercase tracking-wide">Total Est. Profit (INR)</p>
                        <p className="text-xl font-bold text-blue-950 mt-1">{formatCurrency(rd.totalProfitINR || 0, 'INR')}</p>
                      </div>
                      <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-4 py-3.5 tabular-nums">
                        <p className="text-xs text-slate-600 font-semibold uppercase tracking-wide">Total Sales (Foreign)</p>
                        <p className="text-xl font-bold text-slate-900 mt-1">{formatCurrency(rd.totalSalesForeign || 0, 'USD')}</p>
                      </div>
                      <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-4 py-3.5 tabular-nums">
                        <p className="text-xs text-slate-600 font-semibold uppercase tracking-wide">Total Sales (INR)</p>
                        <p className="text-xl font-bold text-slate-900 mt-1">{formatCurrency(rd.totalSalesINR || 0, 'INR')}</p>
                      </div>
                    </div>

                    {rd.profitByParty?.length === 0 ? (
                      <p className="text-center text-slate-400 py-8 text-sm">No profit data found for the selected filters.</p>
                    ) : (
                      <div className="table-shell">
                        <table className="w-full text-sm">
                          <thead className="bg-slate-50/80">
                            <tr>
                              <th className="th-cell">Party</th>
                              <th className="th-cell">Country</th>
                              <th className="th-cell text-right">Invoices</th>
                              <th className="th-cell text-right">Sales (Foreign)</th>
                              <th className="th-cell text-right">Sales (INR)</th>
                              <th className="th-cell text-right">Est. Profit (Foreign)</th>
                              <th className="th-cell text-right">Est. Profit (INR)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {rd.profitByParty?.map(p => (
                              <tr key={p._id} className="hover:bg-slate-50/80">
                                <td className="py-2.5 px-3 font-medium text-slate-900">{p.party?.name || 'Unknown'}</td>
                                <td className="py-2.5 px-3 text-slate-500">{p.party?.country || '—'}</td>
                                <td className="py-2.5 px-3 text-right tabular-nums">{p.count}</td>
                                <td className="py-2.5 px-3 text-right tabular-nums">{formatCurrency(p.totalSalesForeign || 0, 'USD')}</td>
                                <td className="py-2.5 px-3 text-right tabular-nums">{formatCurrency(p.totalSalesINR || 0, 'INR')}</td>
                                <td className="py-2.5 px-3 text-right text-emerald-700 font-semibold tabular-nums">{formatCurrency(p.totalProfitForeign || 0, 'USD')}</td>
                                <td className="py-2.5 px-3 text-right text-blue-700 font-semibold tabular-nums">{formatCurrency(p.totalProfitINR || 0, 'INR')}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}

                {/* Exchange */}
                {reportType === 'exchange' && rd && (
                  <>
                    <div className="flex gap-4 mb-5 flex-wrap">
                      <div className="bg-violet-50/70 border border-violet-200/60 rounded-xl px-4 py-3.5 tabular-nums">
                        <p className="text-xs text-violet-700 font-semibold uppercase tracking-wide">Total Net INR from Exchanges</p>
                        <p className="text-xl font-bold text-violet-950 mt-1">{formatCurrency(rd.summary?.totalNetINR, 'INR')}</p>
                      </div>
                    </div>
                    <div className="table-shell">
                      <table className="w-full text-sm">
                        <thead className="bg-slate-50/80">
                          <tr>
                            <th className="th-cell">Date</th>
                            <th className="th-cell">Party</th>
                            <th className="th-cell">Currency</th>
                            <th className="th-cell text-right">Amount</th>
                            <th className="th-cell text-right">Rate</th>
                            <th className="th-cell text-right">Gross INR</th>
                            <th className="th-cell text-right">Fee</th>
                            <th className="th-cell text-right">Net INR</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {rd.exchanges?.map(e => (
                            <tr key={e._id} className="hover:bg-slate-50/80">
                              <td className="py-2.5 px-3 text-xs text-slate-500 whitespace-nowrap">{formatDate(e.exchangeDate)}</td>
                              <td className="py-2.5 px-3 font-medium text-slate-900">{e.party?.name || '—'}</td>
                              <td className="py-2.5 px-3 font-semibold text-xs text-slate-600">{e.foreignCurrency}</td>
                              <td className="py-2.5 px-3 text-right tabular-nums">{formatCurrency(e.foreignAmountExchanged, e.foreignCurrency)}</td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">₹{e.exchangeRate}</td>
                              <td className="py-2.5 px-3 text-right tabular-nums">{formatCurrency(e.grossINRAmount, 'INR')}</td>
                              <td className="py-2.5 px-3 text-right text-red-600 tabular-nums">{e.exchangeFee > 0 ? formatCurrency(e.exchangeFee, 'INR') : '—'}</td>
                              <td className="py-2.5 px-3 text-right font-semibold text-emerald-700 tabular-nums">{formatCurrency(e.netINRReceived, 'INR')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}

                {/* Trend */}
                {reportType === 'trend' && rd && (
                  <div>
                    <h3 className="text-sm sm:text-base font-semibold text-slate-900 mb-4">Monthly Sales Trend (USD)</h3>
                    <ResponsiveContainer width="100%" height={320}>
                      <BarChart data={rd.salesTrend?.map(d => ({ name: `${d._id.year}-${String(d._id.month).padStart(2, '0')}`, Sales: d.totalForeign, Count: d.count }))}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} tickFormatter={v => `$${(v/1000).toFixed(0)}k`} />
                        <Tooltip formatter={(v) => formatCurrency(v, 'USD')} />
                        <Bar dataKey="Sales" fill="#C49A45" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
