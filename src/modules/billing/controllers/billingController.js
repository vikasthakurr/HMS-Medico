import Invoice from '../models/Invoice.js';
import { asyncHandler, AppError } from '../../../common/index.js';
import { parsePagination } from '../../../common/utils/query.js';
import {
  BILLING_READ_ROLES,
  getOwnedPatientIds,
  hasRole,
  isPatient,
  ownsPatient,
} from '../../../common/utils/ownership.js';

const roundMoney = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

// helper - work out amount for each line + subtotal
const buildItems = (items) => {
  let subtotal = 0;
  const built = items.map(item => {
    const quantity = item.quantity ?? 1;
    const unitPrice = Number(item.unitPrice);
    if (!Number.isInteger(Number(quantity)) || Number(quantity) <= 0) {
      throw new AppError('Item quantity must be a positive integer', 400);
    }
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      throw new AppError('Item unitPrice must be a non-negative number', 400);
    }
    const amount = roundMoney(Number(quantity) * unitPrice);
    subtotal += amount;
    return {
      description: item.description,
      category: item.category,
      quantity: Number(quantity),
      unitPrice,
      amount
    };
  });
  return { built, subtotal: roundMoney(subtotal) };
};

// helper - recalc paid/balance/status from payments
const recalcInvoice = (invoice) => {
  invoice.amountPaid = invoice.payments.reduce((sum, p) => sum + p.amount, 0);
  invoice.balance = invoice.totalAmount - invoice.amountPaid;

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

  if (!patientId || !Array.isArray(items) || !items.length) {
    return next(new AppError('patientId and at least one item are required', 400));
  }

  const taxAmount = Number(tax);
  const discountAmount = Number(discount);
  if (!Number.isFinite(taxAmount) || taxAmount < 0) {
    return next(new AppError('tax must be a non-negative number', 400));
  }
  if (!Number.isFinite(discountAmount) || discountAmount < 0) {
    return next(new AppError('discount must be a non-negative number', 400));
  }

  let built;
  let subtotal;
  try {
    ({ built, subtotal } = buildItems(items));
  } catch (err) {
    return next(err);
  }
  if (discountAmount > subtotal) {
    return next(new AppError('discount cannot exceed the subtotal', 400));
  }
  const totalAmount = roundMoney(subtotal + taxAmount - discountAmount);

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
export const getInvoices = asyncHandler(async (req, res, next) => {
  if (!isPatient(req.user) && !hasRole(req.user, BILLING_READ_ROLES)) {
    return next(new AppError('Not authorized', 403));
  }

  const { patientId, status } = req.query;
  const { page, limit, skip } = parsePagination(req.query);

  const query = {};
  if (isPatient(req.user)) {
    const ownedIds = await getOwnedPatientIds(req.user);
    if (patientId && !ownsPatient(ownedIds, patientId)) {
      return next(new AppError('Not authorized', 403));
    }
    query.patientId = { $in: ownedIds };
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
  if (!isPatient(req.user) && !hasRole(req.user, BILLING_READ_ROLES)) {
    return next(new AppError('Not authorized', 403));
  }

  const invoice = await Invoice.findById(req.params.id);
  if (!invoice) return next(new AppError('Invoice not found', 404));

  if (isPatient(req.user)) {
    const ownedIds = await getOwnedPatientIds(req.user);
    if (!ownsPatient(ownedIds, invoice.patientId)) {
      return next(new AppError('Not authorized', 403));
    }
  }

  res.json({ status: 'success', data: { invoice } });
});

// record a payment against an invoice
export const recordPayment = asyncHandler(async (req, res, next) => {
  const { method, reference } = req.body;
  const payment = Number(req.body.amount);

  if (!Number.isFinite(payment) || payment <= 0) {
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
  if (payment > invoice.balance) {
    return next(new AppError(`Payment exceeds balance. Balance due: ${invoice.balance}`, 400));
  }

  invoice.payments.push({ amount: roundMoney(payment), method, reference });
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

  invoice.status = 'cancelled';
  await invoice.save();

  res.json({ status: 'success', message: 'Invoice cancelled' });
});
