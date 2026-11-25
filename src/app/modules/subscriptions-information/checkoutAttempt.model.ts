import { model, Schema, Types } from 'mongoose';

const checkoutAttemptSchema = new Schema(
    {
        userId: {
            type: Schema.Types.ObjectId,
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
            default: () => new Types.ObjectId().toHexString(),
        },
        reservedAt: {
            type: Date,
            required: true,
            default: Date.now,
        },
        createParams: {
            type: Schema.Types.Mixed,
            default: null,
        },
        
    },
    {
        timestamps: true,
    }
);

checkoutAttemptSchema.index({ userId: 1 }, { unique: true });

export const CheckoutAttempt = model(
    'CheckoutAttempt',
    checkoutAttemptSchema
);