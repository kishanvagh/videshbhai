const mongoose = require('mongoose');
const Sale = require('../models/Sale');
const Payment = require('../models/Payment');
const PaymentAllocation = require('../models/PaymentAllocation');
const CurrencyExchange = require('../models/CurrencyExchange');
const ExchangeINRPayment = require('../models/ExchangeINRPayment');
const OpeningBalance = require('../models/OpeningBalance');
const WalletAdjustment = require('../models/WalletAdjustment');
const Party = require('../models/Party');
const decimal = require('../utils/decimal');

/**
 * Compute direct PaymentAllocation totals for a single sale in its primary currency.
 * @param {Object} sale
 * @param {Array} saleAllocations - non-reversed PaymentAllocations for this sale
 * @returns {{ isForeign: boolean, allocatedForeign: number, allocatedINR: number }}
 */
function computeDirectAllocatedForSale(sale, saleAllocations) {
  const isForeign = Boolean(sale.foreignCurrency && sale.foreignCurrency !== 'INR' && sale.saleAmountForeign > 0);
  let allocatedForeign = 0;
  let allocatedINR = 0;

  for (const alloc of saleAllocations) {
    if (isForeign) {
      if (alloc.currency === sale.foreignCurrency) {
        allocatedForeign = decimal.add(allocatedForeign, alloc.allocatedAmount);
      } else if (alloc.isCrossCurrency && alloc.settlementAmountInSaleCurrency) {
        allocatedForeign = decimal.add(allocatedForeign, alloc.settlementAmountInSaleCurrency);
      } else if (alloc.currency === 'INR' && sale.saleAmountINR > 0) {
        // Proportionate settlement based on INR
        const impliedForeign = decimal.divide(
          decimal.multiply(alloc.allocatedAmount, sale.saleAmountForeign),
          sale.saleAmountINR
        );
        allocatedForeign = decimal.add(allocatedForeign, impliedForeign);
      }
    } else {
      // INR Sale
      if (alloc.currency === 'INR') {
        allocatedINR = decimal.add(allocatedINR, alloc.allocatedAmount);
      } else if (alloc.settlementAmountInSaleCurrency) {
        allocatedINR = decimal.add(allocatedINR, alloc.settlementAmountInSaleCurrency);
      } else if (alloc.isCrossCurrency && alloc.exchangeRateUsed) {
        const inrAmount = decimal.multiply(alloc.allocatedAmount, alloc.exchangeRateUsed);
        allocatedINR = decimal.add(allocatedINR, inrAmount);
      }
    }
  }

  return {
    isForeign,
    allocatedForeign: decimal.round2(allocatedForeign),
    allocatedINR: decimal.round2(allocatedINR),
  };
}

/**
 * Distribute a party's `payable` opening balances chronologically across its
 * receivable opening balances and unpaid sales per currency.
 * When we owe a party (payable), sales to that party cut from that payable due
 * first; only any excess above our payable due remains receivable/outstanding.
 *
 * @param {Array} sales - non-cancelled sales for one party
 * @param {Array} allocations - non-reversed payment allocations for those sales
 * @param {Array} openingBalances - opening balances for that party
 * @returns {{ saleOffsets: Object<string, number>, obOffsets: Object<string, number>, remainingPayableByCurrency: Object<string, number> }}
 */
function computePartyPayableOffsets(sales, allocations, openingBalances, payments = []) {
  const saleOffsets = {};
  const obOffsets = {};
  const remainingPayableByCurrency = {};

  const payableByCurrency = {};
  (openingBalances || []).forEach((ob) => {
    if (ob.balanceType === 'payable' && ob.currency && ob.amount > 0) {
      payableByCurrency[ob.currency] = decimal.add(payableByCurrency[ob.currency] || 0, ob.amount);
    }
  });

  const payableCurrencies = Object.keys(payableByCurrency);
  if (payableCurrencies.length === 0) {
    return { saleOffsets, obOffsets, remainingPayableByCurrency };
  }

  // Compute how much of payable OB has already been paid back via 'give' payments
  // (after accounting for any unallocated 'receive' payment advances).
  const allocByPayment = {};
  (allocations || []).forEach((a) => {
    const pid = String(a.payment);
    allocByPayment[pid] = decimal.add(allocByPayment[pid] || 0, a.allocatedAmount);
  });

  const rawAdvanceByCurr = {};
  const giveByCurr = {};
  const obDirectPaidById = {};

  (payments || []).forEach((p) => {
    if (p.direction === 'give') {
      giveByCurr[p.currency] = decimal.add(giveByCurr[p.currency] || 0, p.amountReceived || 0);
      return;
    }
    const saleUsed = allocByPayment[String(p._id)] || 0;
    const obUsed = (p.openingBalanceAllocations || []).reduce((s, oa) => decimal.add(s, oa.allocatedAmount || 0), 0);
    const unalloc = Math.max(0, decimal.subtract(p.amountReceived || 0, decimal.add(saleUsed, obUsed)));
    if (unalloc > 0.001) {
      rawAdvanceByCurr[p.currency] = decimal.add(rawAdvanceByCurr[p.currency] || 0, unalloc);
    }
    (p.openingBalanceAllocations || []).forEach((oa) => {
      const obid = String(oa.openingBalance);
      const settled = oa.settlementAmountInOBCurrency || oa.allocatedAmount || 0;
      obDirectPaidById[obid] = decimal.add(obDirectPaidById[obid] || 0, settled);
    });
  });

  for (const curr of payableCurrencies) {
    const giveTotal = giveByCurr[curr] || 0;
    const rawAdv = rawAdvanceByCurr[curr] || 0;
    const giveAppliedToPayable = Math.max(0, decimal.subtract(giveTotal, rawAdv));
    payableByCurrency[curr] = Math.max(0, decimal.subtract(payableByCurrency[curr], giveAppliedToPayable));
  }

  const allocsBySale = {};
  (allocations || []).forEach((a) => {
    const sid = String(a.sale);
    if (!allocsBySale[sid]) allocsBySale[sid] = [];
    allocsBySale[sid].push(a);
  });

  // Group debits (unpaid receivable OBs + unpaid portion of sales) by currency
  const debitsByCurrency = {};
  payableCurrencies.forEach((curr) => { debitsByCurrency[curr] = []; });

  (openingBalances || []).forEach((ob) => {
    if (ob.balanceType === 'receivable' && ob.amount > 0 && debitsByCurrency[ob.currency]) {
      const directPaid = obDirectPaidById[String(ob._id)] || 0;
      const unpaidOb = Math.max(0, decimal.round2(decimal.subtract(ob.amount, directPaid)));
      if (unpaidOb > 0) {
        debitsByCurrency[ob.currency].push({
          kind: 'ob',
          id: String(ob._id),
          date: ob.effectiveDate || ob.createdAt || 0,
          createdAt: ob.createdAt || 0,
          amount: unpaidOb,
        });
      }
    }
  });

  (sales || []).forEach((sale) => {
    const { isForeign, allocatedForeign, allocatedINR } = computeDirectAllocatedForSale(
      sale,
      allocsBySale[String(sale._id)] || []
    );
    const curr = isForeign ? sale.foreignCurrency : 'INR';
    if (!debitsByCurrency[curr]) return;

    const total = isForeign ? sale.saleAmountForeign : sale.saleAmountINR;
    const directAlloc = isForeign ? allocatedForeign : allocatedINR;
    const unpaid = Math.max(0, decimal.round2(decimal.subtract(total, directAlloc)));

    if (unpaid > 0) {
      debitsByCurrency[curr].push({
        kind: 'sale',
        id: String(sale._id),
        date: sale.saleDate || sale.createdAt || 0,
        createdAt: sale.createdAt || 0,
        amount: unpaid,
      });
    }
  });

  for (const curr of payableCurrencies) {
    let remainingPayable = decimal.round2(payableByCurrency[curr] || 0);
    const debits = debitsByCurrency[curr].sort((a, b) => {
      const diff = new Date(a.date) - new Date(b.date);
      if (diff !== 0) return diff;
      const cDiff = new Date(a.createdAt) - new Date(b.createdAt);
      if (cDiff !== 0) return cDiff;
      return a.id.localeCompare(b.id);
    });

    for (const debit of debits) {
      if (remainingPayable <= 0.001) break;
      const offset = decimal.round2(Math.min(debit.amount, remainingPayable));
      if (offset > 0) {
        if (debit.kind === 'sale') {
          saleOffsets[debit.id] = offset;
        } else {
          obOffsets[debit.id] = offset;
        }
        remainingPayable = decimal.round2(Math.max(0, decimal.subtract(remainingPayable, offset)));
      }
    }

    remainingPayableByCurrency[curr] = remainingPayable;
  }

  return { saleOffsets, obOffsets, remainingPayableByCurrency };
}

/**
 * Batch-compute payable opening-balance offsets for a list of parties.
 * @param {string|ObjectId} userId
 * @param {Array<string|ObjectId>} partyIds
 * @returns {Promise<{ saleOffsets: Object<string, number>, obOffsets: Object<string, number>, remainingByParty: Object<string, Object<string, number>> }>}
 */
