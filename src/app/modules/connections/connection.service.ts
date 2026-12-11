import { Request } from "express";
import { Types } from "mongoose";
import Connection from "./connection.model";
import { User } from "../auth/user.model";
import { ProfileModel } from "../Profile-Information/profile.model";
import { sendProxyInviteEmail } from "./sendProxyInviteEmail";
import { SendEmail } from "../../../helpers/emailHelper";
import Checklist from "../checklist/checklist.model";
import mongoose from "mongoose";
import { assertUserNotRestricted } from "../../../helpers/accountRestriction";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { buildProxyInviteEmail } from "./sendProxyInviteEmail";
import { canAddProxy } from "./connection.controller";
import jwt from "jsonwebtoken";
import { AccountStatus } from "../auth/user.interface";
import { error } from "console";


/**
 * Helper: normalize email from body
 */
const getProxyEmail = (body: any) =>
  String(body.proxyEmail || body.email || "").trim().toLowerCase();

/**
 * Helper: enforce grantor-side limit and self-proxy check
 */
export const canAddProxyForGrantor = async (grantorId: string, proxyUserId?: string | null) => {
  const currentUser = await User.findById(grantorId);
  if (!currentUser) {
    return { ok: false, message: "Current user not found" };
  }


  const currentProxyCount = await Connection.countDocuments({
  grantorId,
    status: { $in: ["invited", "active"] },
  });

  if (currentProxyCount >= 2) {
    return { ok: false, message: "You can only have 2 proxies" };
  }

  if (proxyUserId && String(currentUser._id) === String(proxyUserId)) {
    return { ok: false, message: "You cannot add yourself as a proxy" };
  }

  return { ok: true, currentUser };
};

/**
 * Helper: enforce proxy-side limit (max 2 grantors per proxy)
 */
export const canAddGrantorForProxy = async (
  req: Request,
) => {
  try {
    const currentUserId = req.user?.id;

    const proxyEmail = String(
      req.body?.proxyEmail || "",
    )
      .trim()
      .toLowerCase();

    if (!currentUserId) {
      return {
        status: "failed",
        message: "Unauthorized.",
      };
    }

    if (!proxyEmail) {
      return {
        status: "failed",
        message: "Proxy email is required.",
      };
    }

    const proxyUser = await User.findOne({
      email: proxyEmail,
    })
      .select("_id email otpPurpose")
      .lean();

    if (!proxyUser || proxyUser.otpPurpose === "proxy-verification") {
      return {
        status: "failed",
        message: "No Planeer user exists with this email.",
      };
    }


    const existingConnection = await Connection.findOne({ 
      grantorId: currentUserId,
      proxyUserId: proxyUser._id,
      status: {
        $in: ["invited", "active"],
      },
    }).lean();

    if (existingConnection) {
      return {
        status: "failed",
        message:
          "You are already connected to or have invited this person.",
      };
    }

    const proxyGrantorCount =
      await Connection.countDocuments({
        proxyUserId: proxyUser._id,
        status: {
          $in: ["invited", "active"],
        },
      });

    /*
      0 connections → invitation allowed
      1 connection  → invitation allowed
      2 connections → blocked
    */
    if (proxyGrantorCount >= 2) {
      return {
        status: "failed",
        message: "This proxy already has 2 grantors.",
      };
    }

    const profile = await ProfileModel.findOne({
      userID: proxyUser._id,
    })
      .select(
        "firstName lastName city state imgUrl",
      )
      .lean();

    return {
      status: "success",
      data: {
        ok: true,
        userExists: true,
        proxyUserId: String(proxyUser._id),
        currentGrantorCount: proxyGrantorCount,
        remainingGrantorSlots: 2 - proxyGrantorCount,
        profile: {
          firstName: profile?.firstName || "",
          lastName: profile?.lastName || "",
          email: proxyUser.email,
          city: profile?.city || "",
          state: profile?.state || "",
          imgUrl: profile?.imgUrl || "",
        },
      },
    };
  } catch (error: any) {
    console.error(
      "canAddGrantorForProxy error:",
      error,
    );

    return {
      status: "failed",
      message:
        error?.message ||
        "Unable to search for this proxy.",
    };
  }
};

