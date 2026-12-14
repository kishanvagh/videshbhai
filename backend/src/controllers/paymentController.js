const Payment = require('../models/Payment');
const Sale = require('../models/Sale');
const Party = require('../models/Party');
const CurrencyExchange = require('../models/CurrencyExchange');
const OpeningBalance = require('../models/OpeningBalance');
const PaymentAllocation = require('../models/PaymentAllocation');
const AuditLog = require('../models/AuditLog');
const accountingService = require('../services/accountingService');
const { success, error } = require('../utils/apiResponse');
const decimal = require('../utils/decimal');

// @desc    Get paginated payments with filters
// @route   GET /api/payments
// @access  Private
const getPayments = async (req, res, next) => {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const skip = (page - 1) * limit;

    const filter = { user: req.user.id };

    if (req.query.party) {
      filter.party = req.query.party;
    }

    if (req.query.currency) {
      filter.currency = req.query.currency;
    }

    if (req.query.method) {
      filter.paymentMethod = req.query.method;
    }

    if (req.query.isAdvance !== undefined) {
      filter.isAdvance = req.query.isAdvance === 'true';
    }

    if (req.query.isReversed !== undefined) {
      filter.isReversed = req.query.isReversed === 'true';
    }

    if (req.query.direction === 'give') {
      filter.direction = 'give';
    } else if (req.query.direction === 'receive') {
      filter.$or = [{ direction: 'receive' }, { direction: { $exists: false } }];
    }

    if (req.query.startDate || req.query.endDate) {
      filter.paymentDate = {};
      if (req.query.startDate) filter.paymentDate.$gte = new Date(req.query.startDate);
      if (req.query.endDate) filter.paymentDate.$lte = new Date(req.query.endDate);
    }

    const total = await Payment.countDocuments(filter);
    const payments = await Payment.find(filter)
      .populate('party', 'name country preferredCurrency partyType')
      .sort({ paymentDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit);

    // Attach allocation stats to each payment
    const paymentIds = payments.map(p => p._id);
    const allocations = await PaymentAllocation.find({
      payment: { $in: paymentIds },
      isReversed: false
    }).populate('sale', 'invoiceNumber foreignCurrency saleAmountForeign saleAmountINR');

    const paymentsWithStats = payments.map(p => {
      const dir = p.direction || 'receive';
      if (dir === 'give' || p.party?.partyType === 'exchange') {
        return {
          ...p.toObject(),
          direction: dir,
          totalAllocated: 0,
          unallocatedAmount: 0,
          settledDetails: []
        };
      }
      const pAllocations = allocations.filter(a => a.payment.toString() === p._id.toString());
      const pObAllocations = p.openingBalanceAllocations || [];
      const saleAllocated = pAllocations.reduce((sum, a) => decimal.add(sum, a.allocatedAmount), 0);
      const obAllocated = pObAllocations.reduce((sum, oa) => decimal.add(sum, oa.allocatedAmount || 0), 0);
      const totalAllocated = decimal.add(saleAllocated, obAllocated);
      const unallocated = Math.max(0, decimal.subtract(p.amountReceived, totalAllocated));
      const settledDetails = [
        ...pAllocations.map(a => {
          const s = a.sale;
          const targetCurrency = (s && s.foreignCurrency && s.foreignCurrency !== 'INR' && s.saleAmountForeign > 0)
            ? s.foreignCurrency
            : 'INR';
          const settledAmount = targetCurrency === p.currency
            ? a.allocatedAmount
            : (a.settlementAmountInSaleCurrency || (a.exchangeRateUsed ? decimal.multiply(a.allocatedAmount, a.exchangeRateUsed) : a.allocatedAmount));
          return {
            invoiceNumber: s?.invoiceNumber || '',
            targetCurrency,
            allocatedAmount: decimal.round2(a.allocatedAmount),
            settledAmount: decimal.round2(settledAmount),
            isCrossCurrency: targetCurrency !== p.currency,
            exchangeRateUsed: a.exchangeRateUsed || null
          };
        }),
        ...pObAllocations.map(oa => {
          const targetCurrency = oa.currency || p.currency;
          const settledAmount = targetCurrency === p.currency
            ? (oa.allocatedAmount || 0)
            : (oa.settlementAmountInOBCurrency || (oa.exchangeRateUsed ? decimal.multiply(oa.allocatedAmount, oa.exchangeRateUsed) : oa.allocatedAmount));
          return {
            invoiceNumber: 'OB-' + String(oa.openingBalance).slice(-6).toUpperCase(),
            targetCurrency,
            allocatedAmount: decimal.round2(oa.allocatedAmount || 0),
            settledAmount: decimal.round2(settledAmount),
            isCrossCurrency: targetCurrency !== p.currency,
            exchangeRateUsed: oa.exchangeRateUsed || null
          };
        })
      ];
      return {
        ...p.toObject(),
        direction: dir,
        totalAllocated: decimal.round2(totalAllocated),
        unallocatedAmount: decimal.round2(unallocated),
        settledDetails
      };
    });

    return success(res, {
      payments: paymentsWithStats,
      pagination: {
        total,
        page,
        pages: Math.ceil(total / limit),
        limit
      }
    }, 'Payments fetched successfully');
  } catch (err) {
    next(err);
  }
};

