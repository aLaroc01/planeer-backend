import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";
import { User } from "../auth/user.model";
import Connection from "./connection.model";
import {
  createProxyConnectionService,
  acceptProxyInviteService,
  getConnectionsForUserService,
  canAddGrantorForProxy,
  acceptProxyDirectService,
  denyProxyDirectService,
  sendConnectionRequestService,
  cancelConnectionService,
  proxySignupService,
} from "../connections/connection.service";
import { ProfileGetService } from "../Profile-Information/profile.service";
import {
  ArchiveRequest,
  ArchiveRequestReason,
  ArchiveRequestStatus,
  ArchiveEndReason,
} from "../archive-request/archive-request.model";
import { PlanStatus, Role } from "../auth/user.interface";
import mongoose from "mongoose";
import { restoreExpiredArchive } from "../../../helpers/restoreExpiredArchive";
import { Subscription } from "../../modules/subscriptions-information/subscriptions.model"
import { assertUserNotRestricted } from "../../../helpers/accountRestriction";
import { Types } from "mongoose";


const getProxyEmail = (body: any) =>
  String(body.proxyEmail || body.email || "").trim().toLowerCase();

const MAX_PROXIES = 2;

export const canAddProxy = async (grantorId: string, proxyUserId?: string | null) => {
  const currentUser = await User.findById(grantorId).select("_id");

  if (!currentUser) {
    return { ok: false, message: "Current user not found" };
  }

  if (proxyUserId && String(currentUser._id) === String(proxyUserId)) {
    return { ok: false, message: "You cannot add yourself as a proxy" };
  }

  const currentProxyCount = await Connection.countDocuments({
    grantorId: new Types.ObjectId(grantorId),
    status: { $in: ["invited", "active"] },
  });

  if (currentProxyCount >= MAX_PROXIES) {
    return { ok: false, message: `You can only have ${MAX_PROXIES} proxies` };
  }

  return { ok: true, currentUser };
};

// Check if the current user can add a proxy.
export const getConnectionsForUser = async (req: Request, res: Response) => {
  try {
    const result = await getConnectionsForUserService(req);

    return res.status(result.status === "success" ? 200 : 400).json(result);
  } catch (error: any) {
    return res.status(500).json({
      status: "failed",
      message: error.message || "Something went wrong",
    });
  }
};


export const connectionSearcher = async (req: Request, res: Response) => {
  try {
    const result = await canAddGrantorForProxy(req);
    const statusCode = ((result as { status?: string }).status === "success") ? 200 : 400;

    return res.status(statusCode).json(result);
  } catch (error: any) {
    return res.status(500).json({
      status: "failed",
      message: error.message || "Something went wrong",
    });
  }
}


export const proxySignup = async (req: Request, res: Response) => {

  try {
    const result = await proxySignupService(req.body);
    return res.status(result.statusCode ?? 200).json(result);
  } catch (error: any) {
    return res.status(500).json({
      status: "failed",
      message: error.message || "Something went wrong",
    });
  }
};


// createProxyConnectionService is implemented in ../connections/connection.service
// Local implementation removed to avoid duplicate declaration with the imported symbol.
export const createProxyConnection = async (req: Request, res: Response) => {
  try{
    const result = await createProxyConnectionService(req);
    const statusCode = ((result as { status?: string }).status === "success") ? 200 : 400; // Map "success" to 200, anything else to 400
    return res.status(statusCode).json(result);
  } catch (error: any) {
    return res.status(500).json({
      status: "failed",
      message: error.message || "Something went wrong",
    });
  }
};


// accept proxy invite call by proxy user when they click the email link and sign up to system, 
// this will update the connection with proxy user id and change status to active
export const sendConnectionRequest = async (req: Request, res: Response) => {
 try{
  const result = await sendConnectionRequestService(req);
  const statusCode = ((result as { status?: string }).status === "success") ? 200 : 400; // Map "success" to 200, anything else to 400
  return res.status(statusCode).json(result);
    } catch (error: any) {
    return res.status(500).json({
      status: "failed",
      message: error.message || "Something went wrong",
    });
  }
};


