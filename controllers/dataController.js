const PowerData = require("../models/model");

// POST /api/data — store a new reading
const createReading = async (req, res) => {
  try {
    console.log("createReading called with body:", req.body);
    const { Sending, Receiving } = req.body;
    
    if (!Sending || !Receiving) {
      return res.status(400).json({ 
        success: false, 
        message: "Sending and Receiving fields are required" 
      });
    }
    
    // Compute theft before saving
    const theft = Math.abs(Sending.Power - Receiving.Power) > 50;
    
    const record = new PowerData({ Sending, Receiving, theft });
    await record.save();
    res.status(201).json({ success: true, data: record });
  } catch (err) {
    console.error("Error in createReading:", err);
    res.status(400).json({ success: false, message: err.message });
  }
};

// GET /api/data — return all readings (newest first)
const getAllReadings = async (req, res) => {
  try {
    const records = await PowerData.find().sort({ createdAt: -1 });
    res.json({ success: true, data: records });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/data/latest — return the most recent single reading
const getLatestReading = async (req, res) => {
  try {
    const record = await PowerData.findOne().sort({ createdAt: -1 });
    if (!record) return res.status(404).json({ success: false, message: "No data found" });
    res.json({ success: true, data: record });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// DELETE /api/data/:id — delete a specific reading
const deleteReading = async (req, res) => {
  try {
    const record = await PowerData.findByIdAndDelete(req.params.id);
    if (!record) return res.status(404).json({ success: false, message: "Record not found" });
    res.json({ success: true, message: "Record deleted" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// POST /api/data/bulk — store multiple readings at once (batched insertMany)
const BATCH_SIZE = 1000;

const bulkCreateReadings = async (req, res) => {
  try {
    const readings = req.body;
    if (!Array.isArray(readings) || readings.length === 0) {
      return res.status(400).json({ success: false, message: "Request body must be a non-empty array" });
    }

    // Compute theft manually since insertMany skips pre-save hooks.
    // Preserve createdAt from input so seed data retains its original dates.
    const docs = readings.map(({ Sending, Receiving, createdAt }) => {
      const sendPow = Math.abs(Sending?.Power ?? 0);
      const recvPow = Math.abs(Receiving?.Power ?? 0);
      return {
        Sending,
        Receiving,
        theft: Math.abs(sendPow - recvPow) > 50,
        ...(createdAt && { createdAt: new Date(createdAt) }),
      };
    });

    // Insert in batches to avoid overwhelming MongoDB
    let inserted = 0;
    for (let i = 0; i < docs.length; i += BATCH_SIZE) {
      const batch = docs.slice(i, i + BATCH_SIZE);
      await PowerData.insertMany(batch, { runValidators: true });
      inserted += batch.length;
    }

    res.status(201).json({ success: true, inserted });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// ── HISTORY ENDPOINTS ──────────────────────────────────────────────────────

// GET /api/data/history/years — distinct years that have data
const getAvailableYears = async (req, res) => {
  try {
    const result = await PowerData.aggregate([
      { $group: { _id: { $year: "$createdAt" } } },
      { $sort: { _id: 1 } },
    ]);
    res.json({ success: true, data: result.map((r) => r._id) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/data/history/months?year=YYYY
const getAvailableMonths = async (req, res) => {
  try {
    const year = parseInt(req.query.year);
    if (!year) return res.status(400).json({ success: false, message: "year is required" });
    // UTC date range — consistent with $month operator
    const start = new Date(Date.UTC(year, 0, 1));
    const end   = new Date(Date.UTC(year + 1, 0, 1));
    const result = await PowerData.aggregate([
      { $match: { createdAt: { $gte: start, $lt: end } } },
      { $group: { _id: { $month: "$createdAt" } } },
      { $sort: { _id: 1 } },
    ]);
    res.json({ success: true, data: result.map((r) => r._id) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/data/history/days?year=YYYY&month=MM
const getAvailableDays = async (req, res) => {
  try {
    const year  = parseInt(req.query.year);
    const month = parseInt(req.query.month);
    if (!year || !month) return res.status(400).json({ success: false, message: "year and month are required" });
    const start = new Date(Date.UTC(year, month - 1, 1));
    const end   = new Date(Date.UTC(year, month, 1));       // first moment of next month
    const result = await PowerData.aggregate([
      { $match: { createdAt: { $gte: start, $lt: end } } },
      { $group: { _id: { $dayOfMonth: "$createdAt" } } },
      { $sort: { _id: 1 } },
    ]);
    res.json({ success: true, data: result.map((r) => r._id) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/data/history?year=YYYY&month=MM&day=DD
// Returns one averaged data point per unique HH:MM minute of the day
const getDayData = async (req, res) => {
  try {
    const year  = parseInt(req.query.year);
    const month = parseInt(req.query.month);
    const day   = parseInt(req.query.day);
    if (!year || !month || !day)
      return res.status(400).json({ success: false, message: "year, month and day are required" });

    // UTC boundaries — consistent with $hour/$minute operators in aggregation
    const start = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
    const end   = new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));

    const records = await PowerData.aggregate([
      { $match: { createdAt: { $gte: start, $lte: end } } },
      {
        $group: {
          _id: {
            h: { $hour:   "$createdAt" },
            m: { $minute: "$createdAt" },
          },
          sendVoltage: { $avg: { $abs: "$Sending.Voltage" } },
          recvVoltage: { $avg: { $abs: "$Receiving.Voltage" } },
          sendPower:   { $avg: { $abs: "$Sending.Power" } },
          recvPower:   { $avg: { $abs: "$Receiving.Power" } },
          // true if ANY record in the minute had theft detected
          theft:       { $max: "$theft" },
        },
      },
      {
        $addFields: {
          powerDiff: { $subtract: ["$sendPower", "$recvPower"] },
          // Zero-pad HH:MM for correct lexicographic sort on frontend
          time: {
            $concat: [
              { $cond: [{ $lt: ["$_id.h", 10] }, { $concat: ["0", { $toString: "$_id.h" }] }, { $toString: "$_id.h" }] },
              ":",
              { $cond: [{ $lt: ["$_id.m", 10] }, { $concat: ["0", { $toString: "$_id.m" }] }, { $toString: "$_id.m" }] },
            ],
          },
        },
      },
      { $sort: { "_id.h": 1, "_id.m": 1 } },
      {
        $project: {
          _id: 0,
          time:        1,
          sendVoltage: { $round: ["$sendVoltage", 1] },
          recvVoltage: { $round: ["$recvVoltage", 1] },
          sendPower:   { $round: ["$sendPower",   1] },
          recvPower:   { $round: ["$recvPower",   1] },
          powerDiff:   { $round: ["$powerDiff",   1] },
          theft:       1,
        },
      },
    ]);

    res.json({ success: true, data: records });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

module.exports = { createReading, bulkCreateReadings, getAllReadings, getLatestReading, deleteReading, getAvailableYears, getAvailableMonths, getAvailableDays, getDayData };
