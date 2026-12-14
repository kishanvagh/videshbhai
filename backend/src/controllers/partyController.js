const Party = require('../models/Party');
const Sale = require('../models/Sale');
const Payment = require('../models/Payment');
const PaymentAllocation = require('../models/PaymentAllocation');
const CurrencyExchange = require('../models/CurrencyExchange');
const ExchangeINRPayment = require('../models/ExchangeINRPayment');
const OpeningBalance = require('../models/OpeningBalance');
const AuditLog = require('../models/AuditLog');
const accountingService = require('../services/accountingService');
const { success, error } = require('../utils/apiResponse');
const decimal = require('../utils/decimal');

// @desc    Get paginated parties with search & filters
// @route   GET /api/parties
// @access  Private
const getParties = async (req, res, next) => {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const skip = (page - 1) * limit;

    const filter = { user: req.user.id, isActive: true };

    if (req.query.search) {
      filter.$or = [
        { name: { $regex: req.query.search, $options: 'i' } },
        { contactPerson: { $regex: req.query.search, $options: 'i' } },
        { email: { $regex: req.query.search, $options: 'i' } },
        { phone: { $regex: req.query.search, $options: 'i' } }
      ];
    }

    if (req.query.country) {
      filter.country = req.query.country;
    }

    if (req.query.currency) {
      filter.preferredCurrency = req.query.currency;
    }

    if (req.query.partyType) {
      filter.partyType = req.query.partyType;
    }

    const total = await Party.countDocuments(filter);
    const parties = await Party.find(filter)
      .sort({ name: 1 })
      .skip(skip)
      .limit(limit);

    return success(res, {
      parties,
      pagination: {
        total,
        page,
        pages: Math.ceil(total / limit),
        limit
      }
    }, 'Parties fetched successfully');
  } catch (err) {
    next(err);
  }
};

// @desc    Create a new party
// @route   POST /api/parties
// @access  Private
const createParty = async (req, res, next) => {
  try {
    const {
      name,
      country,
      contactPerson,
      email,
      phone,
      address,
      preferredCurrency,
      notes,
      partyType
    } = req.body;

    if (!name) {
      return error(res, 'Party name is required', 400);
    }

    const existing = await Party.findOne({
      user: req.user.id,
      name: name.trim()
    });

    if (existing) {
      return error(res, `Party '${name}' already exists`, 409);
    }

    const party = await Party.create({
      user: req.user.id,
      name: name.trim(),
      country: country || 'India',
      contactPerson,
      email,
      phone,
      address,
      preferredCurrency: preferredCurrency || 'INR',
      notes,
      partyType: partyType || 'sales'
    });

    // Create Audit Log
    await AuditLog.create({
      user: req.user.id,
      entityType: 'Party',
      entityId: party._id,
      action: 'create',
      after: party.toObject(),
      ip: req.ip
    });

    return success(res, party, 'Party created successfully', 201);
  } catch (err) {
    next(err);
  }
};

// @desc    Get single party details
// @route   GET /api/parties/:id
// @access  Private
const getParty = async (req, res, next) => {
  try {
    const party = await Party.findOne({
      _id: req.params.id,
      user: req.user.id
    });

    if (!party) {
      return error(res, 'Party not found', 404);
    }

    const balances = await accountingService.getPartyBalances(req.user.id, party._id);
    const exchangeDues = party.partyType === 'exchange'
      ? await accountingService.getExchangePartyDues(req.user.id, party)
      : null;
    const saleBreakdowns = party.partyType !== 'exchange'
      ? await accountingService.getPartySalesWithBreakdown(req.user.id, party._id)
      : {};

    return success(res, {
      party,
      balances,
      exchangeDues,
      saleBreakdowns
    }, 'Party retrieved successfully');
  } catch (err) {
    next(err);
  }
};

// @desc    Update a party
// @route   PUT /api/parties/:id
// @access  Private
const updateParty = async (req, res, next) => {
  try {
    const party = await Party.findOne({
      _id: req.params.id,
      user: req.user.id
    });

    if (!party) {
      return error(res, 'Party not found', 404);
    }

    const before = party.toObject();

    const allowedUpdates = [
      'name',
      'country',
      'contactPerson',
      'email',
      'phone',
      'address',
      'preferredCurrency',
      'notes',
      'isActive',
      'partyType'
    ];

    allowedUpdates.forEach((field) => {
      if (req.body[field] !== undefined) {
        party[field] = req.body[field];
      }
    });

    await party.save();

    await AuditLog.create({
      user: req.user.id,
      entityType: 'Party',
      entityId: party._id,
      action: 'update',
      before,
      after: party.toObject(),
      ip: req.ip
    });

    return success(res, party, 'Party updated successfully');
  } catch (err) {
    next(err);
  }
};

