import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import toast from 'react-hot-toast';
import { Info, Users, Sparkles, AlertCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import Modal from '../../components/UI/Modal';
import LoadingSpinner from '../../components/UI/LoadingSpinner';
import { getParties, getPartyBalances } from '../../api/parties';
import { createSale, updateSale } from '../../api/sales';
import { CURRENCIES, formatCurrency } from '../../utils/formatters';

const saleSchema = z.object({
  party: z.string().min(1, 'Please select a customer / party'),
  invoiceNumber: z.string().optional(),
  saleDate: z.string().min(1, 'Sale date is required'),
  productName: z.string().min(2, 'Product name must be at least 2 characters'),
  productDescription: z.string().optional(),
  quantity: z.coerce.number().min(1, 'Quantity must be at least 1').default(1),
  foreignCurrency: z.string().min(1, 'Please select a currency'),
  saleAmountForeign: z.coerce.number().positive('Sale price must be greater than 0'),
  estimatedProfitForeign: z.coerce.number().min(0, 'Estimated profit must be 0 or more').default(0),
  homePriceCurrency: z.enum(['INR', 'USD']).default('INR'),
  saleAmountINR: z.coerce.number().min(0, 'Home price must be 0 or more').default(0),
  notes: z.string().optional(),
});

export default function SaleForm({ isOpen, onClose, sale, onSuccess, initialIsAdvanceSale = false }) {
  const [salesParties, setSalesParties] = useState([]);
  const [exchangeParties, setExchangeParties] = useState([]);
  const [loadingParties, setLoadingParties] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [isAdvanceSale, setIsAdvanceSale] = useState(initialIsAdvanceSale);
  const [partyBalances, setPartyBalances] = useState([]);
  const [advanceAmountToApply, setAdvanceAmountToApply] = useState('');

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(saleSchema),
    defaultValues: {
      party: '',
      invoiceNumber: `INV-${Date.now().toString().slice(-6)}`,
      saleDate: new Date().toISOString().split('T')[0],
      productName: '',
      productDescription: '',
      quantity: 1,
      foreignCurrency: 'USD',
      saleAmountForeign: '',
      estimatedProfitForeign: 0,
      homePriceCurrency: 'INR',
      saleAmountINR: '',
      notes: '',
    },
  });

  const selectedPartyId = watch('party');
  const selectedCurrency = watch('foreignCurrency');
  const homePriceCurrency = watch('homePriceCurrency');
  const saleAmountForeignVal = parseFloat(watch('saleAmountForeign') || 0);

  const loadParties = async () => {
    try {
      setLoadingParties(true);
      const res = await getParties({ limit: 200 });
      const partyList = res.data.data?.parties || res.data.data || res.data || [];
      setSalesParties(partyList.filter(p => !p.partyType || p.partyType === 'sales'));
      setExchangeParties(partyList.filter(p => p.partyType === 'exchange'));
    } catch {
      toast.error('Failed to load parties list');
    } finally {
      setLoadingParties(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadParties();
      setIsAdvanceSale(sale ? Boolean(sale.isAdvanceSale) : Boolean(initialIsAdvanceSale));
      setPartyBalances([]);
      setAdvanceAmountToApply('');
      if (sale) {
        reset({
          party: sale.party?._id || sale.party || '',
          invoiceNumber: sale.invoiceNumber || '',
          saleDate: sale.saleDate ? new Date(sale.saleDate).toISOString().split('T')[0] : '',
          productName: sale.productName || sale.itemDetails?.name || '',
          productDescription: sale.productDescription || sale.itemDetails?.description || '',
          quantity: sale.quantity || 1,
          foreignCurrency: sale.foreignCurrency || sale.currency || 'USD',
          saleAmountForeign: sale.saleAmountForeign ?? sale.amountForeign ?? '',
          estimatedProfitForeign: sale.estimatedProfitForeign ?? sale.profitForeign ?? 0,
          homePriceCurrency: sale.homePriceCurrency || 'INR',
          saleAmountINR: sale.saleAmountINR ?? sale.amountINR ?? '',
          notes: sale.notes || '',
        });
      } else {
        reset({
          party: '',
          invoiceNumber: `INV-${Date.now().toString().slice(-6)}`,
          saleDate: new Date().toISOString().split('T')[0],
          productName: '',
          productDescription: '',
          quantity: 1,
          foreignCurrency: 'USD',
          saleAmountForeign: '',
          estimatedProfitForeign: 0,
          homePriceCurrency: 'INR',
          saleAmountINR: '',
          notes: '',
        });
      }
    }
  }, [isOpen, sale, initialIsAdvanceSale, reset]);

  // Fetch selected party's available advance balances
  useEffect(() => {
    if (!isOpen || !selectedPartyId) {
      setPartyBalances([]);
      return;
    }
    getPartyBalances(selectedPartyId)
      .then((res) => {
        const list = res.data?.data?.balances || res.data?.balances || [];
        setPartyBalances(Array.isArray(list) ? list : []);
        if (!sale && isAdvanceSale) {
          const advList = (Array.isArray(list) ? list : []).filter((b) => (b.advance || 0) > 0.01 && b.currency !== 'INR');
          if (advList.length > 0 && !advList.find((b) => b.currency === selectedCurrency)) {
            setValue('foreignCurrency', advList[0].currency);
          }
        }
      })
      .catch(() => setPartyBalances([]));
  }, [isOpen, selectedPartyId]); // eslint-disable-line

  const availableAdvances = partyBalances.filter((b) => (b.advance || 0) > 0.01);
  const availableAdvanceInCurr = partyBalances.find((b) => b.currency === selectedCurrency)?.advance || 0;

  // Auto-fill advance amount to apply when sale price or available advance changes
  useEffect(() => {
    if (!sale && isAdvanceSale) {
      if (availableAdvanceInCurr > 0 && saleAmountForeignVal > 0) {
        const maxApply = Math.round((Math.min(saleAmountForeignVal, availableAdvanceInCurr) + Number.EPSILON) * 100) / 100;
        setAdvanceAmountToApply(String(maxApply));
      } else if (availableAdvanceInCurr > 0) {
        setAdvanceAmountToApply(String(availableAdvanceInCurr));
      } else {
        setAdvanceAmountToApply('');
      }
    }
  }, [isAdvanceSale, availableAdvanceInCurr, saleAmountForeignVal, selectedCurrency, sale]);

  const numericAdvanceApply = parseFloat(advanceAmountToApply) || 0;
  const maxAllowedApply = Math.min(saleAmountForeignVal || 0, availableAdvanceInCurr || 0);
  const advanceInvalid = !sale && isAdvanceSale && (
    availableAdvanceInCurr <= 0.001 ||
    numericAdvanceApply <= 0 ||
    numericAdvanceApply > maxAllowedApply + 0.01
  );

  const onSubmit = async (data) => {
    try {
      setSubmitting(true);
      if (sale?._id) {
        await updateSale(sale._id, data);
        toast.success('Sale invoice updated successfully');
      } else {
        const payload = {
          ...data,
          isAdvanceSale,
          advanceAmountToApply: isAdvanceSale ? numericAdvanceApply : 0,
        };
        await createSale(payload);
        toast.success(isAdvanceSale ? 'Advance payment sale recorded & settled!' : 'Sale recorded successfully');
      }
      onSuccess();
      onClose();
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.message || 'Failed to save sale record');
    } finally {
      setSubmitting(false);
    }
  };

  const noSalesParties = !loadingParties && salesParties.length === 0;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={sale ? 'Edit Sale Invoice' : (isAdvanceSale ? 'Record Advance Payment Sale' : 'Record New Jewelry Sale')}
      size="lg"
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {/* Sale Type Toggle (only when creating) */}
        {!sale && (
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setIsAdvanceSale(false)}
              className={`py-2 px-3 rounded-lg text-xs font-semibold transition-all ${
                !isAdvanceSale
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Normal Sale
            </button>
            <button
              type="button"
              onClick={() => setIsAdvanceSale(true)}
              className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                isAdvanceSale
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Sparkles size={14} />
              Advance Payment Sale
            </button>
          </div>
        )}

        {/* Note Banner */}
        <div className={`flex items-start gap-2.5 p-3.5 rounded-xl border text-xs ${
          isAdvanceSale
            ? 'bg-violet-50/70 border-violet-200 text-violet-900'
            : 'bg-amber-50/70 border-amber-200 text-amber-900'
        }`}>
          <Info size={16} className="flex-shrink-0 mt-0.5" />
          {isAdvanceSale ? (
            <div>
              <span className="font-semibold">Advance Payment Sale:</span> Settle this gold sale directly against advance payment(s) already received from the selected sales party.
            </div>
          ) : (
            <div>
              <span className="font-semibold">Multi-Currency Sale:</span> Sale price and estimated profit are recorded in the customer&apos;s currency. The optional <span className="underline font-semibold">Home Price</span> tracks domestic (INR) value for reference only.
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Party Selector */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="label mb-0 flex items-center gap-1.5">
                <Users size={13} className="text-gold-600" />
                Sale Party *
              </label>
              <Link
                to="/parties"
                onClick={onClose}
                className="text-[11px] text-gold-700 hover:text-gold-800 font-medium underline underline-offset-2"
              >
                + Add party
              </Link>
            </div>

            {noSalesParties ? (
              <div className="p-3 rounded-xl border border-dashed border-amber-300 bg-amber-50 text-center">
                <p className="text-xs text-amber-800 font-medium">No sales parties found.</p>
                <Link
                  to="/parties"
                  onClick={onClose}
                  className="mt-1 inline-block text-xs text-gold-700 hover:text-gold-800 font-semibold underline"
                >
                  Go to Parties → Add Sales Party
                </Link>
              </div>
            ) : (
              <select className="input" {...register('party')} disabled={loadingParties}>
                <option value="">
                  {loadingParties ? 'Loading parties...' : '-- Select Sale Party --'}
                </option>
                {salesParties.length > 0 && (
                  <optgroup label="── Sale Parties (Customers)">
                    {salesParties.map((p) => (
                      <option key={p._id} value={p._id}>
                        {p.name} ({p.country || 'India'})
                      </option>
                    ))}
                  </optgroup>
                )}
                {exchangeParties.length > 0 && (
                  <optgroup label="── Exchange Parties">
                    {exchangeParties.map((p) => (
                      <option key={p._id} value={p._id}>
                        {p.name} ({p.country || 'India'}) [Exchange]
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            )}
            {errors.party && <p className="text-red-500 text-xs mt-1">{errors.party.message}</p>}

            {/* Available Advance Info */}
            {selectedPartyId && availableAdvances.length > 0 && (
              <div className="mt-2 p-2.5 rounded-xl bg-violet-50 border border-violet-200 text-xs flex items-center justify-between gap-2">
                <div>
                  <span className="text-violet-800 font-semibold">Advance Available: </span>
                  <span className="font-bold text-violet-950 tabular-nums">
                    {availableAdvances.map((b) => formatCurrency(b.advance, b.currency)).join(' | ')}
                  </span>
                </div>
                {!sale && !isAdvanceSale && (
                  <button
                    type="button"
                    onClick={() => setIsAdvanceSale(true)}
                    className="text-[11px] font-bold text-violet-700 underline hover:text-violet-900 shrink-0"
                  >
                    Use Advance
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Invoice Number */}
          <div>
            <label className="label">Invoice Number</label>
            <input type="text" className="input font-mono" {...register('invoiceNumber')} placeholder="INV-00123" />
            {errors.invoiceNumber && <p className="text-red-500 text-xs mt-1">{errors.invoiceNumber.message}</p>}
          </div>

          {/* Sale Date */}
          <div>
            <label className="label">Sale Date *</label>
            <input type="date" className="input" {...register('saleDate')} />
            {errors.saleDate && <p className="text-red-500 text-xs mt-1">{errors.saleDate.message}</p>}
          </div>

          {/* Quantity */}
          <div>
            <label className="label">Quantity</label>
            <input type="number" min="1" step="1" className="input" {...register('quantity')} />
            {errors.quantity && <p className="text-red-500 text-xs mt-1">{errors.quantity.message}</p>}
          </div>
        </div>

        {/* Product Details */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="label">Product Name *</label>
            <input
              type="text"
              className="input"
              placeholder="e.g. 22K Gold Polki Choker Necklace"
              {...register('productName')}
            />
            {errors.productName && <p className="text-red-500 text-xs mt-1">{errors.productName.message}</p>}
          </div>

          <div className="sm:col-span-2">
            <label className="label">Product Description / Specs</label>
            <textarea
              rows="2"
              className="input"
              placeholder="Purity: 22K, Gross Wt: 45.2g, Net Gold: 40.5g, Diamonds: 2.5ct"
              {...register('productDescription')}
            />
          </div>
        </div>

        {/* Price & Valuation */}
        <div className="p-4 rounded-xl bg-slate-50/90 border border-slate-200/80 space-y-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">Price &amp; Valuation</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Sale Price ({selectedCurrency}) *</label>
              <div className="flex gap-2">
                <select className="input w-24 sm:w-28 flex-shrink-0" {...register('foreignCurrency')}>
                  {CURRENCIES.filter(c => c !== 'INR').map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  placeholder="3000.00"
                  className="input font-semibold text-slate-900 flex-1 tabular-nums"
                  {...register('saleAmountForeign')}
                />
              </div>
              {errors.saleAmountForeign && <p className="text-red-500 text-xs mt-1">{errors.saleAmountForeign.message}</p>}
            </div>

            <div>
              <label className="label">Estimated Profit ({selectedCurrency})</label>
              <input
                type="number"
                step="0.01"
                placeholder="420.00"
                className="input font-semibold text-slate-900 tabular-nums"
                {...register('estimatedProfitForeign')}
              />
              {errors.estimatedProfitForeign && <p className="text-red-500 text-xs mt-1">{errors.estimatedProfitForeign.message}</p>}
            </div>

            {/* Advance Payment Settlement Box */}
            {!sale && isAdvanceSale && (
              <div className="sm:col-span-2 p-3.5 rounded-xl bg-violet-50/80 border border-violet-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-violet-900">Advance Payment Adjustment ({selectedCurrency})</span>
                  <span className="text-xs text-violet-700 tabular-nums">
                    Available: <strong>{formatCurrency(availableAdvanceInCurr, selectedCurrency)}</strong>
                  </span>
                </div>

                {!selectedPartyId ? (
                  <p className="text-xs text-violet-700 italic">Select a Sales Party above to check available advance balance.</p>
                ) : availableAdvanceInCurr <= 0.001 ? (
                  <div className="flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl p-2.5">
                    <AlertCircle size={15} className="flex-shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">No advance balance available in {selectedCurrency} for this party.</p>
                      <Link to="/payments" onClick={onClose} className="underline font-semibold text-red-800">
                        Go to Payments → Receive Payment to record advance first
                      </Link>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="flex-1 min-w-[160px]">
                        <label className="label text-xs text-violet-900">Advance to Apply ({selectedCurrency}) *</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          max={maxAllowedApply}
                          value={advanceAmountToApply}
                          onChange={(e) => setAdvanceAmountToApply(e.target.value)}
                          className="input font-bold text-violet-950 tabular-nums"
                        />
                      </div>
                      <div className="text-right text-xs pt-4 tabular-nums">
                        <span className="text-slate-500 block">Remaining Due:</span>
                        <span className="font-bold text-slate-900">
                          {formatCurrency(Math.max(0, saleAmountForeignVal - numericAdvanceApply), selectedCurrency)}
                        </span>
                      </div>
                    </div>
                    {numericAdvanceApply > maxAllowedApply + 0.01 && (
                      <p className="text-xs text-red-600 font-medium">
                        Cannot exceed {formatCurrency(maxAllowedApply, selectedCurrency)}.
                      </p>
                    )}
                  </>
                )}
              </div>
            )}

            <div className="sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="label mb-0">Home Price — Optional</label>
                <span className="text-[11px] text-slate-400">Domestic market value (INR or USD)</span>
              </div>
              <div className="flex gap-2">
                <select className="input w-24 sm:w-28 flex-shrink-0" {...register('homePriceCurrency')}>
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                </select>
                <div className="relative flex-1">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-medium text-sm">
                    {homePriceCurrency === 'USD' ? '$' : '₹'}
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="250000"
                    className="input pl-8 w-full tabular-nums"
                    {...register('saleAmountINR')}
                  />
                </div>
              </div>
              {errors.saleAmountINR && <p className="text-red-500 text-xs mt-1">{errors.saleAmountINR.message}</p>}
            </div>
          </div>
        </div>

        {/* Notes */}
        <div>
          <label className="label">Notes / Remarks</label>
          <textarea
            rows="2"
            className="input"
            placeholder="Custom design order, delivery due in 10 days"
            {...register('notes')}
          />
        </div>

        {/* Actions */}
        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
          <button type="button" onClick={onClose} className="btn-secondary" disabled={submitting}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || noSalesParties || advanceInvalid}
            className="btn-primary"
          >
            {submitting && <LoadingSpinner size="sm" />}
            {sale ? 'Update Invoice' : (isAdvanceSale ? 'Save Advance Payment Sale' : 'Save Sale Invoice')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
