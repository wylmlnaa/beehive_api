const mongoose = require('mongoose');

const apiarySchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true },
    location: String,
    description: String,
  },
  { timestamps: true }
);

apiarySchema.set('toJSON', {
  transform: (_, ret) => { ret.id = ret._id; delete ret._id; delete ret.__v; },
});

module.exports = mongoose.model('Apiary', apiarySchema);