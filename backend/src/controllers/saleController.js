const mongoose = require('mongoose');
const Sale = require('../models/Sale');
const Party = require('../models/Party');
const PaymentAllocation = require('../models/PaymentAllocation');
const AuditLog = require('../models/AuditLog');
const accountingService = require('../services/accountingService');
const { success, error } = require('../utils/apiResponse');
const decimal = require('../utils/decimal');

// Helper to generate auto-incrementing invoice number
const generateInvoiceNumber = async (userId) => {
  const currentYear = new Date().getFullYear();
  const prefix = `INV-${currentYear}-`;

  const salesWithPrefix = await Sale.find({
    user: userId,
    invoiceNumber: new RegExp(`^${prefix}\\d+`)
  }).select('invoiceNumber');

  let maxNum = 0;
  salesWithPrefix.forEach((s) => {
    const parts = s.invoiceNumber.split('-');
    if (parts.length === 3) {
      const num = parseInt(parts[2], 10);
      if (!isNaN(num) && num > maxNum) {
        maxNum = num;
      }
    }
  });

  const nextNum = String(maxNum + 1).padStart(4, '0');
  return `${prefix}${nextNum}`;
};

// @desc    Get paginated sales with filters and search
// @route   GET /api/sales
// @access  Private
const getSales = async (req, res, next) => {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const skip = (page - 1) * limit;

    const filter = { user: req.user.id };

    if (req.query.party) {
      filter.party = req.query.party;
    }

    if (req.query.status) {
      filter.status = req.query.status;
    }

    if (req.query.currency) {
      filter.foreignCurrency = req.query.currency;
    }

    if (req.query.isAdvanceSale === 'true') {
      filter.isAdvanceSale = true;
    } else if (req.query.isAdvanceSale === 'false') {
      filter.isAdvanceSale = { $ne: true };
    }

    if (req.query.startDate || req.query.endDate) {
      filter.saleDate = {};
      if (req.query.startDate) filter.saleDate.$gte = new Date(req.query.startDate);
      if (req.query.endDate) filter.saleDate.$lte = new Date(req.query.endDate);
    }

    if (req.query.search) {
      filter.$or = [
        { invoiceNumber: { $regex: req.query.search, $options: 'i' } },
        { productName: { $regex: req.query.search, $options: 'i' } },
        { notes: { $regex: req.query.search, $options: 'i' } }
      ];
    }

    const total = await Sale.countDocuments(filter);
    const sales = await Sale.find(filter)
      .populate('party', 'name country preferredCurrency')
      .sort({ saleDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit);

    return success(res, {
      sales,
      pagination: {
        total,
        page,
        pages: Math.ceil(total / limit),
        limit
      }
    }, 'Sales fetched successfully');
  } catch (err) {
    next(err);
  }
};