async function getPartyPayableOffsetsBatch(userId, partyIds) {
  const userObjectId = new mongoose.Types.ObjectId(userId);
  const uniqueIds = [...new Set((partyIds || []).filter(Boolean).map(id => String(id)))];
  if (uniqueIds.length === 0) {
    return { saleOffsets: {}, obOffsets: {}, remainingByParty: {} };
  }

  const partyObjectIds = uniqueIds.map(id => new mongoose.Types.ObjectId(id));

  // First check which parties actually have any 'payable' opening balances
  const payableObs = await OpeningBalance.find({
    user: userObjectId,
    party: { $in: partyObjectIds },
    balanceType: 'payable'
  });

  if (payableObs.length === 0) {
    return { saleOffsets: {}, obOffsets: {}, remainingByParty: {} };
  }

  const partiesWithPayableIds = [...new Set(payableObs.map(ob => String(ob.party)))].map(
    id => new mongoose.Types.ObjectId(id)
  );

  const [sales, receivableObs, partyPayments] = await Promise.all([
    Sale.find({ user: userObjectId, party: { $in: partiesWithPayableIds }, status: { $ne: 'cancelled' } }),
    OpeningBalance.find({ user: userObjectId, party: { $in: partiesWithPayableIds }, balanceType: 'receivable' }),
    Payment.find({ user: userObjectId, party: { $in: partiesWithPayableIds }, isReversed: false }),
  ]);

  const saleIds = sales.map(s => s._id);
  const paymentIds = partyPayments.map(p => p._id);
  const allocations = (saleIds.length || paymentIds.length)
    ? await PaymentAllocation.find({
        user: userObjectId,
        $or: [{ sale: { $in: saleIds } }, { payment: { $in: paymentIds } }],
        isReversed: false
      })
    : [];

  const salesByParty = {};
  const obsByParty = {};
  const allocsByParty = {};
  const paymentsByParty = {};
  const saleToParty = {};

  partiesWithPayableIds.forEach(pid => {
    const k = String(pid);
    salesByParty[k] = [];
    obsByParty[k] = [];
    allocsByParty[k] = [];
    paymentsByParty[k] = [];
  });

  sales.forEach(s => {
    const k = String(s.party);
    saleToParty[String(s._id)] = k;
    if (salesByParty[k]) salesByParty[k].push(s);
  });
  partyPayments.forEach(p => {
    const k = String(p.party);
    if (paymentsByParty[k]) paymentsByParty[k].push(p);
  });
  payableObs.forEach(ob => {
    const k = String(ob.party);
    if (obsByParty[k]) obsByParty[k].push(ob);
  });
  receivableObs.forEach(ob => {
    const k = String(ob.party);
    if (obsByParty[k]) obsByParty[k].push(ob);
  });
  allocations.forEach(a => {
    const pk = saleToParty[String(a.sale)];
    if (pk && allocsByParty[pk]) allocsByParty[pk].push(a);
  });

  const saleOffsets = {};
  const obOffsets = {};
  const remainingByParty = {};

  for (const pid of partiesWithPayableIds) {
    const k = String(pid);
    const res = computePartyPayableOffsets(salesByParty[k], allocsByParty[k], obsByParty[k], paymentsByParty[k]);
    Object.assign(saleOffsets, res.saleOffsets);
    Object.assign(obOffsets, res.obOffsets);
    remainingByParty[k] = res.remainingPayableByCurrency;
  }

  return { saleOffsets, obOffsets, remainingByParty };
}

/**
 * Get outstanding balance for a specific sale
 * @param {string|ObjectId} saleId
 * @param {number|null} precomputedPayableOffset - optional precomputed offset from payable opening balances
 * @returns {Promise<Object>}
 */
async function getSaleOutstanding(saleId, precomputedPayableOffset = null) {
  const sale = await Sale.findById(saleId);
  if (!sale) {
    throw new Error('Sale not found');
  }

  // Sum all non-reversed PaymentAllocations for this sale
  const allocations = await PaymentAllocation.find({
    sale: saleId,
    isReversed: false
  });

  let { isForeign, allocatedForeign, allocatedINR } = computeDirectAllocatedForSale(sale, allocations);

  // Determine how much of this sale is offset by the party's payable opening balance
  let payableOffset = precomputedPayableOffset;
  if (payableOffset === null && sale.party && sale.status !== 'cancelled') {
    const saleCurrency = isForeign ? sale.foreignCurrency : 'INR';
    const hasPayable = await OpeningBalance.exists({
      user: sale.user,
      party: sale.party,
      balanceType: 'payable',
      currency: saleCurrency
    });
    if (hasPayable) {
      const { saleOffsets } = await getPartyPayableOffsetsBatch(sale.user, [sale.party]);
      payableOffset = saleOffsets[String(sale._id)] || 0;
    } else {
      payableOffset = 0;
    }
  }
  payableOffset = payableOffset || 0;

  let outstandingForeign = 0;
  let outstandingINR = 0;
  let payableOffsetForeign = 0;
  let payableOffsetINR = 0;

  if (isForeign) {
    const unpaidForeign = Math.max(0, decimal.subtract(sale.saleAmountForeign, allocatedForeign));
    payableOffsetForeign = decimal.round2(Math.min(unpaidForeign, payableOffset));
    const totalSettledForeign = decimal.add(allocatedForeign, payableOffsetForeign);

    outstandingForeign = Math.max(0, decimal.subtract(sale.saleAmountForeign, totalSettledForeign));
    outstandingForeign = decimal.round2(outstandingForeign);

    // Calculate proportional INR outstanding
    const ratio = sale.saleAmountForeign > 0 ? (totalSettledForeign / sale.saleAmountForeign) : 1;
    const totalSettledINR = decimal.round2(sale.saleAmountINR * Math.min(1, ratio));
    const paymentRatio = sale.saleAmountForeign > 0 ? (allocatedForeign / sale.saleAmountForeign) : 1;
    allocatedINR = decimal.round2(sale.saleAmountINR * Math.min(1, paymentRatio));
    payableOffsetINR = Math.max(0, decimal.round2(decimal.subtract(totalSettledINR, allocatedINR)));
    outstandingINR = Math.max(0, decimal.round2(decimal.subtract(sale.saleAmountINR, totalSettledINR)));
  } else {
    const unpaidINR = Math.max(0, decimal.subtract(sale.saleAmountINR, allocatedINR));
    payableOffsetINR = decimal.round2(Math.min(unpaidINR, payableOffset));
    const totalSettledINR = decimal.add(allocatedINR, payableOffsetINR);

    outstandingINR = Math.max(0, decimal.subtract(sale.saleAmountINR, totalSettledINR));
    outstandingINR = decimal.round2(outstandingINR);
    allocatedForeign = 0;
    outstandingForeign = 0;
  }

  return {
    saleId: sale._id,
    invoiceNumber: sale.invoiceNumber,
    foreignCurrency: sale.foreignCurrency,
    totalSaleINR: sale.saleAmountINR,
    totalSaleForeign: sale.saleAmountForeign,
    allocatedINR,
    allocatedForeign,
    payableOffsetINR,
    payableOffsetForeign,
    outstandingINR,
    outstandingForeign,
    status: sale.status
  };
}

/**
 * Recalculate and update sale status in database based on current allocations
 * @param {string|ObjectId} saleId
 * @param {ClientSession} session - optional mongoose session
 * @param {number|null} precomputedPayableOffset - optional precomputed payable offset
 * @returns {Promise<string>}
 */
async function recalculateSaleStatus(saleId, session = null, precomputedPayableOffset = null) {
  const query = Sale.findById(saleId);
  if (session) query.session(session);
  const sale = await query;

  if (!sale) {
    throw new Error('Sale not found');
  }

  if (sale.status === 'cancelled') {
    return 'cancelled';
  }

  const {
    outstandingForeign,
    outstandingINR,
    allocatedForeign,
    allocatedINR,
    payableOffsetForeign,
    payableOffsetINR
  } = await getSaleOutstanding(saleId, precomputedPayableOffset);

  const isForeign = sale.foreignCurrency && sale.foreignCurrency !== 'INR' && sale.saleAmountForeign > 0;
  let newStatus = 'active';

  if (isForeign) {
    if (outstandingForeign <= 0.01) {
      newStatus = 'settled';
    } else if (decimal.add(allocatedForeign, payableOffsetForeign || 0) > 0.01) {
      newStatus = 'partial';
    } else {
      newStatus = 'active';
    }
  } else {
    if (outstandingINR <= 0.01) {
      newStatus = 'settled';
    } else if (decimal.add(allocatedINR, payableOffsetINR || 0) > 0.01) {
      newStatus = 'partial';
    } else {
      newStatus = 'active';
    }
  }

  if (sale.status !== newStatus) {
    sale.status = newStatus;
    if (session) {
      await sale.save({ session });
    } else {
      await sale.save();
    }
  }

  return newStatus;
}