// Remove connection controller
export const cancelConnectionDirectly = async (
  req: Request,
  res: Response,
) => {
  try {
    const result = await cancelConnectionService(req);

    const statusCode =
      result.status === "success" ? 200 : 400;

    return res.status(statusCode).json(result);
  } catch (error: any) {
    return res.status(500).json({
      status: "failed",
      message:
        error?.message || "Failed to cancel connection",
    });
  }
};


// Deny proxy direct from profile ( or other ) page
export const denyProxyDirectly = async (req: Request, res: Response) => {
 try{
  const result = await denyProxyDirectService(req);
  const statusCode = ((result as { status?: string }).status === "success") ? 200 : 400; // Map "success" to 200, anything else to 400
  return res.status(statusCode).json(result);
    } catch (error: any) {
    return res.status(500).json({
      status: "failed",
      message: error.message || "Something went wrong",
    });
  }
};


// Accept proxy direct from profile ( and other ) page
export const acceptProxyDirectly = async (req: Request, res: Response) => {
 try{
    const result = await acceptProxyDirectService(req);
    const statusCode = ((result as { status?: string }).status === "success") ? 200 : 400; // Map "success" to 200, anything else to 400
    return res.status(statusCode).json(result);
  } catch (error: any) {
    return res.status(500).json({
      status: "failed",
      message: error.message || "Something went wrong",
    });
  }
};



// Create a direct proxy connection for the current user.
export const createDirectProxyConnectionService = async (req: Request) => {
  try {
    const currentUserId = req.user?.id;
    const proxyEmail = String(req.body.proxyEmail || "").trim().toLowerCase();

    if (!currentUserId) {
      return { status: "failed", message: "Unauthorized" };
    }

    if (!proxyEmail) {
      return { status: "failed", message: "Proxy email is required" };
    }

    const restriction = await assertUserNotRestricted(currentUserId);

    if (!restriction.allowed) {
      return { status: "failed", message: restriction.message };
    }

    const currentUser = await User.findById(currentUserId).select("email");

    if (!currentUser) {
      return { status: "failed", message: "Current user not found" };
    }

    if (currentUser.email?.toLowerCase() === proxyEmail) {
      return { status: "failed", message: "You can't add yourself as a proxy" };
    }

    const proxyUser = await User.findOne({ email: proxyEmail }).select("_id");

    if (!proxyUser) {
      return { status: "failed", message: "No user found with that email" };
    }

    const canAdd = await canAddProxy(currentUserId, String(proxyUser._id));

    if (!canAdd.ok) {
      return { status: "failed", message: canAdd.message };
    }

    const grantorObjectId = new Types.ObjectId(currentUserId);

    const existing = await Connection.findOne({
      status: { $in: ["invited", "active"] },
      $or: [
        { grantorId: grantorObjectId, proxyUserId: proxyUser._id },
        { grantorId: proxyUser._id, proxyUserId: grantorObjectId },
      ],
    });

    if (existing) {
      return {
        status: "failed",
        message:
          existing.status === "active"
            ? "You're already connected with this person"
            : "A connection request with this person is already pending",
      };
    }

    const connection = await Connection.create({
      grantorId: grantorObjectId,
      proxyEmail,
      proxyUserId: proxyUser._id,
      status: "invited",
    });

    return {
      status: "success",
      message: "Connection request sent successfully",
      data: connection,
    };
  } catch (error: any) {
    return {
      status: "failed",
      message: error?.message || "Something went wrong",
    };
  }
};

