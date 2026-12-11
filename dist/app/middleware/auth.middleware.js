"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.verificationLimiter = exports.isAdminOrSuperAdmin = exports.isSuperAdmin = exports.isAdmin = exports.auth = void 0;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const config_1 = require("../config");
const user_model_1 = require("../modules/auth/user.model");
const user_interface_1 = require("../modules/auth/user.interface");
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const auth = async (req, res, next) => {
    let stage = "read-authorization";
    try {
        const authorization = req.headers.authorization;
        const token = authorization?.split(" ")[1];
        if (!token) {
            return res.status(401).json({
                message: "Unauthorized access",
            });
        }
        stage = "verify-token";
        const decoded = jsonwebtoken_1.default.verify(token, config_1.config.jwt_secret);
        stage = "find-user";
        const user = await user_model_1.User.findById(decoded.userId);
        if (!user) {
            return res.status(404).json({
                message: "User not found",
            });
        }
        stage = "attach-user";
        req.user = {
            _id: user._id,
            id: user._id,
            role: user.role,
        };
        stage = "check-account-status";
        if (user.accountStatus === user_interface_1.AccountStatus.SUSPENDED ||
            user.accountStatus === user_interface_1.AccountStatus.DEACTIVATED) {
            return res.status(403).json({
                success: false,
                code: user.accountStatus === user_interface_1.AccountStatus.DEACTIVATED
                    ? "ACCOUNT_DEACTIVATED"
                    : "ACCOUNT_SUSPENDED",
                message: user.accountStatus === user_interface_1.AccountStatus.DEACTIVATED
                    ? "This account has been deactivated."
                    : "This account is currently suspended.",
            });
        }
        stage = "next";
        next();
    }
    catch (error) {
        const err = error;
        // Do not log the token, authorization header, or JWT secret.
        console.error("[Auth] Authentication failed", {
            stage,
            name: err?.name,
            message: err?.message,
        });
        return res.status(403).json({
            message: "Invalid token",
        });
    }
};
exports.auth = auth;
const isAdmin = (req, res, next) => {
    if (req.user?.role !== "ADMIN") {
        return res.status(403).json({
            message: "Access denied. Admins only.",
        });
    }
    next();
};
exports.isAdmin = isAdmin;
const isSuperAdmin = (req, res, next) => {
    if (req.user?.role !== "SUPER_ADMIN") {
        return res.status(403).json({
            success: false,
            message: "Super admin access is required",
        });
    }
    next();
};
exports.isSuperAdmin = isSuperAdmin;
const isAdminOrSuperAdmin = (req, res, next) => {
    const role = req.user?.role;
    if (role !== "ADMIN" && role !== "SUPER_ADMIN") {
        return res.status(403).json({
            success: false,
            message: "Admin access is required",
        });
    }
    next();
};
exports.isAdminOrSuperAdmin = isAdminOrSuperAdmin;
// export const isCorporate = (
//   req: AuthenticatedRequest,
//   res: Response,
//   next: NextFunction
// ) => {
//   if (req.user?.role !== "corporate") {
//     return res.status(403).json({
//       message: "Access denied. Corporate users only.",
//     });
//   }
//   next();
// };
// Rate limiter for verification endpoints
exports.verificationLimiter = (0, express_rate_limit_1.default)({
    windowMs: 15 * 60 * 1000, // 15 minutes
    limit: 10, // 10 attempts per IP per window
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: {
        success: false,
        statusCode: 429,
        message: "Too many attempts. Please try again later.",
    },
});