/**
 * Recalculate statuses for all non-cancelled sales of a party.
 * Useful when an OpeningBalance or Sale for the party changes.
 * @param {string|ObjectId} userId
 * @param {string|ObjectId} partyId
 */
async function recalculatePartySalesStatus(userId, partyId) {
  if (!partyId) return;
  const userObjectId = new mongoose.Types.ObjectId(userId);
  const partyObjectId = new mongoose.Types.ObjectId(partyId);

  const [sales, { saleOffsets }] = await Promise.all([
    Sale.find({ user: userObjectId, party: partyObjectId, status: { $ne: 'cancelled' } }).select('_id'),
    getPartyPayableOffsetsBatch(userId, [partyId]),
  ]);

  for (const sale of sales) {
    await recalculateSaleStatus(sale._id, null, saleOffsets[String(sale._id)] || 0);
  }
}

/**
 * Get currency balances for a party
 * @param {string|ObjectId} userId
 * @param {string|ObjectId} partyId
 * @returns {Promise<Array>}
 */
async function computePartyBalances(sales, payments, allocations, openingBalances = []) {
  // Identify all currencies involved
  const currencySet = new Set(['INR']);
  sales.forEach(s => {
    if (s.foreignCurrency) currencySet.add(s.foreignCurrency);
  });
  payments.forEach(p => {
    if (p.currency) currencySet.add(p.currency);
  });
  openingBalances.forEach(ob => {
    if (ob.currency) currencySet.add(ob.currency);
  });

  // Calculate unallocated payment amount (advance) per currency
  // Incoming ('receive') payments add to advance only for portions NOT allocated to sales or opening balances;
  // Outgoing ('give') payments first return advance, and any excess reduces payable opening balances.
  const rawAdvanceByCurrency = {};
  const returnedTotalByCurrency = {};
  for (const curr of currencySet) {
    rawAdvanceByCurrency[curr] = 0;
    returnedTotalByCurrency[curr] = 0;
  }

  for (const payment of payments) {
    if (payment.direction === 'give') {
      returnedTotalByCurrency[payment.currency] = decimal.add(
        returnedTotalByCurrency[payment.currency] || 0,
        payment.amountReceived
      );
      continue;
    }
    const paymentAllocs = allocations.filter(a => a.payment.toString() === payment._id.toString());
    const saleAllocatedFromPayment = paymentAllocs.reduce((sum, a) => decimal.add(sum, a.allocatedAmount), 0);
    const obAllocatedFromPayment = (payment.openingBalanceAllocations || []).reduce(
      (sum, oa) => decimal.add(sum, oa.allocatedAmount || 0),
      0
    );
    const totalAllocatedFromPayment = decimal.add(saleAllocatedFromPayment, obAllocatedFromPayment);
    const unallocated = Math.max(0, decimal.subtract(payment.amountReceived, totalAllocatedFromPayment));
    if (unallocated > 0.001) {
      rawAdvanceByCurrency[payment.currency] = decimal.add(rawAdvanceByCurrency[payment.currency] || 0, unallocated);
    }
  }

  const advanceByCurrency = {};
  const giveAppliedToAdvanceByCurrency = {};
  const giveAppliedToPayableByCurrency = {};
  for (const curr of currencySet) {
    const rawAdv = rawAdvanceByCurrency[curr] || 0;
    const giveTot = returnedTotalByCurrency[curr] || 0;
    const toAdv = Math.min(rawAdv, giveTot);
    const toPayable = Math.max(0, decimal.subtract(giveTot, toAdv));
    giveAppliedToAdvanceByCurrency[curr] = toAdv;
    giveAppliedToPayableByCurrency[curr] = toPayable;
    advanceByCurrency[curr] = Math.max(0, decimal.subtract(rawAdv, toAdv));
  }

  const resultByCurrency = {};
  const breakdownByCurrency = {};
  for (const curr of currencySet) {
    resultByCurrency[curr] = {
      currency: curr,
      totalSales: 0,
      totalAllocated: 0,
      outstanding: 0,
      advance: decimal.round2(advanceByCurrency[curr] || 0),
      returnedAdvance: decimal.round2(returnedTotalByCurrency[curr] || 0)
    };
    breakdownByCurrency[curr] = {};
  }

  const addBreakdown = (targetCurr, sourceCurr, paidAmt, settledAmt) => {
    if (!breakdownByCurrency[targetCurr]) breakdownByCurrency[targetCurr] = {};
    if (!breakdownByCurrency[targetCurr][sourceCurr]) {
      breakdownByCurrency[targetCurr][sourceCurr] = {
        currency: sourceCurr,
        paidAmount: 0,
        settledAmount: 0,
        isCrossCurrency: sourceCurr !== targetCurr
      };
    }
    breakdownByCurrency[targetCurr][sourceCurr].paidAmount = decimal.add(
      breakdownByCurrency[targetCurr][sourceCurr].paidAmount,
      paidAmt
    );
    breakdownByCurrency[targetCurr][sourceCurr].settledAmount = decimal.add(
      breakdownByCurrency[targetCurr][sourceCurr].settledAmount,
      settledAmt
    );
  };

  for (const sale of sales) {
    const isForeign = sale.foreignCurrency && sale.foreignCurrency !== 'INR' && sale.saleAmountForeign > 0;
    const saleAllocations = allocations.filter(a => a.sale.toString() === sale._id.toString());

    if (isForeign) {
      const curr = sale.foreignCurrency;
      let allocForThisSale = 0;
      for (const a of saleAllocations) {
        if (a.currency === curr) {
          allocForThisSale = decimal.add(allocForThisSale, a.allocatedAmount);
          addBreakdown(curr, curr, a.allocatedAmount, a.allocatedAmount);
        } else if (a.isCrossCurrency && a.settlementAmountInSaleCurrency) {
          allocForThisSale = decimal.add(allocForThisSale, a.settlementAmountInSaleCurrency);
          addBreakdown(curr, a.currency, a.allocatedAmount, a.settlementAmountInSaleCurrency);
        }
      }
      resultByCurrency[curr].totalSales = decimal.add(resultByCurrency[curr].totalSales, sale.saleAmountForeign);
      resultByCurrency[curr].totalAllocated = decimal.add(resultByCurrency[curr].totalAllocated, allocForThisSale);
    } else {
      let allocForThisSale = 0;
      for (const a of saleAllocations) {
        if (a.currency === 'INR') {
          allocForThisSale = decimal.add(allocForThisSale, a.allocatedAmount);
          addBreakdown('INR', 'INR', a.allocatedAmount, a.allocatedAmount);
        } else if (a.settlementAmountInSaleCurrency) {
          allocForThisSale = decimal.add(allocForThisSale, a.settlementAmountInSaleCurrency);
          addBreakdown('INR', a.currency, a.allocatedAmount, a.settlementAmountInSaleCurrency);
        }
      }
      resultByCurrency['INR'].totalSales = decimal.add(resultByCurrency['INR'].totalSales, sale.saleAmountINR);
      resultByCurrency['INR'].totalAllocated = decimal.add(resultByCurrency['INR'].totalAllocated, allocForThisSale);
    }
  }

  const obById = {};
  (openingBalances || []).forEach(ob => { obById[String(ob._id)] = ob; });

  // Apply payments that directly settled receivable Opening Balances
  for (const payment of payments) {
    if (payment.direction === 'give') continue;
    for (const oa of (payment.openingBalanceAllocations || [])) {
      const ob = obById[String(oa.openingBalance)];
      const targetCurr = oa.currency || ob?.currency || payment.currency;
      const settled = oa.settlementAmountInOBCurrency || oa.allocatedAmount || 0;
      if (!resultByCurrency[targetCurr]) {
        resultByCurrency[targetCurr] = { currency: targetCurr, totalSales: 0, totalAllocated: 0, outstanding: 0, advance: 0, returnedAdvance: 0 };
        breakdownByCurrency[targetCurr] = {};
      }
      resultByCurrency[targetCurr].totalAllocated = decimal.add(resultByCurrency[targetCurr].totalAllocated, settled);
      addBreakdown(targetCurr, payment.currency, oa.allocatedAmount || 0, settled);
    }
  }

  const payableByCurrency = {};
  const cashHeldByCurrency = {};
  for (const curr of currencySet) {
    payableByCurrency[curr] = 0;
    cashHeldByCurrency[curr] = 0;
  }

  // Apply opening balances:
  // - 'receivable' adds to totalSales (money owed to us from before)
  // - 'cash_held' adds to totalAllocated (pre-existing credit in our favour)
  // - 'payable' is tracked as payableOpening (money we owe the party; cuts from sales first)
  for (const ob of openingBalances) {
    const curr = ob.currency;
    if (!resultByCurrency[curr]) {
      resultByCurrency[curr] = { currency: curr, totalSales: 0, totalAllocated: 0, outstanding: 0, advance: 0, returnedAdvance: 0 };
      payableByCurrency[curr] = 0;
      cashHeldByCurrency[curr] = 0;
      breakdownByCurrency[curr] = {};
    }
    if (ob.balanceType === 'receivable') {
      // Party owes us this amount — adds to outstanding
      resultByCurrency[curr].totalSales = decimal.add(resultByCurrency[curr].totalSales, ob.amount);
    } else if (ob.balanceType === 'payable') {
      // We owe the party this amount — sales cut from this due first
      payableByCurrency[curr] = decimal.add(payableByCurrency[curr] || 0, ob.amount);
    } else {
      // 'cash_held' — pre-existing credit, reduces outstanding
      resultByCurrency[curr].totalAllocated = decimal.add(resultByCurrency[curr].totalAllocated, ob.amount);
      cashHeldByCurrency[curr] = decimal.add(cashHeldByCurrency[curr] || 0, ob.amount);
    }
  }

  return Object.values(resultByCurrency).map(item => {
    item.totalSales = decimal.round2(item.totalSales);
    item.totalAllocated = decimal.round2(item.totalAllocated);
    const rawPayableOpening = decimal.round2(payableByCurrency[item.currency] || 0);
    const giveToPayable = decimal.round2(giveAppliedToPayableByCurrency[item.currency] || 0);
    const payableAfterGive = Math.max(0, decimal.round2(decimal.subtract(rawPayableOpening, giveToPayable)));

    const netBeforePayable = decimal.subtract(item.totalSales, item.totalAllocated);
    const payableOffset = netBeforePayable > 0
      ? decimal.round2(Math.min(netBeforePayable, payableAfterGive))
      : 0;

    // If party has cash_held OB exceeding totalSales and no advance yet, treat excess cash_held as available credit/advance
    const cashHeld = cashHeldByCurrency[item.currency] || 0;
    if (netBeforePayable < 0 && cashHeld > 0) {
      const excessCashHeld = Math.min(cashHeld, Math.abs(netBeforePayable));
      const remainingGiveForCash = Math.max(0, decimal.subtract(giveToPayable, rawPayableOpening));
      item.advance = decimal.round2(decimal.add(item.advance, Math.max(0, decimal.subtract(excessCashHeld, remainingGiveForCash))));
    }

    item.payableOpening = rawPayableOpening;
    item.payablePaid = decimal.round2(Math.min(rawPayableOpening, giveToPayable));
    item.payableOffset = payableOffset;
    item.payableDue = Math.max(0, decimal.round2(decimal.subtract(payableAfterGive, payableOffset)));
    item.outstanding = Math.max(0, decimal.round2(decimal.subtract(netBeforePayable, payableOffset)));
    item.receivedBreakdown = Object.values(breakdownByCurrency[item.currency] || {}).map(b => ({
      currency: b.currency,
      paidAmount: decimal.round2(b.paidAmount),
      settledAmount: decimal.round2(b.settledAmount),
      isCrossCurrency: b.isCrossCurrency
    }));
    return item;
  });
}
async function getPartyBalances(userId, partyId) {
  const partyObjectId = new mongoose.Types.ObjectId(partyId);
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const [sales, payments, openingBalances] = await Promise.all([
    Sale.find({ user: userObjectId, party: partyObjectId, status: { $ne: 'cancelled' } }),
    Payment.find({ user: userObjectId, party: partyObjectId, isReversed: false }),
    OpeningBalance.find({ user: userObjectId, party: partyObjectId }),
  ]);

  const paymentIds = payments.map(p => p._id);
  const saleIds = sales.map(s => s._id);

  const allocations = (paymentIds.length || saleIds.length)
    ? await PaymentAllocation.find({
        user: userObjectId,
        $or: [{ payment: { $in: paymentIds } }, { sale: { $in: saleIds } }],
        isReversed: false
      })
    : [];

  return computePartyBalances(sales, payments, allocations, openingBalances);
}

