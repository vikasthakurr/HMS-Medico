import Invoice from '../models/Invoice.js';
import { asyncHandler, AppError } from '../../../common/index.js';
import { parsePagination, round2 } from '../../../common/utils/query.js';
import { patientScope } from '../../../common/middleware/ownership.js';

// helper - work out amount for each line + subtotal
const buildItems = (items) => {
  let subtotal = 0;
  const built = items.map(item => {
    const quantity = item.quantity || 1;
    const unitPrice = round2(item.unitPrice);
    // the line amount is quantity * unitPrice; charging unitPrice alone would
    // under-bill every line with more than one unit
    const amount = round2(quantity * unitPrice);
    subtotal = round2(subtotal + amount);
    return {
      description: item.description,
      category: item.category,
      quantity,
      unitPrice,
      amount
    };
  });
  return { built, subtotal };
};

// helper - recalc paid/balance/status from payments
const recalcInvoice = (invoice) => {
  invoice.amountPaid = round2(invoice.payments.reduce((sum, p) => sum + p.amount, 0));
  invoice.balance = round2(invoice.totalAmount - invoice.amountPaid);

  if (invoice.status === 'cancelled') return;

  if (invoice.amountPaid <= 0) {
    invoice.status = 'unpaid';
  } else if (invoice.balance > 0) {
    invoice.status = 'partial';
  } else {
    invoice.status = 'paid';
  }
};

// create an invoice
export const createInvoice = asyncHandler(async (req, res, next) => {
  const { patientId, patientName, recordId, items, tax = 0, discount = 0 } = req.body;

  if (!patientId || !items || !items.length) {
    return next(new AppError('patientId and at least one item are required', 400));
  }

  const { built, subtotal } = buildItems(items);
  const taxAmount = round2(tax);
  const discountAmount = round2(discount);

  // a discount can reduce the bill but never turn it into a credit
  if (discountAmount > subtotal) {
    return next(new AppError('Discount cannot be larger than the subtotal', 400));
  }

  const totalAmount = round2(subtotal + taxAmount - discountAmount);
  if (totalAmount < 0) {
    return next(new AppError('Invoice total cannot be negative', 400));
  }

  const invoice = await Invoice.create({
    patientId,
    patientName,
    recordId,
    items: built,
    subtotal,
    tax: taxAmount,
    discount: discountAmount,
    totalAmount,
    balance: totalAmount,
    status: 'unpaid',
    createdBy: req.user.id
  });

  res.status(201).json({
    status: 'success',
    message: 'Invoice created',
    data: { invoice }
  });
});

// list invoices (filter by patient or status)
export const getInvoices = asyncHandler(async (req, res) => {
  const { patientId, status } = req.query;
  const { page, limit, skip } = parsePagination(req.query);

  const query = {};

  // a patient account only sees invoices raised for its own record
  const scope = await patientScope(req.user);
  if (scope) {
    query.patientId = { $in: scope };
  } else if (patientId) {
    query.patientId = patientId;
  }
  if (status) query.status = status;

  const invoices = await Invoice.find(query)
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit);

  const total = await Invoice.countDocuments(query);

  res.json({
    status: 'success',
    results: invoices.length,
    total,
    page,
    data: { invoices }
  });
});

// get single invoice
export const getInvoice = asyncHandler(async (req, res, next) => {
  const invoice = await Invoice.findById(req.params.id);
  if (!invoice) return next(new AppError('Invoice not found', 404));

  const scope = await patientScope(req.user);
  if (scope && !scope.includes(String(invoice.patientId))) {
    return next(new AppError('Invoice not found', 404));
  }

  res.json({ status: 'success', data: { invoice } });
});

// record a payment against an invoice
export const recordPayment = asyncHandler(async (req, res, next) => {
  const { amount, method, reference } = req.body;
  const paymentAmount = round2(amount);

  if (!paymentAmount || paymentAmount <= 0) {
    return next(new AppError('A positive payment amount is required', 400));
  }

  const invoice = await Invoice.findById(req.params.id);
  if (!invoice) return next(new AppError('Invoice not found', 404));

  if (invoice.status === 'cancelled') {
    return next(new AppError('Cannot pay a cancelled invoice', 400));
  }

  if (invoice.status === 'paid') {
    return next(new AppError('Invoice is already fully paid', 400));
  }

  // dont allow overpaying
  if (paymentAmount > round2(invoice.balance)) {
    return next(new AppError(`Payment exceeds balance. Balance due: ${invoice.balance}`, 400));
  }

  invoice.payments.push({ amount: paymentAmount, method, reference });
  recalcInvoice(invoice);
  await invoice.save();

  res.json({
    status: 'success',
    message: 'Payment recorded',
    data: { invoice }
  });
});

// cancel an invoice
export const cancelInvoice = asyncHandler(async (req, res, next) => {
  const invoice = await Invoice.findById(req.params.id);
  if (!invoice) return next(new AppError('Invoice not found', 404));

  if (invoice.status === 'paid') {
    return next(new AppError('Cannot cancel a fully paid invoice', 400));
  }

  // money already collected has to be refunded or adjusted first, otherwise
  // cancelling the invoice would quietly keep the patient's payment
  if (invoice.amountPaid > 0) {
    return next(new AppError('This invoice has payments recorded. Refund or adjust them before cancelling.', 400));
  }

  invoice.status = 'cancelled';
  invoice.balance = 0;
  await invoice.save();

  res.json({ status: 'success', message: 'Invoice cancelled' });
});