// @desc    Get chronological ledger for party
// @route   GET /api/parties/:id/ledger
// @access  Private
const getPartyLedger = async (req, res, next) => {
  try {
    const partyId = req.params.id;
    const party = await Party.findOne({ _id: partyId, user: req.user.id });
    if (!party) {
      return error(res, 'Party not found', 404);
    }

    const entries = [];

    // 1. Sales
    const sales = await Sale.find({
      user: req.user.id,
      party: partyId,
      status: { $ne: 'cancelled' }
    });

    sales.forEach(sale => {
      const isForeign = sale.foreignCurrency && sale.foreignCurrency !== 'INR' && sale.saleAmountForeign > 0;
      const currency = isForeign ? sale.foreignCurrency : 'INR';
      const debitAmount = isForeign ? sale.saleAmountForeign : sale.saleAmountINR;

      entries.push({
        id: sale._id,
        date: sale.saleDate,
        type: 'sale',
        description: `Sale: ${sale.productName} (Qty: ${sale.quantity || 1})`,
        debit: decimal.round2(debitAmount),
        credit: 0,
        currency,
        reference: sale.invoiceNumber,
        inrAmount: sale.saleAmountINR
      });
    });

    // 2. Payments
    const payments = await Payment.find({
      user: req.user.id,
      party: partyId,
      isReversed: false
    });

    if (party.partyType === 'exchange') {
      // Exchange party ledger tracks TWO separate dues:
      // 1) Currency Given Due (foreign currency we owe them from rate-cuts minus currency given)
      // 2) INR Receive Due (INR they owe us from rate-cuts minus INR received)
      const [openingBalances, rateCuts] = await Promise.all([
        OpeningBalance.find({ user: req.user.id, party: partyId }),
        CurrencyExchange.find({
          user: req.user.id,
          isReversed: false,
          $or: [{ party: partyId }, { party: null, exchangePartyName: party.name }]
        })
      ]);

      const rateCutIds = rateCuts.map(ex => ex._id);
      const legacyInrPayments = rateCutIds.length > 0
        ? await ExchangeINRPayment.find({ user: req.user.id, exchange: { $in: rateCutIds } })
            .populate('exchange', 'foreignCurrency foreignAmountExchanged exchangePartyName')
        : [];

      const exEntries = [];

      rateCuts.forEach(rc => {
        exEntries.push({
          id: rc._id,
          date: rc.exchangeDate || rc.createdAt,
          createdAt: rc.createdAt,
          type: 'rate_cut',
          description: `Rate-Cut: ${rc.foreignAmountExchanged} ${rc.foreignCurrency} @ ₹${rc.exchangeRate} (Net INR: ₹${rc.netINRReceived})`,
          currency: rc.foreignCurrency,
          amountForeign: decimal.round2(rc.foreignAmountExchanged),
          amountINR: decimal.round2(rc.netINRReceived),
          exchangeRate: rc.exchangeRate,
          currencyGivenDelta: decimal.round2(rc.foreignAmountExchanged),
          inrReceiveDelta: decimal.round2(rc.netINRReceived),
          debit: decimal.round2(rc.netINRReceived),
          credit: 0,
          reference: rc.bankReference || '-',
        });
      });

      payments.forEach(p => {
        const isGive = p.direction === 'give';
        if (isGive) {
          exEntries.push({
            id: p._id,
            date: p.paymentDate || p.createdAt,
            createdAt: p.createdAt,
            type: 'payment_given',
            description: `Currency Given via ${p.paymentMethod.replace('_', ' ')}${p.notes ? ' - ' + p.notes : ''}`,
            currency: p.currency,
            amountForeign: decimal.round2(p.amountReceived),
            amountINR: 0,
            currencyGivenDelta: p.currency !== 'INR' ? -decimal.round2(p.amountReceived) : 0,
            inrReceiveDelta: 0,
            debit: 0,
            credit: decimal.round2(p.amountReceived),
            reference: p.bankReference || '-',
          });
        } else if (p.currency !== 'INR' && p.direction === 'receive') {
          const isRcReturn = Boolean(p.rateCutReturn?.isRateCutReturn);
          const inrRed = isRcReturn ? decimal.round2(p.rateCutReturn.inrReduction || 0) : 0;
          exEntries.push({
            id: p._id,
            date: p.paymentDate || p.createdAt,
            createdAt: p.createdAt,
            type: isRcReturn ? 'rate_cut_return' : 'currency_returned',
            description: isRcReturn
              ? `Rate-Cut Return (${p.currency} returned, INR Due -₹${inrRed.toLocaleString('en-IN')}) via ${p.paymentMethod.replace('_', ' ')}${p.notes ? ' - ' + p.notes : ''}`
              : `Excess Currency Returned via ${p.paymentMethod.replace('_', ' ')}${p.notes ? ' - ' + p.notes : ''}`,
            currency: p.currency,
            amountForeign: decimal.round2(p.amountReceived),
            amountINR: inrRed,
            currencyGivenDelta: isRcReturn ? 0 : decimal.round2(p.amountReceived),
            inrReceiveDelta: isRcReturn ? -inrRed : 0,
            debit: isRcReturn ? 0 : decimal.round2(p.amountReceived),
            credit: isRcReturn ? inrRed : 0,
            reference: p.bankReference || '-',
          });
        } else {
          exEntries.push({
            id: p._id,
            date: p.paymentDate || p.createdAt,
            createdAt: p.createdAt,
            type: 'payment_received',
            description: `INR Received via ${p.paymentMethod.replace('_', ' ')}${p.notes ? ' - ' + p.notes : ''}`,
            currency: p.currency,
            amountForeign: p.currency !== 'INR' ? decimal.round2(p.amountReceived) : 0,
            amountINR: p.currency === 'INR' ? decimal.round2(p.amountReceived) : 0,
            currencyGivenDelta: p.currency !== 'INR' ? -decimal.round2(p.amountReceived) : 0,
            inrReceiveDelta: p.currency === 'INR' ? -decimal.round2(p.amountReceived) : 0,
            debit: 0,
            credit: decimal.round2(p.amountReceived),
            reference: p.bankReference || '-',
          });
        }
      });

      legacyInrPayments.forEach(p => {
        exEntries.push({
          id: p._id,
          date: p.paymentDate || p.createdAt,
          createdAt: p.createdAt,
          type: 'exchange_installment',
          description: `INR Installment received${p.notes ? ' - ' + p.notes : ''}`,
          currency: 'INR',
          amountForeign: 0,
          amountINR: decimal.round2(p.amountINR),
          currencyGivenDelta: 0,
          inrReceiveDelta: -decimal.round2(p.amountINR),
          debit: 0,
          credit: decimal.round2(p.amountINR),
          reference: p.referenceNumber || '-',
        });
      });

      openingBalances.forEach(ob => {
        const isINR = ob.currency === 'INR';
        const cgDelta = !isINR
          ? (ob.balanceType === 'payable' ? decimal.round2(ob.amount) : -decimal.round2(ob.amount))
          : 0;
        const inrDelta = isINR
          ? (ob.balanceType === 'receivable' ? decimal.round2(ob.amount) : -decimal.round2(ob.amount))
          : 0;
        exEntries.push({
          id: ob._id,
          date: ob.effectiveDate || ob.createdAt,
          createdAt: ob.createdAt,
          type: 'opening_balance',
          description: `Opening Balance (${ob.balanceType}) - ${ob.description || ''}`,
          currency: ob.currency,
          amountForeign: !isINR ? decimal.round2(ob.amount) : 0,
          amountINR: isINR ? decimal.round2(ob.amount) : 0,
          currencyGivenDelta: cgDelta,
          inrReceiveDelta: inrDelta,
          debit: ob.balanceType === 'receivable' ? decimal.round2(ob.amount) : 0,
          credit: ob.balanceType !== 'receivable' ? decimal.round2(ob.amount) : 0,
          reference: 'OB',
        });
      });

      exEntries.sort((a, b) => {
        const diff = new Date(a.date) - new Date(b.date);
        if (diff !== 0) return diff;
        return new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
      });

      const runningCurrencyGivenDue = {};
      let runningINRReceiveDue = 0;

      const exLedger = exEntries.map(entry => {
        if (entry.currencyGivenDelta !== 0 && entry.currency !== 'INR') {
          runningCurrencyGivenDue[entry.currency] = decimal.round2(
            decimal.add(runningCurrencyGivenDue[entry.currency] || 0, entry.currencyGivenDelta)
          );
        }
        if (entry.inrReceiveDelta !== 0) {
          runningINRReceiveDue = decimal.round2(decimal.add(runningINRReceiveDue, entry.inrReceiveDelta));
        }
        return {
          ...entry,
          currencyGivenDueMap: { ...runningCurrencyGivenDue },
          currencyGivenDue: entry.currency !== 'INR'
            ? (runningCurrencyGivenDue[entry.currency] || 0)
            : null,
          inrReceiveDue: runningINRReceiveDue,
          balance: runningINRReceiveDue,
        };
      });

      const exchangeDues = await accountingService.getExchangePartyDues(req.user.id, party);

      return success(res, {
        party: {
          id: party._id,
          name: party.name,
          country: party.country,
          preferredCurrency: party.preferredCurrency,
          partyType: party.partyType
        },
        ledger: exLedger,
        exchangeDues,
        finalBalances: [
          ...Object.keys(runningCurrencyGivenDue).map(curr => ({
            currency: curr,
            balance: decimal.round2(runningCurrencyGivenDue[curr])
          })),
          { currency: 'INR', balance: decimal.round2(runningINRReceiveDue) }
        ]
      }, 'Exchange party ledger generated successfully');
    }

    // Fetch allocations for receive payments so cross-currency settlements
    // (e.g. GBP payment settling a USD sale) credit the sale currency accurately.
    const receiveIds = payments.filter(p => !p.direction || p.direction === 'receive').map(p => p._id);
    const paymentAllocs = receiveIds.length
      ? await PaymentAllocation.find({ user: req.user.id, payment: { $in: receiveIds }, isReversed: false })
          .populate('sale', 'invoiceNumber foreignCurrency saleAmountForeign saleAmountINR')
      : [];
    const allocsByPayment = {};
    paymentAllocs.forEach(a => {
      const pid = String(a.payment);
      if (!allocsByPayment[pid]) allocsByPayment[pid] = [];
      allocsByPayment[pid].push(a);
    });

    payments.forEach(payment => {
      if (payment.direction === 'give') {
        entries.push({
          id: payment._id,
          date: payment.paymentDate,
          type: 'advance_return',
          description: `Advance payment returned via ${payment.paymentMethod.replace('_', ' ')}${payment.notes ? ' - ' + payment.notes : ''}`,
          debit: decimal.round2(payment.amountReceived),
          credit: 0,
          currency: payment.currency,
          reference: payment.bankReference || '-',
          inrAmount: null
        });
      } else {
        const pAllocs = allocsByPayment[String(payment._id)] || [];
        const pObAllocs = payment.openingBalanceAllocations || [];
        const crossSaleAllocs = pAllocs.filter(a => {
          const s = a.sale;
          const saleCurr = (s && s.foreignCurrency && s.foreignCurrency !== 'INR' && s.saleAmountForeign > 0)
            ? s.foreignCurrency
            : 'INR';
          return s && saleCurr !== payment.currency;
        });
        const crossObAllocs = pObAllocs.filter(oa => oa.currency && oa.currency !== payment.currency);

        if (crossSaleAllocs.length > 0 || crossObAllocs.length > 0) {
          let totalAllocatedFromPayment = 0;
          let sameCurrAllocated = 0;
          const crossByTarget = {};

          pAllocs.forEach(a => {
            totalAllocatedFromPayment = decimal.add(totalAllocatedFromPayment, a.allocatedAmount);
            const s = a.sale;
            const saleCurr = (s && s.foreignCurrency && s.foreignCurrency !== 'INR' && s.saleAmountForeign > 0)
              ? s.foreignCurrency
              : 'INR';

            if (!s || saleCurr === payment.currency) {
              sameCurrAllocated = decimal.add(sameCurrAllocated, a.allocatedAmount);
            } else {
              const settled = a.settlementAmountInSaleCurrency
                || (a.exchangeRateUsed ? decimal.multiply(a.allocatedAmount, a.exchangeRateUsed) : a.allocatedAmount);
              if (!crossByTarget[saleCurr]) {
                crossByTarget[saleCurr] = {
                  paidAmount: 0,
                  settledAmount: 0,
                  invoices: [],
                  rate: a.exchangeRateUsed || null
                };
              }
              crossByTarget[saleCurr].paidAmount = decimal.add(crossByTarget[saleCurr].paidAmount, a.allocatedAmount);
              crossByTarget[saleCurr].settledAmount = decimal.add(crossByTarget[saleCurr].settledAmount, settled);
              if (s.invoiceNumber) crossByTarget[saleCurr].invoices.push(s.invoiceNumber);
            }
          });

          pObAllocs.forEach(oa => {
            totalAllocatedFromPayment = decimal.add(totalAllocatedFromPayment, oa.allocatedAmount || 0);
            const targetCurr = oa.currency || payment.currency;
            if (targetCurr === payment.currency) {
              sameCurrAllocated = decimal.add(sameCurrAllocated, oa.allocatedAmount || 0);
            } else {
              const settled = oa.settlementAmountInOBCurrency
                || (oa.exchangeRateUsed ? decimal.multiply(oa.allocatedAmount, oa.exchangeRateUsed) : oa.allocatedAmount);
              if (!crossByTarget[targetCurr]) {
                crossByTarget[targetCurr] = {
                  paidAmount: 0,
                  settledAmount: 0,
                  invoices: [],
                  rate: oa.exchangeRateUsed || null
                };
              }
              crossByTarget[targetCurr].paidAmount = decimal.add(crossByTarget[targetCurr].paidAmount, oa.allocatedAmount || 0);
              crossByTarget[targetCurr].settledAmount = decimal.add(crossByTarget[targetCurr].settledAmount, settled);
              crossByTarget[targetCurr].invoices.push('OB-' + String(oa.openingBalance).slice(-6).toUpperCase());
            }
          });

          Object.entries(crossByTarget).forEach(([targetCurr, info]) => {
            const paidRounded = decimal.round2(info.paidAmount);
            const settledRounded = decimal.round2(info.settledAmount);
            const rateStr = info.rate ? ` @ ${info.rate}` : '';
            entries.push({
              id: `${payment._id}-${targetCurr}`,
              date: payment.paymentDate,
              type: 'payment',
              description: `Payment received (${paidRounded} ${payment.currency}${rateStr} → ${settledRounded} ${targetCurr}) via ${payment.paymentMethod.replace('_', ' ')}`,
              debit: 0,
              credit: settledRounded,
              currency: targetCurr,
              isCrossCurrency: true,
              paymentCurrency: payment.currency,
              paymentAmount: paidRounded,
              exchangeRateUsed: info.rate,
              reference: info.invoices.join(', ') || payment.bankReference || '-',
              inrAmount: null
            });
          });

          if (sameCurrAllocated > 0.001) {
            entries.push({
              id: `${payment._id}-${payment.currency}`,
              date: payment.paymentDate,
              type: 'payment',
              description: `Payment received via ${payment.paymentMethod.replace('_', ' ')}`,
              debit: 0,
              credit: decimal.round2(sameCurrAllocated),
              currency: payment.currency,
              reference: payment.bankReference || '-',
              inrAmount: null
            });
          }

          const unallocated = Math.max(0, decimal.round2(decimal.subtract(payment.amountReceived, totalAllocatedFromPayment)));
          if (unallocated > 0.001) {
            entries.push({
              id: `${payment._id}-adv`,
              date: payment.paymentDate,
              type: 'payment',
              description: `Unallocated payment via ${payment.paymentMethod.replace('_', ' ')} (Advance)`,
              debit: 0,
              credit: unallocated,
              currency: payment.currency,
              reference: payment.bankReference || '-',
              inrAmount: null
            });
          }
        } else {
          entries.push({
            id: payment._id,
            date: payment.paymentDate,
            type: 'payment',
            description: `Payment received via ${payment.paymentMethod.replace('_', ' ')}${payment.isAdvance ? ' (Advance)' : ''}`,
            debit: 0,
            credit: decimal.round2(payment.amountReceived),
            currency: payment.currency,
            reference: payment.bankReference || '-',
            inrAmount: null
          });
        }
      }
    });

    // 3. Opening balances
    const openingBalances = await OpeningBalance.find({
      user: req.user.id,
      party: partyId
    });

    openingBalances.forEach(ob => {
      const isDebit = ob.balanceType === 'receivable';
      entries.push({
        id: ob._id,
        date: ob.effectiveDate,
        type: 'opening_balance',
        description: `Opening Balance (${ob.balanceType}) - ${ob.description || ''}`,
        debit: isDebit ? decimal.round2(ob.amount) : 0,
        credit: !isDebit ? decimal.round2(ob.amount) : 0,
        currency: ob.currency,
        reference: 'OB',
        inrAmount: null
      });
    });

    // 4. Currency Exchanges
    const exchanges = await CurrencyExchange.find({
      user: req.user.id,
      party: partyId,
      isReversed: false
    });

    const exchangeIds = exchanges.map(ex => ex._id);

    exchanges.forEach(ex => {
      entries.push({
        id: ex._id,
        date: ex.exchangeDate,
        type: 'exchange',
        description: `Currency Exchanged: ${ex.foreignAmountExchanged} ${ex.foreignCurrency} @ rate ${ex.exchangeRate} (Net INR: ${ex.netINRReceived})`,
        debit: 0,
        credit: 0,
        currency: ex.foreignCurrency,
        reference: ex.bankReference || '-',
        inrAmount: ex.netINRReceived
      });
    });

    // 5. INR Installment Payments for currency exchanges linked to this party
    if (exchangeIds.length > 0) {
      const inrPayments = await ExchangeINRPayment.find({
        user: req.user.id,
        exchange: { $in: exchangeIds }
      }).populate('exchange', 'foreignCurrency foreignAmountExchanged exchangePartyName');

      inrPayments.forEach(p => {
        const ex = p.exchange;
        const fxLabel = ex ? `${ex.foreignAmountExchanged} ${ex.foreignCurrency}${ex.exchangePartyName ? ' via ' + ex.exchangePartyName : ''}` : '';
        entries.push({
          id: p._id,
          date: p.paymentDate,
          type: 'exchange_installment',
          description: `INR Installment received${fxLabel ? ' for exchange of ' + fxLabel : ''}${p.notes ? ' - ' + p.notes : ''}`,
          debit: 0,
          credit: decimal.round2(p.amountINR),
          currency: 'INR',
          reference: p.referenceNumber || '-',
          inrAmount: p.amountINR
        });
      });
    }

    // Sort chronologically ascending (sales/OB before payments on the same date)
    const typeOrder = { opening_balance: 0, sale: 1, payment: 2, advance_return: 3 };
    entries.sort((a, b) => {
      const diff = new Date(a.date) - new Date(b.date);
      if (diff !== 0) return diff;
      return (typeOrder[a.type] ?? 9) - (typeOrder[b.type] ?? 9);
    });

    // Calculate running balance per currency
    const runningBalances = {};
    const ledger = entries.map(entry => {
      const curr = entry.currency;
      if (!runningBalances[curr]) {
        runningBalances[curr] = 0;
      }
      runningBalances[curr] = decimal.subtract(
        decimal.add(runningBalances[curr], entry.debit),
        entry.credit
      );

      return {
        ...entry,
        balance: decimal.round2(runningBalances[curr])
      };
    });

    return success(res, {
      party: {
        id: party._id,
        name: party.name,
        country: party.country,
        preferredCurrency: party.preferredCurrency
      },
      ledger,
      finalBalances: Object.keys(runningBalances).map(curr => ({
        currency: curr,
        balance: decimal.round2(runningBalances[curr])
      }))
    }, 'Party ledger generated successfully');
  } catch (err) {
    next(err);
  }
};

