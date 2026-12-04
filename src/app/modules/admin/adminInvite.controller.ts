import { NextFunction, Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import AppError  from "../../../errors/AppError";
import { acceptAdminInvite, inviteAdmin, revokeAdminInvite, listPendingAdminInvites } from "./adminInvite.service";

// Super Admin invites an admin user
export const inviteAdminController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const inviterId = String(req.user?.id ?? "");
    const email = req.body?.email;

    if (!inviterId) {
      throw new AppError(StatusCodes.UNAUTHORIZED, "Authentication is required.");
    }

    if (typeof email !== "string" || !email.trim()) {
      throw new AppError(StatusCodes.BAD_REQUEST, "A valid email is required.");
    }

    const invited = await inviteAdmin(inviterId, email);

    res.status(201).json({
      success: true,
      statusCode: 201,
      message: "Invitation sent.",
      data: { _id: invited._id, email: invited.email },
      meta: null,
    });
  } catch (error) {
    next(error);
  }
};

export const revokeAdminInviteController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const actorId = String(req.user?.id ?? "");

    if (!actorId) {
      throw new AppError(StatusCodes.UNAUTHORIZED, "Authentication is required.");
    }

    await revokeAdminInvite(actorId, req.params.id);

    res.status(200).json({
      success: true,
      statusCode: 200,
      message: "Invitation revoked.",
      data: null,
      meta: null,
    });
  } catch (error) {
    next(error);
  }
};


// Invitee sets a password using the emailed token
export const acceptInviteController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { token, password } = req.body ?? {};

    if (typeof token !== "string" || typeof password !== "string") {
      throw new AppError(StatusCodes.BAD_REQUEST, "Token and password are required.");
    }

    await acceptAdminInvite(token, password);

    res.status(200).json({
      success: true,
      statusCode: 200,
      message: "Account activated. You can now log in.",
      data: null,
      meta: null,
    });
  } catch (error) {
    next(error);
  }
};

// List all pending admin invites for a super-admin actor
export const listPendingAdminInvitesController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const actorId = String(req.user?.id ?? "");

    if (!actorId) {
      throw new AppError(StatusCodes.UNAUTHORIZED, "Authentication is required.");
    }

    const rows = await listPendingAdminInvites(actorId);

    res.status(200).json({
      success: true,
      statusCode: 200,
      message: "Pending invitations retrieved.",
      data: { rows },
      meta: null,
    });
  } catch (error) {
    next(error);
  }
};