// @desc    Create a new sale
// @route   POST /api/sales
// @access  Private
const createSale = async (req, res, next) => {
  try {
    const {
      party: partyId,
      invoiceNumber: customInvoice,
      saleDate,
      productName,
      productDescription,
      quantity,
      saleAmountINR,
      homePriceCurrency,
      saleAmountForeign,
      foreignCurrency,
      estimatedProfitINR,
      estimatedProfitForeign,
      notes,
      isOpeningBalance,
      isAdvanceSale,
      advanceAmountToApply,
      crossCurrencyCredits
    } = req.body;

    if (!partyId) {
      return error(res, 'Party is required', 400);
    }

    if (!productName) {
      return error(res, 'Product name is required', 400);
    }

    if (saleAmountForeign === undefined || saleAmountForeign === null || parseFloat(saleAmountForeign) < 0) {
      return error(res, 'Valid sale price (foreign currency) is required', 400);
    }

    if (!foreignCurrency || foreignCurrency === 'INR') {
      return error(res, 'A foreign currency (e.g. USD) is required for the sale price', 400);
    }

    // Validate party belongs to user
    const party = await Party.findOne({ _id: partyId, user: req.user.id });
    if (!party) {
      return error(res, 'Party not found or does not belong to you', 404);
    }

    let invoiceNumber = customInvoice ? customInvoice.trim() : null;
    if (!invoiceNumber) {
      invoiceNumber = await generateInvoiceNumber(req.user.id);
    } else {
      // Check invoice uniqueness for this user
      const exists = await Sale.findOne({ user: req.user.id, invoiceNumber });
      if (exists) {
        return error(res, `Invoice number '${invoiceNumber}' already exists`, 409);
      }
    }

    // Validate advance payment sale & cross-currency credit adjustments
    const effectiveCurrency = foreignCurrency || party.preferredCurrency || 'USD';
    const numericSaleForeign = saleAmountForeign ? decimal.round2(saleAmountForeign) : 0;
    const isAdvSale = Boolean(isAdvanceSale);
    let advancePlan = null;
    const crossCreditPlans = [];
    let totalCrossSettled = 0;

    if (!isAdvSale && Array.isArray(crossCurrencyCredits) && crossCurrencyCredits.length > 0 && numericSaleForeign > 0) {
      for (const item of crossCurrencyCredits) {
        const srcCurr = item.currency;
        const reqAmt = decimal.round2(parseFloat(item.amountToApply) || 0);
        const rate = parseFloat(item.exchangeRate) || 0;
        if (!srcCurr || srcCurr === effectiveCurrency || reqAmt <= 0) continue;
        if (rate <= 0) {
          return error(res, `Exchange rate must be greater than 0 to adjust ${srcCurr} credit against ${effectiveCurrency}`, 400);
        }
        const adv = await accountingService.getPartyAvailableAdvance(req.user.id, partyId, srcCurr);
        const avail = adv.availableInCurrency || 0;
        if (reqAmt > avail + 0.01) {
          return error(
            res,
            `Requested ${reqAmt} ${srcCurr} exceeds ${party.name}'s available ${srcCurr} credit (${avail} ${srcCurr}).`,
            400
          );
        }
        const settledInSaleCurr = decimal.round2(decimal.multiply(reqAmt, rate));
        totalCrossSettled = decimal.add(totalCrossSettled, settledInSaleCurr);
        crossCreditPlans.push({
          currency: srcCurr,
          requestedApply: reqAmt,
          exchangeRate: rate,
          settledInSaleCurr,
          receivePayments: adv.receivePayments
        });
      }
      if (totalCrossSettled > numericSaleForeign + 0.01) {
        return error(
          res,
          `Total adjusted credit (${decimal.round2(totalCrossSettled)} ${effectiveCurrency}) exceeds sale price (${numericSaleForeign} ${effectiveCurrency}).`,
          400
        );
      }
    }

    if (isAdvSale) {
      const adv = await accountingService.getPartyAvailableAdvance(req.user.id, partyId, effectiveCurrency);
      const availableAdv = adv.availableInCurrency || 0;
      if (availableAdv <= 0.001) {
        return error(
          res,
          `No available advance balance in ${effectiveCurrency} for ${party.name}. Record an advance payment first in Payments.`,
          400
        );
      }
      const requestedApply = (advanceAmountToApply !== undefined && advanceAmountToApply !== null && advanceAmountToApply !== '')
        ? decimal.round2(parseFloat(advanceAmountToApply) || 0)
        : decimal.round2(Math.min(numericSaleForeign, availableAdv));

      if (requestedApply <= 0) {
        return error(res, 'Advance amount to apply must be greater than zero', 400);
      }
      if (requestedApply > availableAdv + 0.01) {
        return error(
          res,
          `Advance amount (${requestedApply} ${effectiveCurrency}) exceeds available advance (${availableAdv} ${effectiveCurrency}).`,
          400
        );
      }
      if (requestedApply > numericSaleForeign + 0.01) {
        return error(res, `Advance amount (${requestedApply}) cannot exceed sale price (${numericSaleForeign}).`, 400);
      }
      advancePlan = { requestedApply, receivePayments: adv.receivePayments };
    } else if (numericSaleForeign > 0) {
      // Automatically apply any remaining unallocated credit (To Give) in the sale's currency
      const remainingSaleNeed = Math.max(0, decimal.round2(decimal.subtract(numericSaleForeign, totalCrossSettled)));
      if (remainingSaleNeed > 0.001) {
        const adv = await accountingService.getPartyAvailableAdvance(req.user.id, partyId, effectiveCurrency);
        const availableCredit = adv.availableInCurrency || 0;
        if (availableCredit > 0.001) {
          const autoApply = decimal.round2(Math.min(remainingSaleNeed, availableCredit));
          if (autoApply > 0.001) {
            advancePlan = { requestedApply: autoApply, receivePayments: adv.receivePayments };
          }
        }
      }
    }

    const totalAppliedInSaleCurr = decimal.round2(
      decimal.add(advancePlan ? advancePlan.requestedApply : 0, totalCrossSettled)
    );

    const sale = await Sale.create({
      user: req.user.id,
      party: partyId,
      invoiceNumber,
      saleDate: saleDate ? new Date(saleDate) : new Date(),
      productName: productName.trim(),
      productDescription: productDescription ? productDescription.trim() : '',
      quantity: quantity ? Number(quantity) : 1,
      saleAmountINR: decimal.round2(saleAmountINR || 0),
      homePriceCurrency: homePriceCurrency || 'INR',
      saleAmountForeign: numericSaleForeign,
      foreignCurrency: effectiveCurrency,
      estimatedProfitINR: estimatedProfitINR ? decimal.round2(estimatedProfitINR) : 0,
      estimatedProfitForeign: estimatedProfitForeign ? decimal.round2(estimatedProfitForeign) : 0,
      status: 'active',
      notes,
      isOpeningBalance: Boolean(isOpeningBalance),
      isAdvanceSale: isAdvSale,
      advanceAppliedAmount: totalAppliedInSaleCurr
    });

    // Apply same-currency credit FIFO
    if (advancePlan) {
      let remainingToApply = advancePlan.requestedApply;
      for (const entry of advancePlan.receivePayments) {
        if (remainingToApply <= 0.001) break;
        const allocAmt = decimal.round2(Math.min(entry.unallocated, remainingToApply));
        if (allocAmt <= 0.001) continue;

        const alloc = await PaymentAllocation.create({
          user: req.user.id,
          payment: entry.payment._id,
          sale: sale._id,
          allocatedAmount: allocAmt,
          currency: effectiveCurrency,
          allocationDate: sale.saleDate,
          notes: isAdvSale
            ? `Advance sale settlement for ${sale.invoiceNumber}`
            : `Auto-applied credit for ${sale.invoiceNumber}`
        });

        await AuditLog.create({
          user: req.user.id,
          entityType: 'PaymentAllocation',
          entityId: alloc._id,
          action: 'allocate',
          after: alloc.toObject(),
          ip: req.ip
        });

        remainingToApply = decimal.round2(decimal.subtract(remainingToApply, allocAmt));
      }
    }

    // Apply cross-currency credits FIFO (e.g. existing GBP credit against USD sale)
    for (const plan of crossCreditPlans) {
      let remainingSrc = plan.requestedApply;
      let remainingTarget = plan.settledInSaleCurr;
      for (const entry of plan.receivePayments) {
        if (remainingSrc <= 0.001) break;
        const allocSrc = decimal.round2(Math.min(entry.unallocated, remainingSrc));
        if (allocSrc <= 0.001) continue;

        const isLast = decimal.subtract(remainingSrc, allocSrc) <= 0.001;
        const settledPart = isLast
          ? decimal.round2(remainingTarget)
          : decimal.round2(decimal.multiply(allocSrc, plan.exchangeRate));

        const alloc = await PaymentAllocation.create({
          user: req.user.id,
          payment: entry.payment._id,
          sale: sale._id,
          allocatedAmount: allocSrc,
          currency: plan.currency,
          allocationDate: sale.saleDate,
          isCrossCurrency: true,
          exchangeRateUsed: plan.exchangeRate,
          settlementAmountInSaleCurrency: settledPart,
          notes: `Cross-currency credit: ${allocSrc} ${plan.currency} @ ${plan.exchangeRate} → ${settledPart} ${effectiveCurrency} (${sale.invoiceNumber})`
        });

        await AuditLog.create({
          user: req.user.id,
          entityType: 'PaymentAllocation',
          entityId: alloc._id,
          action: 'allocate',
          after: alloc.toObject(),
          ip: req.ip
        });

        remainingSrc = decimal.round2(decimal.subtract(remainingSrc, allocSrc));
        remainingTarget = Math.max(0, decimal.round2(decimal.subtract(remainingTarget, settledPart)));
      }
    }

    // Recalculate party sales statuses (handles payable opening balance offset)
    await accountingService.recalculatePartySalesStatus(req.user.id, partyId);
    const refreshed = await Sale.findById(sale._id).select('status');
    if (refreshed) sale.status = refreshed.status;

    // Populate party info
    await sale.populate('party', 'name country preferredCurrency');

    // Create Audit Log
    await AuditLog.create({
      user: req.user.id,
      entityType: 'Sale',
      entityId: sale._id,
      action: 'create',
      after: sale.toObject(),
      ip: req.ip
    });

    return success(res, sale, 'Sale created successfully', 201);
  } catch (err) {
    next(err);
  }
};

