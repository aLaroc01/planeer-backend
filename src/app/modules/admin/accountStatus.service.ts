import { Request } from "express";
import { ClientSession, isValidObjectId } from "mongoose";
import { User } from "../auth/user.model";
import { AccountStatus, Role } from "../auth/user.interface";
import { AuditLog } from "../audit-log/auditLog.model";
import { AuditAction } from "../audit-log/auditLog.interface";
import { AccountStatusWorkflowError } from "../auth/user.service";
import { AccountStatusRequest } from "../account-status-request/accountStatusRequest.model";
import {
  AccountStatusRequestStatus,
  RequestedAccountStatus,
} from "../account-status-request/accountStatusRequest.interface";

const REQUESTABLE: RequestedAccountStatus[] = [
  AccountStatus.ACTIVE,
  AccountStatus.SUSPENDED,
  AccountStatus.DEACTIVATED,
];
const CUSTOMER_ROLES = [Role.USER, Role.PROXY];

const err = (code: number, message: string) =>
  new AccountStatusWorkflowError(code, message);

const parseId = (value: unknown, label: string): string => {
  if (typeof value !== "string" || !isValidObjectId(value)) {
    throw err(400, `A valid ${label} is required.`);
  }
  return value;
};

const parseNote = (value: unknown, label: string): string => {
  const note = typeof value === "string" ? value.trim() : "";
  if (note.length < 10 || note.length > 2000) {
    throw err(400, `${label} must be between 10 and 2,000 characters.`);
  }
  return note;
};

const parseStatus = (value: unknown, label: string): RequestedAccountStatus => {
  const found = REQUESTABLE.find((s) => s === value);
  if (!found) throw err(400, `${label} must be ACTIVE, SUSPENDED or DEACTIVATED.`);
  return found;
};

const requireActor = async (id: string, role: Role, session: ClientSession) => {
  const actor = await User.findById(id)
    .select("_id role accountStatus")
    .session(session);

  if (!actor || actor.role !== role || actor.accountStatus !== AccountStatus.ACTIVE) {
    throw err(403, "An active account with the required role is needed.");
  }
  return actor;
};

const findCustomer = async (id: string, session: ClientSession) => {
  const user = await User.findOne({ _id: id, role: { $in: CUSTOMER_ROLES } })
    .select("_id role accountStatus")
    .session(session);

  if (!user) throw err(404, "An eligible user account was not found.");
  return user;
};

// ADMIN creates a request
export const createAccountStatusRequestService = async (req: Request) => {
  const adminId = parseId(String(req.user?.id ?? ""), "actor");
  const targetId = parseId(req.params.id, "user id");
  const requestedStatus = parseStatus(req.body?.requestedStatus, "Requested status");
  const internalNote = parseNote(req.body?.internalNote, "The internal note");

  try {
    return await User.db.transaction(async (session) => {
      const admin = await requireActor(adminId, Role.ADMIN, session);
      const target = await findCustomer(targetId, session);

      if (target.accountStatus === requestedStatus) {
        throw err(409, "The account already has that status.");
      }

      const [request] = await AccountStatusRequest.create(
        [
          {
            targetUserId: target._id,
            requestedBy: admin._id,
            fromStatus: target.accountStatus,
            requestedStatus,
            internalNote,
          },
        ],
        { session },
      );

      await AuditLog.create(
        [
          {
            actorId: admin._id,
            targetUserId: target._id,
            action: AuditAction.USER_STATUS_CHANGE_REQUESTED,
            changedFields: ["accountStatus"],
            before: { accountStatus: target.accountStatus },
            after: { accountStatus: requestedStatus },
            reason: internalNote,
            statusChangeRequestId: request._id,
          },
        ],
        { session },
      );

      return {
        statusCode: 201,
        message: "Status change request submitted.",
        data: request.toObject(),
      };
    });
  } catch (error: any) {
    if (error?.code === 11000) {
      throw err(409, "A pending request already exists for this user.");
    }
    throw error;
  }
};

