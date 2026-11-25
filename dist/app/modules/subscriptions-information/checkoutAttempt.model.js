"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CheckoutAttempt = void 0;
const mongoose_1 = require("mongoose");
const checkoutAttemptSchema = new mongoose_1.Schema({
    userId: {
        type: mongoose_1.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
    },
    planId: {
        type: String,
        required: true,
    },
    stripePriceId: {
        type: String,
        required: true,
    },
    stripeSessionId: {
        type: String,
        default: null,
    },
    attemptKey: {
        type: String,
        required: true,
        default: () => new mongoose_1.Types.ObjectId().toHexString(),
    },
    reservedAt: {
        type: Date,
        required: true,
        default: Date.now,
    },
    createParams: {
        type: mongoose_1.Schema.Types.Mixed,
        default: null,
    },
}, {
    timestamps: true,
});
checkoutAttemptSchema.index({ userId: 1 }, { unique: true });
exports.CheckoutAttempt = (0, mongoose_1.model)('CheckoutAttempt', checkoutAttemptSchema);