// @desc    Create a new payment (receive or give) with optional immediate allocations
// @route   POST /api/payments
// @access  Private
const createPayment = async (req, res, next) => {
  try {
    const {
      party: partyId,
      paymentDate,
      amountReceived,
      amount,
      currency,
      paymentMethod,
      bankReference,
      referenceNumber,
      notes,
      isAdvance,
      direction: rawDirection,
      allocations,
      openingBalanceAllocations,
      rateCutReturn,
      isRateCutReturn,
      exchangeId,
      inrReduction
    } = req.body;

    if (!partyId) {
      return error(res, 'Party is required', 400);
    }

    const direction = rawDirection === 'give' ? 'give' : 'receive';
    const numericAmount = parseFloat(amountReceived ?? amount);
    if (isNaN(numericAmount) || numericAmount <= 0) {
      return error(res, 'Amount must be a positive number', 400);
    }

    const party = await Party.findOne({ _id: partyId, user: req.user.id });
    if (!party) {
      return error(res, 'Party not found or does not belong to you', 404);
    }

    const isExchangeParty = party.partyType === 'exchange';
    let paymentCurrency = currency || party.preferredCurrency || 'INR';

    // Enforce business flow rules by party type and direction
    if (direction === 'receive') {
      if (isExchangeParty) {
        // Receiving INR settles INR Receive Due; receiving any foreign currency (USD, GBP, EUR, etc.)
        // returns unconverted/excess currency back into our Currency Wallet.
        paymentCurrency = currency || 'INR';
      }
    } else {
      // direction === 'give'
      if (isExchangeParty) {
        // Giving payment to an exchange party is in foreign currency (not INR)
        if (paymentCurrency === 'INR') {
          return error(res, 'Give payment to an exchange party must be in foreign currency', 400);
        }
      } else {
        // Returning advance payment or paying payable opening balance to a sales party
        const adv = await accountingService.getPartyAvailableAdvance(req.user.id, partyId, paymentCurrency);
        const totalGiveable = adv.totalGiveableInCurrency ?? adv.availableInCurrency ?? 0;
        if (totalGiveable < numericAmount - 0.001) {
          return error(
            res,
            `Cannot give ${numericAmount} ${paymentCurrency}. Available advance / payable due for ${party.name} is ${totalGiveable} ${paymentCurrency}.`,
            400
          );
        }
      }

      // Check wallet balance before giving out currency
      if (paymentCurrency === 'INR') {
        const wallet = await accountingService.getWalletBalances(req.user.id);
        const inrWallet = wallet.find(w => w.currency === 'INR');
        if (inrWallet && inrWallet.currentHolding < numericAmount - 0.001) {
          return error(res, `Insufficient INR wallet balance. Available: ${inrWallet.currentHolding}, Requested: ${numericAmount}`, 400);
        }
      } else {
        const holding = await accountingService.getCurrencyHoldings(req.user.id, paymentCurrency);
        if (holding && holding.currentHolding < numericAmount - 0.001) {
          return error(res, `Insufficient ${paymentCurrency} wallet balance. Available: ${holding.currentHolding}, Requested: ${numericAmount}`, 400);
        }
      }
    }

    // Validate allocations array if provided (only for receive payments from sales parties)
    let totalAllocatedToApply = 0;
    let effectiveAllocations = (direction === 'receive' && !isExchangeParty && allocations && Array.isArray(allocations))
      ? allocations
      : [];
    let effectiveObAllocations = (direction === 'receive' && !isExchangeParty && openingBalanceAllocations && Array.isArray(openingBalanceAllocations))
      ? openingBalanceAllocations
      : [];

    // AUTO-ALLOCATE: when no invoice or opening-balance allocations were specified for a sales party receipt
    // and not explicitly marked as advance, settle unpaid receivable Opening Balances first, then oldest Sales.
    if (
      direction === 'receive' &&
      !isExchangeParty &&
      effectiveAllocations.length === 0 &&
      effectiveObAllocations.length === 0 &&
      !Boolean(isAdvance)
    ) {
      const obAuto = await accountingService.computeAutoOpeningBalanceAllocation(
        req.user.id,
        partyId,
        numericAmount,
        paymentCurrency
      );
      effectiveObAllocations = obAuto.obAllocations;
      if (obAuto.remainingPaymentAmount > 0.001) {
        effectiveAllocations = await accountingService.computeAutoPaymentAllocation(
          req.user.id,
          partyId,
          obAuto.remainingPaymentAmount,
          paymentCurrency
        );
      }
    }

    // Validate opening balance allocations if any
    const validatedObAllocations = [];
    if (effectiveObAllocations.length > 0) {
      const obOutstandings = await accountingService.getOpeningBalanceOutstandings(req.user.id, partyId);
      const obOutMap = {};
      obOutstandings.forEach(item => { obOutMap[String(item.ob._id)] = item; });

      for (const item of effectiveObAllocations) {
        const itemAmount = parseFloat(item.allocatedAmount ?? item.amountAllocated);
        if (isNaN(itemAmount) || itemAmount <= 0) {
          return error(res, 'Each opening balance allocation amount must be greater than zero', 400);
        }
        totalAllocatedToApply = decimal.add(totalAllocatedToApply, itemAmount);

        const obInfo = obOutMap[String(item.openingBalance)];
        if (!obInfo) {
          return error(res, `Opening balance ${item.openingBalance} not found for this party`, 404);
        }

        const isCross = Boolean(item.isCrossCurrency) || (obInfo.currency !== paymentCurrency);
        let settledAmount = itemAmount;
        if (isCross && item.settlementAmountInOBCurrency) {
          settledAmount = parseFloat(item.settlementAmountInOBCurrency);
        } else if (isCross && item.exchangeRateUsed) {
          settledAmount = decimal.multiply(itemAmount, parseFloat(item.exchangeRateUsed));
        }

        if (settledAmount > obInfo.remaining + 0.01) {
          return error(res, `Allocation of ${settledAmount} ${obInfo.currency} exceeds opening balance due ${obInfo.remaining} ${obInfo.currency}`, 400);
        }

        validatedObAllocations.push({
          openingBalance: obInfo.ob._id,
          allocatedAmount: decimal.round2(itemAmount),
          currency: obInfo.currency,
          isCrossCurrency: isCross,
          exchangeRateUsed: item.exchangeRateUsed ? Number(item.exchangeRateUsed) : null,
          settlementAmountInOBCurrency: decimal.round2(settledAmount),
        });
      }
    }

    if (effectiveAllocations && effectiveAllocations.length > 0) {
      for (const item of effectiveAllocations) {
        const itemAmount = parseFloat(item.allocatedAmount ?? item.amountAllocated);
        if (isNaN(itemAmount) || itemAmount <= 0) {
          return error(res, 'Each allocation amount must be greater than zero', 400);
        }
        totalAllocatedToApply = decimal.add(totalAllocatedToApply, itemAmount);

        // Check sale existence and outstanding balance
        const sale = await Sale.findOne({ _id: item.sale, user: req.user.id });
        if (!sale) {
          return error(res, `Sale ${item.sale} not found`, 404);
        }
        if (sale.status === 'cancelled') {
          return error(res, `Cannot allocate payment to cancelled sale ${sale.invoiceNumber}`, 400);
        }

        const outstanding = await accountingService.getSaleOutstanding(sale._id);
        const isForeign = sale.foreignCurrency && sale.foreignCurrency !== 'INR' && sale.saleAmountForeign > 0;
        const availableOutstanding = isForeign ? outstanding.outstandingForeign : outstanding.outstandingINR;

        let settledAmount = itemAmount;
        if (item.isCrossCurrency && item.settlementAmountInSaleCurrency) {
          settledAmount = parseFloat(item.settlementAmountInSaleCurrency);
        }

        if (settledAmount > availableOutstanding + 0.01) {
          return error(res, `Allocation of ${settledAmount} exceeds outstanding balance ${availableOutstanding} for invoice ${sale.invoiceNumber}`, 400);
        }
      }
    }

    if (totalAllocatedToApply > numericAmount + 0.01) {
      return error(res, `Total allocations (${totalAllocatedToApply}) cannot exceed payment amount (${numericAmount})`, 400);
    }

    // Determine if advance (only sales-party receive payments with no allocations at all)
    const effectiveIsAdvance = direction === 'receive' && !isExchangeParty && (Boolean(isAdvance) || (effectiveAllocations.length === 0 && validatedObAllocations.length === 0));

    // Handle Rate-Cut Return when an exchange party returns foreign currency against a finalized Rate-Cut
    let rateCutReturnPayload = null;
    const wantRateCutReturn = Boolean(rateCutReturn?.isRateCutReturn ?? isRateCutReturn);
    if (direction === 'receive' && isExchangeParty && paymentCurrency !== 'INR' && wantRateCutReturn) {
      const targetExchangeId = rateCutReturn?.exchange ?? exchangeId ?? null;
      let resolvedExchangeId = null;
      let resolvedInrReduction = decimal.round2(parseFloat(rateCutReturn?.inrReduction ?? inrReduction ?? 0) || 0);

      if (resolvedInrReduction < 0) {
        return error(res, 'INR reduction cannot be negative', 400);
      }

      if (targetExchangeId) {
        const rc = await CurrencyExchange.findOne({
          _id: targetExchangeId,
          user: req.user.id,
          party: partyId,
          isReversed: false,
        });
        if (!rc) {
          return error(res, 'Selected Rate-Cut not found for this exchange party', 404);
        }
        if (rc.foreignCurrency !== paymentCurrency) {
          return error(
            res,
            `Rate-Cut currency (${rc.foreignCurrency}) does not match returned currency (${paymentCurrency})`,
            400
          );
        }
        resolvedExchangeId = rc._id;
        if (resolvedInrReduction <= 0 && (rc.exchangeRate || 0) > 0) {
          resolvedInrReduction = decimal.round2(numericAmount * rc.exchangeRate);
        }
      }

      rateCutReturnPayload = {
        isRateCutReturn: true,
        ...(resolvedExchangeId ? { exchange: resolvedExchangeId } : {}),
        inrReduction: resolvedInrReduction,
      };
    }

    // Create payment
    const payment = await Payment.create({
      user: req.user.id,
      party: partyId,
      paymentDate: paymentDate ? new Date(paymentDate) : new Date(),
      amountReceived: decimal.round2(numericAmount),
      currency: paymentCurrency,
      paymentMethod: paymentMethod || 'bank_transfer',
      bankReference: bankReference || referenceNumber || '',
      notes,
      direction,
      isAdvance: effectiveIsAdvance,
      openingBalanceAllocations: validatedObAllocations,
      ...(rateCutReturnPayload ? { rateCutReturn: rateCutReturnPayload } : {})
    });

    if (validatedObAllocations.length > 0 || (direction === 'give' && !isExchangeParty)) {
      await accountingService.recalculatePartySalesStatus(req.user.id, partyId);
    }

    const createdAllocations = [];

    // Create allocations if specified
    if (effectiveAllocations && effectiveAllocations.length > 0) {
      for (const item of effectiveAllocations) {
        const alloc = await PaymentAllocation.create({
          user: req.user.id,
          payment: payment._id,
          sale: item.sale,
          allocatedAmount: decimal.round2(item.allocatedAmount ?? item.amountAllocated),
          currency: paymentCurrency,
          allocationDate: payment.paymentDate,
          isCrossCurrency: Boolean(item.isCrossCurrency),
          exchangeRateUsed: item.exchangeRateUsed ? Number(item.exchangeRateUsed) : null,
          settlementAmountInSaleCurrency: item.settlementAmountInSaleCurrency ? decimal.round2(item.settlementAmountInSaleCurrency) : null,
          notes: item.notes
        });

        // Recalculate sale status
        await accountingService.recalculateSaleStatus(item.sale);
        createdAllocations.push(alloc);

        await AuditLog.create({
          user: req.user.id,
          entityType: 'PaymentAllocation',
          entityId: alloc._id,
          action: 'allocate',
          after: alloc.toObject(),
          ip: req.ip
        });
      }
    }

    await AuditLog.create({
      user: req.user.id,
      entityType: 'Payment',
      entityId: payment._id,
      action: 'create',
      after: payment.toObject(),
      ip: req.ip
    });

    await payment.populate('party', 'name country preferredCurrency partyType');

    return success(res, {
      payment,
      allocations: createdAllocations
    }, direction === 'give' ? 'Give payment recorded successfully' : 'Payment recorded successfully', 201);
  } catch (err) {
    next(err);
  }
};

