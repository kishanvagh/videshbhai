const Sale = require('../models/Sale');
const Payment = require('../models/Payment');
const PaymentAllocation = require('../models/PaymentAllocation');
const CurrencyExchange = require('../models/CurrencyExchange');
const Party = require('../models/Party');
const OpeningBalance = require('../models/OpeningBalance');
const accountingService = require('../services/accountingService');
const { success, error } = require('../utils/apiResponse');
const decimal = require('../utils/decimal');
const mongoose = require('mongoose');

const buildDateFilter = (field, startDate, endDate) => {
  if (!startDate && !endDate) return {};
  const f = {};
  if (startDate) f.$gte = new Date(startDate);
  if (endDate) f.$lte = new Date(endDate);
  return { [field]: f };
};

// @desc    Sales report
// @route   GET /api/reports/sales
const getSalesReport = async (req, res, next) => {
  try {
    const filter = { user: req.user.id, status: { $ne: 'cancelled' } };
    Object.assign(filter, buildDateFilter('saleDate', req.query.startDate, req.query.endDate));
    if (req.query.party) filter.party = req.query.party;
    if (req.query.currency) filter.foreignCurrency = req.query.currency;

    const sales = await Sale.find(filter)
      .populate('party', 'name country')
      .sort({ saleDate: -1 });

    const totalINR = sales.reduce((s, x) => decimal.add(s, x.saleAmountINR), 0);
    const totalProfitINR = sales.reduce((s, x) => decimal.add(s, x.estimatedProfitINR || 0), 0);
    const totalForeign = sales.reduce((s, x) => decimal.add(s, x.saleAmountForeign || 0), 0);
    const totalProfitForeign = sales.reduce((s, x) => decimal.add(s, x.estimatedProfitForeign || 0), 0);

    return success(res, {
      sales,
      summary: {
        totalINR: decimal.round2(totalINR),
        totalProfitINR: decimal.round2(totalProfitINR),
        totalForeign: decimal.round2(totalForeign),
        totalProfitForeign: decimal.round2(totalProfitForeign),
        count: sales.length
      }
    });
  } catch (err) { next(err); }
};

// @desc    Payments report
// @route   GET /api/reports/payments
const getPaymentsReport = async (req, res, next) => {
  try {
    const filter = { user: req.user.id, isReversed: false };
    Object.assign(filter, buildDateFilter('paymentDate', req.query.startDate, req.query.endDate));
    if (req.query.party) filter.party = req.query.party;
    if (req.query.currency) filter.currency = req.query.currency;

    const payments = await Payment.find(filter)
      .populate('party', 'name country')
      .sort({ paymentDate: -1 });

    // Group by currency (separate received vs given)
    const byCurrency = {};
    const givenByCurrency = {};
    payments.forEach(p => {
      if (p.direction === 'give') {
        if (!givenByCurrency[p.currency]) givenByCurrency[p.currency] = 0;
        givenByCurrency[p.currency] = decimal.round2(decimal.add(givenByCurrency[p.currency], p.amountReceived));
      } else {
        if (!byCurrency[p.currency]) byCurrency[p.currency] = 0;
        byCurrency[p.currency] = decimal.round2(decimal.add(byCurrency[p.currency], p.amountReceived));
      }
    });

    return success(res, { payments, summary: { byCurrency, givenByCurrency, count: payments.length } });
  } catch (err) { next(err); }
};