/**
 * Service: create proxy invite OR direct connection
 * - If proxy exists as a user: enforce 2/2 limits and create active Connection
 * - If proxy does NOT exist: create an invited Connection and send email
 */

export const getConnectionsForUserService = async (req: Request) => {
   const currentUserId = req.user?.id;
  try {
    if (!currentUserId) {
      return {
        status: "failed",
        message: "Current user not found.",
      };
    }

    const currentUserObjectId = new Types.ObjectId(currentUserId);

    const connections = await Connection.find({
      $or: [
        { grantorId: currentUserObjectId },
        { proxyUserId: currentUserObjectId },
      ],
      status: {
        $in: ["invited", "active"],
      },
    })
      .sort({ createdAt: -1 })
      .lean();

    const otherUserIds = connections
      .map((connection) => {
        const viewerIsGrantor =
          String(connection.grantorId) === String(currentUserObjectId);

        return viewerIsGrantor
          ? connection.proxyUserId
          : connection.grantorId;
      })
      .filter(Boolean)
      .map((id) => new Types.ObjectId(String(id)));

    const uniqueOtherUserIds = [
      ...new Map(
        otherUserIds.map((id) => [String(id), id]),
      ).values(),
    ];

    const [otherUsers, otherProfiles] = await Promise.all([
      User.find({
        _id: { $in: uniqueOtherUserIds },
      })
        .select("_id email")
        .lean(),

      ProfileModel.find({
        userID: { $in: uniqueOtherUserIds },
      })
        .select("userID firstName lastName city state imgUrl")
        .lean(),
    ]);

    const usersById = new Map(
      otherUsers.map((user) => [String(user._id), user]),
    );

    const profilesByUserId = new Map(
      otherProfiles.map((profile) => [
        String(profile.userID),
        profile,
      ]),
    );

    const formattedConnections = connections.map((connection) => {
      const viewerIsGrantor =
        String(connection.grantorId) ===
        String(currentUserObjectId);

      const otherUserId = viewerIsGrantor
        ? connection.proxyUserId
        : connection.grantorId;

      const otherUser = otherUserId
        ? usersById.get(String(otherUserId))
        : null;

      const otherProfile = otherUserId
        ? profilesByUserId.get(String(otherUserId))
        : null;

      return {
        _id: connection._id,
        status: connection.status,
        createdAt: connection.createdAt,
        updatedAt: connection.updatedAt,

        viewerRole: viewerIsGrantor ? "grantor" : "proxy",

        otherPerson: {
          userId: otherUserId || null,

          // The email fallback is essential for a newly invited,
          // not-yet-registered proxy.
          email:
            otherUser?.email ||
            (viewerIsGrantor ? connection.proxyEmail : null) ||
            "",

          firstName: otherProfile?.firstName || "",
          lastName: otherProfile?.lastName || "",
          city: otherProfile?.city || "",
          state: otherProfile?.state || "",
          imgUrl: otherProfile?.imgUrl || "",
        },
      };
    });

    return {
      status: "success",
      data: formattedConnections,
    };
  } catch (error: any) {
    return {
      status: "failed",
      message:
        error?.message || "Unable to retrieve connections.",
    };
  }
};

// Update the connections.emergencyPermissions
// export const emergencyPermissionsUpdateService = async (req: Request) => {
//
// }

