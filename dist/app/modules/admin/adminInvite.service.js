"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.listPendingAdminInvites = exports.acceptAdminInvite = exports.revokeAdminInvite = exports.inviteAdmin = void 0;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const crypto_1 = __importDefault(require("crypto"));
const http_status_codes_1 = require("http-status-codes");
const mongoose_1 = require("mongoose");
// Adjust these imports to match your project paths.
const config_1 = require("../../config");
const AppError_1 = __importDefault(require("../../../errors/AppError"));
const emailHelper_1 = require("../../../helpers/emailHelper");
const auditLog_model_1 = require("../audit-log/auditLog.model");
const auditLog_interface_1 = require("../audit-log/auditLog.interface");
const user_model_1 = require("../auth/user.model");
const user_interface_1 = require("../auth/user.interface");
const emailVerification_helper_1 = require("../../../helpers/emailVerification.helper");
const adminInvite_email_1 = require("./adminInvite.email");
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const inviteAdmin = async (inviterId, rawEmail) => {
    if (!(0, mongoose_1.isValidObjectId)(inviterId)) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.UNAUTHORIZED, "Authentication is required.");
    }
    const inviter = await user_model_1.User.findById(inviterId).select("_id role accountStatus");
    if (!inviter ||
        inviter.role !== user_interface_1.Role.SUPER_ADMIN ||
        inviter.accountStatus !== user_interface_1.AccountStatus.ACTIVE) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.FORBIDDEN, "An active super-admin account is required.");
    }
    const email = String(rawEmail).trim().toLowerCase();
    if (!EMAIL_PATTERN.test(email)) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.BAD_REQUEST, "A valid email is required.");
    }
    let user = await user_model_1.User.findOne({ email });
    // Only a still-pending invitee may be re-invited (resend).
    if (user &&
        !(user.role === user_interface_1.Role.ADMIN &&
            user.invitedBy &&
            user.accountStatus === user_interface_1.AccountStatus.PENDING_VERIFICATION)) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.CONFLICT, "A user with this email already exists.");
    }
    let isNew = false;
    if (!user) {
        // Unusable random password; the invitee sets their own via the link.
        const unusablePassword = await bcryptjs_1.default.hash(crypto_1.default.randomBytes(32).toString("hex"), 10);
        user = await user_model_1.User.create({
            email,
            password: unusablePassword,
            role: user_interface_1.Role.ADMIN,
            accountStatus: user_interface_1.AccountStatus.PENDING_VERIFICATION,
            invitedBy: inviter._id,
        });
        isNew = true;
    }
    const { token, tokenHash, expiresAt } = (0, emailVerification_helper_1.adminCreateVerificationToken)(emailVerification_helper_1.ADMIN_INVITE_TTL_MS);
    await user_model_1.User.updateOne({ _id: user._id }, { $set: { inviteTokenHash: tokenHash, inviteExpiresAt: expiresAt } });
    const link = `${config_1.config.frontend_url}/admin-invite?token=${token}`;
    const { subject, text, html } = (0, adminInvite_email_1.buildAdminInviteEmail)(link);
    await (0, emailHelper_1.SendEmail)(email, subject, text, html);
    if (isNew) {
        await auditLog_model_1.AuditLog.create({
            actorId: inviter._id,
            targetUserId: user._id,
            action: isNew ? auditLog_interface_1.AuditAction.ADMIN_INVITED : auditLog_interface_1.AuditAction.ADMIN_REINVITED,
            changedFields: isNew ? ["role", "accountStatus"] : ["inviteToken"],
            before: isNew ? {} : { accountStatus: user_interface_1.AccountStatus.PENDING_VERIFICATION },
            after: { role: user_interface_1.Role.ADMIN, accountStatus: user_interface_1.AccountStatus.PENDING_VERIFICATION },
        });
    }
    return { _id: user._id, email: user.email };
};
exports.inviteAdmin = inviteAdmin;
const revokeAdminInvite = async (inviterId, targetId) => {
    if (!(0, mongoose_1.isValidObjectId)(inviterId)) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.UNAUTHORIZED, "Authentication is required.");
    }
    if (!(0, mongoose_1.isValidObjectId)(targetId)) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.BAD_REQUEST, "A valid user id is required.");
    }
    const actor = await user_model_1.User.findById(inviterId).select("_id role accountStatus");
    if (!actor ||
        actor.role !== user_interface_1.Role.SUPER_ADMIN ||
        actor.accountStatus !== user_interface_1.AccountStatus.ACTIVE) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.FORBIDDEN, "An active super-admin account is required.");
    }
    // Only a never-activated invitee can be revoked.
    const revoked = await user_model_1.User.findOneAndDelete({
        _id: targetId,
        role: user_interface_1.Role.ADMIN,
        accountStatus: user_interface_1.AccountStatus.PENDING_VERIFICATION,
        invitedBy: { $ne: null },
    });
    if (!revoked) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.NOT_FOUND, "No pending invitation was found for this user.");
    }
    await auditLog_model_1.AuditLog.create({
        actorId: actor._id,
        targetUserId: revoked._id,
        action: auditLog_interface_1.AuditAction.ADMIN_REVOKED,
        changedFields: ["role", "accountStatus"],
        before: { role: user_interface_1.Role.ADMIN, accountStatus: user_interface_1.AccountStatus.PENDING_VERIFICATION },
        after: {},
    });
    return { _id: revoked._id };
};
exports.revokeAdminInvite = revokeAdminInvite;
const acceptAdminInvite = async (token, password) => {
    if (!/^[a-f0-9]{64}$/.test(token)) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.BAD_REQUEST, "Invalid or expired invitation.");
    }
    if (typeof password !== "string" || password.length < 10) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.BAD_REQUEST, "Password must be at least 10 characters.");
    }
    const hashedPassword = await bcryptjs_1.default.hash(password, 10);
    const user = await user_model_1.User.findOneAndUpdate({
        inviteTokenHash: (0, emailVerification_helper_1.hashToken)(token),
        inviteExpiresAt: { $gt: new Date() },
        role: user_interface_1.Role.ADMIN,
        accountStatus: user_interface_1.AccountStatus.PENDING_VERIFICATION,
    }, {
        $set: {
            password: hashedPassword,
            accountStatus: user_interface_1.AccountStatus.ACTIVE,
            emailVerifiedAt: new Date(),
        },
        $unset: { inviteTokenHash: "", inviteExpiresAt: "" },
    }, { new: true });
    if (!user) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.BAD_REQUEST, "Invalid or expired invitation.");
    }
    await auditLog_model_1.AuditLog.create({
        actorId: user._id,
        targetUserId: user._id,
        action: auditLog_interface_1.AuditAction.ADMIN_INVITE_ACCEPTED,
        changedFields: ["accountStatus"],
        before: { accountStatus: user_interface_1.AccountStatus.PENDING_VERIFICATION },
        after: { accountStatus: user_interface_1.AccountStatus.ACTIVE },
    });
    return { email: user.email };
};
exports.acceptAdminInvite = acceptAdminInvite;
// List all pending admin invites for a super-admin actor.
const listPendingAdminInvites = async (actorId) => {
    if (!(0, mongoose_1.isValidObjectId)(actorId)) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.UNAUTHORIZED, "Authentication is required.");
    }
    const actor = await user_model_1.User.findById(actorId).select("_id role accountStatus");
    if (!actor ||
        actor.role !== user_interface_1.Role.SUPER_ADMIN ||
        actor.accountStatus !== user_interface_1.AccountStatus.ACTIVE) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.FORBIDDEN, "An active super-admin account is required.");
    }
    const docs = await user_model_1.User.find({
        role: user_interface_1.Role.ADMIN,
        accountStatus: user_interface_1.AccountStatus.PENDING_VERIFICATION,
        invitedBy: { $ne: null },
    })
        .select("_id email createdAt invitedBy +inviteExpiresAt")
        .populate("invitedBy", "email")
        .sort({ createdAt: -1 })
        .lean();
    const now = Date.now();
    return docs.map((doc) => ({
        _id: doc._id,
        email: doc.email,
        invitedBy: doc.invitedBy?.email ?? null,
        createdAt: doc.createdAt,
        expiresAt: doc.inviteExpiresAt ?? null,
        expired: doc.inviteExpiresAt ? new Date(doc.inviteExpiresAt).getTime() < now : true,
    }));
};
exports.listPendingAdminInvites = listPendingAdminInvites;