// @desc    Outstanding invoices report
// @route   GET /api/reports/outstanding
const getOutstandingReport = async (req, res, next) => {
  try {
    const filter = { user: req.user.id, status: { $in: ['active', 'partial'] } };
    if (req.query.party) filter.party = req.query.party;
    if (req.query.currency) filter.foreignCurrency = req.query.currency;

    const sales = await Sale.find(filter)
      .populate('party', 'name country partyType')
      .sort({ saleDate: 1 });

    // Also fetch opening balance receivables with remaining due (subtracting payable offsets AND payment settlements)
    const [obOutstandings, { saleOffsets }] = await Promise.all([
      accountingService.getOpeningBalanceOutstandings(
        req.user.id,
        req.query.party || null,
        req.query.currency || null
      ),
      accountingService.getPartyPayableOffsetsBatch(
        req.user.id,
        sales.map(s => s.party?._id || s.party).filter(Boolean)
      ),
    ]);

    const result = [];
    for (const sale of sales) {
      if (sale.party?.partyType === 'exchange') continue;
      const outstanding = await accountingService.getSaleOutstanding(sale._id, saleOffsets[String(sale._id)] || 0);
      // Include invoices with any outstanding balance (foreign or INR)
      if (outstanding.outstandingForeign > 0.01 || outstanding.outstandingINR > 0.01) {
        result.push({ sale, outstanding });
      }
    }

    for (const item of obOutstandings) {
      if (item.remaining <= 0.01) continue;
      const ob = item.ob;
      // Exclude central (no party) and exchange party opening balances from Sales Outstanding
      if (!ob.party || ob.party.partyType === 'exchange') continue;
      const isForeign = ob.currency && ob.currency !== 'INR';
      result.push({
        sale: {
          _id: ob._id,
          party: ob.party,
          saleDate: ob.effectiveDate,
          invoiceNumber: 'OB-' + ob._id.toString().slice(-6).toUpperCase(),
          productName: ob.description ? `Opening Balance (${ob.description})` : 'Opening Balance',
          saleAmountINR: isForeign ? 0 : ob.amount,
          saleAmountForeign: isForeign ? ob.amount : 0,
          foreignCurrency: ob.currency,
          status: (item.paidAmount > 0.01 || item.payableOffset > 0.01) ? 'partial' : 'active',
          isOpeningBalance: true,
        },
        outstanding: {
          outstandingINR: isForeign ? 0 : item.remaining,
          outstandingForeign: isForeign ? item.remaining : 0,
          foreignCurrency: ob.currency,
        }
      });
    }

    return success(res, { invoices: result, count: result.length });
  } catch (err) { next(err); }
};