// validate the proxy invite
export const validateProxyInvite = async (req: Request, res: Response) => {
  try {
    const { token } = req.params;

    if (!token) {
      return res.status(400).json({
        success: false,
        message: "Invite token is required",
      });
    }

    const connection = await Connection.findOne({
      inviteToken: token,
      inviteExpiresAt: { $gt: new Date() },
      status: "invited",
    }).populate("grantorId", "firstName lastName email");

    if (!connection) {
      return res.status(404).json({
        success: false,
        message: "Invalid or expired invite",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Invite is valid",
      data: {
        connectionId: connection._id,
        proxyEmail: connection.proxyEmail,
        grantor: connection.grantorId,
        status: connection.status,
      },
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return res.status(500).json({
      success: false,
      message: "Failed to validate proxy invite",
      error: errorMessage,
    });
  }
};

// Controller to handle requests for archiving a grantor's connection by the requester.
export const requestGrantorArchive = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const requesterId = req.user?._id;
    const { connectionId } = req.params;

    if (!requesterId) {
      return res.status(401).json({
        success: false,
        message: "Authentication is required.",
      });
    }

    if (
      typeof connectionId !== "string" ||
      !/^[a-fA-F0-9]{24}$/.test(connectionId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid connection ID.",
      });
    }

    const {
      reason,
      requesterNote,
      evidenceFileIds,
    } = req.body ?? {};

    if (
      reason !== ArchiveRequestReason.INCAPACITY &&
      reason !== ArchiveRequestReason.DEATH
    ) {
      return res.status(400).json({
        success: false,
        message: "Reason must be INCAPACITY or DEATH.",
      });
    }

    if (
      requesterNote !== undefined &&
      typeof requesterNote !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Requester note must be a string.",
      });
    }

    const normalizedNote =
      typeof requesterNote === "string"
        ? requesterNote.trim()
        : "";

    if (normalizedNote.length > 2000) {
      return res.status(400).json({
        success: false,
        message: "Requester note cannot exceed 2,000 characters.",
      });
    }
    /*
     * Evidence attachment validation is not wired up yet.
     * Allow omitted/empty evidence only; never accept unverified IDs.
     */
    if (
      evidenceFileIds !== undefined &&
      !Array.isArray(evidenceFileIds)
    ) {
      return res.status(400).json({
        success: false,
        message: "Evidence file IDs must be an array.",
      });
    }

    if (
      Array.isArray(evidenceFileIds) &&
      evidenceFileIds.length > 0
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Evidence attachments are not enabled yet. Submit without attachments.",
      });
    }

    // Verify signup verification from the database, not the request body.
    const requester = await User.findById(requesterId)
      .select("otpVerified");

    if (!requester) {
      return res.status(401).json({
        success: false,
        message: "Authenticated user no longer exists.",
      });
    }

    if (!requester.otpVerified) {
      return res.status(403).json({
        success: false,
        message:
          "Complete account verification before submitting an archive request.",
      });
    }

    // An active relationship determines proxy permission.
    // Do not require Role.PROXY: a grantor can also be someone's proxy.
    const connection = await Connection.findOne({
      _id: connectionId,
      proxyUserId: requesterId,
      status: "active",
    });

    if (!connection) {
      return res.status(404).json({
        success: false,
        message:
          "An active grantor connection belonging to you was not found.",
      });
    }

    if (
      connection.grantorId.toString() === requesterId.toString()
    ) {
      return res.status(403).json({
        success: false,
        message:
          "You cannot submit a proxy archive request for your own account.",
      });
    }

    const grantor = await User.findById(connection.grantorId)
      .select("planStatus");

    if (!grantor) {
      return res.status(404).json({
        success: false,
        message: "Grantor account not found.",
      });
    }

    if (grantor.planStatus === PlanStatus.ARCHIVED) {
      return res.status(409).json({
        success: false,
        message: "The grantor account is already archived.",
      });
    }

    const pendingRequest = await ArchiveRequest.exists({
      grantorId: connection.grantorId,
      status: ArchiveRequestStatus.PENDING,
    });

    if (pendingRequest) {
      return res.status(409).json({
        success: false,
        message:
          "A pending archive request already exists for this grantor.",
      });
    }

    const archiveRequest = await ArchiveRequest.create({
      grantorId: connection.grantorId,
      requestedBy: requesterId,
      connectionId: connection._id,

      reason,
      requesterNote: normalizedNote,
      evidenceFileIds: [],

      status: ArchiveRequestStatus.PENDING,
    });

    return res.status(201).json({
      success: true,
      message: "Grantor archive request submitted for review.",
      data: {
        _id: archiveRequest._id,
        grantorId: archiveRequest.grantorId,
        connectionId: archiveRequest.connectionId,
        requestedBy: archiveRequest.requestedBy,
        reason: archiveRequest.reason,
        requesterNote: archiveRequest.requesterNote,
        status: archiveRequest.status,
        createdAt: archiveRequest.createdAt,
      },
    });
  } catch (error) {
    // Handles two proxies submitting simultaneously.
    // The database's unique partial index is the final safeguard.
    if (
      error !== null &&
      typeof error === "object" &&
      "code" in error &&
      error.code === 11000
    ) {
      return res.status(409).json({
        success: false,
        message:
          "A pending archive request already exists for this grantor.",
      });
    }

    return next(error);
  }
};

