"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.listPendingAdminInvitesController = exports.acceptInviteController = exports.revokeAdminInviteController = exports.inviteAdminController = void 0;
const http_status_codes_1 = require("http-status-codes");
const AppError_1 = __importDefault(require("../../../errors/AppError"));
const adminInvite_service_1 = require("./adminInvite.service");
// Super Admin invites an admin user
const inviteAdminController = async (req, res, next) => {
    try {
        const inviterId = String(req.user?.id ?? "");
        const email = req.body?.email;
        if (!inviterId) {
            throw new AppError_1.default(http_status_codes_1.StatusCodes.UNAUTHORIZED, "Authentication is required.");
        }
        if (typeof email !== "string" || !email.trim()) {
            throw new AppError_1.default(http_status_codes_1.StatusCodes.BAD_REQUEST, "A valid email is required.");
        }
        const invited = await (0, adminInvite_service_1.inviteAdmin)(inviterId, email);
        res.status(201).json({
            success: true,
            statusCode: 201,
            message: "Invitation sent.",
            data: { _id: invited._id, email: invited.email },
            meta: null,
        });
    }
    catch (error) {
        next(error);
    }
};
exports.inviteAdminController = inviteAdminController;
const revokeAdminInviteController = async (req, res, next) => {
    try {
        const actorId = String(req.user?.id ?? "");
        if (!actorId) {
            throw new AppError_1.default(http_status_codes_1.StatusCodes.UNAUTHORIZED, "Authentication is required.");
        }
        await (0, adminInvite_service_1.revokeAdminInvite)(actorId, req.params.id);
        res.status(200).json({
            success: true,
            statusCode: 200,
            message: "Invitation revoked.",
            data: null,
            meta: null,
        });
    }
    catch (error) {
        next(error);
    }
};
exports.revokeAdminInviteController = revokeAdminInviteController;
// Invitee sets a password using the emailed token
const acceptInviteController = async (req, res, next) => {
    try {
        const { token, password } = req.body ?? {};
        if (typeof token !== "string" || typeof password !== "string") {
            throw new AppError_1.default(http_status_codes_1.StatusCodes.BAD_REQUEST, "Token and password are required.");
        }
        await (0, adminInvite_service_1.acceptAdminInvite)(token, password);
        res.status(200).json({
            success: true,
            statusCode: 200,
            message: "Account activated. You can now log in.",
            data: null,
            meta: null,
        });
    }
    catch (error) {
        next(error);
    }
};
exports.acceptInviteController = acceptInviteController;
// List all pending admin invites for a super-admin actor
const listPendingAdminInvitesController = async (req, res, next) => {
    try {
        const actorId = String(req.user?.id ?? "");
        if (!actorId) {
            throw new AppError_1.default(http_status_codes_1.StatusCodes.UNAUTHORIZED, "Authentication is required.");
        }
        const rows = await (0, adminInvite_service_1.listPendingAdminInvites)(actorId);
        res.status(200).json({
            success: true,
            statusCode: 200,
            message: "Pending invitations retrieved.",
            data: { rows },
            meta: null,
        });
    }
    catch (error) {
        next(error);
    }
};
exports.listPendingAdminInvitesController = listPendingAdminInvitesController;
