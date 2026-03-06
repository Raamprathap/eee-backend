const mongoose = require("mongoose");

const powerDataSchema = new mongoose.Schema(
  {
    Sending: {
      Voltage: { type: Number, required: true },
      Power:   { type: Number, required: true },
    },
    Receiving: {
      Voltage: { type: Number, required: true },
      Power:   { type: Number, required: true },
    },
    theft:     { type: Boolean, default: false },
    createdAt: { type: Date },   // explicit field — lets bulk insert preserve seed dates
  },
  { timestamps: true }
);

// Pre-save hook: theft is true when |Sending.Power - Receiving.Power| > 50
powerDataSchema.pre("save", async function () {
  this.theft = Math.abs(this.Sending.Power - this.Receiving.Power) > 50;
});

module.exports = mongoose.model("PowerData", powerDataSchema);
