import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import toast from 'react-hot-toast';
import { ArrowDownLeft, ArrowUpRight, AlertCircle, Info, Plus, Trash2 } from 'lucide-react';
import Modal from '../../components/UI/Modal';
import LoadingSpinner from '../../components/UI/LoadingSpinner';
import { getParties, getParty, getPartyBalances } from '../../api/parties';
import { createPayment, getOutstandingByParty } from '../../api/payments';
import { getCurrencyBalances, getExchanges } from '../../api/exchanges';
import { CURRENCIES, formatCurrency, formatINR } from '../../utils/formatters';

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

const paymentSchema = z.object({
  party: z.string().min(1, 'Please select a party'),
  paymentDate: z.string().min(1, 'Payment date is required'),
  amountReceived: z.coerce.number().positive('Amount must be greater than 0'),
  currency: z.string().min(1, 'Please select currency'),
});

export default function PaymentForm({
  isOpen,
  onClose,
  onSuccess,
  initialPartyId = '',
  initialCurrency = '',
  initialSaleId = '',
  initialDirection = 'receive',
}) {
  const [direction, setDirection] = useState(initialDirection || 'receive');
  const [parties, setParties] = useState([]);
  const [loadingParties, setLoadingParties] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Sales-party states
  const [partyOutstanding, setPartyOutstanding] = useState(null);
  const [invoices, setInvoices] = useState([]);
  const [targetCurrency, setTargetCurrency] = useState('');
  const [exchangeRateInput, setExchangeRateInput] = useState('');
  const [pinnedInvoice, setPinnedInvoice] = useState(null);
  const [extraPayments, setExtraPayments] = useState([]); // [{ currency, amount, targetCurrency, rate }]

  // Exchange-party dues & wallet holdings
  const [exchangeDues, setExchangeDues] = useState(null);
  const [walletBalances, setWalletBalances] = useState({});
  const [partyRateCuts, setPartyRateCuts] = useState([]);
  const [isRateCutReturn, setIsRateCutReturn] = useState(false);
  const [selectedRateCutId, setSelectedRateCutId] = useState('');
  const [inrReductionInput, setInrReductionInput] = useState('');
  const [inrReceivedWithReturn, setInrReceivedWithReturn] = useState('');

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(paymentSchema),
      defaultValues: {
        party: initialPartyId || '',
        paymentDate: new Date().toISOString().split('T')[0],
        amountReceived: '',
        currency: initialCurrency || 'USD',
      },
    });

  // Load parties and wallet balances on open
  useEffect(() => {
    if (isOpen) {
      setDirection(initialDirection || 'receive');
      setLoadingParties(true);
      getParties({ limit: 200 })
        .then((res) => {
          const list = res.data.data?.parties || res.data.data || res.data || [];
          setParties(Array.isArray(list) ? list : []);
        })
        .catch(() => toast.error('Failed to load parties'))
        .finally(() => setLoadingParties(false));

      getCurrencyBalances()
        .then((res) => {
          const data = res.data.data || res.data || {};
          const list = data.wallet || data.holdings || [];
          const map = {};
          if (Array.isArray(list)) {
            list.forEach((item) => {
              map[item.currency] = item.currentHolding ?? item.currentBalance ?? item.balance ?? 0;
            });
          }
          setWalletBalances(map);
        })
        .catch(() => {});

      reset({
        party: initialPartyId || '',
        paymentDate: new Date().toISOString().split('T')[0],
        amountReceived: '',
        currency: initialCurrency || (initialDirection === 'receive' ? 'USD' : 'USD'),
      });
      setPinnedInvoice(null);
      setExchangeRateInput('');
      setExchangeDues(null);
      setExtraPayments([]);
      setPartyRateCuts([]);
      setIsRateCutReturn(false);
      setSelectedRateCutId('');
      setInrReductionInput('');
      setInrReceivedWithReturn('');
    }
  }, [isOpen, initialPartyId, initialCurrency, initialDirection, reset]);

  const selectedPartyId = watch('party');
  const payCurrency = watch('currency');
  const amountVal = parseFloat(watch('amountReceived') || 0);

  const selectedPartyObj = parties.find((p) => p._id === selectedPartyId) || null;
  const isExchangeParty = selectedPartyObj?.partyType === 'exchange';

  // Set sensible default currency when party or direction changes without locking other currencies
  useEffect(() => {
    if (!isOpen || !selectedPartyObj) return;
    if (direction === 'receive' && isExchangeParty) {
      if (initialCurrency) {
        setValue('currency', initialCurrency);
      } else if (!payCurrency) {
        setValue('currency', 'INR');
      }
    } else if (direction === 'give' && isExchangeParty) {
      if (payCurrency === 'INR' || !payCurrency) {
        const pref = selectedPartyObj.preferredCurrency && selectedPartyObj.preferredCurrency !== 'INR'
          ? selectedPartyObj.preferredCurrency
          : 'USD';
        setValue('currency', pref);
      }
    } else if (!initialCurrency && selectedPartyObj.preferredCurrency) {
      if (direction === 'receive' && !isExchangeParty) {
        setValue('currency', selectedPartyObj.preferredCurrency === 'INR' ? 'USD' : selectedPartyObj.preferredCurrency);
      }
    }
  }, [isOpen, direction, selectedPartyId, isExchangeParty]); // eslint-disable-line

  // Load party-specific balances / dues / invoices
  useEffect(() => {
    if (!isOpen) return;
    if (!selectedPartyId) {
      setPartyOutstanding(null);
      setInvoices([]);
      setPinnedInvoice(null);
      setExchangeDues(null);
      return;
    }

    if (isExchangeParty) {
      setPartyOutstanding(null);
      setInvoices([]);
      setPinnedInvoice(null);
      getParty(selectedPartyId)
        .then((res) => {
          const dues = res.data?.data?.exchangeDues || null;
          setExchangeDues(dues);
          if (direction === 'give' && dues?.currencyGivenDue?.length > 0 && !initialCurrency) {
            const firstWithDue = dues.currencyGivenDue.find((d) => d.due > 0.01) || dues.currencyGivenDue[0];
            if (firstWithDue?.currency) {
              setValue('currency', firstWithDue.currency);
            }
          }
        })
        .catch(() => setExchangeDues(null));

      if (direction === 'receive') {
        getExchanges({ party: selectedPartyId, isReversed: false, limit: 100 })
          .then((res) => {
            const list = res.data?.data?.exchanges || res.data?.exchanges || res.data?.data || [];
            setPartyRateCuts(Array.isArray(list) ? list.filter((rc) => !rc.isReversed) : []);
          })
          .catch(() => setPartyRateCuts([]));
      } else {
        setPartyRateCuts([]);
      }
    } else {
      setExchangeDues(null);
      setPartyRateCuts([]);
      getPartyBalances(selectedPartyId)
        .then((res) => {
          const balances = res.data?.data?.balances || res.data?.balances || [];
          setPartyOutstanding(balances);
          if (direction === 'give' && !initialCurrency) {
            const giveableBal = balances.find((b) => (b.advance || 0) > 0.01 || (b.payableDue || 0) > 0.01);
            if (giveableBal) setValue('currency', giveableBal.currency);
          }
        })
        .catch(() => setPartyOutstanding(null));

      if (direction === 'receive') {
        getOutstandingByParty(selectedPartyId)
          .then((res) => {
            const list = res.data?.data || res.data || [];
            const flat = (Array.isArray(list) ? list : []).map((inv) => {
              const sale = inv.sale && typeof inv.sale === 'object' ? inv.sale : inv || {};
              const out = inv.outstanding && typeof inv.outstanding === 'object' ? inv.outstanding : {};
              const isForeign = sale.foreignCurrency && sale.foreignCurrency !== 'INR' && (parseFloat(sale.saleAmountForeign || 0) > 0 || Boolean(sale.isOpeningBalance));
              const currency = isForeign ? sale.foreignCurrency : 'INR';
              const outstanding = parseFloat(isForeign ? (out.outstandingForeign ?? 0) : (out.outstandingINR ?? 0)) || 0;
              return {
                _id: sale._id || sale.id || inv._id || inv.id,
                invoiceNumber: sale.invoiceNumber || '',
                saleDate: sale.saleDate,
                currency,
                outstanding,
                isOpeningBalance: Boolean(sale.isOpeningBalance),
              };
            });
            const filtered = flat.filter((i) => i._id && i.outstanding > 0);
            setInvoices(filtered);

            if (initialSaleId) {
              const pinned = filtered.find((i) => String(i._id) === String(initialSaleId));
              setPinnedInvoice(pinned || null);
            } else {
              setPinnedInvoice(null);
            }
          })
          .catch(() => setInvoices([]));
      } else {
        setInvoices([]);
        setPinnedInvoice(null);
      }
    }
  }, [isOpen, selectedPartyId, isExchangeParty, direction, initialSaleId]); // eslint-disable-line

  // Sync Rate-Cut Return selector & default INR reduction for exchange party foreign-currency returns
  useEffect(() => {
    if (!isExchangeParty || direction !== 'receive' || !payCurrency || payCurrency === 'INR') {
      setIsRateCutReturn(false);
      setSelectedRateCutId('');
      setInrReductionInput('');
      return;
    }

    const matching = partyRateCuts.filter((rc) => rc.foreignCurrency === payCurrency);
    const currEntry = exchangeDues?.currencyGivenDue?.find((d) => d.currency === payCurrency);
    const hasExcessOnly = (currEntry?.excessGiven || 0) > 0.01 && (exchangeDues?.inrReceiveDue?.dueINR || 0) <= 0.01;

    if (matching.length > 0) {
      const stillValid = matching.some((rc) => String(rc._id) === String(selectedRateCutId));
      const nextId = stillValid ? selectedRateCutId : matching[0]._id;
      if (!stillValid) setSelectedRateCutId(nextId);
      setIsRateCutReturn(!hasExcessOnly);
    } else {
      setSelectedRateCutId('');
      setIsRateCutReturn(false);
    }
  }, [isExchangeParty, direction, payCurrency, selectedPartyId, partyRateCuts, exchangeDues]); // eslint-disable-line

  useEffect(() => {
    if (!isRateCutReturn || !isExchangeParty || direction !== 'receive' || payCurrency === 'INR') return;
    const rc = partyRateCuts.find((r) => String(r._id) === String(selectedRateCutId));
    if (rc && amountVal > 0 && (rc.exchangeRate || 0) > 0) {
      setInrReductionInput(String(round2(amountVal * rc.exchangeRate)));
    } else if (rc && amountVal <= 0) {
      setInrReductionInput('');
    }
  }, [isRateCutReturn, selectedRateCutId, amountVal, payCurrency, partyRateCuts, isExchangeParty, direction]);

  const otherCurrencies = [...new Set(
    invoices.filter((i) => i.currency !== payCurrency && i.outstanding > 0).map((i) => i.currency)
  )];
  const sameCurrencyInvoices = invoices.filter((i) => i.currency === payCurrency && i.outstanding > 0);
  const noPinnedOrSameCurrency = !pinnedInvoice || pinnedInvoice.currency !== payCurrency;
  const crossAvailable = direction === 'receive' && !isExchangeParty && otherCurrencies.length > 0 && sameCurrencyInvoices.length === 0 && noPinnedOrSameCurrency;

  useEffect(() => {
    const otherTotals = {};
    invoices.forEach((i) => {
      if (i.currency !== payCurrency && i.outstanding > 0) {
        otherTotals[i.currency] = (otherTotals[i.currency] || 0) + i.outstanding;
      }
    });
    const opts = Object.keys(otherTotals);
    if (opts.length === 0) return;
    if (!targetCurrency || !opts.includes(targetCurrency)) {
      const best = opts.slice().sort((a, b) => (otherTotals[b] || 0) - (otherTotals[a] || 0))[0];
      setTargetCurrency(best);
    }
  }, [invoices, payCurrency]); // eslint-disable-line

  const walletAvailable = walletBalances[payCurrency] ?? 0;
  const salesCurrBal = !isExchangeParty && partyOutstanding
    ? partyOutstanding.find((b) => b.currency === payCurrency)
    : null;
  const salesPartyAdvanceInCurr = salesCurrBal?.advance || 0;
  const salesPartyPayableInCurr = salesCurrBal?.payableDue || 0;
  const salesPartyGiveableInCurr = round2(salesPartyAdvanceInCurr + salesPartyPayableInCurr);
  const salesPartyAnyGiveable = !isExchangeParty && partyOutstanding
    ? partyOutstanding.filter((b) => (b.advance || 0) > 0.01 || (b.payableDue || 0) > 0.01)
    : [];

  const buildAllocationsForLine = (simInvoices, lineCurr, lineAmt, lineTargetCurr, lineRate, pinnedId) => {
    const allocations = [];
    const openingBalanceAllocations = [];
    if (lineAmt <= 0) return { allocations, openingBalanceAllocations };

    const pushAlloc = (inv, amt, isCross = false, rate = null, settledAmt = null) => {
      if (inv.isOpeningBalance) {
        openingBalanceAllocations.push({
          openingBalance: inv._id,
          allocatedAmount: amt,
          currency: inv.currency,
          isCrossCurrency: isCross,
          ...(rate ? { exchangeRateUsed: rate } : {}),
          ...(settledAmt != null ? { settlementAmountInOBCurrency: settledAmt } : {}),
        });
      } else {
        allocations.push({
          sale: inv._id,
          allocatedAmount: amt,
          ...(isCross ? { isCrossCurrency: true, exchangeRateUsed: rate, settlementAmountInSaleCurrency: settledAmt } : {}),
        });
      }
    };

    if (pinnedId) {
      const inv = simInvoices.find((i) => String(i._id) === String(pinnedId));
      if (!inv || inv.outstanding <= 0.001) return { allocations, openingBalanceAllocations };
      if (inv.currency === lineCurr) {
        const alloc = round2(Math.min(inv.outstanding, lineAmt));
        if (alloc > 0) {
          pushAlloc(inv, alloc);
          inv.outstanding = round2(Math.max(0, inv.outstanding - alloc));
        }
      } else if (lineRate > 0) {
        const settledInInvCurr = round2(lineAmt * lineRate);
        const alloc = round2(Math.min(inv.outstanding, settledInInvCurr));
        if (alloc > 0) {
          pushAlloc(inv, round2(alloc / lineRate), true, lineRate, alloc);
          inv.outstanding = round2(Math.max(0, inv.outstanding - alloc));
        }
      }
      return { allocations, openingBalanceAllocations };
    }

    const sameCurr = simInvoices
      .filter((i) => i.currency === lineCurr && i.outstanding > 0.001)
      .sort((a, b) => new Date(a.saleDate) - new Date(b.saleDate));

    if (sameCurr.length > 0 && (!lineTargetCurr || lineTargetCurr === lineCurr)) {
      let rem = lineAmt;
      for (const inv of sameCurr) {
        if (rem <= 0.001) break;
        const alloc = round2(Math.min(inv.outstanding, rem));
        if (alloc > 0.001) {
          pushAlloc(inv, alloc);
          inv.outstanding = round2(Math.max(0, inv.outstanding - alloc));
          rem = round2(Math.max(0, rem - alloc));
        }
      }
      return { allocations, openingBalanceAllocations };
    }

    if (lineTargetCurr && lineTargetCurr !== lineCurr && lineRate > 0) {
      const targetInvs = simInvoices
        .filter((i) => i.currency === lineTargetCurr && i.outstanding > 0.001)
        .sort((a, b) => new Date(a.saleDate) - new Date(b.saleDate));
      let remainingSettlement = lineAmt * lineRate;
      for (const inv of targetInvs) {
        if (remainingSettlement <= 0.001) break;
        const settled = Math.min(inv.outstanding, remainingSettlement);
        if (settled <= 0.001) continue;
        pushAlloc(inv, round2(settled / lineRate), true, lineRate, round2(settled));
        inv.outstanding = round2(Math.max(0, inv.outstanding - settled));
        remainingSettlement -= settled;
      }
      const totalAll = [...allocations, ...openingBalanceAllocations].reduce((s, a) => s + a.allocatedAmount, 0);
      if (totalAll > lineAmt + 0.0001) {
        const diff = totalAll - lineAmt;
        const last = openingBalanceAllocations.length > 0 && allocations.length === 0
          ? openingBalanceAllocations[openingBalanceAllocations.length - 1]
          : allocations[allocations.length - 1];
        if (last) last.allocatedAmount = round2(Math.max(0, last.allocatedAmount - diff));
      }
    }

    return { allocations, openingBalanceAllocations };
  };

  const onSubmit = async (data) => {
    try {
      setSubmitting(true);
      const numericAmount = parseFloat(data.amountReceived) || 0;
      const rate = parseFloat(exchangeRateInput) || 0;

      const activeExtras = (direction === 'receive' && !isExchangeParty)
        ? extraPayments.filter((ep) => parseFloat(ep.amount) > 0)
        : [];

      const simInvoices = invoices.map((inv) => ({ ...inv }));
      let primaryRes = { allocations: [], openingBalanceAllocations: [] };

      if (direction === 'receive' && !isExchangeParty) {
        const primaryTarget = pinnedInvoice
          ? pinnedInvoice.currency
          : (crossAvailable && targetCurrency && targetCurrency !== data.currency ? targetCurrency : data.currency);
        primaryRes = buildAllocationsForLine(
          simInvoices,
          data.currency,
          numericAmount,
          primaryTarget,
          rate,
          pinnedInvoice?._id
        );
      }

      const resolvedCurrency = data.currency || ((direction === 'receive' && isExchangeParty) ? 'INR' : 'USD');
      const usingRateCutReturn = direction === 'receive' && isExchangeParty && resolvedCurrency !== 'INR' && isRateCutReturn;
      const inrReductionVal = usingRateCutReturn ? round2(parseFloat(inrReductionInput) || 0) : 0;
      const pairedInrVal = usingRateCutReturn ? round2(parseFloat(inrReceivedWithReturn) || 0) : 0;

      const payload = {
        ...data,
        currency: resolvedCurrency,
        paymentMethod: 'bank_transfer',
        direction,
        isAdvance: false,
        allocations: primaryRes.allocations,
        openingBalanceAllocations: primaryRes.openingBalanceAllocations,
        ...(usingRateCutReturn ? {
          rateCutReturn: {
            isRateCutReturn: true,
            exchange: selectedRateCutId || undefined,
            inrReduction: inrReductionVal,
          },
        } : {}),
      };
      await createPayment(payload);

      if (usingRateCutReturn && pairedInrVal > 0) {
        await createPayment({
          party: data.party,
          paymentDate: data.paymentDate,
          amountReceived: pairedInrVal,
          currency: 'INR',
          paymentMethod: 'bank_transfer',
          direction: 'receive',
        });
      }

      for (const ep of activeExtras) {
        const epAmt = parseFloat(ep.amount) || 0;
        const epRate = parseFloat(ep.rate) || 0;
        const epTarget = pinnedInvoice ? pinnedInvoice.currency : (ep.targetCurrency || ep.currency);
        const epRes = buildAllocationsForLine(
          simInvoices,
          ep.currency,
          epAmt,
          epTarget,
          epRate,
          pinnedInvoice?._id
        );
        await createPayment({
          party: data.party,
          paymentDate: data.paymentDate,
          amountReceived: epAmt,
          currency: ep.currency,
          paymentMethod: 'bank_transfer',
          direction: 'receive',
          isAdvance: epRes.allocations.length === 0 && epRes.openingBalanceAllocations.length === 0,
          allocations: epRes.allocations,
          openingBalanceAllocations: epRes.openingBalanceAllocations,
        });
      }

      toast.success(
        activeExtras.length > 0
          ? `Multi-currency payment (${1 + activeExtras.length} currencies) recorded!`
          : (usingRateCutReturn && pairedInrVal > 0)
            ? 'Rate-Cut return & INR payment recorded successfully!'
            : usingRateCutReturn
              ? 'Rate-Cut currency return recorded successfully!'
              : (direction === 'give' ? 'Give payment recorded successfully!' : 'Payment received recorded successfully!')
      );
      onSuccess();
      onClose();
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.message || 'Failed to record payment');
    } finally {
      setSubmitting(false);
    }
  };

  const salesParties = parties.filter((p) => !p.partyType || p.partyType === 'sales');
  const exchangeParties = parties.filter((p) => p.partyType === 'exchange');

  const excessReturnable = (isExchangeParty && exchangeDues?.currencyGivenDue)
    ? exchangeDues.currencyGivenDue.filter((d) => (d.excessGiven || 0) > 0.01)
    : [];
  const excessCurrencies = excessReturnable.map((d) => d.currency);
  const activeExchangeCurrDue = isExchangeParty
    ? (exchangeDues?.currencyGivenDue || []).find((d) => d.currency === payCurrency)?.due || 0
    : 0;

  const currencyChoices = (direction === 'give' && isExchangeParty)
    ? CURRENCIES.filter((c) => c !== 'INR')
    : CURRENCIES;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={direction === 'give' ? 'Give Payment' : 'Receive Payment'}
      size="lg"
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        {/* Direction Toggle */}
        <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => {
              setDirection('receive');
            }}
            className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
              direction === 'receive'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ArrowDownLeft size={15} />
            Receive Payment
          </button>
          <button
            type="button"
            onClick={() => {
              setDirection('give');
            }}
            className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
              direction === 'give'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ArrowUpRight size={15} />
            Give Payment
          </button>
        </div>

        {/* Contextual flow hint */}
        <div className={`flex items-start gap-2.5 p-3.5 rounded-xl border text-xs ${
          direction === 'give'
            ? 'bg-amber-50/70 border-amber-200 text-amber-900'
            : 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
        }`}>
          <Info size={15} className="flex-shrink-0 mt-0.5" />
          {direction === 'give' ? (
            <span>
              <strong>Give Payment:</strong> Select an <strong>Exchange Party</strong> to give foreign currency (reduces Currency Given Due), or select a <strong>Sales Party</strong> to return their advance payment.
            </span>
          ) : (
            <span>
              <strong>Receive Payment:</strong> Receive <strong>currency</strong> from a <strong>Sales Party</strong> (for sales or advance), or receive <strong>INR / returned currency</strong> (USD, GBP, EUR, etc.) from an <strong>Exchange Party</strong>.
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Party */}
          <div>
            <label className="label">
              {direction === 'give' ? 'Pay To Party *' : 'Receive From Party *'}
            </label>
            <select className="input" {...register('party')} disabled={loadingParties}>
              <option value="">{loadingParties ? 'Loading...' : '-- Select Party --'}</option>
              {direction === 'give' ? (
                <>
                  {exchangeParties.length > 0 && (
                    <optgroup label="── Exchange Parties (Give Currency)">
                      {exchangeParties.map((p) => (
                        <option key={p._id} value={p._id}>{p.name} [Exchange]</option>
                      ))}
                    </optgroup>
                  )}
                  {salesParties.length > 0 && (
                    <optgroup label="── Sales Parties (Return Advance)">
                      {salesParties.map((p) => (
                        <option key={p._id} value={p._id}>{p.name} ({p.country || 'India'})</option>
                      ))}
                    </optgroup>
                  )}
                </>
              ) : (
                <>
                  {salesParties.length > 0 && (
                    <optgroup label="── Sales Parties (Receive Currency)">
                      {salesParties.map((p) => (
                        <option key={p._id} value={p._id}>{p.name} ({p.country || 'India'})</option>
                      ))}
                    </optgroup>
                  )}
                  {exchangeParties.length > 0 && (
                    <optgroup label="── Exchange Parties (Receive INR)">
                      {exchangeParties.map((p) => (
                        <option key={p._id} value={p._id}>{p.name} [Exchange]</option>
                      ))}
                    </optgroup>
                  )}
                </>
              )}
            </select>
            {errors.party && <p className="text-red-500 text-xs mt-1">{errors.party.message}</p>}

            {/* Exchange Party Dues Panel */}
            {selectedPartyObj && isExchangeParty && exchangeDues && (
              <div className="mt-2.5 p-3 rounded-xl bg-violet-50/70 border border-violet-200 space-y-1.5 text-xs tabular-nums">
                {direction === 'give' ? (
                  <>
                    <p className="font-semibold text-violet-950">Currency Given Due (to {selectedPartyObj.name}):</p>
                    {(exchangeDues.currencyGivenDue || []).length === 0 ? (
                      <p className="text-slate-500">No rate-cut dues found for this exchange party.</p>
                    ) : (
                      exchangeDues.currencyGivenDue.map((d) => (
                        <div key={d.currency} className="space-y-0.5">
                          <div className="flex items-center justify-between">
                            <span className="text-violet-800">{d.currency} Due:</span>
                            <div className="flex items-center gap-2">
                              <span className={`font-bold ${d.due > 0.01 ? 'text-amber-700' : 'text-emerald-700'}`}>
                                {formatCurrency(d.due, d.currency)}
                              </span>
                              {d.due > 0.01 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setValue('currency', d.currency);
                                    setValue('amountReceived', d.due);
                                  }}
                                  className="text-[10px] px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 hover:bg-amber-200 font-semibold"
                                >
                                  Fill
                                </button>
                              )}
                            </div>
                          </div>
                          {(d.excessGiven || 0) > 0.01 && (
                            <p className="text-[11px] text-violet-700 font-medium text-right">
                              Already Excess Given: +{formatCurrency(d.excessGiven, d.currency)}
                            </p>
                          )}
                        </div>
                      ))
                    )}
                  </>
                ) : (
                  <>
                    <p className="font-semibold text-violet-950">INR Receive Due (from {selectedPartyObj.name}):</p>
                    <div className="flex items-center justify-between">
                      <span className="text-violet-800">Pending INR:</span>
                      <div className="flex items-center gap-2">
                        <span className={`font-bold ${(exchangeDues.inrReceiveDue?.dueINR || 0) > 0.01 ? 'text-red-600' : 'text-emerald-700'}`}>
                          {formatINR(exchangeDues.inrReceiveDue?.dueINR || 0)}
                        </span>
                        {(exchangeDues.inrReceiveDue?.dueINR || 0) > 0.01 && (
                          <button
                            type="button"
                            onClick={() => {
                              setValue('currency', 'INR');
                              setValue('amountReceived', exchangeDues.inrReceiveDue.dueINR);
                            }}
                            className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 hover:bg-emerald-200 font-semibold"
                          >
                            Fill
                          </button>
                        )}
                      </div>
                    </div>
                    {excessReturnable.length > 0 && (
                      <div className="pt-2 mt-1.5 border-t border-violet-200/70 space-y-1">
                        <p className="font-semibold text-violet-950">Excess Currency Held (Returnable):</p>
                        {excessReturnable.map((d) => (
                          <div key={`ex-${d.currency}`} className="flex items-center justify-between">
                            <span className="text-violet-800">{d.currency} Excess:</span>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-violet-700">
                                {formatCurrency(d.excessGiven, d.currency)}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setValue('currency', d.currency);
                                  setValue('amountReceived', d.excessGiven);
                                }}
                                className="text-[10px] px-2 py-0.5 rounded-md bg-violet-100 text-violet-800 hover:bg-violet-200 font-semibold"
                              >
                                Fill
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Sales Party Balances Panel */}
            {selectedPartyObj && !isExchangeParty && partyOutstanding && partyOutstanding.length > 0 && (
              <div className="mt-2.5 p-3 rounded-xl bg-amber-50/70 border border-amber-200 space-y-1.5 text-xs tabular-nums">
                {direction === 'give' ? (
                  <>
                    <p className="font-semibold text-amber-950">Advance / Payable Due (Available to Give):</p>
                    {salesPartyAnyGiveable.length === 0 ? (
                      <p className="text-red-600 font-medium flex items-center gap-1">
                        <AlertCircle size={13} /> No advance or payable balance due for this sales party.
                      </p>
                    ) : (
                      salesPartyAnyGiveable.map((b) => {
                        const tot = round2((b.advance || 0) + (b.payableDue || 0));
                        return (
                          <div key={b.currency} className="flex items-center justify-between gap-2">
                            <span className="text-violet-800 font-medium">
                              {b.currency}
                              {(b.advance || 0) > 0.01 && (b.payableDue || 0) > 0.01
                                ? ' (Adv + Payable)'
                                : (b.payableDue || 0) > 0.01
                                  ? ' (Payable OB)'
                                  : ' (Advance)'}:
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-violet-900">{formatCurrency(tot, b.currency)}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setValue('currency', b.currency);
                                  setValue('amountReceived', tot);
                                }}
                                className="text-[10px] px-2 py-0.5 rounded-md bg-violet-100 text-violet-800 hover:bg-violet-200 font-semibold"
                              >
                                Fill Full
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </>
                ) : (
                  <>
                    <p className="font-semibold text-amber-900">Outstanding Due:</p>
                    {partyOutstanding.filter((b) => b.outstanding > 0.01).map((b) => (
                      <div key={b.currency} className="flex justify-between">
                        <span className="text-amber-800">{b.currency}:</span>
                        <span className="font-bold text-red-600">{formatCurrency(b.outstanding, b.currency)}</span>
                      </div>
                    ))}
                    {partyOutstanding.filter((b) => (b.advance || 0) > 0.01).map((b) => (
                      <div key={`adv-${b.currency}`} className="flex justify-between">
                        <span className="text-violet-700">Credit / To Give ({b.currency}):</span>
                        <span className="font-bold text-violet-700">{formatCurrency(b.advance, b.currency)}</span>
                      </div>
                    ))}
                    {partyOutstanding.some((b) => (b.advance || 0) > 0.01) && partyOutstanding.some((b) => b.outstanding > 0.01) && (
                      <p className="text-[11px] text-violet-700 pt-1 border-t border-amber-200/70">
                        To adjust existing credit against an invoice in any currency, use Payment History → Allocations.
                      </p>
                    )}
                    {partyOutstanding.every((b) => b.outstanding <= 0.01 && (b.payableDue || 0) <= 0.01) && (
                      <p className="text-emerald-700 font-medium">✓ No outstanding balance</p>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Payment Date */}
          <div>
            <label className="label">Payment Date *</label>
            <input type="date" className="input" {...register('paymentDate')} />
            {errors.paymentDate && <p className="text-red-500 text-xs mt-1">{errors.paymentDate.message}</p>}
          </div>

          {/* Amount & Currency */}
          <div>
            <label className="label">
              {direction === 'give'
                ? (isExchangeParty ? 'Currency Amount Given *' : 'Advance Amount Returned *')
                : (isExchangeParty
                  ? (payCurrency === 'INR' ? 'INR Amount Received *' : `${payCurrency} Currency Returned *`)
                  : 'Amount Received *')}
            </label>
            <div className="flex gap-2">
              <select
                className="input w-24 sm:w-28 flex-shrink-0"
                {...register('currency')}
              >
                {currencyChoices.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <input
                type="number"
                step="0.01"
                placeholder="5000.00"
                className="input font-semibold text-slate-900 flex-1 tabular-nums"
                {...register('amountReceived')}
              />
            </div>
            {errors.amountReceived && <p className="text-red-500 text-xs mt-1">{errors.amountReceived.message}</p>}

            {/* Button to add extra currency (e.g. GBP + USD) for sales party */}
            {direction === 'receive' && !isExchangeParty && selectedPartyId && (
              <button
                type="button"
                onClick={() => {
                  const defaultTarget = pinnedInvoice?.currency || invoices[0]?.currency || payCurrency || 'USD';
                  const defaultCurr = CURRENCIES.find((c) => c !== payCurrency && c !== 'INR') || 'GBP';
                  setExtraPayments((prev) => [
                    ...prev,
                    { currency: defaultCurr, amount: '', targetCurrency: defaultTarget, rate: '' },
                  ]);
                }}
                className="mt-2 text-xs font-semibold text-violet-700 hover:text-violet-900 flex items-center gap-1"
              >
                <Plus size={13} /> Add Another Currency (e.g. GBP + USD)
              </button>
            )}

            {/* Wallet balance feedback on Give Payment */}
            {direction === 'give' && (
              <div className="mt-2 text-xs space-y-0.5 tabular-nums">
                <p className="text-slate-500">
                  Available in {payCurrency} Wallet:{' '}
                  <span className={`font-bold ${amountVal > walletAvailable ? 'text-red-600' : 'text-slate-800'}`}>
                    {formatCurrency(walletAvailable, payCurrency)}
                  </span>
                </p>
                {!isExchangeParty && selectedPartyObj && amountVal > salesPartyGiveableInCurr + 0.01 && (
                  <p className="text-red-600 font-medium">
                    Exceeds party's available {payCurrency} advance / payable due ({formatCurrency(salesPartyGiveableInCurr, payCurrency)}).
                  </p>
                )}
                {isExchangeParty && selectedPartyObj && amountVal > activeExchangeCurrDue + 0.01 && (
                  <p className="text-violet-700 font-medium">
                    {formatCurrency(round2(amountVal - activeExchangeCurrDue), payCurrency)} above current Rate-Cut due ({formatCurrency(activeExchangeCurrDue, payCurrency)}) will be recorded as Excess / Advance Given with {selectedPartyObj.name}.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Exchange Party Rate-Cut Return Controls (any foreign currency) */}
          {direction === 'receive' && isExchangeParty && payCurrency !== 'INR' && selectedPartyObj && (
            <div className="sm:col-span-2 p-3.5 rounded-xl border border-blue-200 bg-blue-50/50 space-y-3 text-xs tabular-nums">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isRateCutReturn}
                  onChange={(e) => setIsRateCutReturn(e.target.checked)}
                  className="mt-0.5 rounded border-blue-300 text-blue-600 focus:ring-blue-500"
                />
                <div>
                  <span className="font-semibold text-blue-950 block">
                    Return Against Rate-Cut (Partial / Cancelled {payCurrency} Exchange)
                  </span>
                  <span className="text-blue-700 text-[11px]">
                    Check this if the exchange party could not exchange this {payCurrency} into INR and is returning it against a Rate-Cut (reduces both Rate-Cut {payCurrency} & INR Receive Due without creating an unpaid {payCurrency} due). Leave unchecked only if returning unlinked Excess {payCurrency}.
                  </span>
                </div>
              </label>

              {isRateCutReturn && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                  <div>
                    <label className="text-[10px] font-semibold uppercase text-blue-900 block mb-1">
                      Rate-Cut Reference ({payCurrency})
                    </label>
                    <select
                      className="input text-xs py-1.5 bg-white"
                      value={selectedRateCutId}
                      onChange={(e) => setSelectedRateCutId(e.target.value)}
                    >
                      <option value="">Manual Rate / Overall</option>
                      {partyRateCuts
                        .filter((rc) => rc.foreignCurrency === payCurrency)
                        .map((rc) => (
                          <option key={rc._id} value={rc._id}>
                            {formatCurrency(rc.foreignAmountExchanged ?? rc.foreignAmount ?? 0, rc.foreignCurrency)} @ ₹{rc.exchangeRate} = {formatINR(rc.netINRReceived)}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] font-semibold uppercase text-blue-900 block mb-1">
                      INR Due Reduction (₹)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="200000"
                      className="input text-xs py-1.5 bg-white font-semibold"
                      value={inrReductionInput}
                      onChange={(e) => setInrReductionInput(e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-semibold uppercase text-blue-900 block mb-1">
                      Also Receive INR Now (₹)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Optional (e.g. 30000)"
                      className="input text-xs py-1.5 bg-white font-semibold"
                      value={inrReceivedWithReturn}
                      onChange={(e) => setInrReceivedWithReturn(e.target.value)}
                    />
                  </div>

                  <div className="sm:col-span-3 p-2 rounded-lg bg-white/80 border border-blue-100 text-[11px] text-slate-700 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Wallet: <strong className="text-emerald-700">+{formatCurrency(amountVal || 0, payCurrency)}</strong>
                      {' • '}
                      Currency Given Due: <strong>Unchanged</strong>
                    </span>
                    <span>
                      INR Due after save:{' '}
                      <strong className="text-blue-900">
                        {formatINR(
                          Math.max(
                            0,
                            (exchangeDues?.inrReceiveDue?.dueINR || 0) -
                              (parseFloat(inrReductionInput) || 0) -
                              (parseFloat(inrReceivedWithReturn) || 0)
                          )
                        )}
                      </strong>
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Extra Multi-Currency Split Rows */}
          {direction === 'receive' && !isExchangeParty && extraPayments.length > 0 && (
            <div className="sm:col-span-2 p-3.5 rounded-xl border border-violet-200 bg-violet-50/50 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-violet-950">
                  Additional Currencies in This Payment (Multi-Currency Settlement)
                </p>
                <span className="text-[11px] font-medium text-violet-700">{extraPayments.length + 1} currencies</span>
              </div>

              {extraPayments.map((ep, idx) => {
                const invTarget = pinnedInvoice?.currency || ep.targetCurrency || 'USD';
                const needsRate = ep.currency !== invTarget;
                const settledPreview = (parseFloat(ep.amount) || 0) * (needsRate ? (parseFloat(ep.rate) || 0) : 1);

                return (
                  <div key={idx} className="p-3 rounded-xl bg-white border border-violet-100 space-y-2">
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="w-24">
                        <label className="text-[10px] font-semibold uppercase text-slate-500 block mb-1">Currency</label>
                        <select
                          className="input text-xs py-1.5"
                          value={ep.currency}
                          onChange={(e) => {
                            const val = e.target.value;
                            setExtraPayments((prev) => prev.map((row, i) => (i === idx ? { ...row, currency: val } : row)));
                          }}
                        >
                          {CURRENCIES.map((c) => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                      </div>
                      <div className="flex-1 min-w-[110px]">
                        <label className="text-[10px] font-semibold uppercase text-slate-500 block mb-1">Amount ({ep.currency})</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="3000.00"
                          className="input text-xs py-1.5 font-semibold tabular-nums"
                          value={ep.amount}
                          onChange={(e) => {
                            const val = e.target.value;
                            setExtraPayments((prev) => prev.map((row, i) => (i === idx ? { ...row, amount: val } : row)));
                          }}
                        />
                      </div>
                      {!pinnedInvoice && invoices.length > 0 && (
                        <div className="w-24">
                          <label className="text-[10px] font-semibold uppercase text-slate-500 block mb-1">Apply To</label>
                          <select
                            className="input text-xs py-1.5"
                            value={ep.targetCurrency}
                            onChange={(e) => {
                              const val = e.target.value;
                              setExtraPayments((prev) => prev.map((row, i) => (i === idx ? { ...row, targetCurrency: val } : row)));
                            }}
                          >
                            {[...new Set(invoices.map((i) => i.currency))].map((c) => (
                              <option key={c} value={c}>{c}</option>
                            ))}
                          </select>
                        </div>
                      )}
                      {needsRate && (
                        <div className="w-32">
                          <label className="text-[10px] font-semibold uppercase text-slate-500 block mb-1">1 {ep.currency} = ? {invTarget}</label>
                          <input
                            type="number"
                            step="0.0001"
                            min="0"
                            placeholder="1.25"
                            className="input text-xs py-1.5 font-semibold tabular-nums"
                            value={ep.rate}
                            onChange={(e) => {
                              const val = e.target.value;
                              setExtraPayments((prev) => prev.map((row, i) => (i === idx ? { ...row, rate: val } : row)));
                            }}
                          />
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => setExtraPayments((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600 transition-colors"
                        title="Remove currency line"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                    {parseFloat(ep.amount) > 0 && (
                      <p className="text-[11px] text-violet-800 tabular-nums">
                        {needsRate
                          ? (parseFloat(ep.rate) > 0
                              ? `${formatCurrency(ep.amount, ep.currency)} @ ${ep.rate} → settles ${formatCurrency(settledPreview, invTarget)}`
                              : `Enter rate (1 ${ep.currency} = ? ${invTarget}) to apply to ${invTarget} due, or leave blank for ${ep.currency} advance.`)
                          : `Directly applies ${formatCurrency(ep.amount, ep.currency)} to ${invTarget} due.`}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Pinned invoice info */}
          {direction === 'receive' && !isExchangeParty && pinnedInvoice && (
            <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/60 space-y-1">
              <p className="text-xs font-semibold text-emerald-900">
                Payment will be applied to invoice: <span className="font-mono">{pinnedInvoice.invoiceNumber}</span>
              </p>
              <p className="text-xs text-emerald-700 tabular-nums">
                Outstanding: <span className="font-bold">{formatCurrency(pinnedInvoice.outstanding, pinnedInvoice.currency)}</span>
                {pinnedInvoice.currency !== payCurrency && (
                  <span className="ml-2 text-amber-700">(different currency — enter rate below to allocate)</span>
                )}
              </p>
            </div>
          )}

          {/* Cross-currency payment */}
          {!pinnedInvoice && crossAvailable && (
            <div className="p-3.5 rounded-xl border border-blue-200 bg-blue-50/60 space-y-3 sm:col-span-2">
              <p className="text-xs font-semibold text-blue-900">
                This party's dues are in {otherCurrencies.join(', ')} but you're recording a {payCurrency} payment.
                Optionally enter the exchange rate to reduce the due, or leave blank to record as advance.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label">Reduce due in</label>
                  <select className="input" value={targetCurrency} onChange={(e) => setTargetCurrency(e.target.value)}>
                    {otherCurrencies.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label">1 {payCurrency} = ? {targetCurrency} (optional)</label>
                  <input
                    type="number"
                    step="0.0001"
                    min="0"
                    placeholder="e.g. 1.12"
                    className="input font-semibold tabular-nums"
                    value={exchangeRateInput}
                    onChange={(e) => setExchangeRateInput(e.target.value)}
                  />
                </div>
              </div>
              {amountVal > 0 && parseFloat(exchangeRateInput) > 0 && targetCurrency && (
                <p className="text-xs text-blue-800 tabular-nums">
                  {formatCurrency(amountVal, payCurrency)} at 1 {payCurrency} = {parseFloat(exchangeRateInput)} {targetCurrency} reduces the {targetCurrency} due by{' '}
                  <span className="font-bold">{formatCurrency(amountVal * parseFloat(exchangeRateInput), targetCurrency)}</span>.
                </p>
              )}
            </div>
          )}

          {/* Cross-currency for pinned invoice */}
          {direction === 'receive' && pinnedInvoice && pinnedInvoice.currency !== payCurrency && (
            <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/60 space-y-2 sm:col-span-2">
              <p className="text-xs font-semibold text-amber-900">
                Exchange rate needed to allocate {payCurrency} payment to {pinnedInvoice.currency} invoice.
                Leave blank to record as {payCurrency} advance.
              </p>
              <div>
                <label className="label">1 {payCurrency} = ? {pinnedInvoice.currency} (optional)</label>
                <input
                  type="number"
                  step="0.0001"
                  min="0"
                  placeholder="e.g. 1.12"
                  className="input font-semibold tabular-nums"
                  value={exchangeRateInput}
                  onChange={(e) => setExchangeRateInput(e.target.value)}
                />
              </div>
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
          <button type="button" onClick={onClose} className="btn-secondary" disabled={submitting}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="btn-primary"
          >
            {submitting && <LoadingSpinner size="sm" />}
            {direction === 'give' ? 'Save Give Payment' : 'Save Receive Payment'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
