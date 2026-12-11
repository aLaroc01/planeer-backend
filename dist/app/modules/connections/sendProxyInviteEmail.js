"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendProxyInviteEmail = exports.buildProxyInviteEmail = void 0;
const form_data_1 = __importDefault(require("form-data"));
const mailgun_js_1 = __importDefault(require("mailgun.js"));
const mailgun = new mailgun_js_1.default(form_data_1.default);
const mailgunApiKey = process.env.MAILGUN_API_KEY;
const mailgunDomain = process.env.MAILGUN_DOMAIN;
if (!mailgunApiKey) {
    throw new Error("MAILGUN_API_KEY is not defined");
}
if (!mailgunDomain) {
    throw new Error("MAILGUN_DOMAIN is not defined");
}
const mg = mailgun.client({
    username: "api",
    key: mailgunApiKey,
});
const BRAND_PRIMARY = "#004875";
const BRAND_SECONDARY = "#e06526";
const BRAND_TERTIARY = "#005b9d";
const escapeHtml = (value) => value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const formatExpiry = (minutes) => {
    if (minutes % 60 === 0) {
        const hours = minutes / 60;
        return hours === 1 ? "1 hour" : `${hours} hours`;
    }
    return `${minutes} minutes`;
};
const buildProxyInviteEmail = (link, grantorName, otp, expiresInMinutes = 60) => {
    const safeLink = escapeHtml(link);
    const safeGrantorName = escapeHtml(grantorName);
    const safeOtp = escapeHtml(otp);
    const subject = `${grantorName} invited you to be their proxy on Planeer`;
    const text = [
        `${grantorName} has invited you to be a proxy on Planeer.`,
        "",
        `Your verification code is: ${otp}`,
        `This code expires in ${formatExpiry(expiresInMinutes)}.`,
        "",
        "Complete your signup:",
        link,
        "",
        "If you weren't expecting this invitation, you can safely ignore this email.",
        "",
        "The Planeer Team",
    ].join("\n");
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f3f4f6;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">
    Use your code to complete your Planeer proxy signup.
  </div>

  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f3f4f6;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background-color:#ffffff;border-radius:12px;overflow:hidden;">
          <tr>
            <td align="center" style="background-color:${BRAND_PRIMARY};padding:24px;">
              <span style="font-family:Arial,Helvetica,sans-serif;font-size:24px;font-weight:bold;color:#ffffff;letter-spacing:0.5px;">Planeer</span>
            </td>
          </tr>
          <tr>
            <td style="background-color:${BRAND_SECONDARY};height:4px;line-height:4px;font-size:0;">&nbsp;</td>
          </tr>

          <tr>
            <td style="padding:32px 32px 8px 32px;font-family:Arial,Helvetica,sans-serif;color:#111827;">
              <h1 style="margin:0 0 16px 0;font-size:22px;line-height:28px;color:${BRAND_PRIMARY};">
                You've been invited to be a proxy
              </h1>
              <p style="margin:0 0 16px 0;font-size:16px;line-height:24px;color:#374151;">
                <strong>${safeGrantorName}</strong> has invited you to be a proxy on Planeer. Use the code below to verify your email, then finish creating your account.
              </p>
            </td>
          </tr>

          <tr>
            <td align="center" style="padding:0 32px 16px 32px;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
                <tr>
                  <td align="center" style="background-color:#f3f4f6;border:1px solid #e5e7eb;border-radius:8px;padding:16px;font-family:Arial,Helvetica,sans-serif;font-size:32px;font-weight:bold;letter-spacing:8px;color:${BRAND_PRIMARY};">
                    ${safeOtp}
                  </td>
                </tr>
              </table>
              <p style="margin:8px 0 0 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#6b7280;">
                This code expires in ${formatExpiry(expiresInMinutes)}.
              </p>
            </td>
          </tr>

          <tr>
            <td align="center" style="padding:8px 32px 24px 32px;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td align="center" bgcolor="${BRAND_TERTIARY}" style="border-radius:8px;">
                    <a href="${safeLink}" target="_blank" rel="noopener"
                       style="display:inline-block;padding:14px 32px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:8px;border:1px solid ${BRAND_TERTIARY};">
                      Complete my signup
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px 24px 32px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:22px;color:#6b7280;">
              <p style="margin:0 0 12px 0;">
                If the button doesn't work, copy and paste this address into your browser:
              </p>
              <p style="margin:0;word-break:break-all;">
                <a href="${safeLink}" style="color:${BRAND_TERTIARY};">${safeLink}</a>
              </p>
            </td>
          </tr>

          <tr>
            <td style="border-top:1px solid #e5e7eb;padding:20px 32px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;color:#9ca3af;">
              If you weren't expecting this invitation, you can safely ignore this email. No account is created until you complete signup.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
    return { subject, text, html };
};
exports.buildProxyInviteEmail = buildProxyInviteEmail;
const sendProxyInviteEmail = async ({ to, inviteUrl, grantorName, otp, expiresInMinutes = 10, }) => {
    const { subject, text, html } = (0, exports.buildProxyInviteEmail)(inviteUrl, grantorName, otp, expiresInMinutes);
    return mg.messages.create(mailgunDomain, {
        from: `Planeer <mail@${mailgunDomain}>`,
        to,
        subject,
        text,
        html,
    });
};
exports.sendProxyInviteEmail = sendProxyInviteEmail;