/**
 * Compute balances for many parties at once using batched queries.
 * Avoids the N+1 query pattern (one set of DB calls total instead of per party).
 * @returns {Promise<Object<string, Array>>} map of partyId -> balances array
 */
async function getAllPartyBalances(userId, partyIds) {
  const userObjectId = new mongoose.Types.ObjectId(userId);
  const partyObjectIds = partyIds.map(id => (typeof id === 'string' ? new mongoose.Types.ObjectId(id) : id));
  if (partyObjectIds.length === 0) return {};

  const [sales, payments, openingBalancesAll] = await Promise.all([
    Sale.find({ user: userObjectId, party: { $in: partyObjectIds }, status: { $ne: 'cancelled' } }),
    Payment.find({ user: userObjectId, party: { $in: partyObjectIds }, isReversed: false }),
    OpeningBalance.find({ user: userObjectId, party: { $in: partyObjectIds } }),
  ]);

  const paymentIds = payments.map(p => p._id);
  const saleIds = sales.map(s => s._id);
  const allocations = (paymentIds.length || saleIds.length)
    ? await PaymentAllocation.find({
        user: userObjectId,
        $or: [{ payment: { $in: paymentIds } }, { sale: { $in: saleIds } }],
        isReversed: false
      })
    : [];

  const key = (id) => String(id);
  const salesByParty = {};
  const paymentsByParty = {};
  const allocationsByParty = {};
  const openingBalancesByParty = {};
  partyObjectIds.forEach(pid => {
    const k = key(pid);
    salesByParty[k] = [];
    paymentsByParty[k] = [];
    allocationsByParty[k] = [];
    openingBalancesByParty[k] = [];
  });

  sales.forEach(s => { if (salesByParty[key(s.party)]) salesByParty[key(s.party)].push(s); });
  payments.forEach(p => { if (paymentsByParty[key(p.party)]) paymentsByParty[key(p.party)].push(p); });
  openingBalancesAll.forEach(ob => {
    const k = key(ob.party);
    if (openingBalancesByParty[k]) openingBalancesByParty[k].push(ob);
  });

  // Map each allocation to its party via its sale (allocations always have a sale)
  const saleToParty = {};
  sales.forEach(s => { saleToParty[key(s._id)] = key(s.party); });
  allocations.forEach(a => {
    if (a.sale) {
      const pk = saleToParty[key(a.sale)];
      if (pk && allocationsByParty[pk]) allocationsByParty[pk].push(a);
    }
  });

  // Run computePartyBalances for all parties in PARALLEL and await all results
  const partyIdKeys = partyObjectIds.map(pid => key(pid));
  const balancesResults = await Promise.all(
    partyIdKeys.map(k => computePartyBalances(salesByParty[k] || [], paymentsByParty[k] || [], allocationsByParty[k] || [], openingBalancesByParty[k] || []))
  );

  const result = {};
  partyIdKeys.forEach((k, i) => {
    result[k] = balancesResults[i];
  });
  return result;
}

/**
 * Compute how a received payment should be auto-applied against a party's
 * outstanding invoices. Allocates against the oldest unsettled sales first,
 * limited to the payment amount, and only for invoices in the same currency
 * as the payment.
 *
 * @param {string} userId
 * @param {string} partyId
 * @param {number} amount - payment amount received
 * @param {string} paymentCurrency
 * @returns {Promise<Array<{sale: string, allocatedAmount: number}>>}
 */
async function computeAutoPaymentAllocation(userId, partyId, amount, paymentCurrency) {
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const [sales, { saleOffsets }] = await Promise.all([
    Sale.find({
      user: userObjectId,
      party: partyId,
      status: { $in: ['active', 'partial'] },
      foreignCurrency: paymentCurrency
    }).sort({ saleDate: 1, createdAt: 1 }),
    getPartyPayableOffsetsBatch(userId, [partyId]),
  ]);

  const allocations = [];
  let remaining = parseFloat(amount) || 0;

  for (const sale of sales) {
    if (remaining <= 0.001) break;

    const outstanding = await getSaleOutstanding(sale._id, saleOffsets[String(sale._id)] || 0);
    const isForeign = sale.foreignCurrency && sale.foreignCurrency !== 'INR' && parseFloat(sale.saleAmountForeign || 0) > 0;
    const outstandingAmt = parseFloat(isForeign ? (outstanding.outstandingForeign || 0) : (outstanding.outstandingINR || 0));

    if (outstandingAmt <= 0.001) continue;

    const alloc = decimal.round2(Math.min(outstandingAmt, remaining));
    if (alloc > 0) {
      allocations.push({ sale: sale._id, allocatedAmount: alloc });
      remaining = decimal.round2(decimal.subtract(remaining, alloc));
    }
  }

  return allocations;
}

/**
 * Get foreign currency holdings for a user
 * @param {string|ObjectId} userId
 * @param {string} [currency] - Optional specific currency
 * @returns {Promise<Object|Array>}
 */
