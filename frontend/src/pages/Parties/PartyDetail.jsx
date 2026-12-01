import React, { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, MapPin, Mail, Phone, Globe, Trash2 } from 'lucide-react';
import { getParty, getPartyLedger, getPartyBalances, deleteOpeningBalance } from '../../api/parties';
import { getSales } from '../../api/sales';
import { getExchanges, getExchangeINRPayments } from '../../api/exchanges';
import { getPayments } from '../../api/payments';
import TopBar from '../../components/Layout/TopBar';
import { PageLoader } from '../../components/UI/LoadingSpinner';
import { formatCurrency, formatDate, getCurrencySymbol } from '../../utils/formatters';
import toast from 'react-hot-toast';

const TABS = ['Ledger', 'Balances', 'Sales', 'Payments', 'Exchanges'];

export default function PartyDetail() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  // Default to 'Ledger' so opening a party via the eye icon immediately shows
  // every recorded entry for that party with its date.
  const [tab, setTab] = useState('Ledger');
  const [deletingObId, setDeletingObId] = useState(null);

  const handleDeleteOpeningBalance = async (entryId) => {
    if (!window.confirm('Delete this opening balance entry? This cannot be undone.')) return;
    try {
      setDeletingObId(entryId);
      await deleteOpeningBalance(entryId);
      toast.success('Opening balance entry deleted');
      // Refresh both ledger and party (balances) data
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

  const { data: salesData, isLoading: salesLoading } = useQuery({
    queryKey: ['party-sales', id],
    queryFn: () => getSales({ party: id, limit: 500 }),
    enabled: !!id,
  });

  const { data: paymentsData, isLoading: paymentsLoading } = useQuery({
    queryKey: ['party-payments', id],
    queryFn: () => getPayments({ party: id, limit: 500 }),
    enabled: !!id,
  });

  const partyName = partyData?.data?.data?.party?.name;

  const { data: exchangesData, isLoading: exchangesLoading } = useQuery({
    queryKey: ['party-exchanges', id, partyName || ''],
    queryFn: async () => {
      const res = await getExchanges({ party: id, exchangePartyName: partyName, limit: 500 });
      const exList = res.data?.data?.exchanges || res.data?.exchanges || [];
      // Fetch INR installments for each exchange in parallel
      const paymentResults = await Promise.all(
        exList.map(ex => getExchangeINRPayments(ex._id).catch(() => ({ data: { data: [] } })))
      );
      // Embed inrPayments array into each exchange object
      const enriched = exList.map((ex, i) => ({
        ...ex,
        inrPayments: paymentResults[i]?.data?.data || [],
      }));
      return { ...res, data: { ...res.data, data: { ...(res.data?.data || {}), exchanges: enriched } } };
    },
    enabled: !!id && !!partyName,
  });

  if (partyLoading) return <PageLoader />;

  const party = partyData?.data?.data?.party;
  const balances = partyData?.data?.data?.balances || partyData?.data?.balances || [];

  if (!party) return <div className="p-6 text-gray-500">Party not found</div>;

  return (
    <div>
      <TopBar title={party.name} subtitle={`${party.country} Ã¢â‚¬Â¢ ${party.preferredCurrency}`} />

      <div className="p-6 space-y-6">
        {/* Back */}
        <Link to="/parties" className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700 transition-colors">
          <ArrowLeft size={16} /> Back to Parties
        </Link>

        {/* Header card */}
        <div className="card">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-gold-100 flex items-center justify-center text-gold-700 font-bold text-xl">
                {party.name.charAt(0).toUpperCase()}
              </div>
              <div>
                <h2 className="text-xl font-bold text-slate-800">{party.name}</h2>
                <div className="flex gap-4 mt-1 text-sm text-gray-500 flex-wrap">
                  {party.country && <span className="flex items-center gap-1"><Globe size={13} />{party.country}</span>}
                  {party.email && <span className="flex items-center gap-1"><Mail size={13} />{party.email}</span>}
                  {party.phone && <span className="flex items-center gap-1"><Phone size={13} />{party.phone}</span>}
                </div>
                {party.contactPerson && <p className="text-sm text-gray-500 mt-0.5">Contact: {party.contactPerson}</p>}
              </div>
            </div>
            <span className={`px-3 py-1 rounded-full text-xs font-medium ${party.isActive ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
              {party.isActive ? 'Active' : 'Inactive'}
            </span>
          </div>
        </div>

        {/* Balance Cards */}
        <div>
          <h3 className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-3">Account Balances</h3>
          {balances.length === 0 ? (
            <div className="card text-center text-gray-400 py-8">No transactions yet</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {balances.map((bal) => (
                <div key={bal.currency} className="card border-l-4 border-l-gold-400">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-sm font-semibold text-gray-600">{bal.currency} Account</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                      bal.payableDue > 0.01
                        ? 'bg-red-100 text-red-700'
                        : bal.outstanding > 0.01
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-green-100 text-green-700'
                    }`}>
                      {bal.payableDue > 0.01 ? 'Payable (You Owe)' : bal.outstanding > 0.01 ? 'Outstanding' : 'Settled'}
                    </span>
                  </div>
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-gray-500">Total Sales</span>
                      <span className="font-semibold">{formatCurrency(bal.totalSales, bal.currency)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">Received</span>
                      <span className="font-semibold text-green-600">{formatCurrency(bal.totalAllocated, bal.currency)}</span>
                    </div>
                    {bal.payableOpening > 0.01 && (
                      <div className="flex justify-between">
                        <span className="text-gray-500">Payable Opening</span>
                        <span className="font-semibold text-red-600">-{formatCurrency(bal.payableOpening, bal.currency)}</span>
                      </div>
                    )}
                    {bal.payableDue > 0.01 ? (
                      <div className="flex justify-between border-t pt-2">
                        <span className="text-gray-700 font-medium">Payable Due (You Owe)</span>
                        <span className="font-bold text-red-600">
                          {formatCurrency(bal.payableDue, bal.currency)}
                        </span>
                      </div>
                    ) : (
                      <div className="flex justify-between border-t pt-2">
                        <span className="text-gray-700 font-medium">Outstanding</span>
                        <span className={`font-bold ${bal.outstanding > 0.01 ? 'text-amber-600' : 'text-green-600'}`}>
                          {formatCurrency(bal.outstanding, bal.currency)}
                        </span>
                      </div>
                    )}
                    {bal.advance > 0.01 && (
                      <div className="flex justify-between">
                        <span className="text-purple-600 text-xs">Advance Held</span>
                        <span className="text-purple-600 text-xs font-medium">{formatCurrency(bal.advance, bal.currency)}</span>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Tabs */}
        <div className="card">
          <div className="flex gap-1 border-b border-gray-100 mb-4">
            {TABS.map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`px-4 py-2 text-sm font-medium rounded-t-lg transition-colors ${
                  tab === t ? 'text-gold-600 border-b-2 border-gold-500' : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {/* Ledger Tab */}
          {tab === 'Ledger' && (
            <div className="overflow-x-auto">
              {ledgerLoading ? <PageLoader /> : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100">
                      <th className="text-left py-2 px-3 text-gray-500 font-medium">Date</th>
                      <th className="text-left py-2 px-3 text-gray-500 font-medium">Type</th>
                      <th className="text-left py-2 px-3 text-gray-500 font-medium">Description</th>
                      <th className="text-right py-2 px-3 text-gray-500 font-medium">Debit</th>
                      <th className="text-right py-2 px-3 text-gray-500 font-medium">Credit</th>
                      <th className="text-left py-2 px-3 text-gray-500 font-medium">Ccy</th>
                      <th className="text-right py-2 px-3 text-gray-500 font-medium">Balance</th>
                      <th className="text-left py-2 px-3 text-gray-500 font-medium">Ref</th>
                      <th className="text-center py-2 px-3 text-gray-500 font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const ledgerEntries = ledgerData?.data?.data?.ledger || ledgerData?.data?.ledger || [];
                      if (ledgerEntries.length === 0) return (
                        <tr><td colSpan={9} className="py-8 text-center text-gray-400 text-sm">No ledger entries found for this party.</td></tr>
                      );
                      return ledgerEntries.map((entry, i) => (
                        <tr key={i} className="border-b border-gray-50 hover:bg-gray-50">
                          <td className="py-2 px-3 text-gray-600">{formatDate(entry.date)}</td>
                          <td className="py-2 px-3">
                            <span className={`text-xs font-medium px-1.5 py-0.5 rounded ${
                              entry.type === 'sale' ? 'bg-blue-50 text-blue-600' :
                              entry.type === 'payment' ? 'bg-green-50 text-green-600' :
                              entry.type === 'exchange' ? 'bg-purple-50 text-purple-600' :
                              entry.type === 'exchange_installment' ? 'bg-orange-50 text-orange-600' :
                              entry.type === 'opening_balance' ? 'bg-yellow-50 text-yellow-700' :
                              'bg-gray-50 text-gray-500'
                            }`}>
                              {entry.type === 'opening_balance' ? 'Opening Bal.' : entry.type}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-gray-700 max-w-xs truncate">{entry.description}</td>
                          <td className="py-2 px-3 text-right text-slate-800 font-medium">
                            {entry.debit > 0 ? formatCurrency(entry.debit, entry.currency) : '-'}
                          </td>
                          <td className="py-2 px-3 text-right text-green-600 font-medium">
                            {entry.credit > 0 ? formatCurrency(entry.credit, entry.currency) : '-'}
                          </td>
                          <td className="py-2 px-3 text-gray-500">{entry.currency}</td>
                          <td className={`py-2 px-3 text-right font-semibold ${entry.balance > 0.01 ? 'text-amber-600' : entry.balance < -0.01 ? 'text-red-600' : 'text-green-600'}`}>
                            {formatCurrency(Math.abs(entry.balance), entry.currency)}
                            {entry.balance < -0.01 && <span className="ml-1 text-[10px] font-normal">(Payable)</span>}
                          </td>
                          <td className="py-2 px-3 text-gray-400 text-xs">{entry.reference}</td>
                          <td className="py-2 px-3 text-center">
                            {entry.type === 'opening_balance' && (
                              <button
                                onClick={() => handleDeleteOpeningBalance(entry.id)}
                                disabled={deletingObId === entry.id}
                                title="Delete this opening balance entry"
                                className="p-1 rounded hover:bg-red-50 text-gray-300 hover:text-red-500 transition-colors disabled:opacity-50"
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

          {/* Sales Tab */}
          {tab === 'Sales' && (
            <div className="overflow-x-auto">
              {salesLoading ? <PageLoader /> : (
                (() => {
                  const salesList = salesData?.data?.data?.sales || salesData?.data?.sales || [];
                  if (salesList.length === 0) return <p className="text-sm text-gray-400 text-center py-8">No sales recorded for this party.</p>;
                  const totalINR = salesList.filter(s => s.status !== 'cancelled').reduce((sum, s) => sum + (s.saleAmountINR || 0), 0);
                  // Group foreign totals by currency
                  const foreignTotals = salesList.filter(s => s.status !== 'cancelled' && s.saleAmountForeign > 0).reduce((acc, s) => {
                    const curr = s.foreignCurrency || 'USD';
                    acc[curr] = (acc[curr] || 0) + (s.saleAmountForeign || 0);
                    return acc;
                  }, {});
                  return (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100">
                      <th className="text-left py-2 px-3 text-gray-500 font-medium">Invoice</th>
                      <th className="text-left py-2 px-3 text-gray-500 font-medium">Date</th>
                      <th className="text-left py-2 px-3 text-gray-500 font-medium">Product</th>
                      <th className="text-right py-2 px-3 text-gray-500 font-medium">INR</th>
                      <th className="text-right py-2 px-3 text-gray-500 font-medium">Foreign</th>
                      <th className="text-left py-2 px-3 text-gray-500 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {salesList.map((s) => (
                      <tr key={s._id} className="border-b border-gray-50 hover:bg-gray-50">
                        <td className="py-2 px-3 font-mono text-xs text-blue-600">{s.invoiceNumber}</td>
                        <td className="py-2 px-3 text-gray-600">{formatDate(s.saleDate)}</td>
                        <td className="py-2 px-3 font-medium">{s.productName}</td>
                        <td className="py-2 px-3 text-right">{formatCurrency(s.saleAmountINR, 'INR')}</td>
                        <td className="py-2 px-3 text-right">
                          {s.saleAmountForeign > 0 ? formatCurrency(s.saleAmountForeign, s.foreignCurrency) : '-'}
                        </td>
                        <td className="py-2 px-3">
                          <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                            s.status === 'settled' ? 'bg-green-100 text-green-700' :
                            s.status === 'partial' ? 'bg-amber-100 text-amber-700' :
                            s.status === 'cancelled' ? 'bg-gray-100 text-gray-500' :
                            'bg-blue-100 text-blue-700'
                          }`}>
                            {s.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-gray-200 bg-gray-50">
                      <td colSpan={3} className="py-2 px-3 font-bold text-gray-700">Total ({salesList.length} entries)</td>
                      <td className="py-2 px-3 text-right font-bold text-slate-800">{formatCurrency(totalINR, 'INR')}</td>
                      <td className="py-2 px-3 text-right font-bold text-slate-800">
                        {Object.entries(foreignTotals).map(([curr, amt]) => (
                          <div key={curr}>{formatCurrency(amt, curr)}</div>
                        ))}
                        {Object.keys(foreignTotals).length === 0 && '-'}
                      </td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
                  );
                })()
              )}
            </div>
          )}

          {/* Payments Tab */}
          {tab === 'Payments' && (
            <div className="overflow-x-auto">
              {paymentsLoading ? <PageLoader /> : (
                (() => {
                  const paymentsList = paymentsData?.data?.data?.payments || paymentsData?.data?.payments || [];
                  if (paymentsList.length === 0) return <p className="text-sm text-gray-400 text-center py-8">No payments recorded for this party.</p>;
                  // Group totals by currency (exclude reversed)
                  const paymentTotals = paymentsList.filter(p => !p.isReversed).reduce((acc, p) => {
                    const curr = p.currency || 'INR';
                    acc[curr] = (acc[curr] || 0) + (p.amountReceived || 0);
                    return acc;
                  }, {});
                  return (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100">
                      <th className="text-left py-2 px-3 text-gray-500 font-medium">Date</th>
                      <th className="text-right py-2 px-3 text-gray-500 font-medium">Amount</th>
                      <th className="text-left py-2 px-3 text-gray-500 font-medium">Currency</th>
                      <th className="text-left py-2 px-3 text-gray-500 font-medium">Method</th>
                      <th className="text-left py-2 px-3 text-gray-500 font-medium">Reference</th>
                      <th className="text-left py-2 px-3 text-gray-500 font-medium">Type</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paymentsList.map((p) => (
                      <tr key={p._id} className={`border-b border-gray-50 hover:bg-gray-50 ${p.isReversed ? 'opacity-50' : ''}`}>
                        <td className="py-2 px-3 text-gray-600">{formatDate(p.paymentDate)}</td>
                        <td className="py-2 px-3 text-right font-semibold text-green-600">{formatCurrency(p.amountReceived, p.currency)}</td>
                        <td className="py-2 px-3 text-gray-600">{p.currency}</td>
                        <td className="py-2 px-3 text-gray-600 capitalize">{p.paymentMethod?.replace('_', ' ')}</td>
                        <td className="py-2 px-3 text-gray-400 text-xs">{p.bankReference || '-'}</td>
                        <td className="py-2 px-3">
                          {p.isReversed ? (
                            <span className="text-xs bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full">Reversed</span>
                          ) : p.isAdvance ? (
                            <span className="text-xs bg-purple-100 text-purple-600 px-2 py-0.5 rounded-full">Advance</span>
                          ) : (
                            <span className="text-xs bg-green-100 text-green-600 px-2 py-0.5 rounded-full">Applied</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-gray-200 bg-gray-50">
                      <td className="py-2 px-3 font-bold text-gray-700">Total ({paymentsList.filter(p => !p.isReversed).length} payments)</td>
                      <td className="py-2 px-3 text-right font-bold text-green-700">
                        {Object.entries(paymentTotals).map(([curr, amt]) => (
                          <div key={curr}>{formatCurrency(amt, curr)}</div>
                        ))}
                      </td>
                      <td colSpan={4}></td>
                    </tr>
                  </tfoot>
                </table>
                  );
                })()
              )}
            </div>
          )}

          {/* Exchanges Tab */}
          {tab === 'Exchanges' && (
            <div className="overflow-x-auto">
              {exchangesLoading ? <PageLoader /> : (
                (() => {
                  const exchanges = exchangesData?.data?.data?.exchanges || exchangesData?.data?.exchanges || [];
                  if (exchanges.length === 0) return (
                    <p className="text-sm text-gray-400 text-center py-6">No exchange records found for this party.</p>
                  );
                  // Group foreign amount totals by currency
                  const exForeignTotals = exchanges.reduce((acc, ex) => {
                    const curr = ex.foreignCurrency || 'USD';
                    acc[curr] = (acc[curr] || 0) + (ex.foreignAmountExchanged || 0);
                    return acc;
                  }, {});
                  const totalNetINR = exchanges.reduce((sum, ex) => sum + (ex.netINRReceived || 0), 0);
                  const totalReceivedINR = exchanges.reduce((sum, ex) => sum + (ex.inrReceivedAmount || 0), 0);
                  const totalPendingINR = exchanges.reduce((sum, ex) => sum + (ex.inrPendingAmount || 0), 0);
                  return (
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-gray-100">
                          <th className="text-left py-2 px-3 text-gray-500 font-medium">Date</th>
                          <th className="text-left py-2 px-3 text-gray-500 font-medium">Currency</th>
                          <th className="text-right py-2 px-3 text-gray-500 font-medium">Amount</th>
                          <th className="text-right py-2 px-3 text-gray-500 font-medium">Rate</th>
                          <th className="text-right py-2 px-3 text-gray-500 font-medium">Net INR</th>
                          <th className="text-right py-2 px-3 text-gray-500 font-medium">Received</th>
                          <th className="text-right py-2 px-3 text-gray-500 font-medium">Pending</th>
                          <th className="text-left py-2 px-3 text-gray-500 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {exchanges.map((ex) => {
                          // Calculate the INITIAL received amount = total received - sum of installments
                          // This ensures the main row shows what was received on the exchange date itself,
                          // not the cumulative total (which includes later installment payments).
                          const installmentsTotal = (ex.inrPayments || []).reduce(
                            (sum, ip) => sum + (parseFloat(ip.amountINR) || 0), 0
                          );
                          const initialReceived = Math.max(0, (ex.inrReceivedAmount || 0) - installmentsTotal);
                          const initialPending = Math.max(0, (ex.netINRReceived || 0) - initialReceived);
                          const hasInstallments = (ex.inrPayments || []).length > 0;
                          // isPending = still some INR outstanding considering installments too
                          const isPending = (ex.inrPendingAmount || 0) > 0.01;
                          // Show "initial pending" on main row only if there are installments, so user
                          // understands the exchange was not fully paid on the exchange date.
                          const showInitialPending = hasInstallments && initialPending > 0.01;
                          return (
                            <React.Fragment key={ex._id}>
                              <tr className="border-b border-gray-50 hover:bg-gray-50">
                                <td className="py-2 px-3 text-gray-600">{formatDate(ex.exchangeDate)}</td>
                                <td className="py-2 px-3">
                                  <span className="text-xs font-medium bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded">{ex.foreignCurrency}</span>
                                </td>
                                <td className="py-2 px-3 text-right font-semibold">{formatCurrency(ex.foreignAmountExchanged, ex.foreignCurrency)}</td>
                                <td className="py-2 px-3 text-right text-gray-600">&#8377;{parseFloat(ex.exchangeRate || 0).toFixed(2)}</td>
                                <td className="py-2 px-3 text-right font-bold text-slate-800">{formatCurrency(ex.netINRReceived, 'INR')}</td>
                                {/* Show initial received (on exchange date) rather than cumulative total */}
                                <td className="py-2 px-3 text-right text-green-600 font-medium">
                                  {formatCurrency(hasInstallments ? initialReceived : (ex.inrReceivedAmount || 0), 'INR')}
                                </td>
                                <td className={`py-2 px-3 text-right font-medium ${(showInitialPending || isPending) ? 'text-amber-600' : 'text-green-600'}`}>
                                  {formatCurrency(hasInstallments ? initialPending : (ex.inrPendingAmount || 0), 'INR')}
                                </td>
                                <td className="py-2 px-3">
                                  {hasInstallments ? (
                                    // If there are installments, show partial status on main row
                                    // (even if now fully received — the exchange date row was partial)
                                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${initialPending > 0.01 ? 'bg-amber-100 text-amber-700' : 'bg-blue-50 text-blue-600'}`}>
                                      {initialPending > 0.01 ? 'Partial' : 'Via Installments'}
                                    </span>
                                  ) : (
                                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${isPending ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700'}`}>
                                      {isPending ? `${ex.paymentReceivedPercent || 0}% received` : 'Fully Received'}
                                    </span>
                                  )}
                                </td>
                              </tr>
                              {/* INR Installment sub-rows — each shows its own date and amount */}
                              {(ex.inrPayments || []).map((ip, ipIdx) => {
                                // For each installment, calculate running balance after this payment
                                const paidSoFarBefore = (ex.inrPayments || [])
                                  .slice(0, ipIdx)
                                  .reduce((s, p) => s + (parseFloat(p.amountINR) || 0), 0);
                                const paidAfterThis = paidSoFarBefore + (parseFloat(ip.amountINR) || 0) + initialReceived;
                                const stillDue = Math.max(0, (ex.netINRReceived || 0) - paidAfterThis);
                                return (
                                  <tr key={ip._id} className="bg-amber-50/40 border-b border-amber-50">
                                    <td className="py-1.5 px-3 pl-6 text-orange-700 text-xs">
                                      <span className="text-[9px] mr-1 text-orange-400">&#8627;</span>
                                      {ip.paymentDate ? new Date(ip.paymentDate).toLocaleDateString('en-IN') : '-'}
                                    </td>
                                    <td className="py-1.5 px-3 text-xs">
                                      <span className="text-[10px] font-medium bg-orange-50 text-orange-600 px-1.5 py-0.5 rounded">INR Installment</span>
                                    </td>
                                    <td className="py-1.5 px-3 text-right text-xs text-gray-500" colSpan={2}>{ip.notes || '-'}</td>
                                    {/* Received in this installment */}
                                    <td className="py-1.5 px-3 text-right text-xs font-bold text-green-700">
                                      +{formatCurrency(ip.amountINR, 'INR')}
                                    </td>
                                    {/* Still due after this installment */}
                                    <td className={`py-1.5 px-3 text-right text-xs font-semibold ${stillDue > 0.01 ? 'text-amber-600' : 'text-green-600'}`}>
                                      {stillDue > 0.01 ? formatCurrency(stillDue, 'INR') + ' due' : '✓ Settled'}
                                    </td>
                                    <td className="py-1.5 px-3 text-center">
                                      {stillDue <= 0.01 && (
                                        <span className="text-[10px] bg-green-100 text-green-700 px-1.5 py-0.5 rounded-full font-medium">Fully Received</span>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-gray-200 bg-gray-50">
                          <td className="py-2 px-3 font-bold text-gray-700">Total ({exchanges.length} entries)</td>
                          <td></td>
                          <td className="py-2 px-3 text-right font-bold text-slate-800">
                            {Object.entries(exForeignTotals).map(([curr, amt]) => (
                              <div key={curr}>{formatCurrency(amt, curr)}</div>
                            ))}
                          </td>
                          <td></td>
                          <td className="py-2 px-3 text-right font-bold text-slate-800">{formatCurrency(totalNetINR, 'INR')}</td>
                          <td className="py-2 px-3 text-right font-bold text-green-700">{formatCurrency(totalReceivedINR, 'INR')}</td>
                          <td className={`py-2 px-3 text-right font-bold ${totalPendingINR > 0.01 ? 'text-amber-600' : 'text-green-600'}`}>{formatCurrency(totalPendingINR, 'INR')}</td>
                          <td></td>
                        </tr>
                      </tfoot>
                    </table>
                  );
                })()
              )}
            </div>
          )}

          {/* Balances tab (default) */}
          {tab === 'Balances' && (
            <div className="text-sm text-gray-500 text-center py-4">
              Balance summary shown above the tabs.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
