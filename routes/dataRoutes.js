const express = require("express");
const router = express.Router();
const {
  createReading,
  bulkCreateReadings,
  getAllReadings,
  getLatestReading,
  deleteReading,
  getAvailableYears,
  getAvailableMonths,
  getAvailableDays,
  getDayData,
} = require("../controllers/dataController");

// History (must be before /:id to avoid param capture)
router.get("/history/years",  getAvailableYears);
router.get("/history/months", getAvailableMonths);
router.get("/history/days",   getAvailableDays);
router.get("/history",        getDayData);

router.get("/latest", getLatestReading);
router.get("/",       getAllReadings);
router.post("/bulk",  bulkCreateReadings);
router.post("/",      createReading);
router.delete("/:id", deleteReading);

module.exports = router;
