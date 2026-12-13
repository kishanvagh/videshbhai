import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import toast from 'react-hot-toast';
import { Info } from 'lucide-react';
import { Link } from 'react-router-dom';
import Modal from '../../components/UI/Modal';
import LoadingSpinner from '../../components/UI/LoadingSpinner';
import { getParties } from '../../api/parties';
import { createExchange, updateExchange, getCurrencyBalances } from '../../api/exchanges';
import { CURRENCIES, formatCurrency, formatINR } from '../../utils/formatters';

const rateCutSchema = z.object({
  party: z.string().min(1, 'Please select an exchange party'),
  foreignCurrency: z.string().min(1, 'Please select foreign currency'),
  foreignAmountExchanged: z.coerce.number().positive('Amount must be greater than 0'),
  exchangeRate: z.coerce.number().positive('Rate must be greater than 0'),
  bankCharges: z.coerce.number().min(0, 'Fees must be 0 or more').default(0),
  netINRReceived: z.coerce.number().positive('Decided INR receivable must be greater than 0'),
  exchangeDate: z.string().min(1, 'Rate-cut date is required'),
  exchangePartyName: z.string().optional(),
  referenceNumber: z.string().optional(),
  notes: z.string().optional(),
});

export default function ExchangeForm({ isOpen, onClose, exchange, onSuccess }) {
  const [exchangeParties, setExchangeParties] = useState([]);
  const [allParties, setAllParties] = useState([]);
  const [balances, setBalances] = useState({});
  const [loadingParties, setLoadingParties] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(rateCutSchema),
    defaultValues: {
      party: '',
      foreignCurrency: 'USD',
      foreignAmountExchanged: '',
      exchangeRate: '',
      bankCharges: 0,
      netINRReceived: '',
      exchangeDate: new Date().toISOString().split('T')[0],
      exchangePartyName: '',
      referenceNumber: '',
      notes: '',
    },
  });

  const selectedCurrency = watch('foreignCurrency');
  const foreignAmount = parseFloat(watch('foreignAmountExchanged') || 0);
  const rate = parseFloat(watch('exchangeRate') || 0);
  const charges = parseFloat(watch('bankCharges') || 0);
  const netReceived = parseFloat(watch('netINRReceived') || 0);

  const calculatedGross = foreignAmount * rate;
  const calculatedNet = Math.max(0, calculatedGross - charges);
  const diffFromCalculated = netReceived ? netReceived - calculatedNet : 0;

  useEffect(() => {
    if (isOpen) {
      setLoadingParties(true);
      getParties({ limit: 200 })
        .then((res) => {
          const list = res.data.data?.parties || res.data.data || res.data || [];
          const arr = Array.isArray(list) ? list : [];
          setAllParties(arr);
          setExchangeParties(arr.filter((p) => p.partyType === 'exchange'));
        })
        .catch(() => {})
        .finally(() => setLoadingParties(false));

      getCurrencyBalances()
        .then((res) => {
          const data = res.data.data || res.data || {};
          const list = data.holdings || (Array.isArray(data) ? data : []);
          const map = {};
          if (Array.isArray(list)) {
            list.forEach((item) => {
              map[item.currency] = item.currentHolding ?? item.currentBalance ?? item.balance ?? 0;
            });
          }
          setBalances(map);
        })
        .catch(() => {});

      if (exchange) {
        reset({
          party: exchange.party?._id || exchange.party || '',
          foreignCurrency: exchange.foreignCurrency || 'USD',
          foreignAmountExchanged: exchange.foreignAmountExchanged ?? exchange.amount ?? '',
          exchangeRate: exchange.exchangeRate ?? exchange.rate ?? '',
          bankCharges: exchange.exchangeFee ?? exchange.bankCharges ?? 0,
          netINRReceived: exchange.netINRReceived ?? exchange.netINR ?? '',
          exchangeDate: exchange.exchangeDate ? new Date(exchange.exchangeDate).toISOString().split('T')[0] : '',
          exchangePartyName: exchange.exchangePartyName || '',
          referenceNumber: exchange.bankReference || exchange.referenceNumber || '',
          notes: exchange.notes || '',
        });
      } else {
        reset({
          party: '',
          foreignCurrency: 'USD',
          foreignAmountExchanged: '',
          exchangeRate: '',
          bankCharges: 0,
          netINRReceived: '',
          exchangeDate: new Date().toISOString().split('T')[0],
          exchangePartyName: '',
          referenceNumber: '',
          notes: '',
        });
      }
    }
  }, [isOpen, exchange, reset]);

  const handleAutoFillNet = () => {
    if (calculatedNet > 0) {
      setValue('netINRReceived', parseFloat(calculatedNet.toFixed(2)));
    }
  };

  const onSubmit = async (data) => {
    try {
      setSubmitting(true);
      const chosen = allParties.find((p) => p._id === data.party);
      const payload = {
        ...data,
        exchangeFee: parseFloat(data.bankCharges) || 0,
        bankReference: data.referenceNumber || '',
        exchangePartyName: chosen ? chosen.name : data.exchangePartyName,
      };

      if (exchange?._id) {
        await updateExchange(exchange._id, payload);
        toast.success('Rate-cut updated successfully');
      } else {
        await createExchange(payload);
        toast.success('Rate-cut finalized successfully');
      }
      onSuccess();
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save rate-cut');
    } finally {
      setSubmitting(false);
    }
  };

  const availableBalance = balances[selectedCurrency] ?? 0;
  const noExchangeParties = !loadingParties && exchangeParties.length === 0;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={exchange ? 'Edit Rate-Cut' : 'Finalize Rate-Cut'}
      size="md"
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {/* Info Banner */}
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 text-blue-900 text-xs">
          <Info size={16} className="text-blue-600 flex-shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Rate-Cut Only (No Transaction Yet):</span> This records the finalized exchange rate and agreed amounts. Neither currency nor INR moves now — both{' '}
            <span className="font-semibold">Currency Given Due</span> and <span className="font-semibold">INR Receive Due</span> will be tracked on the Exchange Party and settled via{' '}
            <span className="font-semibold">Payments</span>.
          </div>
        </div>

        {/* Currency Wallet Info */}
        <div className="p-3 bg-gold-50/70 border border-gold-200/80 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <span className="text-slate-500">Current {selectedCurrency} in Wallet: </span>
            <span className="font-bold text-slate-900 text-sm tabular-nums">
              {formatCurrency(availableBalance, selectedCurrency)}
            </span>
          </div>
          {foreignAmount > availableBalance && (
            <span className="text-amber-700 font-medium">Note: Above current wallet balance</span>
          )}
        </div>

        {/* Exchange Party Selector */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="label mb-0">Exchange Party *</label>
            <Link
              to="/parties"
              onClick={onClose}
              className="text-[11px] text-gold-700 hover:text-gold-800 font-medium underline underline-offset-2"
            >
              + Add Exchange Party
            </Link>
          </div>
          {noExchangeParties ? (
            <div className="p-3 rounded-xl border border-dashed border-amber-300 bg-amber-50 text-center">
              <p className="text-xs text-amber-800 font-medium">No exchange parties found.</p>
              <Link
                to="/parties"
                onClick={onClose}
                className="mt-1 inline-block text-xs text-gold-700 hover:text-gold-800 font-semibold underline"
              >
                Go to Parties → Add Exchange Party
              </Link>
            </div>
          ) : (
            <select
              className="input text-xs font-semibold"
              disabled={loadingParties}
              {...register('party', {
                onChange: (e) => {
                  const chosen = allParties.find((p) => p._id === e.target.value);
                  setValue('exchangePartyName', chosen ? chosen.name : '');
                },
              })}
            >
              <option value="">{loadingParties ? 'Loading...' : '-- Select Exchange Party --'}</option>
              {exchangeParties.map((p) => (
                <option key={p._id} value={p._id}>{p.name}</option>
              ))}
            </select>
          )}
          {errors.party && <p className="text-red-500 text-xs mt-1">{errors.party.message}</p>}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Currency */}
          <div>
            <label className="label">Foreign Currency *</label>
            <select className="input" {...register('foreignCurrency')}>
              {CURRENCIES.filter((c) => c !== 'INR').map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            {errors.foreignCurrency && <p className="text-red-500 text-xs mt-1">{errors.foreignCurrency.message}</p>}
          </div>

          {/* Rate-Cut Date */}
          <div>
            <label className="label">Rate-Cut Date *</label>
            <input type="date" className="input" {...register('exchangeDate')} />
            {errors.exchangeDate && <p className="text-red-500 text-xs mt-1">{errors.exchangeDate.message}</p>}
          </div>

          {/* Currency Amount Decided */}
          <div>
            <label className="label">Currency Amount Decided ({selectedCurrency}) *</label>
            <input
              type="number"
              step="0.01"
              placeholder="1000.00"
              className="input font-semibold tabular-nums"
              {...register('foreignAmountExchanged')}
              onChange={(e) => {
                register('foreignAmountExchanged').onChange(e);
                const amt = parseFloat(e.target.value) || 0;
                const r = parseFloat(watch('exchangeRate')) || 0;
                const ch = parseFloat(watch('bankCharges')) || 0;
                if (amt > 0 && r > 0) {
                  setValue('netINRReceived', parseFloat(Math.max(0, amt * r - ch).toFixed(2)));
                }
              }}
            />
            {errors.foreignAmountExchanged && (
              <p className="text-red-500 text-xs mt-1">{errors.foreignAmountExchanged.message}</p>
            )}
          </div>

          {/* Finalized Rate */}
          <div>
            <label className="label">Finalized Rate (₹ per 1 {selectedCurrency}) *</label>
            <input
              type="number"
              step="0.0001"
              placeholder="83.50"
              className="input font-semibold tabular-nums"
              {...register('exchangeRate')}
              onChange={(e) => {
                register('exchangeRate').onChange(e);
                const r = parseFloat(e.target.value) || 0;
                const amt = parseFloat(watch('foreignAmountExchanged')) || 0;
                const ch = parseFloat(watch('bankCharges')) || 0;
                if (amt > 0 && r > 0) {
                  setValue('netINRReceived', parseFloat(Math.max(0, amt * r - ch).toFixed(2)));
                }
              }}
            />
            {errors.exchangeRate && <p className="text-red-500 text-xs mt-1">{errors.exchangeRate.message}</p>}
          </div>

          {/* Fees / Charges */}
          <div>
            <label className="label">Charges / Fees (₹)</label>
            <input
              type="number"
              step="0.01"
              placeholder="0.00"
              className="input tabular-nums"
              {...register('bankCharges')}
              onChange={(e) => {
                register('bankCharges').onChange(e);
                const ch = parseFloat(e.target.value) || 0;
                const amt = parseFloat(watch('foreignAmountExchanged')) || 0;
                const r = parseFloat(watch('exchangeRate')) || 0;
                if (amt > 0 && r > 0) {
                  setValue('netINRReceived', parseFloat(Math.max(0, amt * r - ch).toFixed(2)));
                }
              }}
            />
            {errors.bankCharges && <p className="text-red-500 text-xs mt-1">{errors.bankCharges.message}</p>}
          </div>

          {/* Decided Net INR Receivable */}
          <div>
            <div className="flex justify-between items-center mb-1.5">
              <label className="label mb-0">INR Receive Due (₹) *</label>
              {calculatedNet > 0 && (
                <button
                  type="button"
                  onClick={handleAutoFillNet}
                  className="text-[11px] text-gold-700 hover:underline font-semibold"
                >
                  Recalculate
                </button>
              )}
            </div>
            <input
              type="number"
              step="0.01"
              placeholder="83500.00"
              className="input font-bold text-slate-900 tabular-nums"
              {...register('netINRReceived')}
            />
            {errors.netINRReceived && <p className="text-red-500 text-xs mt-1">{errors.netINRReceived.message}</p>}
          </div>
        </div>

        {/* Calculation Preview */}
        {foreignAmount > 0 && rate > 0 && (
          <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200/80 text-xs space-y-1.5 tabular-nums">
            <div className="flex justify-between">
              <span className="text-slate-500">Currency Given Due (to Exchange Party):</span>
              <span className="font-bold text-amber-700">{formatCurrency(foreignAmount, selectedCurrency)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Gross INR ({foreignAmount} × ₹{rate}):</span>
              <span className="font-semibold text-slate-800">{formatINR(calculatedGross)}</span>
            </div>
            {charges > 0 && (
              <div className="flex justify-between">
                <span className="text-slate-500">Less Charges:</span>
                <span className="font-semibold text-red-600">-{formatINR(charges)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-slate-200 pt-2 font-bold">
              <span className="text-slate-900">INR Receive Due (from Exchange Party):</span>
              <span className="text-emerald-700">{formatINR(netReceived || calculatedNet)}</span>
            </div>
            {diffFromCalculated !== 0 && netReceived > 0 && (
              <p className="text-[11px] text-amber-700 pt-1">
                Note: Custom INR differs from calculation by {formatINR(diffFromCalculated)}.
              </p>
            )}
          </div>
        )}

        <div>
          <label className="label">Reference / Deal ID</label>
          <input
            type="text"
            placeholder="e.g. RC-2026-01"
            className="input text-xs font-mono"
            {...register('referenceNumber')}
          />
        </div>

        <div>
          <label className="label">Notes / Remarks</label>
          <textarea
            rows="2"
            placeholder="Rate finalized with exchange party"
            className="input text-xs"
            {...register('notes')}
          />
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
          <button type="button" onClick={onClose} className="btn-secondary" disabled={submitting}>
            Cancel
          </button>
          <button type="submit" disabled={submitting || noExchangeParties} className="btn-primary">
            {submitting && <LoadingSpinner size="sm" />}
            {exchange ? 'Update Rate-Cut' : 'Save Rate-Cut'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
