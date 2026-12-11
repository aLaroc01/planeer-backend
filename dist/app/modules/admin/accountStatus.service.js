"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.reviewAccountStatusRequestService = exports.changeAccountStatusService = exports.listAccountStatusRequestsService = exports.createAccountStatusRequestService = void 0;
const mongoose_1 = require("mongoose");
const user_model_1 = require("../auth/user.model");
const user_interface_1 = require("../auth/user.interface");
const auditLog_model_1 = require("../audit-log/auditLog.model");
const auditLog_interface_1 = require("../audit-log/auditLog.interface");
const user_service_1 = require("../auth/user.service");
const accountStatusRequest_model_1 = require("../account-status-request/accountStatusRequest.model");
const accountStatusRequest_interface_1 = require("../account-status-request/accountStatusRequest.interface");
const REQUESTABLE = [
    user_interface_1.AccountStatus.ACTIVE,
    user_interface_1.AccountStatus.SUSPENDED,
    user_interface_1.AccountStatus.DEACTIVATED,
];
const CUSTOMER_ROLES = [user_interface_1.Role.USER, user_interface_1.Role.PROXY];
const err = (code, message) => new user_service_1.AccountStatusWorkflowError(code, message);
const parseId = (value, label) => {
    if (typeof value !== "string" || !(0, mongoose_1.isValidObjectId)(value)) {
        throw err(400, `A valid ${label} is required.`);
    }
    return value;
};
const parseNote = (value, label) => {
    const note = typeof value === "string" ? value.trim() : "";
    if (note.length < 10 || note.length > 2000) {
        throw err(400, `${label} must be between 10 and 2,000 characters.`);
    }
    return note;
};
const parseStatus = (value, label) => {
    const found = REQUESTABLE.find((s) => s === value);
    if (!found)
        throw err(400, `${label} must be ACTIVE, SUSPENDED or DEACTIVATED.`);
    return found;
};
const requireActor = async (id, role, session) => {
    const actor = await user_model_1.User.findById(id)
        .select("_id role accountStatus")
        .session(session);
    if (!actor || actor.role !== role || actor.accountStatus !== user_interface_1.AccountStatus.ACTIVE) {
        throw err(403, "An active account with the required role is needed.");
    }
    return actor;
};
const findCustomer = async (id, session) => {
    const user = await user_model_1.User.findOne({ _id: id, role: { $in: CUSTOMER_ROLES } })
        .select("_id role accountStatus")
        .session(session);
    if (!user)
        throw err(404, "An eligible user account was not found.");
    return user;
};
// ADMIN creates a request
const createAccountStatusRequestService = async (req) => {
    const adminId = parseId(String(req.user?.id ?? ""), "actor");
    const targetId = parseId(req.params.id, "user id");
    const requestedStatus = parseStatus(req.body?.requestedStatus, "Requested status");
    const internalNote = parseNote(req.body?.internalNote, "The internal note");
    try {
        return await user_model_1.User.db.transaction(async (session) => {
            const admin = await requireActor(adminId, user_interface_1.Role.ADMIN, session);
            const target = await findCustomer(targetId, session);
            if (target.accountStatus === requestedStatus) {
                throw err(409, "The account already has that status.");
            }
            const [request] = await accountStatusRequest_model_1.AccountStatusRequest.create([
                {
                    targetUserId: target._id,
                    requestedBy: admin._id,
                    fromStatus: target.accountStatus,
                    requestedStatus,
                    internalNote,
                },
            ], { session });
            await auditLog_model_1.AuditLog.create([
                {
                    actorId: admin._id,
                    targetUserId: target._id,
                    action: auditLog_interface_1.AuditAction.USER_STATUS_CHANGE_REQUESTED,
                    changedFields: ["accountStatus"],
                    before: { accountStatus: target.accountStatus },
                    after: { accountStatus: requestedStatus },
                    reason: internalNote,
                    statusChangeRequestId: request._id,
                },
            ], { session });
            return {
                statusCode: 201,
                message: "Status change request submitted.",
                data: request.toObject(),
            };
        });
    }
    catch (error) {
        if (error?.code === 11000) {
            throw err(409, "A pending request already exists for this user.");
        }
        throw error;
    }
};
exports.createAccountStatusRequestService = createAccountStatusRequestService;
// ADMIN sees own requests, SUPER_ADMIN sees all
const listAccountStatusRequestsService = async (req) => {
    const role = req.user?.role;
    const filter = {};
    if (role === user_interface_1.Role.ADMIN)
        filter.requestedBy = req.user?.id;
    else if (role !== user_interface_1.Role.SUPER_ADMIN)
        throw err(403, "Admin access is required.");
    if (req.query.status !== undefined) {
        const state = Object.values(accountStatusRequest_interface_1.AccountStatusRequestStatus).find((s) => s === req.query.status);
        if (!state)
            throw err(400, "Invalid status filter.");
        filter.status = state;
    }
    const pageNo = Math.max(1, parseInt(String(req.query.pageNo ?? "1"), 10) || 1);
    const perPage = Math.min(100, Math.max(1, parseInt(String(req.query.perPage ?? "15"), 10) || 15));
    const [docs, total] = await Promise.all([
        accountStatusRequest_model_1.AccountStatusRequest.find(filter)
            .sort({ createdAt: -1 })
            .skip((pageNo - 1) * perPage)
            .limit(perPage)
            .populate("targetUserId", "email role accountStatus")
            .populate("requestedBy", "email")
            .populate("reviewedBy", "email")
            .lean(),
        accountStatusRequest_model_1.AccountStatusRequest.countDocuments(filter),
    ]);
    const rows = docs.map((doc) => ({
        ...doc,
        targetUser: doc.targetUserId ?? null,
        requester: doc.requestedBy ?? null,
        reviewer: doc.reviewedBy ?? null,
    }));
    return {
        statusCode: 200,
        message: "Requests retrieved.",
        data: {
            rows,
            total,
            currentPage: pageNo,
            totalPages: Math.max(1, Math.ceil(total / perPage)),
        },
    };
};
exports.listAccountStatusRequestsService = listAccountStatusRequestsService;
// SUPER_ADMIN changes status directly
const changeAccountStatusService = async (req) => {
    const adminId = parseId(String(req.user?.id ?? ""), "actor");
    const targetId = parseId(req.params.id, "user id");
    const expectedStatus = req.body?.expectedStatus;
    const accountStatus = parseStatus(req.body?.accountStatus, "Account status");
    const reason = parseNote(req.body?.reason, "The reason");
    if (!Object.values(user_interface_1.AccountStatus).some((s) => s === expectedStatus)) {
        throw err(400, "A valid expected status is required.");
    }
    return user_model_1.User.db.transaction(async (session) => {
        const admin = await requireActor(adminId, user_interface_1.Role.SUPER_ADMIN, session);
        const target = await findCustomer(targetId, session);
        if (target.accountStatus !== expectedStatus) {
            throw err(409, "The account changed since you loaded it. Refresh and try again.");
        }
        if (target.accountStatus === accountStatus) {
            throw err(409, "The account already has that status.");
        }
        const updated = await user_model_1.User.findOneAndUpdate({ _id: target._id, accountStatus: expectedStatus, role: { $in: CUSTOMER_ROLES } }, { $set: { accountStatus } }, { new: true, session }).select("_id email role accountStatus");
        if (!updated) {
            throw err(409, "The account changed during the update. Refresh and try again.");
        }
        await auditLog_model_1.AuditLog.create([
            {
                actorId: admin._id,
                targetUserId: target._id,
                action: auditLog_interface_1.AuditAction.USER_STATUS_CHANGED,
                changedFields: ["accountStatus"],
                before: { accountStatus: target.accountStatus },
                after: { accountStatus },
                reason,
            },
        ], { session });
        return {
            statusCode: 200,
            message: "Account status updated.",
            data: updated.toObject(),
        };
    });
};
exports.changeAccountStatusService = changeAccountStatusService;
// SUPER_ADMIN approves or rejects a request
const reviewAccountStatusRequestService = async (req) => {
    const adminId = parseId(String(req.user?.id ?? ""), "actor");
    const requestId = parseId(req.params.requestId, "request id");
    const decision = req.body?.decision;
    const reviewNote = parseNote(req.body?.reviewNote, "The review note");
    if (decision !== "APPROVED" && decision !== "REJECTED") {
        throw err(400, "Decision must be APPROVED or REJECTED.");
    }
    const nextStatus = decision === "APPROVED"
        ? accountStatusRequest_interface_1.AccountStatusRequestStatus.APPROVED
        : accountStatusRequest_interface_1.AccountStatusRequestStatus.REJECTED;
    return user_model_1.User.db.transaction(async (session) => {
        const admin = await requireActor(adminId, user_interface_1.Role.SUPER_ADMIN, session);
        // Claim the pending request so it can't be reviewed twice.
        const request = await accountStatusRequest_model_1.AccountStatusRequest.findOneAndUpdate({ _id: requestId, status: accountStatusRequest_interface_1.AccountStatusRequestStatus.PENDING }, {
            $set: {
                status: nextStatus,
                reviewedBy: admin._id,
                reviewNote,
                reviewedAt: new Date(),
            },
        }, { new: true, session });
        if (!request) {
            throw err(409, "This request was not found or has already been reviewed.");
        }
        if (decision === "APPROVED") {
            const target = await findCustomer(String(request.targetUserId), session);
            if (target.accountStatus !== request.fromStatus) {
                throw err(409, "The account changed since this request was made. Reject it and request again.");
            }
            const updated = await user_model_1.User.findOneAndUpdate({ _id: target._id, accountStatus: request.fromStatus, role: { $in: CUSTOMER_ROLES } }, { $set: { accountStatus: request.requestedStatus } }, { new: true, session });
            if (!updated)
                throw err(409, "The account changed during the update. Try again.");
        }
        await auditLog_model_1.AuditLog.create([
            {
                actorId: admin._id,
                targetUserId: request.targetUserId,
                action: decision === "APPROVED"
                    ? auditLog_interface_1.AuditAction.USER_STATUS_REQUEST_APPROVED
                    : auditLog_interface_1.AuditAction.USER_STATUS_REQUEST_REJECTED,
                changedFields: decision === "APPROVED" ? ["accountStatus"] : [],
                before: { accountStatus: request.fromStatus },
                after: {
                    accountStatus: decision === "APPROVED" ? request.requestedStatus : request.fromStatus,
                },
                reason: reviewNote,
                statusChangeRequestId: request._id,
            },
        ], { session });
        return {
            statusCode: 200,
            message: `Request ${decision.toLowerCase()}.`,
            data: request.toObject(),
        };
    });
};
exports.reviewAccountStatusRequestService = reviewAccountStatusRequestService;
