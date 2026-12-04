import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config";
import { User } from "../modules/auth/user.model";
import { AccountStatus } from "../modules/auth/user.interface";
import rateLimit from "express-rate-limit";


interface AuthenticatedRequest extends Request {
  user?: any;
}

export const auth = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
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

    const decoded = jwt.verify(
      token,
      config.jwt_secret as string
    ) as {
      userId: string;
      role: string;
    };

    stage = "find-user";

    const user = await User.findById(decoded.userId);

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

    if (
      user.accountStatus === AccountStatus.SUSPENDED ||
      user.accountStatus === AccountStatus.DEACTIVATED
    ) {
      return res.status(403).json({
        success: false,
        code:
          user.accountStatus === AccountStatus.DEACTIVATED
            ? "ACCOUNT_DEACTIVATED"
            : "ACCOUNT_SUSPENDED",
        message:
          user.accountStatus === AccountStatus.DEACTIVATED
            ? "This account has been deactivated."
            : "This account is currently suspended.",
      });
    }

    stage = "next";

    next();
  } catch (error: unknown) {
    const err = error as {
      name?: string;
      message?: string;
    } | null;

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

export const isAdmin = (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  if (req.user?.role !== "ADMIN") {
    return res.status(403).json({
      message: "Access denied. Admins only.",
    });
  }

  next();
};

export const isSuperAdmin = (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  if (req.user?.role !== "SUPER_ADMIN") {
    return res.status(403).json({
      success: false,
      message: "Super admin access is required",
    });
  }

  next();
};

export const isAdminOrSuperAdmin = (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  const role = req.user?.role;

  if (role !== "ADMIN" && role !== "SUPER_ADMIN") {
    return res.status(403).json({
      success: false,
      message: "Admin access is required",
    });
  }

  next();
};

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
export const verificationLimiter = rateLimit({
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

