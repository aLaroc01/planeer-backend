import bcrypt from "bcryptjs";
import crypto from "crypto";
import { StatusCodes } from "http-status-codes";
import { isValidObjectId } from "mongoose";
// Adjust these imports to match your project paths.
import { config } from "../../config";
import AppError  from "../../../errors/AppError";
import { SendEmail } from "../../../helpers/emailHelper";
import { AuditLog } from "../audit-log/auditLog.model";
import { AuditAction } from "../audit-log/auditLog.interface";
import { User } from "../auth/user.model";
import { AccountStatus, Role } from "../auth/user.interface";
import {
  ADMIN_INVITE_TTL_MS,
  adminCreateVerificationToken,
  hashToken,
} from "../../../helpers/emailVerification.helper";
import { buildAdminInviteEmail } from "./adminInvite.email";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const inviteAdmin = async (inviterId: string, rawEmail: string) => {
  if (!isValidObjectId(inviterId)) {
    throw new AppError(StatusCodes.UNAUTHORIZED, "Authentication is required.");
  }

  const inviter = await User.findById(inviterId).select("_id role accountStatus");

  if (
    !inviter ||
    inviter.role !== Role.SUPER_ADMIN ||
    inviter.accountStatus !== AccountStatus.ACTIVE
  ) {
    throw new AppError(StatusCodes.FORBIDDEN, "An active super-admin account is required.");
  }

  const email = String(rawEmail).trim().toLowerCase();

  if (!EMAIL_PATTERN.test(email)) {
    throw new AppError(StatusCodes.BAD_REQUEST, "A valid email is required.");
  }

  let user = await User.findOne({ email });

  // Only a still-pending invitee may be re-invited (resend).
  if (
    user &&
    !(
      user.role === Role.ADMIN &&
      user.invitedBy &&
      user.accountStatus === AccountStatus.PENDING_VERIFICATION
    )
  ) {
    throw new AppError(StatusCodes.CONFLICT, "A user with this email already exists.");
  }

  let isNew = false;

  if (!user) {
    // Unusable random password; the invitee sets their own via the link.
    const unusablePassword = await bcrypt.hash(
      crypto.randomBytes(32).toString("hex"),
      10,
    );

    user = await User.create({
      email,
      password: unusablePassword,
      role: Role.ADMIN,
      accountStatus: AccountStatus.PENDING_VERIFICATION,
      invitedBy: inviter._id,
    });

    isNew = true;
  }

  const { token, tokenHash, expiresAt } = adminCreateVerificationToken(ADMIN_INVITE_TTL_MS);

  await User.updateOne(
    { _id: user._id },
    { $set: { inviteTokenHash: tokenHash, inviteExpiresAt: expiresAt } },
  );

  const link = `${config.frontend_url}/admin-invite?token=${token}`;

  const { subject, text, html } = buildAdminInviteEmail(link);
  await SendEmail(email, subject, text, html);

  if (isNew) {
    await AuditLog.create({
      actorId: inviter._id,
      targetUserId: user._id,
      action: isNew ? AuditAction.ADMIN_INVITED : AuditAction.ADMIN_REINVITED,
      changedFields: isNew ? ["role", "accountStatus"] : ["inviteToken"],
      before: isNew ? {} : { accountStatus: AccountStatus.PENDING_VERIFICATION },
      after: { role: Role.ADMIN, accountStatus: AccountStatus.PENDING_VERIFICATION },
    });
  }

  return { _id: user._id, email: user.email };
};

export const revokeAdminInvite = async (inviterId: string, targetId: string) => {
  if (!isValidObjectId(inviterId)) {
    throw new AppError(StatusCodes.UNAUTHORIZED, "Authentication is required.");
  }

  if (!isValidObjectId(targetId)) {
    throw new AppError(StatusCodes.BAD_REQUEST, "A valid user id is required.");
  }

  const actor = await User.findById(inviterId).select("_id role accountStatus");

  if (
    !actor ||
    actor.role !== Role.SUPER_ADMIN ||
    actor.accountStatus !== AccountStatus.ACTIVE
  ) {
    throw new AppError(StatusCodes.FORBIDDEN, "An active super-admin account is required.");
  }

  // Only a never-activated invitee can be revoked.
  const revoked = await User.findOneAndDelete({
    _id: targetId,
    role: Role.ADMIN,
    accountStatus: AccountStatus.PENDING_VERIFICATION,
    invitedBy: { $ne: null },
  });

  if (!revoked) {
    throw new AppError(
      StatusCodes.NOT_FOUND,
      "No pending invitation was found for this user.",
    );
  }

  await AuditLog.create({
    actorId: actor._id,
    targetUserId: revoked._id,
    action: AuditAction.ADMIN_REVOKED,
    changedFields: ["role", "accountStatus"],
    before: { role: Role.ADMIN, accountStatus: AccountStatus.PENDING_VERIFICATION },
    after: {},
  });

  return { _id: revoked._id };
};

export const acceptAdminInvite = async (token: string, password: string) => {
  if (!/^[a-f0-9]{64}$/.test(token)) {
    throw new AppError(StatusCodes.BAD_REQUEST, "Invalid or expired invitation.");
  }

  if (typeof password !== "string" || password.length < 10) {
    throw new AppError(StatusCodes.BAD_REQUEST, "Password must be at least 10 characters.");
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  const user = await User.findOneAndUpdate(
    {
      inviteTokenHash: hashToken(token),
      inviteExpiresAt: { $gt: new Date() },
      role: Role.ADMIN,
      accountStatus: AccountStatus.PENDING_VERIFICATION,
    },
    {
      $set: {
        password: hashedPassword,
        accountStatus: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
      $unset: { inviteTokenHash: "", inviteExpiresAt: "" },
    },
    { new: true },
  );

  if (!user) {
    throw new AppError(StatusCodes.BAD_REQUEST, "Invalid or expired invitation.");
  }

  await AuditLog.create({
    actorId: user._id,
    targetUserId: user._id,
    action: AuditAction.ADMIN_INVITE_ACCEPTED,
    changedFields: ["accountStatus"],
    before: { accountStatus: AccountStatus.PENDING_VERIFICATION },
    after: { accountStatus: AccountStatus.ACTIVE },
  });

  return { email: user.email };
};

// List all pending admin invites for a super-admin actor.
export const listPendingAdminInvites = async (actorId: string) => {
  if (!isValidObjectId(actorId)) {
    throw new AppError(StatusCodes.UNAUTHORIZED, "Authentication is required.");
  }

  const actor = await User.findById(actorId).select("_id role accountStatus");

  if (
    !actor ||
    actor.role !== Role.SUPER_ADMIN ||
    actor.accountStatus !== AccountStatus.ACTIVE
  ) {
    throw new AppError(StatusCodes.FORBIDDEN, "An active super-admin account is required.");
  }

  const docs = await User.find({
    role: Role.ADMIN,
    accountStatus: AccountStatus.PENDING_VERIFICATION,
    invitedBy: { $ne: null },
  })
    .select("_id email createdAt invitedBy +inviteExpiresAt")
    .populate("invitedBy", "email")
    .sort({ createdAt: -1 })
    .lean();

  const now = Date.now();

  return docs.map((doc: any) => ({
    _id: doc._id,
    email: doc.email,
    invitedBy: doc.invitedBy?.email ?? null,
    createdAt: doc.createdAt,
    expiresAt: doc.inviteExpiresAt ?? null,
    expired: doc.inviteExpiresAt ? new Date(doc.inviteExpiresAt).getTime() < now : true,
  }));
};