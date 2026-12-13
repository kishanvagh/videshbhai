import React, { useState, useEffect } from 'react';
import {
  ArrowLeftRight,
  Plus,
  Coins,
  Edit,
  RotateCcw,
  Trash2,
  X,
  Check,
  PencilLine,
  Settings2
} from 'lucide-react';
import toast from 'react-hot-toast';
import TopBar from '../../components/Layout/TopBar';
import StatusBadge from '../../components/UI/StatusBadge';
import EmptyState from '../../components/UI/EmptyState';
import Pagination from '../../components/UI/Pagination';
import ConfirmDialog from '../../components/UI/ConfirmDialog';
import LoadingSpinner from '../../components/UI/LoadingSpinner';
import ExchangeForm from './ExchangeForm';
import {
  getExchanges,
  reverseExchange,
  deleteExchange,
  getCurrencyBalances,
  getWalletAdjustments,
  createWalletAdjustment,
  updateWalletAdjustment,
  deleteWalletAdjustment,
} from '../../api/exchanges';
import { getParties } from '../../api/parties';
import { formatCurrency, formatINR, formatDate, CURRENCIES } from '../../utils/formatters';

export default function CurrencyExchange() {
  const [exchanges, setExchanges] = useState([]);
  const [holdings, setHoldings] = useState([]);
  const [parties, setParties] = useState([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);

  // Filters
  const [partyFilter, setPartyFilter] = useState('');
  const [currencyFilter, setCurrencyFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Modals
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [selectedExchange, setSelectedExchange] = useState(null);
  const [exchangeToReverse, setExchangeToReverse] = useState(null);
  const [reversing, setReversing] = useState(false);

  // Delete rate-cut
  const [exchangeToDelete, setExchangeToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Wallet Edit state
  const [showWalletManager, setShowWalletManager] = useState(false);
  const [walletAdjustments, setWalletAdjustments] = useState([]);
  const [walletAdjLoading, setWalletAdjLoading] = useState(false);
  const [adjCurrency, setAdjCurrency] = useState('USD');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [adjDate, setAdjDate] = useState(new Date().toISOString().split('T')[0]);
  const [adjSaving, setAdjSaving] = useState(false);
  const [editingAdj, setEditingAdj] = useState(null);
  const [adjToDelete, setAdjToDelete] = useState(null);
  const [adjDeleting, setAdjDeleting] = useState(false);

  const fetchBalances = async () => {
    try {
      const res = await getCurrencyBalances();
      const data = res.data.data || res.data || {};
      const list = data.wallet || (Array.isArray(data) ? data : data.holdings || []);
      setHoldings(Array.isArray(list) ? list : []);
    } catch {
      // non-critical
    }
  };

  const fetchExchanges = async () => {
    try {
      setLoading(true);
      const params = {
        page,
        limit: 15,
        party: partyFilter,
        currency: currencyFilter,
        startDate,
        endDate,
      };
      const res = await getExchanges(params);
      const data = res.data.data || res.data || [];
      if (Array.isArray(data)) {
        setExchanges(data);
        setTotalPages(1);
        setTotalRecords(data.length);
      } else {
        setExchanges(data.exchanges || []);
        setTotalPages(data.pagination?.pages || data.totalPages || 1);
        setTotalRecords(data.pagination?.total ?? data.total ?? data.exchanges?.length ?? 0);
      }
    } catch {
      toast.error('Failed to load rate-cut records');
    } finally {
      setLoading(false);
    }
  };

  const fetchWalletAdjustments = async () => {
    try {
      setWalletAdjLoading(true);
      const res = await getWalletAdjustments();
      setWalletAdjustments(res.data?.data?.adjustments || res.data?.adjustments || []);
    } catch {
      toast.error('Failed to load wallet adjustments');
    } finally {
      setWalletAdjLoading(false);
    }
  };

  useEffect(() => {
    getParties({ limit: 200, partyType: 'exchange' })
      .then((res) => setParties(res.data.data?.parties || res.data.data || res.data || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchBalances();
  }, []);

  useEffect(() => {
    fetchExchanges();
  }, [page, partyFilter, currencyFilter, startDate, endDate]);

  useEffect(() => {
    if (showWalletManager) fetchWalletAdjustments();
  }, [showWalletManager]);

  const handleOpenAdd = () => {
    setSelectedExchange(null);
    setIsFormOpen(true);
  };

  const handleOpenEdit = (ex) => {
    setSelectedExchange(ex);
    setIsFormOpen(true);
  };

  const handleReverseExchange = async () => {
    if (!exchangeToReverse) return;
    try {
      setReversing(true);
      await reverseExchange(exchangeToReverse._id, { reason: 'Reversed by user' });
      toast.success('Rate-cut reversed successfully');
      setExchangeToReverse(null);
      fetchExchanges();
      fetchBalances();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to reverse rate-cut');
    } finally {
      setReversing(false);
    }
  };

  const handleDeleteExchange = async () => {
    if (!exchangeToDelete) return;
    try {
      setDeleting(true);
      await deleteExchange(exchangeToDelete._id);
      toast.success('Rate-cut deleted successfully');
      setExchangeToDelete(null);
      fetchExchanges();
      fetchBalances();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete rate-cut');
    } finally {
      setDeleting(false);
    }
  };

  const handleAddAdjustment = async () => {
    if (!adjAmount || parseFloat(adjAmount) === 0) {
      toast.error('Enter a non-zero amount (positive to add, negative to subtract)');
      return;
    }
    try {
      setAdjSaving(true);
      await createWalletAdjustment({
        currency: adjCurrency,
        amount: parseFloat(adjAmount),
        reason: adjReason,
        adjustmentDate: adjDate,
      });
      toast.success('Wallet adjusted successfully');
      setAdjAmount('');
      setAdjReason('');
      fetchWalletAdjustments();
      fetchBalances();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to adjust wallet');
    } finally {
      setAdjSaving(false);
    }
  };

  const handleUpdateAdjustment = async () => {
    if (!editingAdj) return;
    try {
      setAdjSaving(true);
      await updateWalletAdjustment(editingAdj._id, {
        amount: parseFloat(editingAdj.amount),
        reason: editingAdj.reason,
        adjustmentDate: editingAdj.adjustmentDate,
      });
      toast.success('Adjustment updated');
      setEditingAdj(null);
      fetchWalletAdjustments();
      fetchBalances();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update adjustment');
    } finally {
      setAdjSaving(false);
    }
  };

  const handleDeleteAdjustment = async () => {
    if (!adjToDelete) return;
    try {
      setAdjDeleting(true);
      await deleteWalletAdjustment(adjToDelete._id);
      toast.success('Adjustment deleted');
      setAdjToDelete(null);
      fetchWalletAdjustments();
      fetchBalances();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete adjustment');
    } finally {
      setAdjDeleting(false);
    }
  };

  return (
    <div className="pb-12">
      <TopBar
        title="Rate-Cut"
        subtitle="Finalize currency exchange rates with exchange parties (settle in Payments)"
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowWalletManager(!showWalletManager)}
            className={`btn-secondary text-xs sm:text-sm py-2 ${
              showWalletManager ? 'ring-2 ring-gold-500/40 border-gold-400 bg-gold-50/50' : ''
            }`}
            title="Edit / adjust wallet balances"
          >
            <Settings2 size={15} /> Edit Wallet
          </button>
          <button onClick={handleOpenAdd} className="btn-primary text-xs sm:text-sm py-2">
            <Plus size={15} /> New Rate-Cut
          </button>
        </div>
      </TopBar>

      <div className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto">
        {/* Wallet Cards – Foreign Currencies */}
        <section>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
            <div className="flex items-center gap-2">
              <Coins size={18} className="text-gold-600" />
              <h2 className="text-sm sm:text-base font-semibold text-slate-900">Currency Wallet</h2>
            </div>
            <span className="text-xs text-slate-500">
              Increases on Receive Payment; decreases on Give Payment
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {holdings.filter(h => h.currency !== 'INR').length > 0 ? (
              holdings.filter(h => h.currency !== 'INR').map((h) => {
                const bal = parseFloat(h.currentHolding ?? h.currentBalance ?? h.balance ?? 0);
                const isPositive = bal > 0;
                return (
                  <div key={h.currency} className="card p-5 hover:shadow-md transition-all">
                    <div className="flex justify-between items-center mb-3">
                      <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-bold text-xs uppercase tracking-wider">
                        {h.currency}
                      </span>
                      <span
                        className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ring-1 ring-inset ${
                          isPositive
                            ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
                            : 'bg-amber-50 text-amber-700 ring-amber-600/20'
                        }`}
                      >
                        {isPositive ? 'Available' : 'Low / Zero'}
                      </span>
                    </div>

                    <p className="text-xs text-slate-500">Available Balance</p>
                    <p className="text-2xl font-bold text-slate-900 tracking-tight tabular-nums mt-0.5">
                      {formatCurrency(bal, h.currency)}
                    </p>

                    <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs tabular-nums">
                      <div>
                        <span className="block text-[11px] text-slate-400">Total Received</span>
                        <span className="font-semibold text-slate-700">{formatCurrency(h.totalReceived || 0, h.currency)}</span>
                      </div>
                      <div>
                        <span className="block text-[11px] text-slate-400">Total Given</span>
                        <span className="font-semibold text-slate-700">{formatCurrency(h.totalGiven ?? h.totalExchanged ?? 0, h.currency)}</span>
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="col-span-full card p-8 text-center text-sm text-slate-400">
                No wallet balances yet. Record customer payments in any currency and they will appear here.
              </div>
            )}
          </div>
        </section>

        {/* Wallet Manager Panel */}
        {showWalletManager && (
          <div className="card border-gold-200 bg-gold-50/30 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-gold-200/60">
              <div className="flex flex-wrap items-center gap-2">
                <Settings2 size={16} className="text-gold-700" />
                <h3 className="text-sm font-semibold text-slate-900">Wallet Balance Editor</h3>
                <span className="text-xs text-slate-500">Add manual corrections / opening balances</span>
              </div>
              <button
                onClick={() => setShowWalletManager(false)}
                className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-white transition-colors"
                aria-label="Close wallet editor"
              >
                <X size={16} />
              </button>
            </div>

            <div className="bg-white rounded-xl border border-slate-200/80 p-4">
              <p className="text-xs font-semibold text-slate-700 mb-3">Add Wallet Adjustment</p>
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <p className="text-[11px] font-medium text-slate-500 mb-1">Currency</p>
                  <select value={adjCurrency} onChange={e => setAdjCurrency(e.target.value)} className="input text-xs py-1.5 w-24">
                    {CURRENCIES.filter(c => c !== 'INR').map(c => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-slate-500 mb-1">Amount (+ add, - sub)</p>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="500 or -200"
                    value={adjAmount}
                    onChange={e => setAdjAmount(e.target.value)}
                    className="input text-xs py-1.5 w-36 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <p className="text-[11px] font-medium text-slate-500 mb-1">Date</p>
                  <input type="date" value={adjDate} onChange={e => setAdjDate(e.target.value)} className="input text-xs py-1.5 w-36" />
                </div>
                <div className="flex-1 min-w-[160px]">
                  <p className="text-[11px] font-medium text-slate-500 mb-1">Reason (optional)</p>
                  <input
                    type="text"
                    placeholder="e.g. Opening stock, correction..."
                    value={adjReason}
                    onChange={e => setAdjReason(e.target.value)}
                    className="input text-xs py-1.5 w-full"
                  />
                </div>
                <button
                  onClick={handleAddAdjustment}
                  disabled={adjSaving}
                  className="btn-primary text-xs py-2 px-4"
                >
                  <Plus size={13} /> {adjSaving ? 'Saving...' : 'Add Adjustment'}
                </button>
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-700 mb-2">Existing Adjustments</p>
              {walletAdjLoading ? (
                <div className="text-center py-4"><LoadingSpinner size="sm" className="mx-auto" /></div>
              ) : walletAdjustments.length === 0 ? (
                <p className="text-xs text-slate-400 italic py-4 text-center bg-white rounded-xl border border-slate-200/70">
                  No wallet adjustments recorded yet.
                </p>
              ) : (
                <div className="overflow-x-auto bg-white rounded-xl border border-slate-200/80">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200/70 text-slate-500 uppercase">
                      <tr>
                        <th className="text-left py-2.5 px-3">Date</th>
                        <th className="text-left py-2.5 px-3">Currency</th>
                        <th className="text-right py-2.5 px-3">Amount</th>
                        <th className="text-left py-2.5 px-3">Reason</th>
                        <th className="py-2.5 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {walletAdjustments.map(adj => (
                        <tr key={adj._id} className="hover:bg-slate-50/70">
                          {editingAdj && editingAdj._id === adj._id ? (
                            <>
                              <td className="py-2 px-3">
                                <input
                                  type="date"
                                  value={editingAdj.adjustmentDate ? editingAdj.adjustmentDate.split('T')[0] : ''}
                                  onChange={e => setEditingAdj(prev => ({ ...prev, adjustmentDate: e.target.value }))}
                                  className="input text-xs py-1 w-32"
                                />
                              </td>
                              <td className="py-2 px-3 font-bold text-slate-700">{adj.currency}</td>
                              <td className="py-2 px-3">
                                <input
                                  type="number"
                                  step="0.01"
                                  value={editingAdj.amount}
                                  onChange={e => setEditingAdj(prev => ({ ...prev, amount: e.target.value }))}
                                  className="input text-xs py-1 w-28 font-mono text-right"
                                />
                              </td>
                              <td className="py-2 px-3">
                                <input
                                  type="text"
                                  value={editingAdj.reason}
                                  onChange={e => setEditingAdj(prev => ({ ...prev, reason: e.target.value }))}
                                  className="input text-xs py-1 w-full"
                                  placeholder="Reason..."
                                />
                              </td>
                              <td className="py-2 px-3 text-right">
                                <div className="flex justify-end gap-1">
                                  <button onClick={handleUpdateAdjustment} disabled={adjSaving} className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100" title="Save">
                                    <Check size={13} />
                                  </button>
                                  <button onClick={() => setEditingAdj(null)} className="p-1.5 rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200" title="Cancel">
                                    <X size={13} />
                                  </button>
                                </div>
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="py-2 px-3 text-slate-500">
                                {adj.adjustmentDate ? new Date(adj.adjustmentDate).toLocaleDateString('en-IN') : '—'}
                              </td>
                              <td className="py-2 px-3">
                                <span className="font-bold text-slate-700 px-2 py-0.5 bg-slate-100 rounded-md text-[10px]">{adj.currency}</span>
                              </td>
                              <td className={`py-2 px-3 text-right font-mono font-bold tabular-nums ${parseFloat(adj.amount) >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                                {parseFloat(adj.amount) >= 0 ? '+' : ''}{parseFloat(adj.amount).toFixed(2)}
                              </td>
                              <td className="py-2 px-3 text-slate-500 max-w-xs truncate">{adj.reason || '—'}</td>
                              <td className="py-2 px-3 text-right">
                                <div className="flex justify-end gap-1">
                                  <button
                                    onClick={() => setEditingAdj({
                                      _id: adj._id,
                                      amount: adj.amount,
                                      reason: adj.reason || '',
                                      adjustmentDate: adj.adjustmentDate,
                                    })}
                                    className="p-1.5 rounded-lg hover:bg-blue-50 text-slate-400 hover:text-blue-700"
                                    title="Edit"
                                  >
                                    <PencilLine size={13} />
                                  </button>
                                  <button onClick={() => setAdjToDelete(adj)} className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600" title="Delete">
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              </td>
                            </>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Filters */}
        <div className="card p-4 sm:p-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <select
                value={currencyFilter}
                onChange={(e) => { setCurrencyFilter(e.target.value); setPage(1); }}
                className="input text-xs"
              >
                <option value="">All Currencies</option>
                {CURRENCIES.filter((c) => c !== 'INR').map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div>
              <select
                value={partyFilter}
                onChange={(e) => { setPartyFilter(e.target.value); setPage(1); }}
                className="input text-xs"
              >
                <option value="">All Exchange Parties</option>
                {parties.map((p) => (
                  <option key={p._id} value={p._id}>{p.name}</option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2 flex items-center gap-1.5">
              <input
                type="date"
                value={startDate}
                onChange={(e) => { setStartDate(e.target.value); setPage(1); }}
                className="input text-xs py-2"
                title="Start Date"
              />
              <span className="text-slate-400 text-xs">-</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => { setEndDate(e.target.value); setPage(1); }}
                className="input text-xs py-2"
                title="End Date"
              />
            </div>

            <div>
              {(currencyFilter || partyFilter || startDate || endDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setCurrencyFilter('');
                    setPartyFilter('');
                    setStartDate('');
                    setEndDate('');
                    setPage(1);
                  }}
                  className="btn-secondary text-xs w-full py-2"
                >
                  Clear Filters
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Rate-Cut History Table */}
        <div className="card">
          <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
            <h2 className="text-sm sm:text-base font-semibold text-slate-900 flex items-center gap-2">
              <ArrowLeftRight size={18} className="text-gold-600" />
              Rate-Cut History
            </h2>
            <span className="text-xs font-medium text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full tabular-nums">
              {totalRecords} records
            </span>
          </div>

          <div className="table-shell">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50/80">
                <tr>
                  <th className="th-cell">Date</th>
                  <th className="th-cell">Exchange Party</th>
                  <th className="th-cell">Currency</th>
                  <th className="th-cell text-right">Currency Decided</th>
                  <th className="th-cell text-right">Finalized Rate</th>
                  <th className="th-cell text-right">Gross INR</th>
                  <th className="th-cell text-right">Fees</th>
                  <th className="th-cell text-right">INR Receivable</th>
                  <th className="th-cell">Reference</th>
                  <th className="th-cell text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={10} className="py-12 text-center">
                      <LoadingSpinner size="lg" className="mx-auto mb-2" />
                      <p className="text-xs text-slate-400">Loading rate-cut history...</p>
                    </td>
                  </tr>
                ) : exchanges.length > 0 ? (
                  exchanges.map((ex) => {
                    const exPartyName = ex.party?.name || ex.exchangePartyName || '—';
                    const cur = ex.foreignCurrency || 'USD';
                    const amount = parseFloat(ex.foreignAmountExchanged ?? ex.amount ?? 0);
                    const rateVal = parseFloat(ex.exchangeRate ?? ex.rate ?? 0);
                    const feeVal = parseFloat(ex.exchangeFee ?? ex.bankCharges ?? 0);
                    const grossVal = parseFloat(ex.grossINRAmount ?? ex.grossINR ?? (amount * rateVal));
                    const isRev = Boolean(ex.isReversed) || ex.status === 'reversed';

                    return (
                      <tr key={ex._id} className={`hover:bg-slate-50/80 transition-colors ${isRev ? 'opacity-50 bg-slate-50/60' : ''}`}>
                        <td className="py-3 px-3 text-xs text-slate-500 whitespace-nowrap">
                          {formatDate(ex.exchangeDate || ex.createdAt)}
                        </td>
                        <td className="py-3 px-3 font-semibold text-slate-900 text-xs whitespace-nowrap">
                          {exPartyName}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold text-xs">
                            {cur}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right font-bold text-amber-700 tabular-nums whitespace-nowrap">
                          {formatCurrency(amount, cur)}
                        </td>
                        <td className="py-3 px-3 text-right text-xs text-slate-700 font-mono tabular-nums whitespace-nowrap">
                          ₹{rateVal.toFixed(2)}
                        </td>
                        <td className="py-3 px-3 text-right font-medium text-slate-600 text-xs tabular-nums whitespace-nowrap">
                          {formatINR(grossVal)}
                        </td>
                        <td className="py-3 px-3 text-right text-xs text-red-600 tabular-nums whitespace-nowrap">
                          {feeVal > 0 ? `-${formatINR(feeVal)}` : '—'}
                        </td>
                        <td className="py-3 px-3 text-right font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                          {formatINR(ex.netINRReceived ?? ex.netINR ?? 0)}
                        </td>
                        <td className="py-3 px-3 text-xs font-mono text-slate-500 whitespace-nowrap">
                          {ex.bankReference || ex.referenceNumber || '—'}
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          {!isRev ? (
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(ex)}
                                title="Edit Rate-Cut"
                                className="p-1.5 rounded-lg hover:bg-blue-50 text-slate-500 hover:text-blue-700 transition-colors"
                              >
                                <Edit size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setExchangeToReverse(ex)}
                                title="Reverse Rate-Cut"
                                className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600 transition-colors"
                              >
                                <RotateCcw size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setExchangeToDelete(ex)}
                                title="Delete Rate-Cut"
                                className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600 transition-colors"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          ) : (
                            <StatusBadge status="reversed" />
                          )}
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={10}>
                      <EmptyState
                        icon={ArrowLeftRight}
                        title="No rate-cuts recorded"
                        description="Finalize an exchange rate with an exchange party to track Currency Given Due and INR Receive Due."
                        action={
                          <button onClick={handleOpenAdd} className="btn-primary text-xs py-2">
                            <Plus size={14} /> New Rate-Cut
                          </button>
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
      </div>

      {/* Rate-Cut Form Modal */}
      <ExchangeForm
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        exchange={selectedExchange}
        onSuccess={() => {
          fetchExchanges();
          fetchBalances();
        }}
      />

      {/* Reverse Rate-Cut Dialog */}
      <ConfirmDialog
        isOpen={!!exchangeToReverse}
        onClose={() => setExchangeToReverse(null)}
        onConfirm={handleReverseExchange}
        title="Reverse Rate-Cut?"
        message={`Are you sure you want to reverse the rate-cut of ${formatCurrency(exchangeToReverse?.foreignAmountExchanged || exchangeToReverse?.amount, exchangeToReverse?.foreignCurrency)}? This will remove its Currency Given Due and INR Receive Due from the exchange party.`}
        confirmText="Reverse Rate-Cut"
        confirmClassName="btn-danger"
        loading={reversing}
      />

      {/* Delete Rate-Cut Dialog */}
      <ConfirmDialog
        isOpen={!!exchangeToDelete}
        onClose={() => setExchangeToDelete(null)}
        onConfirm={handleDeleteExchange}
        title="Delete Rate-Cut Record?"
        message="Are you sure you want to permanently delete this rate-cut record? This cannot be undone."
        confirmText="Delete Permanently"
        confirmClassName="btn-danger"
        loading={deleting}
      />

      {/* Delete Wallet Adjustment Dialog */}
      <ConfirmDialog
        isOpen={!!adjToDelete}
        onClose={() => setAdjToDelete(null)}
        onConfirm={handleDeleteAdjustment}
        title="Delete Wallet Adjustment?"
        message={`Are you sure you want to delete this wallet adjustment of ${adjToDelete?.currency} ${adjToDelete?.amount > 0 ? '+' : ''}${adjToDelete?.amount}? This will affect your wallet balance.`}
        confirmText="Delete Adjustment"
        confirmClassName="btn-danger"
        loading={adjDeleting}
      />
    </div>
  );
}