// @desc    Profit report (supports tillDate/endDate, startDate, single party, or multiple parties)
// @route   GET /api/reports/profit
const getProfitReport = async (req, res, next) => {
  try {
    const userObjectId = new mongoose.Types.ObjectId(req.user.id);
    const matchFilter = { user: userObjectId, status: { $ne: 'cancelled' } };

    const endVal = req.query.tillDate || req.query.endDate;
    if (req.query.startDate || endVal) {
      matchFilter.saleDate = {};
      if (req.query.startDate) {
        matchFilter.saleDate.$gte = new Date(req.query.startDate);
      }
      if (endVal) {
        const endDateObj = endVal.length === 10 ? new Date(`${endVal}T23:59:59.999Z`) : new Date(endVal);
        matchFilter.saleDate.$lte = endDateObj;
      }
    }

    // Apply single or multiple party filter
    if (req.query.parties) {
      const rawList = Array.isArray(req.query.parties)
        ? req.query.parties
        : String(req.query.parties).split(',').map(s => s.trim()).filter(Boolean);
      const validIds = rawList.filter(id => mongoose.Types.ObjectId.isValid(id)).map(id => new mongoose.Types.ObjectId(id));
      if (validIds.length > 0) {
        matchFilter.party = { $in: validIds };
      }
    } else if (req.query.party && mongoose.Types.ObjectId.isValid(req.query.party)) {
      matchFilter.party = new mongoose.Types.ObjectId(req.query.party);
    }

    const sales = await Sale.find(matchFilter)
      .populate('party', 'name country preferredCurrency')
      .sort({ saleDate: -1, createdAt: -1 });

    const byPartyMap = {};
    const profitByCurrency = {};
    let totalProfitINR = 0;
    let totalProfitUSD = 0;
    let totalSalesINR = 0;
    let totalSalesForeign = 0;

    for (const s of sales) {
      const pid = s.party?._id ? String(s.party._id) : 'unknown';
      const curr = (s.foreignCurrency && s.foreignCurrency !== 'INR' && s.saleAmountForeign > 0)
        ? s.foreignCurrency
        : 'INR';
      const saleVal = curr === 'INR' ? (s.saleAmountINR || 0) : (s.saleAmountForeign || 0);
      const profitVal = curr === 'INR' ? (s.estimatedProfitINR || 0) : (s.estimatedProfitForeign || 0);

      if (!byPartyMap[pid]) {
        byPartyMap[pid] = {
          _id: s.party?._id || null,
          party: s.party || { name: 'Unknown', country: '-' },
          totalSalesINR: 0,
          totalProfitINR: 0,
          totalSalesForeign: 0,
          totalProfitForeign: 0,
          count: 0,
          byCurrency: {}
        };
      }
      const pEntry = byPartyMap[pid];
      pEntry.totalSalesINR = decimal.add(pEntry.totalSalesINR, s.saleAmountINR || 0);
      pEntry.totalProfitINR = decimal.add(pEntry.totalProfitINR, s.estimatedProfitINR || 0);
      pEntry.totalSalesForeign = decimal.add(pEntry.totalSalesForeign, s.saleAmountForeign || 0);
      pEntry.totalProfitForeign = decimal.add(pEntry.totalProfitForeign, s.estimatedProfitForeign || 0);
      pEntry.count += 1;

      if (!pEntry.byCurrency[curr]) {
        pEntry.byCurrency[curr] = { totalSales: 0, totalProfit: 0, count: 0 };
      }
      pEntry.byCurrency[curr].totalSales = decimal.add(pEntry.byCurrency[curr].totalSales, saleVal);
      pEntry.byCurrency[curr].totalProfit = decimal.add(pEntry.byCurrency[curr].totalProfit, profitVal);
      pEntry.byCurrency[curr].count += 1;

      if (!profitByCurrency[curr]) {
        profitByCurrency[curr] = { totalSales: 0, totalProfit: 0, count: 0 };
      }
      profitByCurrency[curr].totalSales = decimal.add(profitByCurrency[curr].totalSales, saleVal);
      profitByCurrency[curr].totalProfit = decimal.add(profitByCurrency[curr].totalProfit, profitVal);
      profitByCurrency[curr].count += 1;

      totalSalesINR = decimal.add(totalSalesINR, s.saleAmountINR || 0);
      totalProfitINR = decimal.add(totalProfitINR, s.estimatedProfitINR || 0);
      totalSalesForeign = decimal.add(totalSalesForeign, s.saleAmountForeign || 0);
      totalProfitUSD = decimal.add(totalProfitUSD, s.estimatedProfitForeign || 0);
    }

    const profitByParty = Object.values(byPartyMap)
      .map(p => {
        const roundedByCurr = {};
        Object.entries(p.byCurrency).forEach(([c, v]) => {
          roundedByCurr[c] = {
            totalSales: decimal.round2(v.totalSales),
            totalProfit: decimal.round2(v.totalProfit),
            count: v.count
          };
        });
        return {
          ...p,
          totalSalesINR: decimal.round2(p.totalSalesINR),
          totalProfitINR: decimal.round2(p.totalProfitINR),
          totalSalesForeign: decimal.round2(p.totalSalesForeign),
          totalProfitForeign: decimal.round2(p.totalProfitForeign),
          byCurrency: roundedByCurr
        };
      })
      .sort((a, b) => b.totalProfitForeign - a.totalProfitForeign);

    Object.keys(profitByCurrency).forEach(c => {
      profitByCurrency[c] = {
        totalSales: decimal.round2(profitByCurrency[c].totalSales),
        totalProfit: decimal.round2(profitByCurrency[c].totalProfit),
        count: profitByCurrency[c].count
      };
    });

    return success(res, {
      profitByParty,
      profitByCurrency,
      sales,
      totalInvoices: sales.length,
      totalProfitINR: decimal.round2(totalProfitINR),
      totalProfitUSD: decimal.round2(totalProfitUSD),
      totalSalesINR: decimal.round2(totalSalesINR),
      totalSalesForeign: decimal.round2(totalSalesForeign)
    });
  } catch (err) { next(err); }
};