// check if connection exist, check limit, if (no) to both then create connection request
export const sendConnectionRequestService = async (
  req: Request,
) => {
  try {
    const currentUserId = req.user?.id;

    const proxyEmail = String(
      req.body?.proxyEmail || "",
    )
      .trim()
      .toLowerCase();

    const proxyUserId = String(
      req.body?.proxyUserId || "",
    ).trim();

    if (!currentUserId) {
      return {
        status: "failed",
        message: "Current user not found.",
      };
    }

    if (!proxyEmail || !proxyUserId) {
      return {
        status: "failed",
        message:
          "A proxy email and proxy user ID are required.",
      };
    }

    const existingConnection = await Connection.findOne({
      grantorId: currentUserId,
      status: { $in: ["invited", "active"] },
      $or: [{ proxyUserId }, { proxyEmail }],
    });

    if (existingConnection) {
      if (existingConnection.status === "invited" && !existingConnection.proxyUserId) {
        existingConnection.proxyUserId = new Types.ObjectId(proxyUserId); // adopt the stub
        await existingConnection.save();
      }

      return {
        status: existingConnection.status === "active" ? "failed" : "success",
        message:
          existingConnection.status === "active"
            ? "You are already connected to this person."
            : "An invitation is already pending for this person.",
        data: { connection: existingConnection },
      };
    }

    const proxyGrantorCount =
      await Connection.countDocuments({
        proxyUserId,
        status: {
          $in: ["invited", "active"],
        },
      });

    if (proxyGrantorCount >= 2) {
      return {
        status: "failed",
        message:
          "This proxy already has 2 grantors.",
      };
    }

    const connection = await Connection.create({
      grantorId: currentUserId,
      proxyEmail,
      proxyUserId,
      status: "invited",
      otpPurpose: null,
    });

    return {
      status: "success",
      message: "Connection request sent successfully.",
      data: {
        connection,
      },
    };
  } catch (error: any) {
    console.error(
      "sendConnectionRequestService error:",
      error,
    );

    return {
      status: "failed",
      message:
        error?.message ||
        "Unable to send connection request.",
    };
  }
};