// Controller to review pending grantor archive requests for admin users (accept/reject).
export const reviewGrantorArchiveRequest = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const reject = (statusCode: number, message: string): never => {
    const error = new Error(message) as Error & {
      statusCode: number;
      archiveReviewError: boolean;
    };

    error.statusCode = statusCode;
    error.archiveReviewError = true;

    throw error;
  };

  try {
    const reviewerId = req.user?._id;
    const reviewerRole = req.user?.role;
    const { requestId } = req.params;

    if (!reviewerId) {
      return reject(401, "Authentication is required.");
    }

    // Also enforced by the route middleware.
    if (
      reviewerRole !== Role.ADMIN &&
      reviewerRole !== Role.SUPER_ADMIN
    ) {
      return reject(403, "Admin access is required.");
    }

    if (
      typeof requestId !== "string" ||
      !/^[a-fA-F0-9]{24}$/.test(requestId)
    ) {
      return reject(400, "Invalid archive request ID.");
    }

    const {
      decision,
      reviewNote,
      archiveType,
      archiveExpiresAt,
    } = req.body ?? {};

    if (decision !== "approve" && decision !== "reject") {
      return reject(
        400,
        "Decision must be approve or reject.",
      );
    }

    if (
      typeof reviewNote !== "string" ||
      !reviewNote.trim()
    ) {
      return reject(400, "A review note is required.");
    }

    const normalizedReviewNote = reviewNote.trim();

    if (normalizedReviewNote.length > 2000) {
      return reject(
        400,
        "Review note cannot exceed 2,000 characters.",
      );
    }

    const approving = decision === "approve";
    let approvedExpiry: Date | null = null;

    if (approving) {
      if (
        archiveType !== "temporary" &&
        archiveType !== "permanent"
      ) {
        return reject(
          400,
          "Approval requires a temporary or permanent archive type.",
        );
      }

      if (archiveType === "temporary") {
        if (typeof archiveExpiresAt !== "string") {
          return reject(
            400,
            "Temporary archiving requires an expiry date string.",
          );
        }

        approvedExpiry = new Date(archiveExpiresAt);

        if (
          Number.isNaN(approvedExpiry.getTime()) ||
          approvedExpiry.getTime() <= Date.now()
        ) {
          return reject(
            400,
            "Archive expiry must be a valid future date.",
          );
        }
      } else if (
        archiveExpiresAt !== undefined &&
        archiveExpiresAt !== null
      ) {
        return reject(
          400,
          "Permanent archiving cannot have an expiry date.",
        );
      }
    } else if (
      archiveType !== undefined ||
      archiveExpiresAt !== undefined
    ) {
      return reject(
        400,
        "Do not provide archive settings when rejecting a request.",
      );
    }

    const reviewerObjectId = new mongoose.Types.ObjectId(
      reviewerId.toString(),
    );

    const result = await mongoose.connection.transaction(
      async (session) => {
        const archiveRequest = await ArchiveRequest.findById(
          requestId,
        ).session(session);

        if (!archiveRequest) {
          return reject(404, "Archive request not found.");
        }

        if (
          archiveRequest.status !== ArchiveRequestStatus.PENDING
        ) {
          return reject(
            409,
            "This archive request is no longer pending.",
          );
        }

        // Prevent reviewing a case about yourself or one you submitted.
        if (
          archiveRequest.requestedBy.toString() ===
            reviewerObjectId.toString() ||
          archiveRequest.grantorId.toString() ===
            reviewerObjectId.toString()
        ) {
          return reject(
            403,
            "You cannot review your own archive case.",
          );
        }

        const now = new Date();

        if (approving) {
          if (
            approvedExpiry &&
            approvedExpiry.getTime() <= now.getTime()
          ) {
            return reject(
              400,
              "Archive expiry must still be in the future.",
            );
          }

          // Confirm the requester is still the connected proxy.
          const connection = await Connection.findOne({
            _id: archiveRequest.connectionId,
            grantorId: archiveRequest.grantorId,
            proxyUserId: archiveRequest.requestedBy,
            status: "active",
          }).session(session);

          if (!connection) {
            return reject(
              409,
              "The requesting proxy no longer has an active connection.",
            );
          }

          const grantor = await User.findById(
            archiveRequest.grantorId,
          ).session(session);

          if (!grantor) {
            return reject(404, "Grantor account not found.");
          }

          if (grantor.planStatus === PlanStatus.ARCHIVED) {
            return reject(
              409,
              "The grantor account is already archived.",
            );
          }
          
          grantor.planStatus = PlanStatus.ARCHIVED;
          grantor.planStatusChangedAt = now;
          grantor.planStatusChangedBy = reviewerObjectId;
          grantor.archiveExpiresAt = approvedExpiry;
          grantor.activeArchiveRequestId = archiveRequest._id;

          // Record the approved archive settings on this request.
          archiveRequest.archiveType =
            archiveType === "temporary" ? "temporary" : "permanent";

          archiveRequest.archiveExpiresAt = approvedExpiry;
          archiveRequest.archiveEndedAt = null;
          archiveRequest.archiveEndReason = null;

          await grantor.save({ session });
        }

        // Preserve the admin's review decision separately
        // from the archive lifecycle.
        archiveRequest.status = approving
          ? ArchiveRequestStatus.APPROVED
          : ArchiveRequestStatus.REJECTED;

        archiveRequest.reviewedBy = reviewerObjectId;
        archiveRequest.reviewedAt = now;
        archiveRequest.reviewNote = normalizedReviewNote;

        await archiveRequest.save({ session });

        return {
          requestId: archiveRequest._id,
          grantorId: archiveRequest.grantorId,
          status: archiveRequest.status,
          reviewedBy: archiveRequest.reviewedBy,
          reviewedAt: archiveRequest.reviewedAt,
          reviewNote: archiveRequest.reviewNote,
          ...(approving
            ? {
                planStatus: PlanStatus.ARCHIVED,
                archiveType,
                archiveExpiresAt: approvedExpiry,
              }
            : {}),
        };
      },
    );

    return res.status(200).json({
      success: true,
      message: approving
        ? "Archive request approved. Grantor account archived."
        : "Archive request rejected. Grantor account unchanged.",
      data: result,
    });
  } catch (error) {
    if (
      error instanceof Error &&
      "archiveReviewError" in error &&
      error.archiveReviewError === true &&
      "statusCode" in error &&
      typeof error.statusCode === "number"
    ) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    return next(error);
  }
};