async function getCurrencyHoldings(userId, currency = null) {
  const userObjectId = new mongoose.Types.ObjectId(userId);
  const foreignCurrencies = currency ? [String(currency).toUpperCase()] : ['USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD', 'AED', 'OTHER'];

  // All 5 aggregations run in PARALLEL for maximum speed
  const [adjustmentAgg, paymentReceiveAgg, paymentGiveAgg, openingAgg, exchangeAgg] = await Promise.all([
    // Manual wallet adjustments per currency
    WalletAdjustment.aggregate([
      { $match: { user: userObjectId } },
      { $group: { _id: '$currency', total: { $sum: '$amount' } } }
    ]),
    // Total incoming ('receive') payments per currency
    Payment.aggregate([
      { $match: { user: userObjectId, isReversed: false, direction: { $ne: 'give' } } },
      { $group: { _id: '$currency', total: { $sum: '$amountReceived' } } }
    ]),
    // Total outgoing ('give') payments per currency (to exchange parties or sales advance refunds)
    Payment.aggregate([
      { $match: { user: userObjectId, isReversed: false, direction: 'give' } },
      { $group: { _id: '$currency', total: { $sum: '$amountReceived' } } }
    ]),
    // Opening cash_held balances per currency
    OpeningBalance.aggregate([
      { $match: { user: userObjectId, balanceType: 'cash_held' } },
      { $group: { _id: '$currency', total: { $sum: '$amount' } } }
    ]),
    // Rate-cuts (informational committed amounts — does NOT deduct from wallet!)
    CurrencyExchange.aggregate([
      { $match: { user: userObjectId, isReversed: false } },
      {
        $group: {
          _id: '$foreignCurrency',
          totalExchanged: { $sum: '$foreignAmountExchanged' },
          totalGrossINR: { $sum: '$grossINRAmount' },
          totalNetINR: { $sum: '$netINRReceived' }
        }
      }
    ]),
  ]);

  const adjustments = {};
  adjustmentAgg.forEach(g => { adjustments[g._id] = g.total; });

  const paymentsReceived = {};
  paymentReceiveAgg.forEach(g => { paymentsReceived[g._id] = g.total; });

  const paymentsGiven = {};
  paymentGiveAgg.forEach(g => { paymentsGiven[g._id] = g.total; });

  const openingCash = {};
  openingAgg.forEach(g => { openingCash[g._id] = g.total; });

  const exchangeTotals = {};
  exchangeAgg.forEach(g => { exchangeTotals[g._id] = g; });

  const results = foreignCurrencies.map((curr) => {
    const ex = exchangeTotals[curr] || {};
    const totalPaymentsReceived = paymentsReceived[curr] || 0;
    const totalPaymentsGiven = paymentsGiven[curr] || 0;
    const openingCashHeld = openingCash[curr] || 0;
    const adjustment = adjustments[curr] || 0;
    const totalReceived = decimal.add(decimal.add(totalPaymentsReceived, openingCashHeld), adjustment);
    const totalRateCut = ex.totalExchanged || 0;
    const grossINRFromExchanges = ex.totalGrossINR || 0;
    const netINRFromExchanges = ex.totalNetINR || 0;
    // Wallet balance only decreases when currency is actually GIVEN via Give Payment (not on Rate-Cut)
    const currentHolding = decimal.round2(Math.max(0, decimal.subtract(totalReceived, totalPaymentsGiven)));

    return {
      currency: curr,
      totalPaymentsReceived: decimal.round2(totalPaymentsReceived),
      totalPaymentsGiven: decimal.round2(totalPaymentsGiven),
      openingCashHeld: decimal.round2(openingCashHeld),
      manualAdjustment: decimal.round2(adjustment),
      totalReceived: decimal.round2(totalReceived),
      totalGiven: decimal.round2(totalPaymentsGiven),
      totalExchanged: decimal.round2(totalPaymentsGiven),
      totalRateCut: decimal.round2(totalRateCut),
      grossINRFromExchanges: decimal.round2(grossINRFromExchanges),
      netINRFromExchanges: decimal.round2(netINRFromExchanges),
      currentHolding
    };
  });

  return currency ? results[0] : results;
}

/**
 * Get the full currency wallet for a user.
 * Any payment received from any party in any currency (including INR) is added
 * to the wallet; any Give Payment subtracts from the wallet.
 * @param {string|ObjectId} userId
 * @returns {Promise<Array>}
 */
async function getWalletBalances(userId) {
  const userObjectId = new mongoose.Types.ObjectId(userId);

  // Run getCurrencyHoldings and all INR aggregations in PARALLEL (not sequential)
  const [
    holdings,
    inrPaymentReceiveAgg,
    inrPaymentGiveAgg,
    inrOpeningAgg,
    inrFromExchangesAgg,
    inrRateCutReturnAgg,
    inrAdjustmentAgg,
  ] = await Promise.all([
    getCurrencyHoldings(userId),
    Payment.aggregate([
      { $match: { user: userObjectId, currency: 'INR', isReversed: false, direction: { $ne: 'give' } } },
      { $group: { _id: null, total: { $sum: '$amountReceived' } } }
    ]),
    Payment.aggregate([
      { $match: { user: userObjectId, currency: 'INR', isReversed: false, direction: 'give' } },
      { $group: { _id: null, total: { $sum: '$amountReceived' } } }
    ]),
    OpeningBalance.aggregate([
      { $match: { user: userObjectId, currency: 'INR', balanceType: 'cash_held' } },
      { $group: { _id: null, total: { $sum: '$amount' } } }
    ]),
    CurrencyExchange.aggregate([
      { $match: { user: userObjectId, isReversed: false } },
      {
        $group: {
          _id: null,
          totalNetINR: { $sum: '$netINRReceived' },
          legacyReceived: { $sum: '$inrReceivedAmount' }
        }
      }
    ]),
    Payment.aggregate([
      { $match: { user: userObjectId, direction: 'receive', isReversed: false, 'rateCutReturn.isRateCutReturn': true } },
      { $group: { _id: null, totalInrReduction: { $sum: '$rateCutReturn.inrReduction' } } }
    ]),
    WalletAdjustment.aggregate([
      { $match: { user: userObjectId, currency: 'INR' } },
      { $group: { _id: null, total: { $sum: '$amount' } } }
    ]),
  ]);

  const inrPaymentsReceived = inrPaymentReceiveAgg.length > 0 ? inrPaymentReceiveAgg[0].total : 0;
  const inrPaymentsGiven = inrPaymentGiveAgg.length > 0 ? inrPaymentGiveAgg[0].total : 0;
  const inrOpeningCashHeld = inrOpeningAgg.length > 0 ? inrOpeningAgg[0].total : 0;
  const rawRateCutINR = inrFromExchangesAgg.length > 0 ? inrFromExchangesAgg[0].totalNetINR : 0;
  const inrRateCutReturned = inrRateCutReturnAgg.length > 0 ? inrRateCutReturnAgg[0].totalInrReduction : 0;
  const totalRateCutINR = Math.max(0, decimal.subtract(rawRateCutINR, inrRateCutReturned));
  const inrAdjustment = inrAdjustmentAgg.length > 0 ? inrAdjustmentAgg[0].total : 0;

  const inrTotalReceived = decimal.add(
    decimal.add(inrPaymentsReceived, inrOpeningCashHeld),
    inrAdjustment
  );
  const inrCurrentHolding = Math.max(0, decimal.subtract(inrTotalReceived, inrPaymentsGiven));

  holdings.push({
    currency: 'INR',
    totalPaymentsReceived: decimal.round2(inrPaymentsReceived),
    totalPaymentsGiven: decimal.round2(inrPaymentsGiven),
    openingCashHeld: decimal.round2(inrOpeningCashHeld),
    manualAdjustment: decimal.round2(inrAdjustment),
    totalReceived: decimal.round2(inrTotalReceived),
    totalGiven: decimal.round2(inrPaymentsGiven),
    totalExchanged: 0,
    totalRateCut: decimal.round2(totalRateCutINR),
    grossINRFromExchanges: decimal.round2(inrPaymentsReceived),
    netINRFromExchanges: decimal.round2(inrPaymentsReceived),
    pendingFromExchanges: decimal.round2(Math.max(0, decimal.subtract(totalRateCutINR, inrPaymentsReceived))),
    currentHolding: decimal.round2(inrCurrentHolding)
  });

  return holdings;
}

/**
 * Get comprehensive dashboard summary
 * @param {string|ObjectId} userId
 * @param {Object} filters
 * @returns {Promise<Object>}
 */