// @desc    Get party balances for each currency
// @route   GET /api/parties/:id/balances
// @access  Private
const getPartyBalances = async (req, res, next) => {
  try {
    const party = await Party.findOne({ _id: req.params.id, user: req.user.id });
    if (!party) {
      return error(res, 'Party not found', 404);
    }

    const balances = await accountingService.getPartyBalances(req.user.id, party._id);

    return success(res, {
      party: {
        id: party._id,
        name: party.name,
        country: party.country
      },
      balances
    }, 'Party balances retrieved successfully');
  } catch (err) {
    next(err);
  }
};

// @desc    Hard delete a party
// @route   DELETE /api/parties/:id
const deleteParty = async (req, res, next) => {
  try {
    const party = await Party.findOne({ _id: req.params.id, user: req.user.id });
    if (!party) return error(res, 'Party not found', 404);
    await Party.deleteOne({ _id: req.params.id });
    await AuditLog.create({ user: req.user.id, entityType: 'Party', entityId: req.params.id, action: 'delete', before: party.toObject(), ip: req.ip });
    return success(res, null, 'Party deleted successfully');
  } catch (err) { next(err); }
};

module.exports = {
  getParties,
  createParty,
  getParty,
  updateParty,
  getPartyLedger,
  getPartyBalances,
  deleteParty
};
