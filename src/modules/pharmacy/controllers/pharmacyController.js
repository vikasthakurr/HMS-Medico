import Drug from '../models/Drug.js';
import Dispense from '../models/Dispense.js';
import { asyncHandler, AppError } from '../../../common/index.js';
import { escapeRegex } from '../../../common/utils/query.js';
import {
  PHARMACY_READ_ROLES,
  getOwnedPatientIds,
  hasRole,
  isPatient,
  ownsPatient,
} from '../../../common/utils/ownership.js';

const DISPENSE_READ_ROLES = ['admin', 'doctor', 'nurse', 'receptionist', 'pharmacist'];

/* ---------- Drug Inventory ---------- */

// add a drug to inventory
export const createDrug = asyncHandler(async (req, res, next) => {
  const { name } = req.body;
  if (!name) return next(new AppError('Drug name is required', 400));

  const drug = await Drug.create(req.body);
  res.status(201).json({
    status: 'success',
    message: 'Drug added to inventory',
    data: { drug }
  });
});

// list drugs (optional search + category filter)
export const getDrugs = asyncHandler(async (req, res, next) => {
  if (!hasRole(req.user, PHARMACY_READ_ROLES)) {
    return next(new AppError('Not authorized', 403));
  }

  const { search, category } = req.query;

  const query = { isActive: true };
  if (category) query.category = category;
  if (search) query.name = { $regex: escapeRegex(search), $options: 'i' };

  const drugs = await Drug.find(query).sort({ name: 1 });

  res.json({
    status: 'success',
    results: drugs.length,
    data: { drugs }
  });
});

// get single drug
export const getDrug = asyncHandler(async (req, res, next) => {
  if (!hasRole(req.user, PHARMACY_READ_ROLES)) {
    return next(new AppError('Not authorized', 403));
  }

  const drug = await Drug.findById(req.params.id);
  if (!drug) return next(new AppError('Drug not found', 404));

  res.json({ status: 'success', data: { drug } });
});

// update a drug (details or restock)
export const updateDrug = asyncHandler(async (req, res, next) => {
  const drug = await Drug.findByIdAndUpdate(req.params.id, req.body, {
    new: true,
    runValidators: true
  });
  if (!drug) return next(new AppError('Drug not found', 404));

  res.json({ status: 'success', message: 'Drug updated', data: { drug } });
});

// add stock (restock)
export const addStock = asyncHandler(async (req, res, next) => {
  const quantity = Number(req.body.quantity);
  if (!Number.isInteger(quantity) || quantity <= 0) {
    return next(new AppError('quantity must be a positive integer', 400));
  }

  const drug = await Drug.findByIdAndUpdate(
    req.params.id,
    { $inc: { stock: quantity } },
    { new: true, runValidators: true }
  );
  if (!drug) return next(new AppError('Drug not found', 404));

  res.json({
    status: 'success',
    message: 'Stock added',
    data: { drug }
  });
});

// list drugs that are low on stock (at or below reorder level)
export const getLowStock = asyncHandler(async (req, res) => {
  const drugs = await Drug.find({
    isActive: true,
    $expr: { $lt: ['$stock', '$reorderLevel'] }
  }).sort({ stock: 1 });

  res.json({
    status: 'success',
    results: drugs.length,
    data: { drugs }
  });
});

/* ---------- Dispensing ---------- */

// dispense drugs to a patient (decrements stock)
export const dispenseDrugs = asyncHandler(async (req, res, next) => {
  const { patientId, patientName, recordId, items } = req.body;

  if (!patientId || !Array.isArray(items) || !items.length) {
    return next(new AppError('patientId and at least one item are required', 400));
  }

  // combine repeated drug lines so stock is checked against the total requested
  const requested = new Map();
  for (const item of items) {
    const drugId = item?.drugId;
    const quantity = Number(item?.quantity);
    if (!drugId || !Number.isInteger(quantity) || quantity <= 0) {
      return next(new AppError('Each item needs a drugId and a positive integer quantity', 400));
    }
    requested.set(String(drugId), (requested.get(String(drugId)) || 0) + quantity);
  }

  // first pass - validate stock for all drugs before changing anything
  const dispenseItems = [];
  let totalAmount = 0;

  for (const [drugId, quantity] of requested) {
    const drug = await Drug.findById(drugId);
    if (!drug) return next(new AppError(`Drug ${drugId} not found`, 404));

    if (drug.stock < quantity) {
      return next(new AppError(`Not enough stock for ${drug.name}. Available: ${drug.stock}`, 400));
    }

    const subtotal = drug.price * quantity;
    totalAmount += subtotal;

    dispenseItems.push({
      drugId: String(drug._id),
      drugName: drug.name,
      quantity,
      price: drug.price,
      subtotal
    });
  }

  // second pass - deduct atomically and only while stock still covers the quantity
  const deducted = [];
  for (const item of dispenseItems) {
    const updated = await Drug.findOneAndUpdate(
      { _id: item.drugId, stock: { $gte: item.quantity } },
      { $inc: { stock: -item.quantity } },
      { new: true }
    );
    if (!updated) {
      await Promise.all(
        deducted.map(entry =>
          Drug.updateOne({ _id: entry.drugId }, { $inc: { stock: entry.quantity } })
        )
      );
      return next(new AppError(`Not enough stock for ${item.drugName}`, 400));
    }
    deducted.push(item);
  }

  let dispense;
  try {
    dispense = await Dispense.create({
      patientId,
      patientName,
      recordId,
      items: dispenseItems,
      totalAmount,
      dispensedBy: req.user.id
    });
  } catch (err) {
    await Promise.all(
      deducted.map(entry =>
        Drug.updateOne({ _id: entry.drugId }, { $inc: { stock: entry.quantity } })
      )
    );
    throw err;
  }

  res.status(201).json({
    status: 'success',
    message: 'Drugs dispensed',
    data: { dispense }
  });
});

// list dispense records (filter by patient)
export const getDispenses = asyncHandler(async (req, res, next) => {
  if (!isPatient(req.user) && !hasRole(req.user, DISPENSE_READ_ROLES)) {
    return next(new AppError('Not authorized', 403));
  }

  const { patientId, page = 1, limit = 10 } = req.query;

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

  const skip = (page - 1) * limit;
  const dispenses = await Dispense.find(query)
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(Number(limit));

  const total = await Dispense.countDocuments(query);

  res.json({
    status: 'success',
    results: dispenses.length,
    total,
    page: Number(page),
    data: { dispenses }
  });
});
