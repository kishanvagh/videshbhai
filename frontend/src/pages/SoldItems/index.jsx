import { useState, useEffect } from 'react';
import {
  Plus,
  Search,
  ShoppingBag,
  Edit,
  Trash2,
  Eye,
  Ban,
  Sparkles,
} from 'lucide-react';
import toast from 'react-hot-toast';
import TopBar from '../../components/Layout/TopBar';
import StatusBadge from '../../components/UI/StatusBadge';
import EmptyState from '../../components/UI/EmptyState';
import Pagination from '../../components/UI/Pagination';
import ConfirmDialog from '../../components/UI/ConfirmDialog';
import Modal from '../../components/UI/Modal';
import LoadingSpinner from '../../components/UI/LoadingSpinner';
import SaleForm from './SaleForm';
import { getSales, cancelSale, deleteSale } from '../../api/sales';
import { getParties } from '../../api/parties';
import { formatCurrency, formatDate, CURRENCIES } from '../../utils/formatters';

export default function SoldItems() {
  const [sales, setSales] = useState([]);
  const [parties, setParties] = useState([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);

  // Filters
  const [search, setSearch] = useState('');
  const [partyFilter, setPartyFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [currencyFilter, setCurrencyFilter] = useState('');
  const [saleTypeFilter, setSaleTypeFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Modals
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [initialIsAdvanceSale, setInitialIsAdvanceSale] = useState(false);
  const [selectedSale, setSelectedSale] = useState(null);
  const [viewSaleModal, setViewSaleModal] = useState(null);
  const [saleToCancel, setSaleToCancel] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [saleToDelete, setSaleToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const fetchSales = async () => {
    try {
      setLoading(true);
      const params = {
        page,
        limit: 15,
        search,
        party: partyFilter,
        status: statusFilter,
        currency: currencyFilter,
        isAdvanceSale: saleTypeFilter || undefined,
        startDate,
        endDate,
      };
      const res = await getSales(params);
      const data = res.data.data || res.data;
      if (Array.isArray(data)) {
        setSales(data);
        setTotalPages(1);
        setTotalRecords(data.length);
      } else {
        setSales(data.sales || []);
        setTotalPages(data.pagination?.pages || data.totalPages || 1);
        setTotalRecords(data.pagination?.total ?? data.total ?? data.totalSales ?? (data.sales ? data.sales.length : 0));
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to load sales list');
    } finally {
      setLoading(false);
    }
  };

  const loadParties = async () => {
    try {
      const res = await getParties({ limit: 100 });
      setParties(res.data.data?.parties || res.data.data || res.data || []);
    } catch {
      // non-critical
    }
  };

  useEffect(() => {
    loadParties();
  }, []);

  useEffect(() => {
    fetchSales();
  }, [page, partyFilter, statusFilter, currencyFilter, saleTypeFilter, startDate, endDate]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    fetchSales();
  };

  const handleOpenAdd = (advanceMode = false) => {
    setSelectedSale(null);
    setInitialIsAdvanceSale(advanceMode);
    setIsFormOpen(true);
  };

  const handleOpenEdit = (sale) => {
    setSelectedSale(sale);
    setInitialIsAdvanceSale(Boolean(sale?.isAdvanceSale));
    setIsFormOpen(true);
  };

  const handleCancelSale = async () => {
    if (!saleToCancel) return;
    try {
      setCancelling(true);
      await cancelSale(saleToCancel._id, { reason: 'Cancelled by user' });
      toast.success('Sale invoice cancelled successfully');
      setSaleToCancel(null);
      fetchSales();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to cancel sale invoice');
    } finally {
      setCancelling(false);
    }
  };

  const handleDeleteSale = async () => {
    if (!saleToDelete) return;
    try {
      setDeleting(true);
      await deleteSale(saleToDelete._id);
      toast.success('Sale deleted permanently');
      setSaleToDelete(null);
      fetchSales();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete sale');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="pb-12">
      <TopBar title="Sold Items" subtitle="Manage jewelry sales invoices, advance payment sales, and settlements">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => handleOpenAdd(true)}
            className="btn-secondary border-violet-200 bg-violet-50/70 text-violet-800 hover:bg-violet-100 text-xs sm:text-sm py-2"
          >
            <Sparkles size={15} className="text-violet-600" /> Advance Payment Sale
          </button>
          <button onClick={() => handleOpenAdd(false)} className="btn-primary text-xs sm:text-sm py-2">
            <Plus size={16} /> Add Sale
          </button>
        </div>
      </TopBar>

      <div className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto">
        {/* Filters Bar */}
        <div className="card p-4 sm:p-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
            <form onSubmit={handleSearchSubmit} className="sm:col-span-2 relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search invoice, item, party..."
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
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                className="input text-xs"
              >
                <option value="">All Statuses</option>
                <option value="active">Active</option>
                <option value="partial">Partial</option>
                <option value="settled">Settled</option>
                <option value="cancelled">Cancelled</option>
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

            <div>
              <select
                value={saleTypeFilter}
                onChange={(e) => { setSaleTypeFilter(e.target.value); setPage(1); }}
                className="input text-xs"
              >
                <option value="">All Sale Types</option>
                <option value="false">Normal Sales</option>
                <option value="true">Advance Payment Sales</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5 sm:col-span-2 lg:col-span-2 xl:col-span-1">
              <input
                type="date"
                value={startDate}
                onChange={(e) => { setStartDate(e.target.value); setPage(1); }}
                className="input text-xs py-2 px-2 min-w-0"
                title="Start Date"
              />
              <span className="text-slate-400 text-xs shrink-0">-</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => { setEndDate(e.target.value); setPage(1); }}
                className="input text-xs py-2 px-2 min-w-0"
                title="End Date"
              />
            </div>
          </div>
        </div>

        {/* Sales Table */}
        <div className="card">
          <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
            <h2 className="text-sm sm:text-base font-semibold text-slate-900 flex items-center gap-2">
              <ShoppingBag size={18} className="text-gold-600" />
              Sales Invoices
            </h2>
            <span className="text-xs font-medium text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full tabular-nums">
              {totalRecords} records
            </span>
          </div>

          <div className="table-shell">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50/80">
                <tr>
                  <th className="th-cell">Invoice #</th>
                  <th className="th-cell">Date</th>
                  <th className="th-cell">Party</th>
                  <th className="th-cell">Product Details</th>
                  <th className="th-cell text-right">Sale Price</th>
                  <th className="th-cell text-right">Home Price</th>
                  <th className="th-cell text-right">Est. Profit</th>
                  <th className="th-cell text-center">Status</th>
                  <th className="th-cell text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center">
                      <LoadingSpinner size="lg" className="mx-auto mb-2" />
                      <p className="text-xs text-slate-400">Loading invoices...</p>
                    </td>
                  </tr>
                ) : sales.length > 0 ? (
                  sales.map((sale) => {
                    const partyName = sale.party?.name || sale.partyName || 'Unknown';
                    const productName = sale.productName || sale.itemDetails?.name || 'Jewelry Item';
                    const cur = sale.foreignCurrency || sale.currency || 'USD';
                    const isCancelled = sale.status === 'cancelled';

                    return (
                      <tr
                        key={sale._id}
                        className={`hover:bg-slate-50/80 transition-colors ${isCancelled ? 'opacity-60 bg-slate-50/40' : ''}`}
                      >
                        <td className="py-3 px-3 font-mono font-semibold text-slate-800 text-xs whitespace-nowrap">
                          <div>{sale.invoiceNumber || `INV-${sale._id.slice(-6)}`}</div>
                          {sale.isAdvanceSale && (
                            <span className="inline-block mt-1 text-[10px] font-sans font-semibold px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-600/15">
                              Advance Sale
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-500 whitespace-nowrap">
                          {formatDate(sale.saleDate || sale.createdAt)}
                        </td>
                        <td className="py-3 px-3 font-medium text-slate-900 whitespace-nowrap">
                          {partyName}
                        </td>
                        <td className="py-3 px-3 min-w-[180px]">
                          <p className="font-semibold text-slate-800 text-xs">{productName}</p>
                          {sale.productDescription && (
                            <p className="text-[11px] text-slate-400 truncate max-w-xs">{sale.productDescription}</p>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatCurrency(sale.saleAmountForeign ?? sale.amountForeign ?? 0, cur)}
                        </td>
                        <td className="py-3 px-3 text-right font-medium text-slate-600 tabular-nums whitespace-nowrap">
                          {parseFloat(sale.saleAmountINR ?? sale.amountINR ?? 0) > 0
                            ? formatCurrency(sale.saleAmountINR ?? sale.amountINR ?? 0, sale.homePriceCurrency || 'INR')
                            : '—'}
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                          {formatCurrency(sale.estimatedProfitForeign ?? sale.profitForeign ?? 0, cur)}
                        </td>
                        <td className="py-3 px-3 text-center whitespace-nowrap">
                          <StatusBadge status={sale.status} />
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setViewSaleModal(sale)}
                              title="View details"
                              className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-slate-900 transition-colors"
                            >
                              <Eye size={15} />
                            </button>

                            {!isCancelled && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenEdit(sale)}
                                  title="Edit invoice"
                                  className="p-1.5 rounded-lg hover:bg-blue-50 text-slate-500 hover:text-blue-700 transition-colors"
                                >
                                  <Edit size={15} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSaleToCancel(sale)}
                                  title="Cancel invoice"
                                  className="p-1.5 rounded-lg hover:bg-amber-50 text-slate-400 hover:text-amber-700 transition-colors"
                                >
                                  <Ban size={15} />
                                </button>
                              </>
                            )}

                            <button
                              type="button"
                              onClick={() => setSaleToDelete(sale)}
                              title="Delete permanently"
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
                    <td colSpan={9}>
                      <EmptyState
                        icon={ShoppingBag}
                        title="No sales recorded yet"
                        description="Start creating invoices for jewelry sales to track receivables and profits."
                        action={
                          <button onClick={() => handleOpenAdd(false)} className="btn-primary text-xs py-2">
                            <Plus size={14} /> Record First Sale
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

      {/* Sale Form Modal */}
      <SaleForm
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        sale={selectedSale}
        initialIsAdvanceSale={initialIsAdvanceSale}
        onSuccess={fetchSales}
      />

      {/* View Detail Modal */}
      <Modal
        isOpen={!!viewSaleModal}
        onClose={() => setViewSaleModal(null)}
        title={`Invoice: ${viewSaleModal?.invoiceNumber || ''}`}
        size="md"
      >
        {viewSaleModal && (
          <div className="space-y-4 text-sm">
            <div className="flex justify-between items-center pb-3 border-b border-slate-100">
              <div>
                <p className="text-xs text-slate-400 uppercase tracking-wide font-semibold">Customer</p>
                <p className="font-semibold text-slate-900 text-base mt-0.5">{viewSaleModal.party?.name || 'Unknown'}</p>
              </div>
              <StatusBadge status={viewSaleModal.status} />
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50/70 p-3.5 rounded-xl border border-slate-100">
              <div>
                <p className="text-slate-400 mb-0.5">Date</p>
                <p className="font-semibold text-slate-800">{formatDate(viewSaleModal.saleDate)}</p>
              </div>
              <div>
                <p className="text-slate-400 mb-0.5">Quantity</p>
                <p className="font-semibold text-slate-800">{viewSaleModal.quantity || 1} units</p>
              </div>
              <div>
                <p className="text-slate-400 mb-0.5">Product</p>
                <p className="font-semibold text-slate-800">{viewSaleModal.productName}</p>
              </div>
              <div>
                <p className="text-slate-400 mb-0.5">Description</p>
                <p className="text-slate-700">{viewSaleModal.productDescription || '—'}</p>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5 tabular-nums">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Financial Summary</p>
              <div className="flex justify-between">
                <span className="text-slate-600">Sale Price ({viewSaleModal.foreignCurrency || 'USD'}):</span>
                <span className="font-bold text-slate-900">
                  {formatCurrency(viewSaleModal.saleAmountForeign ?? 0, viewSaleModal.foreignCurrency || 'USD')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Home Price:</span>
                <span className="font-semibold text-slate-800">
                  {parseFloat(viewSaleModal.saleAmountINR || 0) > 0
                    ? formatCurrency(viewSaleModal.saleAmountINR, viewSaleModal.homePriceCurrency || 'INR')
                    : '—'}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2.5">
                <span className="text-slate-600">Estimated Profit ({viewSaleModal.foreignCurrency || 'USD'}):</span>
                <span className="font-bold text-emerald-700">
                  {formatCurrency(viewSaleModal.estimatedProfitForeign || 0, viewSaleModal.foreignCurrency || 'USD')}
                </span>
              </div>
              {viewSaleModal.isAdvanceSale && (
                <div className="flex justify-between border-t border-violet-200 pt-2.5 text-violet-800">
                  <span className="font-semibold">Advance Payment Applied:</span>
                  <span className="font-bold">
                    {formatCurrency(viewSaleModal.advanceAppliedAmount || 0, viewSaleModal.foreignCurrency || 'USD')}
                  </span>
                </div>
              )}
            </div>

            {viewSaleModal.notes && (
              <div>
                <p className="text-xs font-semibold text-slate-500 mb-1">Notes</p>
                <p className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-200/70">
                  {viewSaleModal.notes}
                </p>
              </div>
            )}

            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button onClick={() => setViewSaleModal(null)} className="btn-secondary text-xs">
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Cancel Confirmation Dialog */}
      <ConfirmDialog
        isOpen={!!saleToCancel}
        onClose={() => setSaleToCancel(null)}
        onConfirm={handleCancelSale}
        title="Cancel Sale Invoice?"
        message={`Are you sure you want to cancel invoice "${saleToCancel?.invoiceNumber || ''}"? This will reverse the receivables recorded against this invoice.`}
        confirmText="Cancel Invoice"
        confirmClassName="btn-danger"
        loading={cancelling}
      />

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        isOpen={!!saleToDelete}
        onClose={() => setSaleToDelete(null)}
        onConfirm={handleDeleteSale}
        title="Delete Sale Permanently?"
        message={`Are you sure you want to permanently delete invoice "${saleToDelete?.invoiceNumber || ''}"? This cannot be undone.`}
        confirmText="Delete Permanently"
        confirmClassName="btn-danger"
        loading={deleting}
      />
    </div>
  );
}
