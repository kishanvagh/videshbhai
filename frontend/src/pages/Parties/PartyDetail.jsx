import React, { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Mail, Phone, Globe, Trash2, ArrowUpRight, ArrowDownLeft } from 'lucide-react';
import { getParty, getPartyLedger, deleteOpeningBalance } from '../../api/parties';
import { getSales } from '../../api/sales';
import { getExchanges } from '../../api/exchanges';
import { getPayments } from '../../api/payments';
import TopBar from '../../components/Layout/TopBar';
import { PageLoader } from '../../components/UI/LoadingSpinner';
import { formatCurrency, formatINR, formatDate } from '../../utils/formatters';
import toast from 'react-hot-toast';

const SALES_TABS = ['Ledger', 'Balances', 'Sales', 'Payments'];
const EXCHANGE_TABS = ['Ledger', 'Rate-Cuts', 'Payments'];

export default function PartyDetail() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState('Ledger');
  const [deletingObId, setDeletingObId] = useState(null);

  const handleDeleteOpeningBalance = async (entryId) => {
    if (!window.confirm('Delete this opening balance entry? This cannot be undone.')) return;
    try {
      setDeletingObId(entryId);
      await deleteOpeningBalance(entryId);
      toast.success('Opening balance entry deleted');
      queryClient.invalidateQueries({ queryKey: ['party-ledger', id] });
      queryClient.invalidateQueries({ queryKey: ['party', id] });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete entry');
    } finally {
      setDeletingObId(null);
    }
  };

  const { data: partyData, isLoading: partyLoading } = useQuery({
    queryKey: ['party', id],
    queryFn: () => getParty(id),
  });

  const { data: ledgerData, isLoading: ledgerLoading } = useQuery({
    queryKey: ['party-ledger', id],
    queryFn: () => getPartyLedger(id),
    enabled: !!id,
  });

  const party = partyData?.data?.data?.party;
  const isExchangeParty = party?.partyType === 'exchange';

  const { data: salesData, isLoading: salesLoading } = useQuery({
    queryKey: ['party-sales', id],
    queryFn: () => getSales({ party: id, limit: 500 }),
    enabled: !!id && !isExchangeParty,
  });

  const { data: paymentsData, isLoading: paymentsLoading } = useQuery({
    queryKey: ['party-payments', id],
    queryFn: () => getPayments({ party: id, limit: 500 }),
    enabled: !!id,
  });

  const partyName = party?.name;

  const { data: exchangesData, isLoading: exchangesLoading } = useQuery({
    queryKey: ['party-exchanges', id, partyName || ''],
    queryFn: () => getExchanges({ party: id, exchangePartyName: partyName, limit: 500 }),
    enabled: !!id && !!partyName && isExchangeParty,
  });

  if (partyLoading) return <PageLoader />;

  const balances = partyData?.data?.data?.balances || partyData?.data?.balances || [];
  const exchangeDues = partyData?.data?.data?.exchangeDues || ledgerData?.data?.data?.exchangeDues || null;
  const saleBreakdowns = partyData?.data?.data?.saleBreakdowns || {};
  const visibleSalesBalances = balances.filter(
    (b) =>
      (b.totalSales || 0) > 0.01 ||
      (b.totalAllocated || 0) > 0.01 ||
      (b.outstanding || 0) > 0.01 ||
      (b.advance || 0) > 0.01 ||
      (b.payableDue || 0) > 0.01 ||
      (b.returnedAdvance || 0) > 0.01
  );

  if (!party) return <div className="p-6 text-slate-500">Party not found</div>;

  const tabs = isExchangeParty ? EXCHANGE_TABS : SALES_TABS;
  const activeTab = tabs.includes(tab) ? tab : 'Ledger';

  return (
    <div className="pb-12">
      <TopBar
        title={party.name}
        subtitle={`${party.partyType === 'exchange' ? 'Exchange Party' : 'Sales Party'} • ${party.country} • ${party.preferredCurrency}`}
      />

      <div className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto">
        <Link
          to="/parties"
          className="inline-flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-slate-900 bg-white border border-slate-200/80 px-3 py-1.5 rounded-xl shadow-sm transition-colors"
        >
          <ArrowLeft size={14} /> Back to Parties
        </Link>

        {/* Header card */}
        <div className="card">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-14 h-14 rounded-2xl bg-gold-100 border border-gold-200/80 flex items-center justify-center text-gold-800 font-bold text-xl shrink-0">
                {party.name.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg sm:text-xl font-bold text-slate-900 truncate">{party.name}</h2>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ring-1 ring-inset ${
                      isExchangeParty
                        ? 'bg-violet-50 text-violet-700 ring-violet-600/15'
                        : 'bg-gold-50 text-gold-800 ring-gold-600/20'
                    }`}
                  >
                    {isExchangeParty ? 'Exchange Party' : 'Sales Party'}
                  </span>
                </div>
                <div className="flex gap-4 mt-1.5 text-xs sm:text-sm text-slate-500 flex-wrap">
                  {party.country && <span className="flex items-center gap-1.5"><Globe size={13} className="text-slate-400" />{party.country}</span>}
                  {party.email && <span className="flex items-center gap-1.5"><Mail size={13} className="text-slate-400" />{party.email}</span>}
                  {party.phone && <span className="flex items-center gap-1.5"><Phone size={13} className="text-slate-400" />{party.phone}</span>}
                </div>
                {party.contactPerson && <p className="text-xs text-slate-500 mt-1">Contact: <span className="font-medium text-slate-700">{party.contactPerson}</span></p>}
              </div>
            </div>
            <span
              className={`px-3 py-1 rounded-full text-xs font-semibold ring-1 ring-inset ${
                party.isActive
                  ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
                  : 'bg-slate-100 text-slate-500 ring-slate-500/15'
              }`}
            >
              {party.isActive ? 'Active' : 'Inactive'}
            </span>
          </div>
        </div>

        {/* Exchange Party: Two Separate Columns — Currency Given Due & INR Receive Due */}
        {isExchangeParty ? (
          <div>
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
              Exchange Party Dues (Rate-Cut &amp; Settlements)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Column 1: Currency Given Due */}
              <div className="card relative overflow-hidden">
                <div className="absolute inset-x-0 top-0 h-1 bg-amber-500" />
                <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                      <ArrowUpRight size={16} className="text-amber-600" />
                      Currency Given Due
                    </h4>
                    <p className="text-[11px] text-slate-400 mt-0.5">Foreign currency to be given to this exchange party</p>
                  </div>
                  <span className="text-xs px-2.5 py-0.5 rounded-full font-semibold bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20">
                    You Give
                  </span>
                </div>

                {(!exchangeDues || (exchangeDues.currencyGivenDue || []).length === 0) ? (
                  <p className="text-sm text-slate-400 py-6 text-center">No rate-cuts or currency dues yet.</p>
                ) : (
                  <div className="space-y-3">
                    {exchangeDues.currencyGivenDue.map((item) => (
                      <div key={item.currency} className="p-3.5 rounded-xl bg-amber-50/40 border border-amber-200/70 space-y-2 text-sm tabular-nums">
                        <div className="flex items-center justify-between">
                          <span className="px-2 py-0.5 rounded-md bg-white border border-amber-200 font-bold text-xs text-slate-800">
                            {item.currency}
                          </span>
                          <span
                            className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                              item.due > 0.01 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'
                            }`}
                          >
                            {item.due > 0.01 ? 'Due to Give' : item.excessGiven > 0.01 ? 'Advance Given' : 'Settled'}
                          </span>
                        </div>
                        <div className="flex justify-between text-xs text-slate-600">
                          <span>Decided in Rate-Cuts:</span>
                          <span className="font-semibold text-slate-900">{formatCurrency(item.totalDecided, item.currency)}</span>
                        </div>
                        <div className="flex justify-between text-xs text-slate-600">
                          <span>Currency Given:</span>
                          <span className="font-semibold text-blue-700">{formatCurrency(item.totalGiven, item.currency)}</span>
                        </div>
                        <div className="flex justify-between border-t border-amber-200/70 pt-2 font-bold">
                          <span className="text-slate-800">Currency Given Due:</span>
                          <span className={item.due > 0.01 ? 'text-amber-700' : 'text-emerald-700'}>
                            {formatCurrency(item.due, item.currency)}
                          </span>
                        </div>
                        {item.excessGiven > 0.01 && (
                          <div className="flex justify-between text-xs text-violet-700">
                            <span>Excess / Advance Given:</span>
                            <span className="font-semibold">{formatCurrency(item.excessGiven, item.currency)}</span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Column 2: INR Receive Due */}
              <div className="card relative overflow-hidden">
                <div className="absolute inset-x-0 top-0 h-1 bg-emerald-500" />
                <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                      <ArrowDownLeft size={16} className="text-emerald-600" />
                      INR Receive Due
                    </h4>
                    <p className="text-[11px] text-slate-400 mt-0.5">INR to be received from this exchange party</p>
                  </div>
                  <span className="text-xs px-2.5 py-0.5 rounded-full font-semibold bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                    You Receive
                  </span>
                </div>

                {(() => {
                  const inr = exchangeDues?.inrReceiveDue || { totalDecidedINR: 0, totalReceivedINR: 0, dueINR: 0, excessReceivedINR: 0 };
                  if (inr.totalDecidedINR <= 0.01 && inr.totalReceivedINR <= 0.01) {
                    return <p className="text-sm text-slate-400 py-6 text-center">No rate-cuts or INR dues yet.</p>;
                  }
                  return (
                    <div className="p-3.5 rounded-xl bg-emerald-50/40 border border-emerald-200/70 space-y-2 text-sm tabular-nums">
                      <div className="flex items-center justify-between">
                        <span className="px-2 py-0.5 rounded-md bg-white border border-emerald-200 font-bold text-xs text-slate-800">
                          INR
                        </span>
                        <span
                          className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                            inr.dueINR > 0.01 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'
                          }`}
                        >
                          {inr.dueINR > 0.01 ? 'INR Pending' : inr.excessReceivedINR > 0.01 ? 'Excess Received' : 'Settled'}
                        </span>
                      </div>
                      <div className="flex justify-between text-xs text-slate-600">
                        <span>Decided INR in Rate-Cuts:</span>
                        <span className="font-semibold text-slate-900">{formatINR(inr.totalDecidedINR)}</span>
                      </div>
                      <div className="flex justify-between text-xs text-slate-600">
                        <span>INR Received:</span>
                        <span className="font-semibold text-emerald-700">{formatINR(inr.totalReceivedINR)}</span>
                      </div>
                      <div className="flex justify-between border-t border-emerald-200/70 pt-2 font-bold text-base">
                        <span className="text-slate-800 text-sm">INR Receive Due:</span>
                        <span className={inr.dueINR > 0.01 ? 'text-red-600' : 'text-emerald-700'}>
                          {formatINR(inr.dueINR)}
                        </span>
                      </div>
                      {inr.excessReceivedINR > 0.01 && (
                        <div className="flex justify-between text-xs text-violet-700">
                          <span>Excess INR Received:</span>
                          <span className="font-semibold">{formatINR(inr.excessReceivedINR)}</span>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        ) : (
          /* Sales Party Balance Cards */
          <div>
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">Account Balances</h3>
            {visibleSalesBalances.length === 0 ? (
              <div className="card text-center text-slate-400 py-8 text-sm">No transactions yet</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {visibleSalesBalances.map((bal) => (
                  <div key={bal.currency} className="card relative overflow-hidden">
                    <div className="absolute inset-x-0 top-0 h-1 bg-gold-500" />
                    <div className="flex items-center justify-between mb-3.5">
                      <span className="text-sm font-semibold text-slate-900">{bal.currency} Account</span>
                      <span
                        className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ring-1 ring-inset ${
                          bal.payableDue > 0.01
                            ? 'bg-red-50 text-red-700 ring-red-600/20'
                            : bal.outstanding > 0.01
                              ? 'bg-amber-50 text-amber-700 ring-amber-600/20'
                              : 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
                        }`}
                      >
                        {bal.payableDue > 0.01 ? 'Payable (You Owe)' : bal.outstanding > 0.01 ? 'Outstanding' : 'Settled'}
                      </span>
                    </div>
                    <div className="space-y-2 text-sm tabular-nums">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Total Sales</span>
                        <span className="font-semibold text-slate-900">{formatCurrency(bal.totalSales, bal.currency)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Received (Settled)</span>
                        <span className="font-semibold text-emerald-700">{formatCurrency(bal.totalAllocated, bal.currency)}</span>
                      </div>
                      {bal.receivedBreakdown && bal.receivedBreakdown.length > 0 && (
                        <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1 text-xs">
                          <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-400 block">
                            Paid By Currencies
                          </span>
                          {bal.receivedBreakdown.map((rb) => (
                            <div key={rb.currency} className="flex justify-between items-center">
                              <span className="font-medium text-slate-600">{rb.currency}</span>
                              <span className="font-semibold text-slate-900">
                                {formatCurrency(rb.paidAmount, rb.currency)}
                                {rb.isCrossCurrency && (
                                  <span className="text-emerald-700 ml-1">
                                    (→ {formatCurrency(rb.settledAmount, bal.currency)})
                                  </span>
                                )}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                      {bal.payableOpening > 0.01 && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">Payable Opening</span>
                          <span className="font-semibold text-red-600">-{formatCurrency(bal.payableOpening, bal.currency)}</span>
                        </div>
                      )}
                      {bal.payableDue > 0.01 ? (
                        <div className="flex justify-between border-t border-slate-100 pt-2">
                          <span className="text-slate-700 font-medium">Payable Due (You Owe)</span>
                          <span className="font-bold text-red-600">
                            {formatCurrency(bal.payableDue, bal.currency)}
                          </span>
                        </div>
                      ) : (
                        <div className="flex justify-between border-t border-slate-100 pt-2">
                          <span className="text-slate-700 font-medium">Outstanding</span>
                          <span className={`font-bold ${bal.outstanding > 0.01 ? 'text-amber-700' : 'text-emerald-700'}`}>
                            {formatCurrency(bal.outstanding, bal.currency)}
                          </span>
                        </div>
                      )}
                      {bal.advance > 0.01 && (
                        <div className="flex justify-between">
                          <span className="text-violet-700 text-xs">Advance Held</span>
                          <span className="text-violet-700 text-xs font-semibold">{formatCurrency(bal.advance, bal.currency)}</span>
                        </div>
                      )}
                      {bal.returnedAdvance > 0.01 && (
                        <div className="flex justify-between">
                          <span className="text-amber-700 text-xs">Advance Returned</span>
                          <span className="text-amber-700 text-xs font-semibold">{formatCurrency(bal.returnedAdvance, bal.currency)}</span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tabs */}
        <div className="card">
          <div className="inline-flex flex-wrap gap-1 p-1 rounded-xl bg-slate-100 mb-5">
            {tabs.map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-all ${
                  activeTab === t
                    ? 'bg-white text-slate-900 shadow-sm font-semibold'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {/* Ledger Tab */}
          {activeTab === 'Ledger' && (
            <div className="table-shell">
              {ledgerLoading ? <PageLoader /> : isExchangeParty ? (
                <table className="w-full text-sm">
                  <thead className="bg-slate-50/80">
                    <tr>
                      <th className="th-cell">Date</th>
                      <th className="th-cell">Type</th>
                      <th className="th-cell">Description</th>
                      <th className="th-cell text-right text-amber-800 bg-amber-50/40">Currency Given Due</th>
                      <th className="th-cell text-right text-emerald-800 bg-emerald-50/40">INR Receive Due</th>
                      <th className="th-cell">Ref</th>
                      <th className="th-cell text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(() => {
                      const ledgerEntries = ledgerData?.data?.data?.ledger || ledgerData?.data?.ledger || [];
                      if (ledgerEntries.length === 0) return (
                        <tr><td colSpan={7} className="py-10 text-center text-slate-400 text-sm">No ledger entries found for this exchange party.</td></tr>
                      );
                      return ledgerEntries.map((entry, i) => {
                        const cgDelta = entry.currencyGivenDelta || 0;
                        const inrDelta = entry.inrReceiveDelta || 0;
                        const cgMap = entry.currencyGivenDueMap || {};
                        const dueEntries = Object.entries(cgMap);

                        return (
                          <tr key={entry.id || i} className="hover:bg-slate-50/80">
                            <td className="py-3 px-3 text-xs text-slate-500 whitespace-nowrap">{formatDate(entry.date)}</td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <span
                                className={`text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap ${
                                  entry.type === 'rate_cut' ? 'bg-violet-50 text-violet-700' :
                                  entry.type === 'payment_given' ? 'bg-amber-50 text-amber-700' :
                                  entry.type === 'rate_cut_return' ? 'bg-blue-50 text-blue-700' :
                                  entry.type === 'currency_returned' ? 'bg-blue-50 text-blue-700' :
                                  entry.type === 'payment_received' ? 'bg-emerald-50 text-emerald-700' :
                                  entry.type === 'exchange_installment' ? 'bg-orange-50 text-orange-600' :
                                  entry.type === 'opening_balance' ? 'bg-yellow-50 text-yellow-700' :
                                  'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {entry.type === 'rate_cut' ? 'Rate-Cut' :
                                 entry.type === 'payment_given' ? 'Give Currency' :
                                 entry.type === 'rate_cut_return' ? 'Rate-Cut Return' :
                                 entry.type === 'currency_returned' ? 'Currency Returned' :
                                 entry.type === 'payment_received' ? 'Receive INR' :
                                 entry.type === 'opening_balance' ? 'Opening Bal.' : entry.type}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-slate-700 max-w-xs">{entry.description}</td>
                            <td className="py-3 px-3 text-right bg-amber-50/20 tabular-nums whitespace-nowrap">
                              {entry.type === 'rate_cut_return' && (entry.amountForeign || 0) > 0 && (
                                <div className="text-xs font-semibold text-blue-700">
                                  Returned {formatCurrency(entry.amountForeign, entry.currency)}
                                </div>
                              )}
                              {cgDelta !== 0 && entry.currency !== 'INR' && (
                                <div className={`text-xs font-semibold ${cgDelta > 0 ? 'text-amber-700' : 'text-blue-700'}`}>
                                  {cgDelta > 0 ? '+' : ''}{formatCurrency(cgDelta, entry.currency)}
                                </div>
                              )}
                              <div className="text-xs font-bold text-slate-900">
                                {dueEntries.length > 0 ? dueEntries.map(([curr, val]) => (
                                  <div key={curr} className={val < -0.01 ? 'text-violet-700' : ''}>
                                    {val < -0.01
                                      ? `Excess: ${formatCurrency(Math.abs(val), curr)}`
                                      : `Due: ${formatCurrency(val, curr)}`}
                                  </div>
                                )) : '—'}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-right bg-emerald-50/20 tabular-nums whitespace-nowrap">
                              {inrDelta !== 0 && (
                                <div className={`text-xs font-semibold ${inrDelta > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                                  {inrDelta > 0 ? '+' : ''}{formatINR(inrDelta)}
                                </div>
                              )}
                              <div className={`text-xs font-bold ${(entry.inrReceiveDue || 0) > 0.01 ? 'text-red-700' : 'text-emerald-700'}`}>
                                Due: {formatINR(entry.inrReceiveDue ?? 0)}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-slate-400 text-xs font-mono whitespace-nowrap">{entry.reference || '—'}</td>
                            <td className="py-3 px-3 text-center whitespace-nowrap">
                              {entry.type === 'opening_balance' && (
                                <button
                                  onClick={() => handleDeleteOpeningBalance(entry.id)}
                                  disabled={deletingObId === entry.id}
                                  title="Delete this opening balance entry"
                                  className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600 transition-colors disabled:opacity-50"
                                >
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-sm">
                  <thead className="bg-slate-50/80">
                    <tr>
                      <th className="th-cell">Date</th>
                      <th className="th-cell">Type</th>
                      <th className="th-cell">Description</th>
                      <th className="th-cell text-right">Debit</th>
                      <th className="th-cell text-right">Credit</th>
                      <th className="th-cell">Ccy</th>
                      <th className="th-cell text-right">Balance</th>
                      <th className="th-cell">Ref</th>
                      <th className="th-cell text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(() => {
                      const ledgerEntries = ledgerData?.data?.data?.ledger || ledgerData?.data?.ledger || [];
                      if (ledgerEntries.length === 0) return (
                        <tr><td colSpan={9} className="py-10 text-center text-slate-400 text-sm">No ledger entries found for this party.</td></tr>
                      );
                      return ledgerEntries.map((entry, i) => (
                        <tr key={i} className="hover:bg-slate-50/80">
                          <td className="py-3 px-3 text-xs text-slate-500 whitespace-nowrap">{formatDate(entry.date)}</td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                                entry.type === 'sale' ? 'bg-blue-50 text-blue-700' :
                                entry.type === 'payment' ? 'bg-emerald-50 text-emerald-700' :
                                entry.type === 'advance_return' ? 'bg-amber-50 text-amber-700' :
                                entry.type === 'opening_balance' ? 'bg-yellow-50 text-yellow-700' :
                                'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {entry.type === 'opening_balance' ? 'Opening Bal.' :
                               entry.type === 'advance_return' ? 'Advance Returned' : entry.type}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-slate-700 max-w-xs">
                            <div className="truncate">{entry.description}</div>
                            {entry.isCrossCurrency && (
                              <span className="inline-block text-[10px] px-1.5 py-0.5 rounded-md bg-violet-50 text-violet-700 font-medium mt-0.5">
                                Multi-Currency: {formatCurrency(entry.paymentAmount, entry.paymentCurrency)}
                                {entry.exchangeRateUsed ? ` @ ${entry.exchangeRateUsed}` : ''}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right text-slate-900 font-medium tabular-nums whitespace-nowrap">
                            {entry.debit > 0 ? formatCurrency(entry.debit, entry.currency) : '—'}
                          </td>
                          <td className="py-3 px-3 text-right text-emerald-700 font-medium tabular-nums whitespace-nowrap">
                            {entry.credit > 0 ? (
                              <>
                                <div>{formatCurrency(entry.credit, entry.currency)}</div>
                                {entry.isCrossCurrency && (
                                  <div className="text-[10px] text-violet-700 font-normal">
                                    from {formatCurrency(entry.paymentAmount, entry.paymentCurrency)}
                                  </div>
                                )}
                              </>
                            ) : '—'}
                          </td>
                          <td className="py-3 px-3 text-slate-500 text-xs font-semibold">{entry.currency}</td>
                          <td className={`py-3 px-3 text-right font-semibold tabular-nums whitespace-nowrap ${entry.balance > 0.01 ? 'text-amber-700' : entry.balance < -0.01 ? 'text-violet-700' : 'text-emerald-700'}`}>
                            {formatCurrency(Math.abs(entry.balance), entry.currency)}
                            {entry.balance < -0.01 && <span className="ml-1 text-[10px] font-normal">(Advance)</span>}
                          </td>
                          <td className="py-3 px-3 text-slate-400 text-xs font-mono whitespace-nowrap">{entry.reference || '—'}</td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            {entry.type === 'opening_balance' && (
                              <button
                                onClick={() => handleDeleteOpeningBalance(entry.id)}
                                disabled={deletingObId === entry.id}
                                title="Delete this opening balance entry"
                                className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600 transition-colors disabled:opacity-50"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </td>
                        </tr>
                      ));
                    })()}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* Sales Tab (Sales Party) */}
          {activeTab === 'Sales' && !isExchangeParty && (
            <div className="table-shell">
              {salesLoading ? <PageLoader /> : (
                (() => {
                  const salesList = salesData?.data?.data?.sales || salesData?.data?.sales || [];
                  if (salesList.length === 0) return <p className="text-sm text-slate-400 text-center py-8">No sales recorded for this party.</p>;
                  const totalINR = salesList.filter(s => s.status !== 'cancelled').reduce((sum, s) => sum + (s.saleAmountINR || 0), 0);
                  const foreignTotals = salesList.filter(s => s.status !== 'cancelled' && s.saleAmountForeign > 0).reduce((acc, s) => {
                    const curr = s.foreignCurrency || 'USD';
                    acc[curr] = (acc[curr] || 0) + (s.saleAmountForeign || 0);
                    return acc;
                  }, {});
                  return (
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50/80">
                        <tr>
                          <th className="th-cell">Invoice</th>
                          <th className="th-cell">Date</th>
                          <th className="th-cell">Product</th>
                          <th className="th-cell text-right">Sale Price</th>
                          <th className="th-cell text-right">Paid (Multi-Currency)</th>
                          <th className="th-cell text-right">Due</th>
                          <th className="th-cell">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {salesList.map((s) => {
                          const bd = saleBreakdowns[s._id];
                          const saleCurr = (s.foreignCurrency && s.foreignCurrency !== 'INR' && s.saleAmountForeign > 0)
                            ? s.foreignCurrency
                            : 'INR';
                          const saleAmt = saleCurr === 'INR' ? s.saleAmountINR : s.saleAmountForeign;
                          return (
                            <tr key={s._id} className="hover:bg-slate-50/80">
                              <td className="py-3 px-3 font-mono text-xs font-medium text-blue-700 whitespace-nowrap">
                                {s.invoiceNumber}
                                {s.isAdvanceSale && (
                                  <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full bg-violet-100 text-violet-700 font-sans font-semibold">
                                    Advance Sale
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-3 text-xs text-slate-500 whitespace-nowrap">{formatDate(s.saleDate)}</td>
                              <td className="py-3 px-3 font-medium text-slate-900">
                                <div>{s.productName}</div>
                                {s.saleAmountINR > 0 && saleCurr !== 'INR' && (
                                  <div className="text-[11px] text-slate-400">Home: {formatCurrency(s.saleAmountINR, s.homePriceCurrency || 'INR')}</div>
                                )}
                              </td>
                              <td className="py-3 px-3 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                {formatCurrency(saleAmt, saleCurr)}
                              </td>
                              <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                                {bd && bd.paidBreakdown && bd.paidBreakdown.length > 0 ? (
                                  <div className="space-y-0.5 text-xs">
                                    {bd.paidBreakdown.map((pb) => (
                                      <div key={pb.currency} className="text-emerald-700 font-medium">
                                        {formatCurrency(pb.paidAmount, pb.currency)}
                                        {pb.isCrossCurrency && (
                                          <span className="text-[10px] text-violet-700 ml-1">
                                            (→ {formatCurrency(pb.settledAmount, saleCurr)})
                                          </span>
                                        )}
                                      </div>
                                    ))}
                                    {bd.paidBreakdown.length > 1 && (
                                      <div className="text-[10px] text-slate-500 border-t border-slate-100 pt-0.5">
                                        Total: {formatCurrency(bd.totalSettled, saleCurr)}
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-xs text-slate-400">—</span>
                                )}
                              </td>
                              <td className={`py-3 px-3 text-right font-semibold tabular-nums whitespace-nowrap ${(bd?.outstanding || 0) > 0.01 ? 'text-amber-700' : 'text-emerald-700'}`}>
                                {s.status === 'cancelled'
                                  ? '—'
                                  : formatCurrency(bd ? bd.outstanding : saleAmt, saleCurr)}
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                <span
                                  className={`text-xs px-2.5 py-0.5 rounded-full font-medium ${
                                    s.status === 'settled' ? 'bg-emerald-50 text-emerald-700' :
                                    s.status === 'partial' ? 'bg-amber-50 text-amber-700' :
                                    s.status === 'cancelled' ? 'bg-slate-100 text-slate-500' :
                                    'bg-blue-50 text-blue-700'
                                  }`}
                                >
                                  {s.status}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-slate-200 bg-slate-50/90">
                          <td colSpan={3} className="py-3 px-3 font-semibold text-slate-700">Total ({salesList.length} entries)</td>
                          <td className="py-3 px-3 text-right font-bold text-slate-900 tabular-nums">
                            {Object.entries(foreignTotals).map(([curr, amt]) => (
                              <div key={curr}>{formatCurrency(amt, curr)}</div>
                            ))}
                            {Object.keys(foreignTotals).length === 0 && formatCurrency(totalINR, 'INR')}
                          </td>
                          <td colSpan={3}></td>
                        </tr>
                      </tfoot>
                    </table>
                  );
                })()
              )}
            </div>
          )}

          {/* Payments Tab */}
          {activeTab === 'Payments' && (
            <div className="table-shell">
              {paymentsLoading ? <PageLoader /> : (
                (() => {
                  const paymentsList = paymentsData?.data?.data?.payments || paymentsData?.data?.payments || [];
                  if (paymentsList.length === 0) return <p className="text-sm text-slate-400 text-center py-8">No payments recorded for this party.</p>;
                  const receivedTotals = paymentsList.filter(p => !p.isReversed && p.direction !== 'give').reduce((acc, p) => {
                    const curr = p.currency || 'INR';
                    acc[curr] = (acc[curr] || 0) + (p.amountReceived || 0);
                    return acc;
                  }, {});
                  const givenTotals = paymentsList.filter(p => !p.isReversed && p.direction === 'give').reduce((acc, p) => {
                    const curr = p.currency || 'INR';
                    acc[curr] = (acc[curr] || 0) + (p.amountReceived || 0);
                    return acc;
                  }, {});
                  return (
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50/80">
                        <tr>
                          <th className="th-cell">Date</th>
                          <th className="th-cell">Direction</th>
                          <th className="th-cell text-right">Amount</th>
                          <th className="th-cell">Currency</th>
                          <th className="th-cell">Method</th>
                          <th className="th-cell">Reference</th>
                          <th className="th-cell">Type</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {paymentsList.map((p) => {
                          const isGive = p.direction === 'give';
                          return (
                            <tr key={p._id} className={`hover:bg-slate-50/80 ${p.isReversed ? 'opacity-50' : ''}`}>
                              <td className="py-3 px-3 text-xs text-slate-500 whitespace-nowrap">{formatDate(p.paymentDate)}</td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                <span
                                  className={`text-xs px-2.5 py-0.5 rounded-full font-medium ${
                                    isGive ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'
                                  }`}
                                >
                                  {isGive ? 'Given' : 'Received'}
                                </span>
                              </td>
                              <td className={`py-3 px-3 text-right font-semibold tabular-nums whitespace-nowrap ${isGive ? 'text-amber-700' : 'text-emerald-700'}`}>
                                {formatCurrency(p.amountReceived, p.currency)}
                              </td>
                              <td className="py-3 px-3 text-slate-600 text-xs font-semibold">{p.currency}</td>
                              <td className="py-3 px-3 text-slate-600 capitalize text-xs">{p.paymentMethod?.replace('_', ' ')}</td>
                              <td className="py-3 px-3 text-slate-400 text-xs font-mono">{p.bankReference || '—'}</td>
                              <td className="py-3 px-3">
                                {p.isReversed ? (
                                  <span className="text-xs bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full">Reversed</span>
                                ) : isGive ? (
                                  <span className="text-xs bg-amber-50 text-amber-700 px-2 py-0.5 rounded-full">
                                    {isExchangeParty ? 'Currency Given' : 'Advance Returned'}
                                  </span>
                                ) : isExchangeParty ? (
                                  <div className="space-y-0.5">
                                    <span
                                      className={`text-xs px-2 py-0.5 rounded-full ${
                                        p.currency !== 'INR'
                                          ? (p.rateCutReturn?.isRateCutReturn ? 'bg-blue-50 text-blue-700' : 'bg-violet-50 text-violet-700')
                                          : 'bg-emerald-50 text-emerald-700'
                                      }`}
                                    >
                                      {p.currency !== 'INR'
                                        ? (p.rateCutReturn?.isRateCutReturn ? 'Rate-Cut Return' : 'Currency Returned')
                                        : 'INR Received'}
                                    </span>
                                    {p.rateCutReturn?.isRateCutReturn && (p.rateCutReturn?.inrReduction || 0) > 0 && (
                                      <div className="text-[10px] text-blue-700 font-medium">
                                        INR Due -{formatINR(p.rateCutReturn.inrReduction)}
                                      </div>
                                    )}
                                  </div>
                                ) : p.isAdvance ? (
                                  <span className="text-xs bg-violet-50 text-violet-700 px-2 py-0.5 rounded-full">Advance</span>
                                ) : (
                                  <div className="space-y-0.5">
                                    <span className="text-xs bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full">Applied</span>
                                    {(p.settledDetails || []).filter(sd => sd.isCrossCurrency).map((sd, idx) => (
                                      <div key={idx} className="text-[10px] text-violet-700 font-medium">
                                        → {formatCurrency(sd.settledAmount, sd.targetCurrency)} ({sd.invoiceNumber}{sd.exchangeRateUsed ? ` @ ${sd.exchangeRateUsed}` : ''})
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-slate-200 bg-slate-50/90">
                          <td colSpan={2} className="py-3 px-3 font-semibold text-slate-700">
                            Totals ({paymentsList.filter(p => !p.isReversed).length} active)
                          </td>
                          <td className="py-3 px-3 text-right font-bold text-xs space-y-0.5 tabular-nums" colSpan={5}>
                            {Object.entries(receivedTotals).map(([curr, amt]) => (
                              <div key={`r-${curr}`} className="text-emerald-700">Received: {formatCurrency(amt, curr)}</div>
                            ))}
                            {Object.entries(givenTotals).map(([curr, amt]) => (
                              <div key={`g-${curr}`} className="text-amber-700">Given: {formatCurrency(amt, curr)}</div>
                            ))}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  );
                })()
              )}
            </div>
          )}

          {/* Rate-Cuts Tab (Exchange Party) */}
          {activeTab === 'Rate-Cuts' && isExchangeParty && (
            <div className="table-shell">
              {exchangesLoading ? <PageLoader /> : (
                (() => {
                  const exchanges = (exchangesData?.data?.data?.exchanges || exchangesData?.data?.exchanges || []).filter(e => !e.isReversed);
                  if (exchanges.length === 0) return (
                    <p className="text-sm text-slate-400 text-center py-6">No rate-cut records found for this exchange party.</p>
                  );
                  const exForeignTotals = exchanges.reduce((acc, ex) => {
                    const curr = ex.foreignCurrency || 'USD';
                    acc[curr] = (acc[curr] || 0) + (ex.foreignAmountExchanged || 0);
                    return acc;
                  }, {});
                  const totalNetINR = exchanges.reduce((sum, ex) => sum + (ex.netINRReceived || 0), 0);
                  return (
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50/80">
                        <tr>
                          <th className="th-cell">Date</th>
                          <th className="th-cell">Currency</th>
                          <th className="th-cell text-right text-amber-800">Currency Decided</th>
                          <th className="th-cell text-right">Rate</th>
                          <th className="th-cell text-right text-emerald-800">INR Receivable</th>
                          <th className="th-cell">Reference</th>
                          <th className="th-cell">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {exchanges.map((ex) => (
                          <tr key={ex._id} className="hover:bg-slate-50/80">
                            <td className="py-3 px-3 text-xs text-slate-500 whitespace-nowrap">{formatDate(ex.exchangeDate)}</td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <span className="text-xs font-semibold bg-blue-50 text-blue-700 px-2 py-0.5 rounded-md">{ex.foreignCurrency}</span>
                            </td>
                            <td className="py-3 px-3 text-right font-semibold text-amber-700 tabular-nums whitespace-nowrap">
                              {formatCurrency(ex.foreignAmountExchanged, ex.foreignCurrency)}
                            </td>
                            <td className="py-3 px-3 text-right text-slate-600 font-mono tabular-nums whitespace-nowrap">&#8377;{parseFloat(ex.exchangeRate || 0).toFixed(2)}</td>
                            <td className="py-3 px-3 text-right font-bold text-emerald-700 tabular-nums whitespace-nowrap">{formatCurrency(ex.netINRReceived, 'INR')}</td>
                            <td className="py-3 px-3 text-xs font-mono text-slate-400">{ex.bankReference || '—'}</td>
                            <td className="py-3 px-3 text-xs text-slate-500">{ex.notes || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-slate-200 bg-slate-50/90">
                          <td className="py-3 px-3 font-semibold text-slate-700">Total ({exchanges.length} rate-cuts)</td>
                          <td></td>
                          <td className="py-3 px-3 text-right font-bold text-amber-800 tabular-nums">
                            {Object.entries(exForeignTotals).map(([curr, amt]) => (
                              <div key={curr}>{formatCurrency(amt, curr)}</div>
                            ))}
                          </td>
                          <td></td>
                          <td className="py-3 px-3 text-right font-bold text-emerald-700 tabular-nums">{formatCurrency(totalNetINR, 'INR')}</td>
                          <td colSpan={2}></td>
                        </tr>
                      </tfoot>
                    </table>
                  );
                })()
              )}
            </div>
          )}

          {/* Balances tab (Sales Party) */}
          {activeTab === 'Balances' && (
            <div className="text-sm text-slate-500 text-center py-6">
              Balance summary shown above the tabs.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