async function getDashboardSummary(userId, filters = {}) {
  const userObjectId = new mongoose.Types.ObjectId(userId);
  const matchFilter = { user: userObjectId };

  if (filters.startDate || filters.endDate) {
    matchFilter.saleDate = {};
    if (filters.startDate) matchFilter.saleDate.$gte = new Date(filters.startDate);
    if (filters.endDate) matchFilter.saleDate.$lte = new Date(filters.endDate);
  }

  if (filters.party) {
    matchFilter.party = new mongoose.Types.ObjectId(filters.party);
  }

  // Build payment filter (may differ from matchFilter if date range applies to paymentDate)
  const paymentFilter = { user: userObjectId, isReversed: false, direction: { $ne: 'give' } };
  if (filters.startDate || filters.endDate) {
    paymentFilter.paymentDate = {};
    if (filters.startDate) paymentFilter.paymentDate.$gte = new Date(filters.startDate);
    if (filters.endDate) paymentFilter.paymentDate.$lte = new Date(filters.endDate);
  }
  if (filters.party) {
    paymentFilter.party = new mongoose.Types.ObjectId(filters.party);
  }

  // Run all top-level DB queries in PARALLEL for maximum speed
  const [salesAgg, paymentAgg, parties, currencyHoldings, exchangeAgg] = await Promise.all([
    // 1. Sales aggregation
    Sale.aggregate([
      { $match: { ...matchFilter, status: { $ne: 'cancelled' } } },
      {
        $group: {
          _id: '$foreignCurrency',
          count: { $sum: 1 },
          totalINR: { $sum: '$saleAmountINR' },
          totalForeign: { $sum: '$saleAmountForeign' },
          totalProfitINR: { $sum: '$estimatedProfitINR' },
          totalProfitForeign: { $sum: '$estimatedProfitForeign' }
        }
      }
    ]),
    // 2. Payments aggregation
    Payment.aggregate([
      { $match: paymentFilter },
      {
        $group: {
          _id: '$currency',
          count: { $sum: 1 },
          totalReceived: { $sum: '$amountReceived' }
        }
      }
    ]),
    // 3a. Active parties list
    Party.find({ user: userObjectId, isActive: true }).select('name country preferredCurrency'),
    // 4. Currency Holdings
    getCurrencyHoldings(userId),
    // 5. Currency Exchanges total
    CurrencyExchange.aggregate([
      { $match: { user: userObjectId, isReversed: false } },
      {
        $group: {
          _id: null,
          totalNetINR: { $sum: '$netINRReceived' },
          totalGrossINR: { $sum: '$grossINRAmount' },
          totalFees: { $sum: '$exchangeFee' }
        }
      }
    ]),
  ]);

  // Process sales aggregation results
  let totalSalesINR = 0;
  let totalProfitINR = 0;
  let totalSalesCount = 0;
  let totalSalesUSD = 0;
  let totalProfitUSD = 0;
  const salesByCurrency = {};
  const profitByCurrency = {};

  salesAgg.forEach(group => {
    totalSalesINR = decimal.add(totalSalesINR, group.totalINR);
    totalProfitINR = decimal.add(totalProfitINR, group.totalProfitINR);
    totalSalesUSD = decimal.add(totalSalesUSD, group.totalForeign);
    totalProfitUSD = decimal.add(totalProfitUSD, group.totalProfitForeign);
    totalSalesCount += group.count;
    const currency = group._id || 'INR';
    salesByCurrency[currency] = {
      count: group.count,
      totalINR: decimal.round2(group.totalINR),
      totalForeign: decimal.round2(group.totalForeign),
      profitINR: decimal.round2(group.totalProfitINR)
    };
    profitByCurrency[currency] = {
      profitINR: decimal.round2(group.totalProfitINR || 0),
      profitForeign: decimal.round2(group.totalProfitForeign || 0)
    };
  });

  // Process payments aggregation results
  const paymentsByCurrency = {};
  let paymentsCount = 0;
  let totalReceivedINR = 0;
  let totalReceivedUSD = 0;
  paymentAgg.forEach(group => {
    paymentsCount += group.count;
    if (group._id === 'INR') {
      totalReceivedINR = decimal.add(totalReceivedINR, group.totalReceived);
    } else {
      totalReceivedUSD = decimal.add(totalReceivedUSD, group.totalReceived);
    }
    paymentsByCurrency[group._id] = {
      count: group.count,
      totalReceived: decimal.round2(group.totalReceived)
    };
  });

  // 3b. Outstanding calculation (runs after parties list is available, still fast - batched)
  const partyIds = parties.map(p => p._id);
  const [balMap, allSales] = await Promise.all([
    partyIds.length ? getAllPartyBalances(userId, partyIds) : Promise.resolve({}),
    partyIds.length
      ? Sale.find({ user: userObjectId, party: { $in: partyIds }, status: { $ne: 'cancelled' } })
      : Promise.resolve([]),
  ]);
  const salesByParty = {};
  partyIds.forEach(pid => { salesByParty[String(pid)] = []; });
  allSales.forEach(s => { const k = String(s.party); if (salesByParty[k]) salesByParty[k].push(s); });

  const partySummaries = parties.map((party) => {
    const k = String(party._id);
    const balances = balMap[k] || [];
    const partySales = salesByParty[k] || [];
    const profitINR = partySales.reduce((sum, s) => decimal.add(sum, s.estimatedProfitINR || 0), 0);
    const totalINR = partySales.reduce((sum, s) => decimal.add(sum, s.saleAmountINR), 0);
    return {
      partyId: party._id,
      name: party.name,
      country: party.country,
      preferredCurrency: party.preferredCurrency,
      balances,
      totalSalesINR: decimal.round2(totalINR),
      profitINR: decimal.round2(profitINR)
    };
  });

  // Process exchange aggregation results
  const inrFromExchanges = exchangeAgg.length > 0 ? {
    netINR: decimal.round2(exchangeAgg[0].totalNetINR),
    grossINR: decimal.round2(exchangeAgg[0].totalGrossINR),
    exchangeFees: decimal.round2(exchangeAgg[0].totalFees)
  } : { netINR: 0, grossINR: 0, exchangeFees: 0 };

  // Outstanding by currency across all active parties
  const outstandingByCurrency = {};
  let totalOutstandingINR = 0;
  let totalOutstandingUSD = 0;
  partySummaries.forEach((ps) => {
    (ps.balances || []).forEach((b) => {
      if (b.outstanding > 0.001) {
        outstandingByCurrency[b.currency] = decimal.round2(
          decimal.add(outstandingByCurrency[b.currency] || 0, b.outstanding)
        );
        if (b.currency === 'INR') {
          totalOutstandingINR = decimal.add(totalOutstandingINR, b.outstanding);
        } else {
          totalOutstandingUSD = decimal.add(totalOutstandingUSD, b.outstanding);
        }
      }
    });
  });

  const overview = {
    totalSalesINR: decimal.round2(totalSalesINR),
    totalProfitINR: decimal.round2(totalProfitINR),
    totalSalesUSD: decimal.round2(totalSalesUSD),
    totalProfitUSD: decimal.round2(totalProfitUSD),
    totalReceivedUSD: decimal.round2(totalReceivedUSD),
    totalOutstandingUSD: decimal.round2(totalOutstandingUSD),
    inrFromExchanges: inrFromExchanges.netINR,
    totalSalesCount,
    paymentsCount,
    totalReceivedINR: decimal.round2(totalReceivedINR),
    totalOutstandingINR: decimal.round2(totalOutstandingINR)
  };

  return {
    overview,
    // Top-level aliases (kept for backwards compatibility with older clients)
    totalSalesINR: overview.totalSalesINR,
    totalProfitINR: overview.totalProfitINR,
    totalSalesUSD: overview.totalSalesUSD,
    totalProfitUSD: overview.totalProfitUSD,
    totalReceivedUSD: overview.totalReceivedUSD,
    totalOutstandingUSD: overview.totalOutstandingUSD,
    totalSalesCount,
    paymentsCount,
    totalReceivedINR: overview.totalReceivedINR,
    totalOutstandingINR: overview.totalOutstandingINR,
    outstandingByCurrency,
    salesByCurrency,
    profitByCurrency,
    paymentsByCurrency,
    currencyHoldings,
    inrFromExchanges,
    partySummaries
  };
}

/**
 * Compute available (unallocated & unreturned) advance balance for a sales party.
 * @param {string|ObjectId} userId
 * @param {string|ObjectId} partyId
 * @param {string|null} currency - optional currency filter
 * @returns {Promise<{ byCurrency: Object<string, number>, receivePayments: Array }>}
 */