export const proxySignupService = async (body: any) => {
  const email = String(body?.email || "").trim().toLowerCase();
  const otp = String(body?.otp || "").trim();
  const password = String(body?.password || "");

  if (!email || !otp || !password) {
    return { status: "failed", statusCode: 400, message: "Email, code, and password are required." };
  }

  if (password.length < 8) {
    return { status: "failed", statusCode: 400, message: "Password must be at least 8 characters." };
  }

  const stub = await User.findOne({ email, otpPurpose: "proxy-verification" });

  if (
    !stub ||
    stub.otp !== otp ||
    !stub.otpExpiresAt ||
    stub.otpExpiresAt.getTime() < Date.now()
  ) {
    return { status: "failed", statusCode: 400, message: "Invalid or expired code." };
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  const user = await User.findOneAndUpdate(
    { _id: stub._id, otp, otpPurpose: "proxy-verification" },
    {
      $set: {
        password: hashedPassword,
        role: "proxy",
        accountStatus: AccountStatus.ACTIVE,
        otpVerified: true,
        emailVerifiedAt: new Date(),
        lastLoginAt: new Date(),
        otp: null,
        otpExpiresAt: null,
        otpPurpose: null,
      },
    },
    { new: true },
  );

  if (!user) {
    return { status: "failed", statusCode: 409, message: "This code has already been used." };
  }

  await Connection.updateMany(
    { proxyEmail: email, status: "invited" },
    { $set: { proxyUserId: user._id, otp: null, otpExpiresAt: null, otpPurpose: null } },
  );

  const invitedConnections = await Connection.find({
    proxyUserId: user._id,
    status: "invited",
  })
    .select("_id")
    .lean();

  const token = jwt.sign(
    { userId: user.id.toString(), role: user.role },
    String(process.env.JWT_SECRET),
    { expiresIn: (process.env.JWTACCESSEXPIRESIN || "15m") as any },
  );

  return {
    status: "success",
    statusCode: 200,
    message: "Proxy account created.",
    token,
    connectionIds: invitedConnections.map((c) => String(c._id)),
    user: {
      _id: user.id,
      email: user.email,
      role: user.role,
      accountStatus: user.accountStatus,
    },
  };
};


// Service to create a proxy connection for a user who may not yet have an account
export const createProxyConnectionService = async (req: Request) => {
  try {
    const frontendUrl = process.env.FRONTEND_URL;
    const currentUserId = req.user?.id;
    const email = String(req.body.email || req.body.proxyEmail || "")
      .trim()
      .toLowerCase();

    // 1. Basic input checks
    if (!frontendUrl) {
      return { status: "failed", message: "FRONTEND_URL is not configured" };
    }

    if (!currentUserId) {
      return { status: "failed", message: "Current user not found." };
    }

    if (!email) {
      return { status: "failed", message: "Proxy email is required" };
    }

    // 2. Is the grantor allowed to do this?
    const restriction = await assertUserNotRestricted(currentUserId);

    if (!restriction.allowed) {
      return { status: "failed", message: restriction.message };
    }

    // 3. Grantor details (name comes from the database, not the request)
    const [grantor, grantorProfile] = await Promise.all([
      User.findById(currentUserId).select("email"),
      ProfileModel.findOne({ userID: currentUserId }).select("firstName lastName"),
    ]);

    if (grantor?.email && grantor.email.toLowerCase() === email) {
      return { status: "failed", message: "You can't add yourself as a proxy" };
    }

    const grantorName =
      [grantorProfile?.firstName, grantorProfile?.lastName]
        .filter(Boolean)
        .join(" ") || "Someone";

    // 4. Does this email already belong to a real account?
    const targetUser = await User.findOne({ email }).select("_id otpPurpose");

    const isRegisteredUser =
      Boolean(targetUser) && targetUser?.get("otpPurpose") !== "proxy-verification";

    if (isRegisteredUser) {
      return {
        status: "failed",
        message:
          "This person already has an account. Send a connection request instead.",
      };
    }

    // 5. Existing connection with this person?
    const currentUserObjectId = new Types.ObjectId(currentUserId);

    const existing = await Connection.findOne({
      status: { $in: ["invited", "active"] },
      $or: [
        { grantorId: currentUserObjectId, proxyEmail: email },
        ...(targetUser
          ? [
              { grantorId: currentUserObjectId, proxyUserId: targetUser._id },
              { grantorId: targetUser._id, proxyUserId: currentUserObjectId },
            ]
          : []),
      ],
    });

    if (existing?.status === "active") {
      return { status: "failed", message: "You're already connected with this person" };
    }

    // The other person already invited YOU; don't resend on their behalf.
    if (existing && String(existing.grantorId) !== String(currentUserObjectId)) {
      return {
        status: "failed",
        message: "This person has already sent you a connection request. Check your pending requests.",
      };
    }

    // 5b. Limit applies only to brand-new invites
    if (!existing) {
      const canAdd = await canAddProxy(currentUserId);
      if (!canAdd.ok) return { status: "failed", message: canAdd.message };
    }

    // 6. Code
    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpExpiresAt = new Date(Date.now() + 60 * 60 * 1000);

    // 7. Stub first (never touches a real account; registered users returned earlier)
    const stub = await User.findOneAndUpdate(
      { email },
      { $set: { email, otp, otpExpiresAt, otpPurpose: "proxy-verification" } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );

    // 8. Connection second, always linked to the stub
    let message: string;

    if (existing) {
      await Connection.updateOne(
        { _id: existing._id },
        {
          $set: {
            proxyUserId: stub._id,
            proxyEmail: email,
            otp,
            otpExpiresAt,
            otpPurpose: "proxy-verification",
          },
        },
      );
      message = "Resent proxy connection email successfully";
    } else {
      await Connection.create({
        grantorId: currentUserObjectId,
        proxyEmail: email,
        proxyUserId: stub._id,
        otp,
        otpExpiresAt,
        otpPurpose: "proxy-verification",
        status: "invited",
      });
      message = "Proxy connection email sent successfully";
    }

    // 9. Send the email last
    const verifyLink = `${frontendUrl}/proxy-signup?email=${encodeURIComponent(email)}`;

    await sendProxyInviteEmail({
      to: email,
      inviteUrl: verifyLink,
      grantorName,
      otp,
      expiresInMinutes: 60,
    });

    return { status: "success", message };
  } catch (error: any) {
    return {
      status: "failed",
      message: error?.message || "Something went wrong",
    };
  }
};


// remove a proxy
export const cancelConnectionService = async (req: Request) => {
  const currentUserId = req.user?.id;
  const connectionId = req.body?.connId;

  if (!currentUserId) {
    return {
      status: "failed",
      message: "Unauthorized",
    };
  }

  if (
    typeof connectionId !== "string" ||
    !mongoose.Types.ObjectId.isValid(connectionId)
  ) {
    return {
      status: "failed",
      message: "Invalid connection ID",
    };
  }

  try {
    const data = await mongoose.connection.transaction(
      async (session) => {
        const connection = await Connection.findOne({
          _id: connectionId,
          $or: [
            { grantorId: currentUserId },
            { proxyUserId: currentUserId },
          ],
        }).session(session);

        if (!connection) {
          throw new Error(
            "Connection not found or you do not have permission",
          );
        }

        // Repeated requests should not overwrite the audit fields.
        if (connection.status !== "cancelled") {
          connection.status = "cancelled";
          connection.cancelledAt = new Date();
          connection.cancelledBy = currentUserId;

          connection.inviteToken = null;
          connection.otp = null;
          connection.otpExpiresAt = null;

          connection.preauthorizedReleaseEnabled = false;

          await connection.save({ session });
        }

        if (connection.proxyEmail) {
          const otherInvite = await Connection.exists({
            _id: { $ne: connection._id },
            proxyEmail: connection.proxyEmail,
            status: "invited",
          }).session(session);

          if (!otherInvite) {
            await User.deleteOne(
              { email: connection.proxyEmail, otpPurpose: "proxy-verification" },
              { session },
            );
          }
        }

        if (connection.proxyUserId) {
          await Checklist.updateOne(
            { userId: connection.grantorId },
            [
              {
                $set: {
                  primaryProxyId: {
                    $cond: [{ $eq: ["$primaryProxyId", connection.proxyUserId] }, null, "$primaryProxyId"],
                  },
                  secondaryProxyId: {
                    $cond: [{ $eq: ["$secondaryProxyId", connection.proxyUserId] }, null, "$secondaryProxyId"],
                  },
                },
              },
            ],
            { session },
          );
        }

        return {
          connectionId: String(connection._id),
          status: connection.status,
          cancelledAt: connection.cancelledAt,
        };
      },
    );

    return {
      status: "success",
      message: "Connection cancelled successfully",
      data,
    };
  } catch (error: any) {
    return {
      status: "failed",
      message:
        error?.message || "Failed to cancel connection",
    };
  }
};

// deny connection invite AS proxy
export const denyProxyDirectService = async (req: Request) => {
  
    const proxyId = req.user?.id;
    const connectionId = req.body.connId;

    if (!proxyId) {
      return { status: "failed", message: "Unauthorized" };
    }
  try {
    const connection = await Connection.findOneAndUpdate(
      { proxyUserId: proxyId,
         _id: connectionId,
      }, // find the connection where this user is the proxy with connection id
      {
        $set: {
          status: "rejected",
          acceptedAt: new Date(), 
        },
      },
    );
    return {
        status: "success",
        message: "Proxy connection was rejected!",
        data: connection,
      };
  } catch (error: any) {
    return {
      status: "failed",
      message: error.message || "Failed to update your connection",
    };
  }
};



// accept connection invite AS proxy
export const acceptProxyDirectService = async (req: Request) => {
  
    const proxyId = req.user?.id;
    const connectionId = req.body.connId;
    if (!proxyId) {
      return { status: "failed", message: "Unauthorized" };
    }

    if (!connectionId || !mongoose.Types.ObjectId.isValid(connectionId)) {
      return { status: "failed", message: "Invalid connection ID" };
    }

    try {
      const connection = await Connection.findOneAndUpdate(
        {
          proxyUserId: new mongoose.Types.ObjectId(proxyId),
          _id: new mongoose.Types.ObjectId(connectionId),
          status: { $in: ["invited", "pending"] },
        },
        {
          $set: {
            status: "active",
            acceptedAt: new Date(),
          },
        },
        {
          new: true,
          runValidators: true,
        },
      );

      if (!connection) {
        return {
          status: "failed",
          message: "Connection not found",
        };
      }

      const grantorId = connection.grantorId.toString();
      const proxyIdStr = connection.proxyUserId.toString();

            const otherActive = await Connection.find({
        grantorId: new mongoose.Types.ObjectId(grantorId),
        status: "active",
        _id: { $ne: connection._id },
        acceptedAt: { $exists: true, $ne: null },
      })
        .sort({ acceptedAt: 1 })
        .select("_id proxyUserId proxyRole acceptedAt")
        .lean();

      if (otherActive.length >= 2) {
        await Connection.findByIdAndUpdate(connection._id, {
          $set: { status: "invited" },
          $unset: { acceptedAt: "" },
        });

        return {
          status: "failed",
          message: "Maximum of 2 proxies allowed",
        };
      }

      const existingPrimary = otherActive.find((c) => c.proxyRole === "primary");

      const assignedRole: "primary" | "secondary" = existingPrimary
        ? "secondary"
        : "primary";

      await Connection.findByIdAndUpdate(connection._id, {
        $set: { proxyRole: assignedRole },
      });

      // Update checklist (if exists)
      const existingChecklist = await Checklist.findOne({
        userId: new mongoose.Types.ObjectId(grantorId),
      });

      if (!existingChecklist) {
        return {
          status: "success",
          message: "Proxy connection accepted!",
          data: { connection },
        };
      }

      const primaryProxyId =
        assignedRole === "primary"
          ? proxyIdStr
          : existingPrimary?.proxyUserId?.toString() || null;

      const secondaryProxyId =
        assignedRole === "secondary"
          ? proxyIdStr
          : otherActive
              .find((c) => c.proxyRole === "secondary")
              ?.proxyUserId?.toString() || null;

      const updatedChecklist = await Checklist.findOneAndUpdate(
        { userId: new mongoose.Types.ObjectId(grantorId) },
        {
          primaryProxyId: primaryProxyId ? new mongoose.Types.ObjectId(primaryProxyId) : null,
          secondaryProxyId: secondaryProxyId ? new mongoose.Types.ObjectId(secondaryProxyId) : null,
        },
        { new: true }
      );

      return {
        status: "success",
        message: "Proxy connection accepted!",
        data: {
          connection,
          checklist: updatedChecklist,
        },
      };
    } catch (error: any) {
      return {
        status: "failed",
        message: error.message || "Failed to update your connection",
      };
    }
};




export const updateConnectionPreauthorizedReleaseService = async (req: Request) => {
  try {
    const proxyId = req.user?._id;

     if (!proxyId) {
      return { status: "failed", message: "Unauthorized" };
    }

    // Try to find an existing connection by proxyEmail from invite
    let connection = await Connection.findOneAndUpdate(
      {
       proxyUserId: proxyId ,
      },
      {
        $set: {
          status: "active",
          acceptedAt: new Date(),
          otp: null,
          otpExpiresAt: null,
          otpPurpose: null,
        },
      },
      { new: true }
    );

    return {
      status: "success",
      message: "Proxy connection updated successfully",
      data: connection,
    };
  } catch (error: any) {
    return {
      status: "failed",
      message: error.message || "Failed to update your connection",
    };
  }
}


/**
 * Service: accept proxy invite AFTER the proxy has authenticated
 * - Attach proxyUserId (from user service / auth)
 * - Enforce proxy-side limit
 */
export const acceptProxyInviteService = async (req: Request) => {
  try {
    const proxyUserId = req.user?.id;
    const proxyEmail = String(req.body.email || req.body.proxyEmail || "").trim().toLowerCase();

    if (!proxyUserId) {
      return { status: "failed", message: "Unauthorized" };
    }

    if (!proxyEmail) {
      return { status: "failed", message: "Proxy email is required" };
    }

    const connection = await Connection.findOne({
      proxyEmail,
      status: "invited",
    });


    if (!connection) {
      return { status: "failed", message: "Invalid or pending invite not found" };
    }

    
    // connection.proxyUserId = proxyUserId;
    connection.status = "active";
    connection.acceptedAt = new Date();
    connection.proxyUserId = proxyUserId;

    connection.otp = null;
    connection.otpExpiresAt = null;
    connection.otpPurpose = null;

    await connection.save();

    return {
      status: "success",
      message: "Proxy invite accepted",
      data: connection,
    };
  } catch (error: any) {
    return {
      status: "failed",
      message: error.message || "Failed to accept proxy invite",
    };
  }
};