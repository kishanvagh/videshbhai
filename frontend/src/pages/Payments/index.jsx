import { useState, useEffect } from 'react';
import {
  CreditCard,
  Search,
  RotateCcw,
  Layers,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  Wallet,
  Trash2
} from 'lucide-react';
import toast from 'react-hot-toast';
import TopBar from '../../components/Layout/TopBar';
import StatusBadge from '../../components/UI/StatusBadge';
import EmptyState from '../../components/UI/EmptyState';
import Pagination from '../../components/UI/Pagination';
import ConfirmDialog from '../../components/UI/ConfirmDialog';
import LoadingSpinner from '../../components/UI/LoadingSpinner';
import PaymentForm from './PaymentForm';
import AllocationView from './AllocationView';
import { getPayments, reversePayment, deletePayment, getExchangeDues } from '../../api/payments';
import { getParties } from '../../api/parties';
import { getOutstandingReport } from '../../api/reports';
import { formatCurrency, formatINR, formatDate, CURRENCIES, PAYMENT_METHODS } from '../../utils/formatters';

export default function Payments() {
  const [activeTab, setActiveTab] = useState('outstanding'); // 'outstanding' | 'exchange-dues' | 'history'

  // Data states
  const [loading, setLoading] = useState(true);
  const [outstandingData, setOutstandingData] = useState([]);
  const [exchangeDuesData, setExchangeDuesData] = useState([]);
  const [payments, setPayments] = useState([]);
  const [parties, setParties] = useState([]);

  // Pagination
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);

  // Filters
  const [search, setSearch] = useState('');
  const [partyFilter, setPartyFilter] = useState('');
  const [currencyFilter, setCurrencyFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [directionFilter, setDirectionFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Modals
  const [isPaymentFormOpen, setIsPaymentFormOpen] = useState(false);
  const [prefillDirection, setPrefillDirection] = useState('receive');
  const [prefillParty, setPrefillParty] = useState('');
  const [prefillCurrency, setPrefillCurrency] = useState('');
  const [prefillSaleId, setPrefillSaleId] = useState('');
  const [selectedPaymentForAlloc, setSelectedPaymentForAlloc] = useState(null);
  const [paymentToReverse, setPaymentToReverse] = useState(null);
  const [reversing, setReversing] = useState(false);
  const [paymentToDelete, setPaymentToDelete] = useState(null);
  const [deletingPayment, setDeletingPayment] = useState(false);

  useEffect(() => {
    getParties({ limit: 200 })
      .then((res) => {
        const list = res.data.data?.parties || res.data.data || res.data || [];
        setParties(Array.isArray(list) ? list : []);
      })
      .catch(() => {});
  }, []);

  const fetchOutstandingBalances = async () => {
    try {
      setLoading(true);
      const params = {
        search,
        party: partyFilter,
        currency: currencyFilter,
        status: statusFilter,
      };
      const res = await getOutstandingReport(params);
      const data = res.data.data || res.data || [];
      const invoices = Array.isArray(data) ? data : data.invoices || [];
      const list = (Array.isArray(invoices) ? invoices : []).map((inv, idx) => {
        const sale = inv.sale || inv;
        const out = inv.outstanding || {};
        const party = sale.party || null;
        const cur = sale.foreignCurrency || 'INR';
        const invoiced = parseFloat(cur !== 'INR' && sale.saleAmountForeign
          ? sale.saleAmountForeign
          : sale.saleAmountINR || 0);
        const outstandingAmt = parseFloat(cur !== 'INR'
          ? (out.outstandingForeign || 0)
          : (out.outstandingINR || 0));
        return {
          party,
          partyId: party?._id || sale._id || idx,
          saleId: sale._id || null,
          currency: cur,
          totalInvoiced: invoiced,
          totalSales: invoiced,
          totalReceived: Math.max(0, invoiced - outstandingAmt),
          outstandingAmount: outstandingAmt,
          outstanding: outstandingAmt,
          lastPaymentDate: sale.lastPaymentDate || null,
        };
      });
      setOutstandingData(list);
      setTotalPages(1);
      setTotalRecords(list.length);
    } catch {
      toast.error('Failed to load outstanding balances');
    } finally {
      setLoading(false);
    }
  };

  const fetchExchangeDues = async () => {
    try {
      setLoading(true);
      const res = await getExchangeDues();
      const rows = res.data?.data || res.data || [];
      setExchangeDuesData(Array.isArray(rows) ? rows : []);
    } catch {
      toast.error('Failed to load exchange party dues');
    } finally {
      setLoading(false);
    }
  };

  const fetchPaymentsHistory = async () => {
    try {
      setLoading(true);
      const params = {
        page,
        limit: 15,
        search,
        party: partyFilter,
        currency: currencyFilter,
        method: methodFilter,
        direction: directionFilter || undefined,
        startDate,
        endDate,
      };
      const res = await getPayments(params);
      const data = res.data.data || res.data || [];
      if (Array.isArray(data)) {
        setPayments(data);
        setTotalPages(1);
        setTotalRecords(data.length);
      } else {
        setPayments(Array.isArray(data.payments) ? data.payments : []);
        setTotalPages(data.pagination?.pages || data.totalPages || 1);
        setTotalRecords(data.pagination?.total ?? data.total ?? data.payments?.length ?? 0);
      }
    } catch {
      toast.error('Failed to load payments history');
    } finally {
      setLoading(false);
    }
  };

  const refreshActiveTab = () => {
    if (activeTab === 'outstanding') fetchOutstandingBalances();
    else if (activeTab === 'exchange-dues') fetchExchangeDues();
    else fetchPaymentsHistory();
  };

  useEffect(() => {
    refreshActiveTab();
  }, [activeTab, page, partyFilter, currencyFilter, statusFilter, methodFilter, directionFilter, startDate, endDate]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    refreshActiveTab();
  };

  const handleOpenPaymentModal = (direction = 'receive', partyId = '', currency = '', saleId = '') => {
    setPrefillDirection(direction);
    setPrefillParty(partyId);
    setPrefillCurrency(currency);
    setPrefillSaleId(saleId);
    setIsPaymentFormOpen(true);
  };

  const handleReversePayment = async () => {
    if (!paymentToReverse) return;
    try {
      setReversing(true);
      await reversePayment(paymentToReverse._id, { reason: 'Reversed by user request' });
      toast.success('Payment reversed successfully');
      setPaymentToReverse(null);
      fetchPaymentsHistory();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to reverse payment');
    } finally {
      setReversing(false);
    }
  };

  const handleDeletePayment = async () => {
    if (!paymentToDelete) return;
    try {
      setDeletingPayment(true);
      await deletePayment(paymentToDelete._id);
      toast.success('Payment deleted permanently');
      setPaymentToDelete(null);
      fetchPaymentsHistory();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete payment');
    } finally {
      setDeletingPayment(false);
    }
  };

  return (
    <div className="pb-12">
      <TopBar title="Payments" subtitle="Receive currency/INR or give currency & advance refunds">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => handleOpenPaymentModal('give')}
            className="btn-secondary border-amber-200 text-amber-800 bg-amber-50/70 hover:bg-amber-100 text-xs sm:text-sm py-2"
          >
            <ArrowUpRight size={15} className="text-amber-600" /> Give Payment
          </button>
          <button
            onClick={() => handleOpenPaymentModal('receive')}
            className="btn-primary text-xs sm:text-sm py-2"
          >
            <ArrowDownLeft size={15} /> Receive Payment
          </button>
        </div>
      </TopBar>

      <div className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto">
        {/* Tab Controls */}
        <div className="inline-flex flex-wrap gap-1 p-1 rounded-2xl bg-slate-200/70 border border-slate-200/80 max-w-full">
          <button
            type="button"
            onClick={() => { setActiveTab('outstanding'); setPage(1); }}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium transition-all flex items-center gap-2 whitespace-nowrap ${
              activeTab === 'outstanding'
                ? 'bg-white text-slate-900 shadow-sm font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Wallet size={15} className={activeTab === 'outstanding' ? 'text-gold-600' : ''} />
            Sales Outstanding
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab('exchange-dues'); setPage(1); }}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium transition-all flex items-center gap-2 whitespace-nowrap ${
              activeTab === 'exchange-dues'
                ? 'bg-white text-slate-900 shadow-sm font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ArrowLeftRight size={15} className={activeTab === 'exchange-dues' ? 'text-gold-600' : ''} />
            Exchange Party Dues
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab('history'); setPage(1); }}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium transition-all flex items-center gap-2 whitespace-nowrap ${
              activeTab === 'history'
                ? 'bg-white text-slate-900 shadow-sm font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CreditCard size={15} className={activeTab === 'history' ? 'text-gold-600' : ''} />
            Payment History
          </button>
        </div>

        {/* Filters */}
        {activeTab !== 'exchange-dues' && (
          <div className="card p-4 sm:p-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <form onSubmit={handleSearchSubmit} className="sm:col-span-2 relative">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder={activeTab === 'outstanding' ? 'Search party or country...' : 'Search reference, party...'}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="input pl-9 text-xs"
                />
              </form>

              <div>
                <select
                  value={partyFilter}
                  onChange={(e) => { setPartyFilter(e.target.value); setPage(1); }}
                  className="input text-xs"
                >
                  <option value="">All Parties</option>
                  {parties.map((p) => (
                    <option key={p._id} value={p._id}>{p.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <select
                  value={currencyFilter}
                  onChange={(e) => { setCurrencyFilter(e.target.value); setPage(1); }}
                  className="input text-xs"
                >
                  <option value="">All Currencies</option>
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              {activeTab === 'outstanding' ? (
                <div>
                  <select
                    value={statusFilter}
                    onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                    className="input text-xs"
                  >
                    <option value="">All Statuses</option>
                    <option value="active">Pending / Active</option>
                    <option value="partial">Partial</option>
                    <option value="settled">Settled</option>
                  </select>
                </div>
              ) : (
                <>
                  <div>
                    <select
                      value={directionFilter}
                      onChange={(e) => { setDirectionFilter(e.target.value); setPage(1); }}
                      className="input text-xs"
                    >
                      <option value="">All Directions</option>
                      <option value="receive">Receive Payment</option>
                      <option value="give">Give Payment</option>
                    </select>
                  </div>
                  <div>
                    <select
                      value={methodFilter}
                      onChange={(e) => { setMethodFilter(e.target.value); setPage(1); }}
                      className="input text-xs"
                    >
                      <option value="">All Methods</option>
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m.value} value={m.value}>{m.label}</option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              {activeTab === 'history' && (
                <div className="flex items-center gap-1.5 sm:col-span-2 lg:col-span-2">
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => { setStartDate(e.target.value); setPage(1); }}
                    className="input text-xs py-2"
                    title="From Date"
                  />
                  <span className="text-slate-400 text-xs">-</span>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => { setEndDate(e.target.value); setPage(1); }}
                    className="input text-xs py-2"
                    title="To Date"
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 1: Sales Outstanding Balances */}
        {activeTab === 'outstanding' && (
          <div className="card">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
              <h2 className="text-sm sm:text-base font-semibold text-slate-900">Sales Outstanding Balances</h2>
              <span className="text-xs font-medium text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full tabular-nums">
                {outstandingData.length} entries
              </span>
            </div>

            <div className="table-shell">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50/80">
                  <tr>
                    <th className="th-cell">Party</th>
                    <th className="th-cell">Currency</th>
                    <th className="th-cell text-right">Total Invoiced</th>
                    <th className="th-cell text-right">Total Received</th>
                    <th className="th-cell text-right">Outstanding Due</th>
                    <th className="th-cell text-center">Status</th>
                    <th className="th-cell">Last Payment</th>
                    <th className="th-cell text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center">
                        <LoadingSpinner size="lg" className="mx-auto mb-2" />
                        <p className="text-xs text-slate-400">Loading balances...</p>
                      </td>
                    </tr>
                  ) : outstandingData.length > 0 ? (
                    outstandingData.map((row, idx) => {
                      const partyId = row.party?._id || row.partyId || row._id;
                      const partyName = row.party?.name || row.partyName || row.name || 'Unknown';
                      const cur = row.currency || 'USD';
                      const outstanding = parseFloat(row.outstandingAmount ?? row.outstanding ?? 0);
                      const isSettled = outstanding <= 0;

                      return (
                        <tr key={`${partyId}-${cur}-${idx}`} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-3 font-semibold text-slate-900 whitespace-nowrap">
                            {partyName}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold text-xs">
                              {cur}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-medium text-slate-700 tabular-nums whitespace-nowrap">
                            {formatCurrency(row.totalSales ?? row.totalInvoiced ?? 0, cur)}
                          </td>
                          <td className="py-3 px-3 text-right font-medium text-emerald-700 tabular-nums whitespace-nowrap">
                            {formatCurrency(row.totalReceived ?? 0, cur)}
                          </td>
                          <td className="py-3 px-3 text-right font-bold text-red-600 tabular-nums whitespace-nowrap">
                            {formatCurrency(outstanding, cur)}
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            <StatusBadge status={isSettled ? 'settled' : 'partial'} />
                          </td>
                          <td className="py-3 px-3 text-xs text-slate-500 whitespace-nowrap">
                            {formatDate(row.lastPaymentDate || row.lastTransactionDate)}
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            <button
                              onClick={() => handleOpenPaymentModal('receive', partyId, cur, row.saleId || '')}
                              className="text-xs font-semibold px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl transition-colors shadow-sm"
                            >
                              Receive Payment
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={8}>
                        <EmptyState
                          icon={Wallet}
                          title="No outstanding balances"
                          description="All customer balances are currently clear or no transactions are present."
                        />
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 2: Exchange Party Dues */}
        {activeTab === 'exchange-dues' && (
          <div className="card">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-slate-900">Exchange Party Dues (from Rate-Cuts)</h2>
                <p className="text-xs text-slate-500">Give currency to exchange parties and receive INR from them</p>
              </div>
              <span className="text-xs font-medium text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full tabular-nums">
                {exchangeDuesData.length} exchange parties
              </span>
            </div>

            <div className="table-shell">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50/80">
                  <tr>
                    <th className="th-cell">Exchange Party</th>
                    <th className="th-cell text-right bg-amber-50/40 text-amber-800">Currency Given Due</th>
                    <th className="th-cell text-right bg-emerald-50/40 text-emerald-800">INR Receive Due</th>
                    <th className="th-cell text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={4} className="py-12 text-center">
                        <LoadingSpinner size="lg" className="mx-auto mb-2" />
                        <p className="text-xs text-slate-400">Loading exchange party dues...</p>
                      </td>
                    </tr>
                  ) : exchangeDuesData.length > 0 ? (
                    exchangeDuesData.map((row) => {
                      const cgList = row.currencyGivenDue || [];
                      const inrDue = row.inrReceiveDue?.dueINR || 0;
                      const firstDueCurr = cgList.find((c) => c.due > 0.01)?.currency || cgList[0]?.currency || 'USD';
                      const excessItems = cgList.filter((c) => (c.excessGiven || 0) > 0.01);
                      return (
                        <tr key={row.party._id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-3 font-semibold text-slate-900 whitespace-nowrap">
                            {row.party.name}
                            <span className="block text-[11px] font-normal text-slate-400">
                              {row.totalRateCuts || 0} rate-cut(s)
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right bg-amber-50/20 tabular-nums whitespace-nowrap">
                            {cgList.length === 0 ? (
                              <span className="text-xs text-slate-400">—</span>
                            ) : (
                              <div className="space-y-1">
                                {cgList.map((d) => (
                                  <div key={d.currency} className="text-xs space-y-0.5">
                                    <div>
                                      <span className={`font-bold ${d.due > 0.01 ? 'text-amber-700' : 'text-emerald-700'}`}>
                                        {formatCurrency(d.due, d.currency)}
                                      </span>
                                      <span className="text-slate-400 ml-1">
                                        (of {formatCurrency(d.totalDecided, d.currency)})
                                      </span>
                                    </div>
                                    {(d.excessGiven || 0) > 0.01 && (
                                      <div className="text-[11px] font-semibold text-violet-700">
                                        Excess / Advance Given: +{formatCurrency(d.excessGiven, d.currency)}
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right bg-emerald-50/20 tabular-nums whitespace-nowrap">
                            <span className={`font-bold text-sm ${inrDue > 0.01 ? 'text-red-600' : 'text-emerald-700'}`}>
                              {formatINR(inrDue)}
                            </span>
                            {row.inrReceiveDue?.totalDecidedINR > 0 && (
                              <span className="block text-[11px] text-slate-400">
                                Received: {formatINR(row.inrReceiveDue.totalReceivedINR)} / {formatINR(row.inrReceiveDue.totalDecidedINR)}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                onClick={() => handleOpenPaymentModal('give', row.party._id, firstDueCurr)}
                                className="text-xs font-semibold px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl transition-colors shadow-sm"
                              >
                                Give Currency
                              </button>
                              {excessItems.map((exItem) => (
                                <button
                                  key={exItem.currency}
                                  onClick={() => handleOpenPaymentModal('receive', row.party._id, exItem.currency)}
                                  className="text-xs font-semibold px-3 py-1.5 bg-violet-600 hover:bg-violet-700 text-white rounded-xl transition-colors shadow-sm"
                                >
                                  Receive {exItem.currency}
                                </button>
                              ))}
                              <button
                                onClick={() => handleOpenPaymentModal('receive', row.party._id, 'INR')}
                                className="text-xs font-semibold px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl transition-colors shadow-sm"
                              >
                                Receive INR
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={4}>
                        <EmptyState
                          icon={ArrowLeftRight}
                          title="No exchange parties yet"
                          description="Add exchange parties in Parties and finalize Rate-Cuts to track dues here."
                        />
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 3: Payment History */}
        {activeTab === 'history' && (
          <div className="card">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
              <h2 className="text-sm sm:text-base font-semibold text-slate-900">Payment Transactions</h2>
              <span className="text-xs font-medium text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full tabular-nums">
                {totalRecords} records
              </span>
            </div>

            <div className="table-shell">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50/80">
                  <tr>
                    <th className="th-cell">Date</th>
                    <th className="th-cell">Direction</th>
                    <th className="th-cell">Party</th>
                    <th className="th-cell text-right">Amount</th>
                    <th className="th-cell">Method</th>
                    <th className="th-cell">Reference</th>
                    <th className="th-cell text-center">Status / Type</th>
                    <th className="th-cell text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center">
                        <LoadingSpinner size="lg" className="mx-auto mb-2" />
                        <p className="text-xs text-slate-400">Loading payment history...</p>
                      </td>
                    </tr>
                  ) : payments.length > 0 ? (
                    payments.map((p) => {
                      const partyName = p.party?.name || p.partyName || 'Customer';
                      const isExchange = p.party?.partyType === 'exchange';
                      const isGive = p.direction === 'give';
                      const cur = p.currency || 'USD';
                      const amount = parseFloat(p.amountReceived ?? p.amount ?? 0);
                      const isRev = Boolean(p.isReversed) || p.status === 'reversed';
                      const unalloc = parseFloat(p.unallocatedAmount ?? 0);

                      return (
                        <tr
                          key={p._id}
                          className={`hover:bg-slate-50/80 transition-colors ${isRev ? 'opacity-50 bg-slate-50/60' : ''}`}
                        >
                          <td className="py-3 px-3 text-xs text-slate-500 whitespace-nowrap">
                            {formatDate(p.paymentDate || p.createdAt)}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold ring-1 ring-inset ${
                                isGive
                                  ? 'bg-amber-50 text-amber-800 ring-amber-600/20'
                                  : 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
                              }`}
                            >
                              {isGive ? <ArrowUpRight size={12} /> : <ArrowDownLeft size={12} />}
                              {isGive ? 'Give' : 'Receive'}
                            </span>
                          </td>
                          <td className="py-3 px-3 font-semibold text-slate-900 whitespace-nowrap">
                            {partyName}
                            <span
                              className={`ml-1.5 text-[10px] px-2 py-0.5 rounded-full font-medium ${
                                isExchange ? 'bg-violet-50 text-violet-700' : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {isExchange ? 'Exchange' : 'Sales'}
                            </span>
                          </td>
                          <td className={`py-3 px-3 text-right font-bold tabular-nums whitespace-nowrap ${isGive ? 'text-amber-700' : 'text-emerald-700'}`}>
                            {isGive ? '-' : '+'}{formatCurrency(amount, cur)}
                          </td>
                          <td className="py-3 px-3 text-xs capitalize text-slate-600 whitespace-nowrap">
                            {p.paymentMethod?.replace('_', ' ') || 'Bank Transfer'}
                          </td>
                          <td className="py-3 px-3 text-xs font-mono text-slate-500 whitespace-nowrap">
                            {p.bankReference || p.referenceNumber || '—'}
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            {isRev ? (
                              <StatusBadge status="reversed" />
                            ) : isGive ? (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20">
                                {isExchange ? 'Currency Given' : 'Advance Returned'}
                              </span>
                            ) : isExchange ? (
                              <div className="space-y-0.5">
                                <span
                                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ring-1 ring-inset ${
                                    cur !== 'INR'
                                      ? (p.rateCutReturn?.isRateCutReturn
                                          ? 'bg-blue-50 text-blue-700 ring-blue-600/20'
                                          : 'bg-violet-50 text-violet-700 ring-violet-600/15')
                                      : 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
                                  }`}
                                >
                                  {cur !== 'INR'
                                    ? (p.rateCutReturn?.isRateCutReturn ? 'Rate-Cut Return' : 'Excess Currency Returned')
                                    : 'Exchange INR'}
                                </span>
                                {p.rateCutReturn?.isRateCutReturn && (p.rateCutReturn?.inrReduction || 0) > 0 && (
                                  <div className="text-[10px] text-blue-700 font-medium">
                                    INR Due -{formatINR(p.rateCutReturn.inrReduction)}
                                  </div>
                                )}
                              </div>
                            ) : unalloc > 0 ? (
                              <div className="space-y-0.5">
                                <span className="badge-advance">Advance: {formatCurrency(unalloc, cur)}</span>
                                {(p.settledDetails || []).filter(sd => sd.isCrossCurrency).map((sd, i) => (
                                  <div key={i} className="text-[10px] text-violet-700 font-medium">
                                    → {formatCurrency(sd.settledAmount, sd.targetCurrency)} ({sd.invoiceNumber})
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div className="space-y-0.5">
                                <span className="badge-settled">Fully Allocated</span>
                                {(p.settledDetails || []).filter(sd => sd.isCrossCurrency).map((sd, i) => (
                                  <div key={i} className="text-[10px] text-violet-700 font-medium">
                                    → {formatCurrency(sd.settledAmount, sd.targetCurrency)} ({sd.invoiceNumber})
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1">
                              {!isGive && !isExchange && !isRev && (
                                <button
                                  type="button"
                                  onClick={() => setSelectedPaymentForAlloc(p)}
                                  title="View & Manage Allocations"
                                  className="p-1.5 rounded-lg hover:bg-gold-50 text-gold-700 transition-colors"
                                >
                                  <Layers size={15} />
                                </button>
                              )}

                              {!isRev && (
                                <button
                                  type="button"
                                  onClick={() => setPaymentToReverse(p)}
                                  title="Reverse Payment"
                                  className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600 transition-colors"
                                >
                                  <RotateCcw size={15} />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setPaymentToDelete(p)}
                                title="Delete Payment"
                                className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600 transition-colors"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={8}>
                        <EmptyState
                          icon={CreditCard}
                          title="No payments found"
                          description="No payment transactions recorded for this filter selection."
                          action={
                            <div className="flex flex-wrap gap-2 justify-center">
                              <button onClick={() => handleOpenPaymentModal('receive')} className="btn-primary text-xs py-2">
                                <ArrowDownLeft size={14} /> Receive Payment
                              </button>
                              <button onClick={() => handleOpenPaymentModal('give')} className="btn-secondary text-xs py-2">
                                <ArrowUpRight size={14} /> Give Payment
                              </button>
                            </div>
                          }
                        />
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
          </div>
        )}
      </div>

      {/* Record Payment Modal */}
      <PaymentForm
        isOpen={isPaymentFormOpen}
        onClose={() => setIsPaymentFormOpen(false)}
        initialDirection={prefillDirection}
        initialPartyId={prefillParty}
        initialCurrency={prefillCurrency}
        initialSaleId={prefillSaleId}
        onSuccess={refreshActiveTab}
      />

      {/* Allocation Management Modal */}
      <AllocationView
        isOpen={!!selectedPaymentForAlloc}
        onClose={() => setSelectedPaymentForAlloc(null)}
        payment={selectedPaymentForAlloc}
        onUpdated={fetchPaymentsHistory}
      />

      {/* Reverse Payment Confirmation */}
      <ConfirmDialog
        isOpen={!!paymentToReverse}
        onClose={() => setPaymentToReverse(null)}
        onConfirm={handleReversePayment}
        title="Reverse Payment Transaction?"
        message={`Are you sure you want to reverse this ${paymentToReverse?.direction === 'give' ? 'Give' : 'Receive'} payment of ${formatCurrency(paymentToReverse?.amountReceived || paymentToReverse?.amount, paymentToReverse?.currency)}?`}
        confirmText="Reverse Payment"
        confirmClassName="btn-danger"
        loading={reversing}
      />

      {/* Delete Payment Confirmation */}
      <ConfirmDialog
        isOpen={!!paymentToDelete}
        onClose={() => setPaymentToDelete(null)}
        onConfirm={handleDeletePayment}
        title="Delete Payment Permanently?"
        message="Are you sure you want to permanently delete this payment? This cannot be undone."
        confirmText="Delete Permanently"
        confirmClassName="btn-danger"
        loading={deletingPayment}
      />
    </div>
  );
}
