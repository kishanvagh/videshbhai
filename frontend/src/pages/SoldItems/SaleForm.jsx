import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import toast from 'react-hot-toast';
import { Info, Users, ArrowLeftRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import Modal from '../../components/UI/Modal';
import LoadingSpinner from '../../components/UI/LoadingSpinner';
import { getParties, getPartyBalances } from '../../api/parties';
import { createSale, updateSale } from '../../api/sales';
import { CURRENCIES, formatCurrency } from '../../utils/formatters';

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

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
});

export default function SaleForm({ isOpen, onClose, sale, onSuccess }) {
  const [salesParties, setSalesParties] = useState([]);
  const [exchangeParties, setExchangeParties] = useState([]);
  const [loadingParties, setLoadingParties] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [partyBalances, setPartyBalances] = useState([]);
  const [crossCreditInputs, setCrossCreditInputs] = useState({});

  const {
    register,
    handleSubmit,
    reset,
    watch,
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
    },
  });

  const selectedPartyId = watch('party');
  const selectedCurrency = watch('foreignCurrency');
  const homePriceCurrency = watch('homePriceCurrency');
  const saleAmountVal = parseFloat(watch('saleAmountForeign') || 0);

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
      setPartyBalances([]);
      setCrossCreditInputs({});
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
        });
      }
    }
  }, [isOpen, sale, reset]);

  useEffect(() => {
    setCrossCreditInputs({});
  }, [selectedPartyId, selectedCurrency]);

  useEffect(() => {
    if (!isOpen || !selectedPartyId || sale) {
      setPartyBalances([]);
      return;
    }
    getPartyBalances(selectedPartyId)
      .then((res) => {
        const list = res.data?.data?.balances || res.data?.balances || [];
        setPartyBalances(Array.isArray(list) ? list : []);
      })
      .catch(() => setPartyBalances([]));
  }, [isOpen, selectedPartyId, sale]);

  const toGiveCredits = partyBalances.filter((b) => (b.advance || 0) > 0.01 || (b.payableDue || 0) > 0.01);
  const sameCurrAdvance = partyBalances.find((b) => b.currency === selectedCurrency)?.advance || 0;
  const otherCurrCredits = partyBalances.filter(
    (b) => b.currency !== selectedCurrency && (b.advance || 0) > 0.01
  );

  // Compute cross-currency settlement totals
  const crossRows = otherCurrCredits.map((b) => {
    const inp = crossCreditInputs[b.currency] || {};
    const amt = parseFloat(inp.amount) || 0;
    const rate = parseFloat(inp.rate) || 0;
    const settled = amt > 0 && rate > 0 ? round2(amt * rate) : 0;
    return {
      currency: b.currency,
      available: b.advance || 0,
      amount: amt,
      rate,
      settled,
      exceedsAvail: amt > (b.advance || 0) + 0.01,
      missingRate: amt > 0 && rate <= 0,
    };
  });

  const totalCrossSettled = round2(crossRows.reduce((s, r) => s + r.settled, 0));
  const sameCurrAutoApplied = !sale && saleAmountVal > 0 && sameCurrAdvance > 0
    ? round2(Math.min(Math.max(0, saleAmountVal - totalCrossSettled), sameCurrAdvance))
    : 0;
  const totalCreditSettled = round2(totalCrossSettled + sameCurrAutoApplied);
  const remainingInvoiceDue = saleAmountVal > 0 ? Math.max(0, round2(saleAmountVal - totalCreditSettled)) : 0;

  const crossInvalid = !sale && (
    (saleAmountVal > 0 && totalCrossSettled > saleAmountVal + 0.01) ||
    crossRows.some((r) => r.exceedsAvail || r.missingRate)
  );

  const handleCrossRateChange = (curr, avail, newRateStr) => {
    const r = parseFloat(newRateStr) || 0;
    const otherSettled = crossRows
      .filter((x) => x.currency !== curr)
      .reduce((s, x) => s + x.settled, 0);
    const remainingNeeded = Math.max(0, (saleAmountVal || 0) - otherSettled);

    setCrossCreditInputs((prev) => {
      const existingAmt = parseFloat(prev[curr]?.amount) || 0;
      let nextAmtStr = prev[curr]?.amount ?? '';
      if (r > 0 && remainingNeeded > 0 && (!prev[curr]?.manualAmt || existingAmt === 0)) {
        nextAmtStr = String(round2(Math.min(avail, remainingNeeded / r)));
      }
      return {
        ...prev,
        [curr]: { ...(prev[curr] || {}), rate: newRateStr, amount: nextAmtStr },
      };
    });
  };

  const handleCrossAmountChange = (curr, newAmtStr) => {
    setCrossCreditInputs((prev) => ({
      ...prev,
      [curr]: { ...(prev[curr] || {}), amount: newAmtStr, manualAmt: true },
    }));
  };

  const onSubmit = async (data) => {
    try {
      setSubmitting(true);
      if (sale?._id) {
        await updateSale(sale._id, data);
        toast.success('Sale invoice updated successfully');
      } else {
        const crossCurrencyCredits = crossRows
          .filter((r) => r.amount > 0 && r.rate > 0)
          .map((r) => ({
            currency: r.currency,
            amountToApply: round2(r.amount),
            exchangeRate: r.rate,
          }));
        await createSale({
          ...data,
          ...(crossCurrencyCredits.length > 0 ? { crossCurrencyCredits } : {}),
        });
        toast.success('Sale recorded successfully');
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
      title={sale ? 'Edit Sale Invoice' : 'Record New Jewelry Sale'}
      size="lg"
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {/* Note Banner */}
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl border text-xs bg-amber-50/70 border-amber-200 text-amber-900">
          <Info size={16} className="flex-shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Multi-Currency Sale:</span> Sale price and estimated profit are recorded in the customer&apos;s currency. The optional <span className="underline font-semibold">Home Price</span> tracks domestic (INR) value for reference only.
          </div>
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

            {/* Existing Credit / To Give Info */}
            {!sale && selectedPartyId && toGiveCredits.length > 0 && (
              <div className="mt-2 p-2.5 rounded-xl bg-violet-50 border border-violet-200 text-xs">
                <span className="text-violet-800 font-semibold">Credit Available (To Give): </span>
                <span className="font-bold text-violet-950 tabular-nums">
                  {toGiveCredits
                    .map((b) => formatCurrency((b.advance || 0) + (b.payableDue || 0), b.currency))
                    .join(' | ')}
                </span>
                {sameCurrAdvance > 0.01 && (
                  <p className="text-[11px] text-violet-700 mt-0.5">
                    Existing {selectedCurrency} credit will automatically offset this sale.
                  </p>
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

            {/* Cross-Currency Credit Adjustment (e.g. existing GBP/EUR/INR credit against USD sale) */}
            {!sale && otherCurrCredits.length > 0 && (
              <div className="sm:col-span-2 p-3.5 rounded-xl bg-violet-50/70 border border-violet-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-violet-950 flex items-center gap-1.5">
                    <ArrowLeftRight size={14} className="text-violet-700" />
                    Adjust Existing Credit Against This {selectedCurrency} Sale (Any Currency)
                  </span>
                  {saleAmountVal > 0 && totalCreditSettled > 0 && (
                    <span className="text-xs font-semibold text-slate-800 tabular-nums">
                      Remaining Due: <span className={remainingInvoiceDue > 0.01 ? 'text-amber-700' : 'text-emerald-700'}>{formatCurrency(remainingInvoiceDue, selectedCurrency)}</span>
                    </span>
                  )}
                </div>

                {crossRows.map((r) => {
                  const inp = crossCreditInputs[r.currency] || {};
                  const remCredit = Math.max(0, round2(r.available - r.amount));
                  return (
                    <div key={r.currency} className="p-3 rounded-xl bg-white border border-violet-100 space-y-2 text-xs tabular-nums">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800">
                          {r.currency} Credit Available:{' '}
                          <span className="text-violet-700 font-bold">{formatCurrency(r.available, r.currency)}</span>
                        </span>
                        {(inp.amount || inp.rate) && (
                          <button
                            type="button"
                            onClick={() => setCrossCreditInputs((prev) => ({ ...prev, [r.currency]: { amount: '', rate: '' } }))}
                            className="text-[11px] font-semibold text-slate-500 hover:text-red-600 underline"
                          >
                            Clear
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="text-[10px] font-semibold uppercase text-slate-500 block mb-1">
                            Exchange Rate (1 {r.currency} = ? {selectedCurrency})
                          </label>
                          <input
                            type="number"
                            step="0.0001"
                            min="0"
                            placeholder="e.g. 1.25"
                            value={inp.rate || ''}
                            onChange={(e) => handleCrossRateChange(r.currency, r.available, e.target.value)}
                            className="input text-xs py-1.5 font-semibold tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold uppercase text-slate-500 block mb-1">
                            Apply Credit ({r.currency})
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            max={r.available}
                            placeholder="0.00"
                            value={inp.amount || ''}
                            onChange={(e) => handleCrossAmountChange(r.currency, e.target.value)}
                            className="input text-xs py-1.5 font-semibold tabular-nums"
                          />
                        </div>
                      </div>

                      {r.amount > 0 && r.rate > 0 && (
                        <p className="text-[11px] text-emerald-700 font-medium">
                          {formatCurrency(r.amount, r.currency)} @ {r.rate} → settles{' '}
                          <strong>{formatCurrency(r.settled, selectedCurrency)}</strong> | Remaining {r.currency} Credit (To Give):{' '}
                          <strong>{formatCurrency(remCredit, r.currency)}</strong>
                        </p>
                      )}
                      {r.exceedsAvail && (
                        <p className="text-[11px] text-red-600 font-medium">
                          Exceeds available {r.currency} credit ({formatCurrency(r.available, r.currency)}).
                        </p>
                      )}
                      {r.missingRate && (
                        <p className="text-[11px] text-amber-700 font-medium">
                          Enter rate (1 {r.currency} = ? {selectedCurrency}) to convert and apply this {r.currency} credit.
                        </p>
                      )}
                    </div>
                  );
                })}

                {saleAmountVal > 0 && totalCrossSettled > saleAmountVal + 0.01 && (
                  <p className="text-xs text-red-600 font-semibold">
                    Total adjusted credit ({formatCurrency(totalCrossSettled, selectedCurrency)}) cannot exceed sale price ({formatCurrency(saleAmountVal, selectedCurrency)}).
                  </p>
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

        {/* Actions */}
        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
          <button type="button" onClick={onClose} className="btn-secondary" disabled={submitting}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || noSalesParties || crossInvalid}
            className="btn-primary"
          >
            {submitting && <LoadingSpinner size="sm" />}
            {sale ? 'Update Invoice' : 'Save Sale Invoice'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