// @desc    Get single payment with allocations
// @route   GET /api/payments/:id
// @access  Private
const getPayment = async (req, res, next) => {
  try {
    const payment = await Payment.findOne({ _id: req.params.id, user: req.user.id })
      .populate('party', 'name country preferredCurrency');

    if (!payment) {
      return error(res, 'Payment not found', 404);
    }

    const allocations = await PaymentAllocation.find({
      payment: payment._id,
      isReversed: false
    }).populate('sale', 'invoiceNumber productName saleDate saleAmountINR saleAmountForeign foreignCurrency status');

    const totalAllocated = allocations.reduce((sum, a) => decimal.add(sum, a.allocatedAmount), 0);
    const unallocated = Math.max(0, decimal.subtract(payment.amountReceived, totalAllocated));

    return success(res, {
      payment,
      allocations,
      totalAllocated: decimal.round2(totalAllocated),
      unallocatedAmount: decimal.round2(unallocated)
    }, 'Payment details fetched successfully');
  } catch (err) {
    next(err);
  }
};

// @desc    Reverse payment and its allocations
// @route   POST /api/payments/:id/reverse
// @access  Private
const reversePayment = async (req, res, next) => {
  try {
    const { reason } = req.body;
    const payment = await Payment.findOne({ _id: req.params.id, user: req.user.id });

    if (!payment) {
      return error(res, 'Payment not found', 404);
    }

    if (payment.isReversed) {
      return error(res, 'Payment is already reversed', 400);
    }

    const before = payment.toObject();

    payment.isReversed = true;
    payment.reversedAt = new Date();
    payment.reversalReason = reason || 'Reversed by user';
    await payment.save();

    // Reverse all allocations for this payment
    const allocations = await PaymentAllocation.find({
      payment: payment._id,
      isReversed: false
    });

    for (const alloc of allocations) {
      alloc.isReversed = true;
      alloc.reversedAt = new Date();
      alloc.reversalReason = `Payment reversal: ${reason || 'N/A'}`;
      await alloc.save();

      // Recalculate affected sale status
      await accountingService.recalculateSaleStatus(alloc.sale);

      await AuditLog.create({
        user: req.user.id,
        entityType: 'PaymentAllocation',
        entityId: alloc._id,
        action: 'reverse',
        before: { isReversed: false },
        after: alloc.toObject(),
        ip: req.ip
      });
    }

    // Recalculate party sales statuses if opening balance allocations or give payments changed payable offsets
    if ((payment.openingBalanceAllocations && payment.openingBalanceAllocations.length > 0) || payment.direction === 'give') {
      await accountingService.recalculatePartySalesStatus(req.user.id, payment.party);
    }

    await AuditLog.create({
      user: req.user.id,
      entityType: 'Payment',
      entityId: payment._id,
      action: 'reverse',
      before,
      after: payment.toObject(),
      ip: req.ip
    });

    return success(res, payment, 'Payment reversed and affected sales recalculated successfully');
  } catch (err) {
    next(err);
  }
};

