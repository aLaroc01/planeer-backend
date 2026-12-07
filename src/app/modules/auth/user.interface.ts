import { Document, Types } from "mongoose";

export enum Role {
  USER = "USER",
  ADMIN = "ADMIN",
  PROXY = "PROXY",
  SUPER_ADMIN = "SUPER_ADMIN",
}

export enum PlanStatus {
  ACTIVE = "ACTIVE",
  TRIALING = "TRIALING",
  FROZEN = "FROZEN",
  ARCHIVED = "ARCHIVED",
  SUBSCRIPTION_REQUIRED = "SUBSCRIPTION_REQUIRED",
}


export enum AccountStatus {
  ACTIVE = "ACTIVE",
  SUSPENDED = "SUSPENDED",
  PENDING_VERIFICATION = "PENDING_VERIFICATION",
  DEACTIVATED = "DEACTIVATED",
}

export type MfaMethod = "TOTP" | null;

export interface IUser extends Document {
  yearStarted?: Date;

  email: string;
  password: string;
  phoneNumber?: string;
  imgUrl?: string;

  otp?: string | null;
  otpExpiresAt?: Date | null;
  otpVerified: boolean;
  otpPurpose?: "proxy-verification" | null;

  activeArchiveRequestId?: Types.ObjectId | null;
  role: Role;

  accountStatus: AccountStatus;
  deactivationRequestedAt?: Date | null;
  deactivationScheduledFor?: Date | null;
  deactivatedAt?: Date | null;
  deletionScheduledFor?: Date | null;
  deactivationSource?: "SELF" | "STAFF" | null;
  planStatus?: PlanStatus;
  planStatusChangedAt?: Date | null;
  planStatusChangedBy?: Types.ObjectId | null;

  archiveExpiresAt?: Date | null;

  lastLoginAt?: Date | null;

  mfa: {
    enabled: boolean;
    method: "TOTP" | null;
    enabledAt?: Date | null;
  };

  proxysetId: Types.ObjectId[];
  grantorsetId?: Types.ObjectId[];

  stripeCustomerId?: string | null;
  isSubscribed?: boolean;
  hasUsedFreeTrial?: boolean;
  freeTrialUsedAt?: Date | null;

  createdAt: Date;
  updatedAt: Date;
  emailVerificationTokenHash?: string | null;
  emailVerificationExpiresAt?: Date | null;
  emailVerificationSentAt?: Date | null;
  emailVerifiedAt?: Date | null;
  inviteTokenHash?: string | null;
  inviteExpiresAt?: Date | null;
  invitedBy?: Types.ObjectId | null;
}


// types/proxyUser.types.ts
export type ProxyUser = {
  _id: string;
  email: string;
};

export type ProxyUserResponse = {
  status: boolean;
  data: ProxyUser[];
};