async function getPartyAvailableAdvance(userId, partyId, currency = null) {
  const userObjectId = new mongoose.Types.ObjectId(userId);
  const partyObjectId = new mongoose.Types.ObjectId(partyId);

  const payFilter = { user: userObjectId, party: partyObjectId, isReversed: false };
  if (currency) payFilter.currency = currency;

  const [payments, balances] = await Promise.all([
    Payment.find(payFilter).sort({ paymentDate: 1, createdAt: 1 }),
    getPartyBalances(userId, partyId),
  ]);
  const receivePayments = payments.filter(p => !p.direction || p.direction === 'receive');
  const givePayments = payments.filter(p => p.direction === 'give');

  const receiveIds = receivePayments.map(p => p._id);
  const allocations = receiveIds.length
    ? await PaymentAllocation.find({ user: userObjectId, payment: { $in: receiveIds }, isReversed: false })
    : [];

  const allocByPayment = {};
  allocations.forEach(a => {
    const pid = String(a.payment);
    allocByPayment[pid] = decimal.add(allocByPayment[pid] || 0, a.allocatedAmount);
  });

  const rawByCurrency = {};
  const enrichedReceive = [];
  for (const p of receivePayments) {
    const saleUsed = allocByPayment[String(p._id)] || 0;
    const obUsed = (p.openingBalanceAllocations || []).reduce((s, oa) => decimal.add(s, oa.allocatedAmount || 0), 0);
    const used = decimal.add(saleUsed, obUsed);
    const unalloc = Math.max(0, decimal.round2(decimal.subtract(p.amountReceived, used)));
    if (unalloc > 0.001) {
      rawByCurrency[p.currency] = decimal.add(rawByCurrency[p.currency] || 0, unalloc);
      enrichedReceive.push({ payment: p, unallocated: unalloc });
    }
  }

  const returnedByCurrency = {};
  for (const p of givePayments) {
    returnedByCurrency[p.currency] = decimal.add(returnedByCurrency[p.currency] || 0, p.amountReceived);
  }

  const byCurrency = {};
  const payableByCurrency = {};
  const totalGiveableByCurrency = {};
  (balances || []).forEach(b => {
    byCurrency[b.currency] = b.advance || 0;
    payableByCurrency[b.currency] = b.payableDue || 0;
    totalGiveableByCurrency[b.currency] = decimal.round2(decimal.add(b.advance || 0, b.payableDue || 0));
  });

  return {
    byCurrency,
    payableByCurrency,
    totalGiveableByCurrency,
    availableInCurrency: currency ? (byCurrency[currency] || 0) : null,
    payableInCurrency: currency ? (payableByCurrency[currency] || 0) : null,
    totalGiveableInCurrency: currency ? (totalGiveableByCurrency[currency] || 0) : null,
    receivePayments: enrichedReceive,
  };
}

/**
 * Compute Exchange Party dues from Rate-Cuts and Give/Receive Payments:
 * - Currency Given Due (per foreign currency): Rate-Cut currency decided - Currency given via Give Payment
 * - INR Receive Due (in INR): Rate-Cut net INR decided - INR received via Receive Payment
 * @param {string|ObjectId} userId
 * @param {Object|string|ObjectId} partyOrId
 */