// @desc    Currency exchange report
// @route   GET /api/reports/currency-exchange
const getExchangeReport = async (req, res, next) => {
  try {
    const filter = { user: req.user.id, isReversed: false };
    Object.assign(filter, buildDateFilter('exchangeDate', req.query.startDate, req.query.endDate));
    if (req.query.currency) filter.foreignCurrency = req.query.currency;
    if (req.query.party) filter.party = req.query.party;

    const exchanges = await CurrencyExchange.find(filter)
      .populate('party', 'name country')
      .sort({ exchangeDate: -1 });

    const totalNetINR = exchanges.reduce((s, x) => decimal.add(s, x.netINRReceived), 0);
    const byCurrency = {};
    exchanges.forEach(e => {
      if (!byCurrency[e.foreignCurrency]) byCurrency[e.foreignCurrency] = { totalExchanged: 0, totalNetINR: 0 };
      byCurrency[e.foreignCurrency].totalExchanged = decimal.round2(decimal.add(byCurrency[e.foreignCurrency].totalExchanged, e.foreignAmountExchanged));
      byCurrency[e.foreignCurrency].totalNetINR = decimal.round2(decimal.add(byCurrency[e.foreignCurrency].totalNetINR, e.netINRReceived));
    });

    return success(res, { exchanges, summary: { totalNetINR: decimal.round2(totalNetINR), byCurrency, count: exchanges.length } });
  } catch (err) { next(err); }
};

// @desc    Party account statement
// @route   GET /api/reports/party-statement/:id
const getPartyStatement = async (req, res, next) => {
  try {
    const partyId = req.params.id;
    const party = await Party.findOne({ _id: partyId, user: req.user.id });
    if (!party) return error(res, 'Party not found', 404);

    const dateFilter = buildDateFilter;
    const saleFilter = { user: req.user.id, party: partyId };
    const payFilter = { user: req.user.id, party: partyId };
    if (req.query.startDate || req.query.endDate) {
      Object.assign(saleFilter, buildDateFilter('saleDate', req.query.startDate, req.query.endDate));
      Object.assign(payFilter, buildDateFilter('paymentDate', req.query.startDate, req.query.endDate));
    }

    const sales = await Sale.find(saleFilter).sort({ saleDate: 1 });
    const payments = await Payment.find({ ...payFilter, isReversed: false }).sort({ paymentDate: 1 });
    const balances = await accountingService.getPartyBalances(req.user.id, partyId);

    // Build chronological ledger
    const ledger = [];
    sales.forEach(s => {
      const isForeign = s.foreignCurrency && s.foreignCurrency !== 'INR' && s.saleAmountForeign > 0;
      ledger.push({
        date: s.saleDate,
        type: 'Sale',
        description: `Sale: ${s.productName} (${s.invoiceNumber})`,
        debit: isForeign ? s.saleAmountForeign : s.saleAmountINR,
        credit: 0,
        currency: isForeign ? s.foreignCurrency : 'INR',
        debitINR: s.saleAmountINR,
        reference: s.invoiceNumber,
        status: s.status,
      });
    });
    payments.forEach(p => {
      const isGive = p.direction === 'give';
      ledger.push({
        date: p.paymentDate,
        type: isGive ? 'Give Payment' : 'Receive Payment',
        description: `${isGive ? 'Payment given' : 'Payment received'}${p.paymentMethod ? ' via ' + p.paymentMethod : ''}${p.bankReference ? ' (' + p.bankReference + ')' : ''}`,
        debit: isGive ? p.amountReceived : 0,
        credit: isGive ? 0 : p.amountReceived,
        currency: p.currency,
        reference: p.bankReference || '',
        isAdvance: p.isAdvance,
      });
    });

    ledger.sort((a, b) => new Date(a.date) - new Date(b.date));

    return success(res, { party, ledger, balances });
  } catch (err) { next(err); }
};

