"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminCreateVerificationToken = exports.createVerificationToken = exports.hashToken = exports.ADMIN_INVITE_TTL_MS = exports.RESEND_COOLDOWN_MS = exports.EMAIL_VERIFICATION_TTL_MS = void 0;
const crypto_1 = __importDefault(require("crypto"));
exports.EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
exports.RESEND_COOLDOWN_MS = 60 * 1000;
exports.ADMIN_INVITE_TTL_MS = 72 * 60 * 60 * 1000; // 72 hours
const hashToken = (token) => crypto_1.default.createHash("sha256").update(token).digest("hex");
exports.hashToken = hashToken;
const createVerificationToken = () => {
    const token = crypto_1.default.randomBytes(32).toString("hex");
    return {
        token,
        tokenHash: (0, exports.hashToken)(token),
        expiresAt: new Date(Date.now() + exports.EMAIL_VERIFICATION_TTL_MS),
    };
};
exports.createVerificationToken = createVerificationToken;
const adminCreateVerificationToken = (ttlMs = exports.ADMIN_INVITE_TTL_MS) => {
    const token = crypto_1.default.randomBytes(32).toString("hex");
    return {
        token,
        tokenHash: (0, exports.hashToken)(token),
        expiresAt: new Date(Date.now() + ttlMs),
    };
};
exports.adminCreateVerificationToken = adminCreateVerificationToken;