const isValidObjectId = (value: unknown): value is string =>
  typeof value === "string" && mongoose.Types.ObjectId.isValid(value);


// Controller to get the authenticated user's latest grantor archive request for a specific connection.
export const getMyGrantorArchiveRequest = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const requesterId = req.user?._id;
    const { connectionId } = req.params;

    if (!requesterId) {
      return res.status(401).json({
        success: false,
        message: "Authentication is required.",
      });
    }
    if (
      typeof connectionId !== "string" ||
      !/^[a-fA-F0-9]{24}$/.test(connectionId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid connection ID.",
      });
    }

    const connection = await Connection.findOne({
      _id: connectionId,
      proxyUserId: requesterId,
      status: "active",
    })
      .select("_id grantorId")
      .lean<{
        _id: mongoose.Types.ObjectId;
        grantorId: mongoose.Types.ObjectId;
      } | null>();

    if (!connection) {
      return res.status(404).json({
        success: false,
        message:
          "An active grantor connection belonging to you was not found.",
      });
    }

    await restoreExpiredArchive(
      connection.grantorId.toString(),
    );

    const archiveRequest = await ArchiveRequest.findOne({
      connectionId: connection._id,
      grantorId: connection.grantorId,
      requestedBy: requesterId,
    })
      .select(
        "_id connectionId grantorId reason status " +
          "requesterNote createdAt reviewedAt " +
          "archiveType archiveExpiresAt archiveEndedAt archiveEndReason",
      )
      .sort({ createdAt: -1, _id: -1 })
      .lean();


    return res.status(200).json({
      success: true,
      message: archiveRequest
        ? "Your latest archive request retrieved."
        : "You have not submitted an archive request for this connection.",
      data: archiveRequest ?? null,
    });
  } catch (error) {
    return next(error);
  }
};