// ADMIN sees own requests, SUPER_ADMIN sees all
export const listAccountStatusRequestsService = async (req: Request) => {
  const role = req.user?.role;
  const filter: Record<string, unknown> = {};

  if (role === Role.ADMIN) filter.requestedBy = req.user?.id;
  else if (role !== Role.SUPER_ADMIN) throw err(403, "Admin access is required.");

  if (req.query.status !== undefined) {
    const state = Object.values(AccountStatusRequestStatus).find(
      (s) => s === req.query.status,
    );
    if (!state) throw err(400, "Invalid status filter.");
    filter.status = state;
  }

  const pageNo = Math.max(1, parseInt(String(req.query.pageNo ?? "1"), 10) || 1);
  const perPage = Math.min(
    100,
    Math.max(1, parseInt(String(req.query.perPage ?? "15"), 10) || 15),
  );

    const [docs, total] = await Promise.all([
    AccountStatusRequest.find(filter)
      .sort({ createdAt: -1 })
      .skip((pageNo - 1) * perPage)
      .limit(perPage)
      .populate("targetUserId", "email role accountStatus")
      .populate("requestedBy", "email")
      .populate("reviewedBy", "email")
      .lean(),
    AccountStatusRequest.countDocuments(filter),
  ]);

  const rows = docs.map((doc: any) => ({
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

// SUPER_ADMIN changes status directly
export const changeAccountStatusService = async (req: Request) => {
  const adminId = parseId(String(req.user?.id ?? ""), "actor");
  const targetId = parseId(req.params.id, "user id");
  const expectedStatus = req.body?.expectedStatus;
  const accountStatus = parseStatus(req.body?.accountStatus, "Account status");
  const reason = parseNote(req.body?.reason, "The reason");

  if (!Object.values(AccountStatus).some((s) => s === expectedStatus)) {
    throw err(400, "A valid expected status is required.");
  }

  return User.db.transaction(async (session) => {
    const admin = await requireActor(adminId, Role.SUPER_ADMIN, session);
    const target = await findCustomer(targetId, session);

    if (target.accountStatus !== expectedStatus) {
      throw err(409, "The account changed since you loaded it. Refresh and try again.");
    }
    if (target.accountStatus === accountStatus) {
      throw err(409, "The account already has that status.");
    }

    const updated = await User.findOneAndUpdate(
      { _id: target._id, accountStatus: expectedStatus, role: { $in: CUSTOMER_ROLES } },
      { $set: { accountStatus } },
      { new: true, session },
    ).select("_id email role accountStatus");

    if (!updated) {
      throw err(409, "The account changed during the update. Refresh and try again.");
    }

    await AuditLog.create(
      [
        {
          actorId: admin._id,
          targetUserId: target._id,
          action: AuditAction.USER_STATUS_CHANGED,
          changedFields: ["accountStatus"],
          before: { accountStatus: target.accountStatus },
          after: { accountStatus },
          reason,
        },
      ],
      { session },
    );

    return {
      statusCode: 200,
      message: "Account status updated.",
      data: updated.toObject(),
    };
  });
};

// SUPER_ADMIN approves or rejects a request
export const reviewAccountStatusRequestService = async (req: Request) => {
  const adminId = parseId(String(req.user?.id ?? ""), "actor");
  const requestId = parseId(req.params.requestId, "request id");
  const decision = req.body?.decision;
  const reviewNote = parseNote(req.body?.reviewNote, "The review note");

  if (decision !== "APPROVED" && decision !== "REJECTED") {
    throw err(400, "Decision must be APPROVED or REJECTED.");
  }

  const nextStatus =
    decision === "APPROVED"
      ? AccountStatusRequestStatus.APPROVED
      : AccountStatusRequestStatus.REJECTED;

  return User.db.transaction(async (session) => {
    const admin = await requireActor(adminId, Role.SUPER_ADMIN, session);

    // Claim the pending request so it can't be reviewed twice.
    const request = await AccountStatusRequest.findOneAndUpdate(
      { _id: requestId, status: AccountStatusRequestStatus.PENDING },
      {
        $set: {
          status: nextStatus,
          reviewedBy: admin._id,
          reviewNote,
          reviewedAt: new Date(),
        },
      },
      { new: true, session },
    );

    if (!request) {
      throw err(409, "This request was not found or has already been reviewed.");
    }

    if (decision === "APPROVED") {
      const target = await findCustomer(String(request.targetUserId), session);

      if (target.accountStatus !== request.fromStatus) {
        throw err(
          409,
          "The account changed since this request was made. Reject it and request again.",
        );
      }

      const updated = await User.findOneAndUpdate(
        { _id: target._id, accountStatus: request.fromStatus, role: { $in: CUSTOMER_ROLES } },
        { $set: { accountStatus: request.requestedStatus } },
        { new: true, session },
      );

      if (!updated) throw err(409, "The account changed during the update. Try again.");
    }

    await AuditLog.create(
      [
        {
          actorId: admin._id,
          targetUserId: request.targetUserId,
          action:
            decision === "APPROVED"
              ? AuditAction.USER_STATUS_REQUEST_APPROVED
              : AuditAction.USER_STATUS_REQUEST_REJECTED,
          changedFields: decision === "APPROVED" ? ["accountStatus"] : [],
          before: { accountStatus: request.fromStatus },
          after: {
            accountStatus:
              decision === "APPROVED" ? request.requestedStatus : request.fromStatus,
          },
          reason: reviewNote,
          statusChangeRequestId: request._id,
        },
      ],
      { session },
    );

    return {
      statusCode: 200,
      message: `Request ${decision.toLowerCase()}.`,
      data: request.toObject(),
    };
  });
};