// @desc    Export as CSV
// @route   GET /api/reports/export/csv
const exportCSV = async (req, res, next) => {
  try {
    const type = req.query.type || 'sales';
    let rows = [];
    let headers = [];

    if (type === 'sales') {
      const filter = { user: req.user.id, status: { $ne: 'cancelled' } };
      if (req.query.startDate || req.query.endDate) Object.assign(filter, buildDateFilter('saleDate', req.query.startDate, req.query.endDate));
      const sales = await Sale.find(filter).populate('party', 'name country').sort({ saleDate: -1 });
      headers = ['Invoice#', 'Date', 'Party', 'Country', 'Product', 'Sale INR', 'Sale Foreign', 'Currency', 'Profit INR', 'Status'];
      rows = sales.map(s => [
        s.invoiceNumber, s.saleDate.toISOString().split('T')[0],
        s.party?.name, s.party?.country, s.productName,
        s.saleAmountINR, s.saleAmountForeign, s.foreignCurrency,
        s.estimatedProfitINR, s.status
      ]);
    } else if (type === 'payments') {
      const filter = { user: req.user.id, isReversed: false };
      if (req.query.startDate || req.query.endDate) Object.assign(filter, buildDateFilter('paymentDate', req.query.startDate, req.query.endDate));
      const payments = await Payment.find(filter).populate('party', 'name country').sort({ paymentDate: -1 });
      headers = ['Date', 'Direction', 'Party', 'Country', 'Amount', 'Currency', 'Method', 'Reference', 'Is Advance'];
      rows = payments.map(p => [
        p.paymentDate.toISOString().split('T')[0],
        p.direction === 'give' ? 'Give' : 'Receive',
        p.party?.name, p.party?.country,
        p.amountReceived, p.currency, p.paymentMethod, p.bankReference || '', p.isAdvance ? 'Yes' : 'No'
      ]);
    } else if (type === 'outstanding') {
      const filter = { user: req.user.id, status: { $in: ['active', 'partial'] } };
      const sales = await Sale.find(filter).populate('party', 'name country');
      const { saleOffsets } = await accountingService.getPartyPayableOffsetsBatch(
        req.user.id,
        sales.map(s => s.party?._id || s.party).filter(Boolean)
      );
      headers = ['Invoice#', 'Date', 'Party', 'Country', 'Product', 'Sale INR', 'Sale Foreign', 'Currency', 'Outstanding INR', 'Outstanding Foreign', 'Status'];
      for (const s of sales) {
        const out = await accountingService.getSaleOutstanding(s._id, saleOffsets[String(s._id)] || 0);
        if (out.outstandingForeign <= 0.01 && out.outstandingINR <= 0.01) continue;
        rows.push([
          s.invoiceNumber, s.saleDate.toISOString().split('T')[0],
          s.party?.name, s.party?.country, s.productName,
          s.saleAmountINR, s.saleAmountForeign, s.foreignCurrency,
          out.outstandingINR, out.outstandingForeign, s.status
        ]);
      }
    }

    // Build CSV
    const csv = [headers.join(','), ...rows.map(r => r.map(v => `"${v ?? ''}"`).join(','))].join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${type}-report-${Date.now()}.csv"`);
    res.send(csv);
  } catch (err) { next(err); }
};

// @desc    Monthly trend data
// @route   GET /api/reports/monthly-trend
const getMonthlyTrend = async (req, res, next) => {
  try {
    const userObjectId = new mongoose.Types.ObjectId(req.user.id);
    const months = parseInt(req.query.months, 10) || 12;
    const startDate = new Date();
    startDate.setMonth(startDate.getMonth() - months + 1);
    startDate.setDate(1);
    startDate.setHours(0, 0, 0, 0);

    const salesTrend = await Sale.aggregate([
      { $match: { user: userObjectId, status: { $ne: 'cancelled' }, saleDate: { $gte: startDate } } },
      { $group: { _id: { year: { $year: '$saleDate' }, month: { $month: '$saleDate' } }, totalINR: { $sum: '$saleAmountINR' }, totalForeign: { $sum: '$saleAmountForeign' }, count: { $sum: 1 } } },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]);

    const paymentsTrend = await Payment.aggregate([
      { $match: { user: userObjectId, isReversed: false, paymentDate: { $gte: startDate } } },
      { $group: { _id: { year: { $year: '$paymentDate' }, month: { $month: '$paymentDate' }, currency: '$currency' }, total: { $sum: '$amountReceived' } } },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]);

    return success(res, { salesTrend, paymentsTrend });
  } catch (err) { next(err); }
};

module.exports = { getSalesReport, getPaymentsReport, getOutstandingReport, getProfitReport, getExchangeReport, getPartyStatement, exportCSV, getMonthlyTrend };