// @desc    Get single sale with allocations and outstanding
// @route   GET /api/sales/:id
// @access  Private
const getSale = async (req, res, next) => {
  try {
    const sale = await Sale.findOne({ _id: req.params.id, user: req.user.id })
      .populate('party', 'name country preferredCurrency email phone');

    if (!sale) {
      return error(res, 'Sale not found', 404);
    }

    const allocations = await PaymentAllocation.find({
      sale: sale._id,
      isReversed: false
    }).populate('payment', 'paymentDate amountReceived currency paymentMethod bankReference');

    const outstanding = await accountingService.getSaleOutstanding(sale._id);

    return success(res, {
      sale,
      allocations,
      outstanding
    }, 'Sale retrieved successfully');
  } catch (err) {
    next(err);
  }
};

// @desc    Update a sale
// @route   PUT /api/sales/:id
// @access  Private
const updateSale = async (req, res, next) => {
  try {
    const sale = await Sale.findOne({ _id: req.params.id, user: req.user.id });
    if (!sale) {
      return error(res, 'Sale not found', 404);
    }

    if (sale.status === 'cancelled') {
      return error(res, 'Cannot edit a cancelled sale', 400);
    }

    const before = sale.toObject();

    const allowedFields = [
      'productName',
      'productDescription',
      'quantity',
      'saleAmountINR',
      'homePriceCurrency',
      'saleAmountForeign',
      'foreignCurrency',
      'estimatedProfitINR',
      'estimatedProfitForeign',
      'saleDate',
      'notes'
    ];

    allowedFields.forEach((f) => {
      if (req.body[f] !== undefined) {
        if (['saleAmountINR', 'saleAmountForeign', 'estimatedProfitINR', 'estimatedProfitForeign'].includes(f)) {
          sale[f] = decimal.round2(req.body[f]);
        } else {
          sale[f] = req.body[f];
        }
      }
    });

    await sale.save();

    // Recalculate party sales statuses in case sale amount changed
    await accountingService.recalculatePartySalesStatus(req.user.id, sale.party);
    const refreshed = await Sale.findById(sale._id).select('status');
    if (refreshed) sale.status = refreshed.status;
    await sale.populate('party', 'name country preferredCurrency');

    await AuditLog.create({
      user: req.user.id,
      entityType: 'Sale',
      entityId: sale._id,
      action: 'update',
      before,
      after: sale.toObject(),
      ip: req.ip
    });

    return success(res, sale, 'Sale updated successfully');
  } catch (err) {
    next(err);
  }
};