async function getExchangePartyDues(userId, partyOrId) {
  const userObjectId = new mongoose.Types.ObjectId(userId);
  const party = (partyOrId && typeof partyOrId === 'object' && partyOrId.name)
    ? partyOrId
    : await Party.findOne({ _id: partyOrId, user: userObjectId });

  if (!party) {
    return {
      currencyGivenDue: [],
      inrReceiveDue: { totalDecidedINR: 0, totalReceivedINR: 0, dueINR: 0, excessReceivedINR: 0 },
      totalRateCuts: 0
    };
  }

  const partyObjectId = party._id;

  const [rateCuts, payments, openingBalances] = await Promise.all([
    CurrencyExchange.find({
      user: userObjectId,
      isReversed: false,
      $or: [
        { party: partyObjectId },
        { exchangePartyName: new RegExp(`^${party.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }
      ]
    }).sort({ exchangeDate: 1, createdAt: 1 }),
    Payment.find({
      user: userObjectId,
      party: partyObjectId,
      isReversed: false
    }).sort({ paymentDate: 1, createdAt: 1 }),
    OpeningBalance.find({
      user: userObjectId,
      party: partyObjectId
    }),
  ]);

  const rateCutIds = rateCuts.map(r => r._id);
  const legacyInrPayments = rateCutIds.length
    ? await ExchangeINRPayment.find({ user: userObjectId, exchange: { $in: rateCutIds } })
    : [];

  return computeExchangePartyDuesFromDocs(rateCuts, payments, openingBalances, legacyInrPayments);
}

function computeExchangePartyDuesFromDocs(rateCuts, payments, openingBalances = [], legacyInrPayments = []) {
  const decidedByCurr = {};
  const givenByCurr = {};
  let totalDecidedINR = 0;
  let totalReceivedINR = 0;

  for (const rc of rateCuts) {
    const curr = rc.foreignCurrency || 'USD';
    decidedByCurr[curr] = decimal.add(decidedByCurr[curr] || 0, rc.foreignAmountExchanged || 0);
    totalDecidedINR = decimal.add(totalDecidedINR, rc.netINRReceived || 0);
  }

  for (const p of payments) {
    if (p.direction === 'give' && p.currency !== 'INR') {
      givenByCurr[p.currency] = decimal.add(givenByCurr[p.currency] || 0, p.amountReceived || 0);
    } else if (p.direction === 'receive' && p.currency === 'INR') {
      totalReceivedINR = decimal.add(totalReceivedINR, p.amountReceived || 0);
    } else if (p.direction === 'receive' && p.currency !== 'INR') {
      // Explicit receive of foreign currency from an exchange party returns currency back to our wallet.
      givenByCurr[p.currency] = decimal.subtract(givenByCurr[p.currency] || 0, p.amountReceived || 0);
      if (p.rateCutReturn?.isRateCutReturn) {
        // Rate-Cut Return also reduces decided currency & decided INR so Currency Given Due stays unaffected
        // while INR Receive Due drops by the canceled portion.
        decidedByCurr[p.currency] = decimal.subtract(decidedByCurr[p.currency] || 0, p.amountReceived || 0);
        totalDecidedINR = decimal.subtract(totalDecidedINR, p.rateCutReturn.inrReduction || 0);
      }
    } else if (!p.direction && p.currency !== 'INR') {
      // Legacy payments saved without direction represented foreign currency handed to the exchange party
      givenByCurr[p.currency] = decimal.add(givenByCurr[p.currency] || 0, p.amountReceived || 0);
    } else if (!p.direction && p.currency === 'INR') {
      totalReceivedINR = decimal.add(totalReceivedINR, p.amountReceived || 0);
    }
  }

  for (const ip of legacyInrPayments) {
    totalReceivedINR = decimal.add(totalReceivedINR, ip.amountINR || 0);
  }

  for (const ob of openingBalances) {
    if (ob.currency === 'INR') {
      if (ob.balanceType === 'receivable') {
        totalDecidedINR = decimal.add(totalDecidedINR, ob.amount || 0);
      } else if (ob.balanceType === 'payable' || ob.balanceType === 'cash_held') {
        totalReceivedINR = decimal.add(totalReceivedINR, ob.amount || 0);
      }
    } else if (ob.currency) {
      if (ob.balanceType === 'payable') {
        decidedByCurr[ob.currency] = decimal.add(decidedByCurr[ob.currency] || 0, ob.amount || 0);
      } else if (ob.balanceType === 'receivable' || ob.balanceType === 'cash_held') {
        givenByCurr[ob.currency] = decimal.add(givenByCurr[ob.currency] || 0, ob.amount || 0);
      }
    }
  }

  const allCurr = new Set([...Object.keys(decidedByCurr), ...Object.keys(givenByCurr)]);
  const currencyGivenDue = Array.from(allCurr).map((curr) => {
    const totalDecided = Math.max(0, decimal.round2(decidedByCurr[curr] || 0));
    const totalGiven = Math.max(0, decimal.round2(givenByCurr[curr] || 0));
    const due = Math.max(0, decimal.round2(decimal.subtract(totalDecided, totalGiven)));
    const excessGiven = Math.max(0, decimal.round2(decimal.subtract(totalGiven, totalDecided)));
    return { currency: curr, totalDecided, totalGiven, due, excessGiven };
  });

  const roundedDecidedINR = Math.max(0, decimal.round2(totalDecidedINR));
  const roundedReceivedINR = decimal.round2(totalReceivedINR);

  return {
    currencyGivenDue,
    inrReceiveDue: {
      totalDecidedINR: roundedDecidedINR,
      totalReceivedINR: roundedReceivedINR,
      dueINR: Math.max(0, decimal.round2(decimal.subtract(roundedDecidedINR, roundedReceivedINR))),
      excessReceivedINR: Math.max(0, decimal.round2(decimal.subtract(roundedReceivedINR, roundedDecidedINR))),
    },
    totalRateCuts: rateCuts.length,
  };
}

/**
 * Batch-compute Exchange Party dues for a list of exchange parties.
 */
async function getAllExchangePartyDues(userId, exchangeParties) {
  const userObjectId = new mongoose.Types.ObjectId(userId);
  if (!exchangeParties || exchangeParties.length === 0) return {};

  const partyIds = exchangeParties.map(p => p._id);

  const [rateCuts, payments, openingBalances] = await Promise.all([
    CurrencyExchange.find({
      user: userObjectId,
      isReversed: false
    }),
    Payment.find({ user: userObjectId, party: { $in: partyIds }, isReversed: false }),
    OpeningBalance.find({ user: userObjectId, party: { $in: partyIds } }),
  ]);

  const rateCutIds = rateCuts.map(r => r._id);
  const legacyInrPayments = rateCutIds.length
    ? await ExchangeINRPayment.find({ user: userObjectId, exchange: { $in: rateCutIds } })
    : [];

  const rcByParty = {};
  const payByParty = {};
  const obByParty = {};
  const legacyByRc = {};
  const nameToId = {};

  exchangeParties.forEach(p => {
    const k = String(p._id);
    rcByParty[k] = [];
    payByParty[k] = [];
    obByParty[k] = [];
    nameToId[p.name.trim().toLowerCase()] = k;
  });

  rateCuts.forEach(rc => {
    const partyKey = rc.party ? String(rc.party) : null;
    const nameKey = rc.exchangePartyName ? nameToId[rc.exchangePartyName.trim().toLowerCase()] : null;
    const k = (partyKey && rcByParty[partyKey]) ? partyKey : nameKey;
    if (k && rcByParty[k]) rcByParty[k].push(rc);
  });
  payments.forEach(p => {
    const k = String(p.party);
    if (payByParty[k]) payByParty[k].push(p);
  });
  openingBalances.forEach(ob => {
    const k = String(ob.party);
    if (obByParty[k]) obByParty[k].push(ob);
  });
  legacyInrPayments.forEach(ip => {
    const rcid = String(ip.exchange);
    if (!legacyByRc[rcid]) legacyByRc[rcid] = [];
    legacyByRc[rcid].push(ip);
  });

  const result = {};
  exchangeParties.forEach(p => {
    const k = String(p._id);
    const partyLegacy = [];
    (rcByParty[k] || []).forEach(rc => {
      if (legacyByRc[String(rc._id)]) partyLegacy.push(...legacyByRc[String(rc._id)]);
    });
    result[k] = computeExchangePartyDuesFromDocs(
      rcByParty[k] || [],
      payByParty[k] || [],
      obByParty[k] || [],
      partyLegacy
    );
  });
  return result;
}

/**
 * Get per-sale multi-currency payment breakdown for a sales party.
 * Shows how each sale (e.g. 10,000 USD) was settled across multiple currencies (e.g. GBP + USD).
 */
async function getPartySalesWithBreakdown(userId, partyId) {
  const userObjectId = new mongoose.Types.ObjectId(userId);
  const partyObjectId = new mongoose.Types.ObjectId(partyId);

  const [sales, { saleOffsets }] = await Promise.all([
    Sale.find({ user: userObjectId, party: partyObjectId, status: { $ne: 'cancelled' } })
      .sort({ saleDate: -1, createdAt: -1 }),
    getPartyPayableOffsetsBatch(userId, [partyId]),
  ]);

  const saleIds = sales.map(s => s._id);
  const allocations = saleIds.length
    ? await PaymentAllocation.find({ user: userObjectId, sale: { $in: saleIds }, isReversed: false })
        .populate('payment', 'paymentDate currency amountReceived paymentMethod bankReference')
    : [];

  const allocsBySale = {};
  allocations.forEach(a => {
    const sid = String(a.sale);
    if (!allocsBySale[sid]) allocsBySale[sid] = [];
    allocsBySale[sid].push(a);
  });

  const breakdowns = {};
  for (const sale of sales) {
    const isForeign = Boolean(sale.foreignCurrency && sale.foreignCurrency !== 'INR' && sale.saleAmountForeign > 0);
    const saleCurr = isForeign ? sale.foreignCurrency : 'INR';
    const totalSale = decimal.round2(isForeign ? sale.saleAmountForeign : sale.saleAmountINR);
    const saleAllocs = allocsBySale[String(sale._id)] || [];
    const byCurr = {};
    let totalSettled = 0;

    for (const a of saleAllocs) {
      const payCurr = a.currency || a.payment?.currency || saleCurr;
      let settled = 0;
      if (payCurr === saleCurr) {
        settled = a.allocatedAmount;
      } else if (a.settlementAmountInSaleCurrency) {
        settled = a.settlementAmountInSaleCurrency;
      } else if (a.isCrossCurrency && a.exchangeRateUsed) {
        settled = decimal.multiply(a.allocatedAmount, a.exchangeRateUsed);
      }
      totalSettled = decimal.add(totalSettled, settled);
      if (!byCurr[payCurr]) {
        byCurr[payCurr] = {
          currency: payCurr,
          paidAmount: 0,
          settledAmount: 0,
          isCrossCurrency: payCurr !== saleCurr,
          rates: []
        };
      }
      byCurr[payCurr].paidAmount = decimal.add(byCurr[payCurr].paidAmount, a.allocatedAmount);
      byCurr[payCurr].settledAmount = decimal.add(byCurr[payCurr].settledAmount, settled);
      if (a.exchangeRateUsed && !byCurr[payCurr].rates.includes(a.exchangeRateUsed)) {
        byCurr[payCurr].rates.push(a.exchangeRateUsed);
      }
    }

    const payableOffset = decimal.round2(saleOffsets[String(sale._id)] || 0);
    const effectiveSettled = decimal.round2(decimal.add(totalSettled, payableOffset));
    const outstanding = Math.max(0, decimal.round2(decimal.subtract(totalSale, effectiveSettled)));

    breakdowns[String(sale._id)] = {
      saleId: sale._id,
      currency: saleCurr,
      totalSale,
      totalSettled: decimal.round2(totalSettled),
      payableOffset,
      outstanding,
      paidBreakdown: Object.values(byCurr).map(b => ({
        currency: b.currency,
        paidAmount: decimal.round2(b.paidAmount),
        settledAmount: decimal.round2(b.settledAmount),
        isCrossCurrency: b.isCrossCurrency,
        rates: b.rates
      }))
    };
  }

  return breakdowns;
}

/**
 * Get unpaid receivable Opening Balances for a party (or all parties if partyId is null),
 * accounting for payable OB offsets and payment openingBalanceAllocations.
 */
async function getOpeningBalanceOutstandings(userId, partyId = null, currency = null) {
  const userObjectId = new mongoose.Types.ObjectId(userId);
  const obFilter = { user: userObjectId, balanceType: 'receivable' };
  if (partyId) obFilter.party = new mongoose.Types.ObjectId(partyId);
  if (currency) obFilter.currency = currency;

  const payFilter = { user: userObjectId, isReversed: false, 'openingBalanceAllocations.0': { $exists: true } };
  if (partyId) payFilter.party = new mongoose.Types.ObjectId(partyId);

  const [openingBalances, payments] = await Promise.all([
    OpeningBalance.find(obFilter).populate('party', 'name country partyType').sort({ effectiveDate: 1, createdAt: 1 }),
    Payment.find(payFilter).select('openingBalanceAllocations'),
  ]);

  const paidByOb = {};
  payments.forEach(p => {
    (p.openingBalanceAllocations || []).forEach(oa => {
      const k = String(oa.openingBalance);
      const settled = oa.settlementAmountInOBCurrency || oa.allocatedAmount || 0;
      paidByOb[k] = decimal.add(paidByOb[k] || 0, settled);
    });
  });

  const partyIds = [...new Set(openingBalances.map(ob => ob.party?._id || ob.party).filter(Boolean))];
  const { obOffsets } = await getPartyPayableOffsetsBatch(userId, partyIds);

  const results = [];
  for (const ob of openingBalances) {
    const idStr = String(ob._id);
    const offset = decimal.round2(obOffsets[idStr] || 0);
    const paid = decimal.round2(paidByOb[idStr] || 0);
    const remaining = Math.max(0, decimal.round2(decimal.subtract(decimal.subtract(ob.amount, offset), paid)));
    results.push({
      ob,
      currency: ob.currency,
      totalAmount: decimal.round2(ob.amount),
      payableOffset: offset,
      paidAmount: paid,
      remaining,
    });
  }
  return results;
}

/**
 * Auto-allocate an incoming payment against a party's unpaid receivable Opening Balances
 * in the same currency (FIFO). Returns { obAllocations, remainingPaymentAmount }.
 */
async function computeAutoOpeningBalanceAllocation(userId, partyId, amount, paymentCurrency) {
  const obList = await getOpeningBalanceOutstandings(userId, partyId, paymentCurrency);
  const obAllocations = [];
  let remaining = parseFloat(amount) || 0;

  for (const item of obList) {
    if (remaining <= 0.001) break;
    if (item.remaining <= 0.001) continue;
    const alloc = decimal.round2(Math.min(item.remaining, remaining));
    if (alloc > 0) {
      obAllocations.push({
        openingBalance: item.ob._id,
        allocatedAmount: alloc,
        currency: paymentCurrency,
        isCrossCurrency: false,
      });
      remaining = decimal.round2(decimal.subtract(remaining, alloc));
    }
  }

  return { obAllocations, remainingPaymentAmount: remaining };
}

module.exports = {
  computeDirectAllocatedForSale,
  computePartyPayableOffsets,
  getPartyPayableOffsetsBatch,
  getSaleOutstanding,
  recalculateSaleStatus,
  recalculatePartySalesStatus,
  computePartyBalances,
  getPartyBalances,
  getAllPartyBalances,
  computeAutoPaymentAllocation,
  getOpeningBalanceOutstandings,
  computeAutoOpeningBalanceAllocation,
  getPartyAvailableAdvance,
  getExchangePartyDues,
  getAllExchangePartyDues,
  computeExchangePartyDuesFromDocs,
  getPartySalesWithBreakdown,
  getCurrencyHoldings,
  getWalletBalances,
  getDashboardSummary
};