// @desc    Get unsettled sales for a party with outstanding amounts
// @route   GET /api/payments/outstanding/:partyId
// @access  Private
const getOutstandingByParty = async (req, res, next) => {
  try {
    const partyId = req.params.partyId;
    const party = await Party.findOne({ _id: partyId, user: req.user.id });
    if (!party) {
      return error(res, 'Party not found', 404);
    }
    if (party.partyType === 'exchange') {
      return success(res, [], 'No sales outstanding for exchange party');
    }

    const unsettledSales = await Sale.find({
      user: req.user.id,
      party: partyId,
      status: { $in: ['active', 'partial'] }
    }).sort({ saleDate: 1 });

    const [{ saleOffsets }, obOutstandings] = await Promise.all([
      accountingService.getPartyPayableOffsetsBatch(req.user.id, [partyId]),
      accountingService.getOpeningBalanceOutstandings(req.user.id, partyId),
    ]);

    const results = [];
    for (const sale of unsettledSales) {
      const outstanding = await accountingService.getSaleOutstanding(sale._id, saleOffsets[String(sale._id)] || 0);
      if (outstanding.outstandingForeign <= 0.01 && outstanding.outstandingINR <= 0.01) {
        continue;
      }
      results.push({
        sale: {
          id: sale._id,
          invoiceNumber: sale.invoiceNumber,
          saleDate: sale.saleDate,
          productName: sale.productName,
          status: sale.status,
          foreignCurrency: sale.foreignCurrency,
          saleAmountINR: sale.saleAmountINR,
          saleAmountForeign: sale.saleAmountForeign,
          isOpeningBalance: false
        },
        outstanding
      });
    }

    for (const item of obOutstandings) {
      if (item.remaining <= 0.01) continue;
      const ob = item.ob;
      const isForeign = ob.currency && ob.currency !== 'INR';
      results.push({
        sale: {
          id: ob._id,
          _id: ob._id,
          invoiceNumber: 'OB-' + ob._id.toString().slice(-6).toUpperCase(),
          saleDate: ob.effectiveDate,
          productName: ob.description ? `Opening Balance (${ob.description})` : 'Opening Balance',
          status: (item.paidAmount > 0.01 || item.payableOffset > 0.01) ? 'partial' : 'active',
          foreignCurrency: ob.currency,
          saleAmountINR: isForeign ? 0 : ob.amount,
          saleAmountForeign: isForeign ? ob.amount : 0,
          isOpeningBalance: true
        },
        outstanding: {
          outstandingINR: isForeign ? 0 : item.remaining,
          outstandingForeign: isForeign ? item.remaining : 0,
          foreignCurrency: ob.currency,
        }
      });
    }

    results.sort((a, b) => new Date(a.sale.saleDate) - new Date(b.sale.saleDate));

    return success(res, results, 'Unsettled sales and opening balances retrieved successfully');
  } catch (err) {
    next(err);
  }
};

