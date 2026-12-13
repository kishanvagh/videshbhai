const mongoose = require('mongoose');
const CurrencyExchange = require('../models/CurrencyExchange');
const Party = require('../models/Party');
const AuditLog = require('../models/AuditLog');
const accountingService = require('../services/accountingService');
const { success, error } = require('../utils/apiResponse');
const decimal = require('../utils/decimal');

// @desc    Get all rate-cut / exchange records
// @route   GET /api/exchanges
const getExchanges = async (req, res, next) => {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const skip = (page - 1) * limit;

    const filter = { user: req.user.id };
    if (req.query.currency) filter.foreignCurrency = req.query.currency;
    // Match by party ObjectId or exchangePartyName when both are provided
    if (req.query.party && req.query.exchangePartyName) {
      filter.$or = [
        { party: req.query.party },
        { exchangePartyName: { $regex: req.query.exchangePartyName, $options: 'i' } }
      ];
    } else if (req.query.party) {
      filter.party = req.query.party;
    } else if (req.query.exchangePartyName) {
      filter.exchangePartyName = { $regex: req.query.exchangePartyName, $options: 'i' };
    }
    if (req.query.isReversed !== undefined) filter.isReversed = req.query.isReversed === 'true';
    if (req.query.startDate || req.query.endDate) {
      filter.exchangeDate = {};
      if (req.query.startDate) filter.exchangeDate.$gte = new Date(req.query.startDate);
      if (req.query.endDate) filter.exchangeDate.$lte = new Date(req.query.endDate);
    }

    const total = await CurrencyExchange.countDocuments(filter);
    const exchanges = await CurrencyExchange.find(filter)
      .populate('party', 'name country partyType')
      .sort({ exchangeDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit);

    return success(res, {
      exchanges,
      pagination: { total, page, pages: Math.ceil(total / limit), limit },
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Get currency balance positions (wallet)
// @route   GET /api/exchanges/currency-balances
const getCurrencyBalances = async (req, res, next) => {
  try {
    const holdings = await accountingService.getCurrencyHoldings(req.user.id);
    const wallet = await accountingService.getWalletBalances(req.user.id);
    return success(res, { holdings, wallet });
  } catch (err) {
    next(err);
  }
};

// @desc    Create a rate-cut record (decides exchange rate & amounts; no transaction happens yet)
// @route   POST /api/exchanges
const createExchange = async (req, res, next) => {
  try {
    const {
      party,
      exchangeDate,
      foreignCurrency,
      foreignAmountExchanged,
      exchangeRate,
      exchangeFee,
      bankCharges,
      netINRReceived,
      bankReference,
      referenceNumber,
      notes,
      source,
      exchangePartyName,
    } = req.body;

    if (!foreignCurrency || !foreignAmountExchanged || !exchangeRate) {
      return error(res, 'foreignCurrency, foreignAmountExchanged, and exchangeRate are required', 400);
    }

    // Resolve exchange party (by ID or name)
    let resolvedParty = null;
    if (party) {
      resolvedParty = await Party.findOne({ _id: party, user: req.user.id });
    } else if (exchangePartyName) {
      resolvedParty = await Party.findOne({ user: req.user.id, name: exchangePartyName.trim() });
    }

    if (!resolvedParty && !exchangePartyName) {
      return error(res, 'Exchange party is required for rate-cut', 400);
    }

    const fxAmount = decimal.round2(parseFloat(foreignAmountExchanged));
    const rate = parseFloat(exchangeRate);
    const feeVal = exchangeFee !== undefined ? exchangeFee : bankCharges;
    const fee = feeVal ? decimal.round2(parseFloat(feeVal)) : 0;
    const grossINR = decimal.round2(decimal.multiply(fxAmount, rate));
    const netINR = netINRReceived != null && netINRReceived !== ''
      ? decimal.round2(parseFloat(netINRReceived))
      : decimal.round2(decimal.subtract(grossINR, fee));

    // Rate-Cut only finalizes the rate and amounts. No currency or INR transaction
    // happens yet — both Currency Given Due and INR Receive Due become due on the
    // exchange party until settled via Give Payment and Receive Payment.
    const exchange = await CurrencyExchange.create({
      user: req.user.id,
      party: resolvedParty ? resolvedParty._id : (party || null),
      exchangeDate: exchangeDate ? new Date(exchangeDate) : new Date(),
      foreignCurrency,
      foreignAmountExchanged: fxAmount,
      exchangeRate: rate,
      grossINRAmount: grossINR,
      exchangeFee: fee,
      netINRReceived: netINR,
      exchangePartyName: resolvedParty ? resolvedParty.name : (exchangePartyName || null),
      paymentReceivedPercent: 0,
      inrReceivedAmount: 0,
      inrPendingAmount: netINR,
      bankReference: bankReference || referenceNumber || '',
      notes,
      source: source || 'payment',
      isRateCut: true,
    });

    await exchange.populate('party', 'name country partyType');

    await AuditLog.create({
      user: req.user.id,
      entityType: 'CurrencyExchange',
      entityId: exchange._id,
      action: 'create',
      after: exchange.toObject(),
      ip: req.ip,
    });

    return success(res, exchange, 'Rate-cut finalized successfully', 201);
  } catch (err) {
    next(err);
  }
};

// @desc    Update a rate-cut record
// @route   PUT /api/exchanges/:id
const updateExchange = async (req, res, next) => {
  try {
    const exchange = await CurrencyExchange.findOne({ _id: req.params.id, user: req.user.id });
    if (!exchange) return error(res, 'Rate-cut not found', 404);
    if (exchange.isReversed) return error(res, 'Cannot edit a reversed rate-cut', 400);

    const before = exchange.toObject();
    const allowed = ['exchangeDate', 'foreignCurrency', 'exchangeRate', 'exchangeFee', 'netINRReceived', 'bankReference', 'notes', 'party', 'exchangePartyName'];
    allowed.forEach((f) => {
      if (req.body[f] !== undefined) exchange[f] = req.body[f];
    });
    if (req.body.bankCharges !== undefined && req.body.exchangeFee === undefined) {
      exchange.exchangeFee = decimal.round2(parseFloat(req.body.bankCharges) || 0);
    }
    if (req.body.referenceNumber !== undefined && req.body.bankReference === undefined) {
      exchange.bankReference = req.body.referenceNumber;
    }

    if (req.body.party) {
      const p = await Party.findOne({ _id: req.body.party, user: req.user.id });
      if (p) exchange.exchangePartyName = p.name;
    }

    if (req.body.foreignAmountExchanged) exchange.foreignAmountExchanged = decimal.round2(parseFloat(req.body.foreignAmountExchanged));
    exchange.grossINRAmount = decimal.round2(decimal.multiply(exchange.foreignAmountExchanged, exchange.exchangeRate));
    if (req.body.netINRReceived == null || req.body.netINRReceived === '') {
      exchange.netINRReceived = decimal.round2(decimal.subtract(exchange.grossINRAmount, exchange.exchangeFee || 0));
    } else {
      exchange.netINRReceived = decimal.round2(parseFloat(req.body.netINRReceived));
    }

    exchange.paymentReceivedPercent = 0;
    exchange.inrReceivedAmount = 0;
    exchange.inrPendingAmount = exchange.netINRReceived;
    exchange.isRateCut = true;

    await exchange.save();
    await exchange.populate('party', 'name country partyType');
    await AuditLog.create({ user: req.user.id, entityType: 'CurrencyExchange', entityId: exchange._id, action: 'update', before, after: exchange.toObject(), ip: req.ip });
    return success(res, exchange, 'Rate-cut updated successfully');
  } catch (err) {
    next(err);
  }
};

// @desc    Reverse a rate-cut record
// @route   POST /api/exchanges/:id/reverse
const reverseExchange = async (req, res, next) => {
  try {
    const { reason } = req.body;
    const exchange = await CurrencyExchange.findOne({ _id: req.params.id, user: req.user.id });
    if (!exchange) return error(res, 'Rate-cut not found', 404);
    if (exchange.isReversed) return error(res, 'Rate-cut is already reversed', 400);

    const before = exchange.toObject();
    exchange.isReversed = true;
    exchange.reversedAt = new Date();
    exchange.reversalReason = reason || 'Reversed by user';
    await exchange.save();

    await AuditLog.create({ user: req.user.id, entityType: 'CurrencyExchange', entityId: exchange._id, action: 'reverse', before, after: exchange.toObject(), ip: req.ip });
    return success(res, exchange, 'Rate-cut reversed successfully');
  } catch (err) {
    next(err);
  }
};

// @desc    Hard delete a rate-cut record
// @route   DELETE /api/exchanges/:id
const deleteExchange = async (req, res, next) => {
  try {
    const exchange = await CurrencyExchange.findOne({ _id: req.params.id, user: req.user.id });
    if (!exchange) return error(res, 'Rate-cut not found', 404);
    await CurrencyExchange.deleteOne({ _id: req.params.id });
    await AuditLog.create({ user: req.user.id, entityType: 'CurrencyExchange', entityId: req.params.id, action: 'delete', before: exchange.toObject(), ip: req.ip });
    return success(res, null, 'Rate-cut deleted successfully');
  } catch (err) { next(err); }
};

module.exports = { getExchanges, getCurrencyBalances, createExchange, updateExchange, reverseExchange, deleteExchange };
