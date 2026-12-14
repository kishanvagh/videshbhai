const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  party: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Party',
    required: true,
    index: true
  },
  paymentDate: {
    type: Date,
    required: [true, 'Payment date is required'],
    default: Date.now
  },
  amountReceived: {
    type: Number,
    required: [true, 'Amount received is required'],
    min: [0.01, 'Amount received must be greater than zero']
  },
  currency: {
    type: String,
    required: [true, 'Currency is required'],
    enum: ['INR', 'USD', 'AUD', 'EUR', 'GBP', 'CAD', 'SGD', 'AED', 'OTHER']
  },
  paymentMethod: {
    type: String,
    enum: ['bank_transfer', 'cash', 'cheque', 'wire_transfer', 'upi', 'other'],
    default: 'bank_transfer'
  },
  bankReference: {
    type: String,
    trim: true
  },
  notes: {
    type: String,
    trim: true
  },
  isAdvance: {
    type: Boolean,
    default: false
  },
  direction: {
    type: String,
    enum: ['receive', 'give'],
    default: 'receive',
    index: true
  },
  isReversed: {
    type: Boolean,
    default: false
  },
  reversedAt: {
    type: Date
  },
  reversalReason: {
    type: String,
    trim: true
  },
  isOpeningBalance: {
    type: Boolean,
    default: false
  },
  rateCutReturn: {
    isRateCutReturn: {
      type: Boolean,
      default: false
    },
    exchange: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CurrencyExchange'
    },
    inrReduction: {
      type: Number,
      default: 0
    }
  },
  openingBalanceAllocations: [{
    openingBalance: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'OpeningBalance',
      required: true
    },
    allocatedAmount: {
      type: Number,
      required: true,
      min: 0.01
    },
    currency: {
      type: String,
      required: true
    },
    isCrossCurrency: {
      type: Boolean,
      default: false
    },
    exchangeRateUsed: {
      type: Number
    },
    settlementAmountInOBCurrency: {
      type: Number
    }
  }]
}, {
  timestamps: true
});

paymentSchema.index({ user: 1, party: 1 });
paymentSchema.index({ user: 1, paymentDate: -1 });
paymentSchema.index({ user: 1, currency: 1 });
paymentSchema.index({ user: 1, direction: 1 });

module.exports = mongoose.model('Payment', paymentSchema);