// @desc    Hard delete a payment
// @route   DELETE /api/payments/:id
const deletePayment = async (req, res, next) => {
  try {
    const payment = await Payment.findOne({ _id: req.params.id, user: req.user.id });
    if (!payment) return error(res, 'Payment not found', 404);
    // Also delete associated allocations and recalculate affected sales
    const allocations = await PaymentAllocation.find({ payment: payment._id });
    const saleIds = allocations.map(a => a.sale);
    await PaymentAllocation.deleteMany({ payment: payment._id });
    await Payment.deleteOne({ _id: req.params.id });
    // Recalculate status for affected sales
    for (const saleId of saleIds) {
      await accountingService.recalculateSaleStatus(saleId);
    }
    if ((payment.openingBalanceAllocations && payment.openingBalanceAllocations.length > 0) || payment.direction === 'give') {
      await accountingService.recalculatePartySalesStatus(req.user.id, payment.party);
    }
    await AuditLog.create({ user: req.user.id, entityType: 'Payment', entityId: req.params.id, action: 'delete', before: payment.toObject(), ip: req.ip });
    return success(res, null, 'Payment deleted successfully');
  } catch (err) { next(err); }
};

// @desc    Get dues summary for all exchange parties (Currency Given Due & INR Receive Due)
// @route   GET /api/payments/exchange-dues
// @access  Private
const getExchangeDuesSummary = async (req, res, next) => {
  try {
    const exchangeParties = await Party.find({
      user: req.user.id,
      partyType: 'exchange',
      isActive: true
    }).sort({ name: 1 });

    const duesMap = await accountingService.getAllExchangePartyDues(req.user.id, exchangeParties);
    const rows = exchangeParties.map(p => ({
      party: { _id: p._id, name: p.name, country: p.country, preferredCurrency: p.preferredCurrency },
      ...(duesMap[String(p._id)] || {
        currencyGivenDue: [],
        inrReceiveDue: { totalDecidedINR: 0, totalReceivedINR: 0, dueINR: 0, excessReceivedINR: 0 },
        totalRateCuts: 0
      })
    }));

    return success(res, rows, 'Exchange party dues retrieved successfully');
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getPayments,
  createPayment,
  getPayment,
  reversePayment,
  getOutstandingByParty,
  getExchangeDuesSummary,
  deletePayment
};