// Manually restore grantor controller
export const restoreGrantorArchive = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const reject = (
    statusCode: number,
    message: string,
  ): never => {
    const error = new Error(message) as Error & {
      statusCode: number;
      archiveRestoreError: boolean;
    };

    error.statusCode = statusCode;
    error.archiveRestoreError = true;

    throw error;
  };

  try {
    const actorId = req.user?._id;
    const { requestId } = req.params;

    if (!actorId) {
      return reject(401, "Authentication is required.");
    }

    // Defense in depth alongside the route middleware.
    if (req.user?.role !== Role.SUPER_ADMIN) {
      return reject(
        403,
        "Only super admins can manually restore archived accounts.",
      );
    }

    if (
      typeof requestId !== "string" ||
      !/^[a-fA-F0-9]{24}$/.test(requestId)
    ) {
      return reject(400, "Invalid archive request ID.");
    }

    const { restorationNote } = req.body ?? {};

    if (
      typeof restorationNote !== "string" ||
      !restorationNote.trim()
    ) {
      return reject(400, "A restoration note is required.");
    }

    const normalizedNote = restorationNote.trim();

    if (normalizedNote.length > 2000) {
      return reject(
        400,
        "Restoration note cannot exceed 2,000 characters.",
      );
    }

    const actorObjectId = new mongoose.Types.ObjectId(
      actorId.toString(),
    );

    const result = await mongoose.connection.transaction(
      async (session) => {
        // Recheck the current database role in this transaction.
        const authorizedActor = await User.exists({
          _id: actorObjectId,
          role: Role.SUPER_ADMIN,
        }).session(session);

        if (!authorizedActor) {
          return reject(
            403,
            "Super admin access is required.",
          );
        }

        const archiveRequest = await ArchiveRequest.findById(
          requestId,
        ).session(session);

        if (!archiveRequest) {
          return reject(404, "Archive request not found.");
        }

        if (
          archiveRequest.status !== ArchiveRequestStatus.APPROVED ||
          archiveRequest.archiveEndedAt != null ||
          archiveRequest.archiveEndReason != null
        ) {
          return reject(
            409,
            "This request does not have an active approved archive.",
          );
        }

        const validArchiveSettings =
          (
            archiveRequest.archiveType === "temporary" &&
            archiveRequest.archiveExpiresAt instanceof Date &&
            !Number.isNaN(
              archiveRequest.archiveExpiresAt.getTime(),
            )
          ) ||
          (
            archiveRequest.archiveType === "permanent" &&
            archiveRequest.archiveExpiresAt === null
          );

        if (!validArchiveSettings) {
          return reject(
            409,
            "Archive settings are incomplete. Reconciliation is required.",
          );
        }

        const grantor = await User.findById(
          archiveRequest.grantorId,
        )
          .select(
            "_id planStatus archiveExpiresAt " +
              "activeArchiveRequestId planStatusChangedAt",
          )
          .session(session);

        if (!grantor) {
          return reject(404, "Grantor account not found.");
        }

        if (
          grantor.planStatus !== PlanStatus.ARCHIVED ||
          grantor.activeArchiveRequestId?.toString() !==
            archiveRequest._id.toString()
        ) {
          return reject(
            409,
            "This request is not the account's active archive.",
          );
        }

        const grantorExpiry =
          grantor.archiveExpiresAt?.getTime() ?? null;

        const requestExpiry =
          archiveRequest.archiveExpiresAt?.getTime() ?? null;

        if (grantorExpiry !== requestExpiry) {
          return reject(
            409,
            "Account and request archive settings do not match. Reconciliation is required.",
          );
        }

        const now = new Date();

        // Leave expired temporary archives to the expiration workflow.
        if (
          archiveRequest.archiveType === "temporary" &&
          archiveRequest.archiveExpiresAt!.getTime() <=
            now.getTime()
        ) {
          return reject(
            409,
            "This archive has reached its expiration. Run the expiration restoration workflow instead.",
          );
        }

        const activeSubscription = await Subscription.exists({
          userId: grantor._id,
          stripeStatus: "active",
          currentPeriodEnd: { $gt: now },
        }).session(session);

        const trialSubscription = activeSubscription
          ? null
          : await Subscription.exists({
              userId: grantor._id,
              stripeStatus: "trialing",
              currentPeriodEnd: { $gt: now },
            }).session(session);

        const restoredStatus = activeSubscription
          ? PlanStatus.ACTIVE
          : trialSubscription
            ? PlanStatus.TRIALING
            : PlanStatus.SUBSCRIPTION_REQUIRED;

        const updateResult = await User.updateOne(
          {
            _id: grantor._id,
            planStatus: PlanStatus.ARCHIVED,
            activeArchiveRequestId: archiveRequest._id,
            archiveExpiresAt: grantor.archiveExpiresAt,
            planStatusChangedAt:
              grantor.planStatusChangedAt ?? null,
          },
          {
            $set: {
              planStatus: restoredStatus,
              archiveExpiresAt: null,
              activeArchiveRequestId: null,
              planStatusChangedAt: now,
              planStatusChangedBy: actorObjectId,
            },
          },
          {
            session,
            runValidators: true,
          },
        );

        if (updateResult.modifiedCount !== 1) {
          return reject(
            409,
            "Archive state changed during restoration.",
          );
        }

        archiveRequest.archiveEndedAt = now;
        archiveRequest.archiveEndReason =
          ArchiveEndReason.ADMIN_RESTORED;
        archiveRequest.archiveEndedBy = actorObjectId;
        archiveRequest.archiveEndNote = normalizedNote;

        await archiveRequest.save({ session });

        return {
          requestId: archiveRequest._id,
          grantorId: grantor._id,
          planStatus: restoredStatus,
          archiveEndedAt: archiveRequest.archiveEndedAt,
          archiveEndReason: archiveRequest.archiveEndReason,
          archiveEndedBy: archiveRequest.archiveEndedBy,
          archiveEndNote: archiveRequest.archiveEndNote,
        };
      },
    );

    return res.status(200).json({
      success: true,
      message: "Archive reversed. Account access now follows its subscription status.",
      data: result,
    });
  } catch (error) {
    if (
      error instanceof Error &&
      "archiveRestoreError" in error &&
      error.archiveRestoreError === true &&
      "statusCode" in error &&
      typeof error.statusCode === "number"
    ) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    return next(error);
  }
};


// Controller to get pending grantor archive requests for admin users.
export const getPendingGrantorArchiveRequests = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    // Keep this check as well as the route's admin middleware.
    if (
      req.user?.role !== "ADMIN" &&
      req.user?.role !== "SUPER_ADMIN"
    ) {
      return res.status(403).json({
        success: false,
        message: "Admin access is required.",
      });
    }

    const requests = await ArchiveRequest.find({
      status: ArchiveRequestStatus.PENDING,
    })
      .select(
        "grantorId requestedBy connectionId reason status " +
        "requesterNote createdAt",
      )
      .populate({
        path: "grantorId",
        select: "email planStatus",
      })
      .populate({
        path: "requestedBy",
        select: "email",
      })
      .sort({ createdAt: 1 })
      .limit(50)
      .lean();

    return res.status(200).json({
      success: true,
      message: "Pending archive requests retrieved.",
      data: requests,
    });
  } catch (error) {
    return next(error);
  }
};


// Duplicate acceptProxyInvite implementation removed in favor of the handler that uses
// acceptProxyInviteService imported from ../connections/connection.service to avoid
// conflicting declarations and to centralize invite acceptance logic.