// @desc    Cancel a sale and reverse associated allocations
// @route   POST /api/sales/:id/cancel
// @access  Private
const cancelSale = async (req, res, next) => {
  try {
    const { reason } = req.body;
    const sale = await Sale.findOne({ _id: req.params.id, user: req.user.id });

    if (!sale) {
      return error(res, 'Sale not found', 404);
    }

    if (sale.status === 'cancelled') {
      return error(res, 'Sale is already cancelled', 400);
    }

    const before = sale.toObject();

    sale.status = 'cancelled';
    sale.cancelledAt = new Date();
    sale.cancelledReason = reason || 'Cancelled by user';
    await sale.save();

    // Reverse all allocations for this sale
    const allocations = await PaymentAllocation.find({
      sale: sale._id,
      isReversed: false
    });

    for (const alloc of allocations) {
      alloc.isReversed = true;
      alloc.reversedAt = new Date();
      alloc.reversalReason = `Sale ${sale.invoiceNumber} cancelled: ${reason || 'N/A'}`;
      await alloc.save();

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

    // Re-distribute any payable opening balance offset across remaining active sales
    await accountingService.recalculatePartySalesStatus(req.user.id, sale.party);

    await AuditLog.create({
      user: req.user.id,
      entityType: 'Sale',
      entityId: sale._id,
      action: 'cancel',
      before,
      after: sale.toObject(),
      ip: req.ip
    });

    return success(res, sale, 'Sale cancelled and allocations reversed successfully');
  } catch (err) {
    next(err);
  }
};

// @desc    Hard delete a sale
// @route   DELETE /api/sales/:id
const deleteSale = async (req, res, next) => {
  try {
    const sale = await Sale.findOne({ _id: req.params.id, user: req.user.id });
    if (!sale) return error(res, 'Sale not found', 404);
    // Also reverse/delete associated allocations
    await PaymentAllocation.deleteMany({ sale: sale._id });
    await Sale.deleteOne({ _id: req.params.id });
    if (sale.party) {
      await accountingService.recalculatePartySalesStatus(req.user.id, sale.party);
    }
    await AuditLog.create({ user: req.user.id, entityType: 'Sale', entityId: req.params.id, action: 'delete', before: sale.toObject(), ip: req.ip });
    return success(res, null, 'Sale deleted successfully');
  } catch (err) { next(err); }
};

module.exports = {
  getSales,
  createSale,
  getSale,
  updateSale,
  cancelSale,
  deleteSale
};
