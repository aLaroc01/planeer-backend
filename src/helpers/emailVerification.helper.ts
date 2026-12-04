import crypto from "crypto";

export const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
export const RESEND_COOLDOWN_MS = 60 * 1000;
export const ADMIN_INVITE_TTL_MS = 72 * 60 * 60 * 1000; // 72 hours


export const hashToken = (token: string) =>
  crypto.createHash("sha256").update(token).digest("hex");

export const createVerificationToken = () => {
  const token = crypto.randomBytes(32).toString("hex");
  return {
    token,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS),
  };
};

export const adminCreateVerificationToken = (
  ttlMs: number = ADMIN_INVITE_TTL_MS,
) => {
  const token = crypto.randomBytes(32).toString("hex");

  return {
    token,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + ttlMs),
  };
};