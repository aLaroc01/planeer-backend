import Stripe from "stripe";
import AppError from "../../../errors/AppError";
import { config } from "../../config";
import { User } from "../auth/user.model";
import Connection from "../connections/connection.model";
import { Package } from "../package/package.model";
import { Subscription } from "./subscriptions.model";
import { StatusCodes } from "http-status-codes";
import { Types } from "mongoose";
import dayjs from "dayjs";
import { assertUserNotRestricted } from "../../../helpers/accountRestriction"
import {
  AccountStatus,
  Role,
} from "../auth/user.interface";
import { CheckoutAttempt } from "./checkoutAttempt.model";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY ?? "", {
  apiVersion: "2025-10-29.clover",
});

const CHECKOUT_RETRY_WINDOW_MS = 23 * 60 * 60 * 1000;
const isDuplicateKey = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === 11000;

const TRIAL_DAYS = 14;

const ENTITLED_SUBSCRIPTION_STATUSES = new Set([
  "trialing",
  "active",
]);

const OPEN_SUBSCRIPTION_STATUSES = new Set([
  "trialing",
  "active",
  "past_due",
  "incomplete",
  "unpaid",
  "paused",
]);

type StripeSubscriptionStatus =
  | "incomplete"
  | "incomplete_expired"
  | "trialing"
  | "active"
  | "past_due"
  | "canceled"
  | "unpaid"
  | "paused";



// Inspect saved checkout helper  
const inspectSavedCheckout = async (
  userId: string,
  packageId: string,
) => {
  const attempt = await CheckoutAttempt.findOne({ userId });

  if (!attempt) {
    return { state: "no_attempt" as const };
  }

  if (!attempt.stripeSessionId) {
    return {
      state: "creation_pending" as const,
      attemptId: String(attempt._id),
    };
  }

  const session = await stripe.checkout.sessions.retrieve(
    attempt.stripeSessionId,
  );

  if (
    session.client_reference_id !== userId ||
    session.mode !== "subscription"
  ) {
    throw new AppError(
      StatusCodes.CONFLICT,
      "The saved checkout could not be verified.",
    );
  }

  if (session.status === "complete") {
    return { state: "sync_pending" as const };
  }

  if (session.status === "expired") {
    return {
      state: "expired" as const,
      attemptId: String(attempt._id),
    };
  }

  if (session.status === "open") {
    if (attempt.planId !== packageId) {
      return {
        state: "different_package_open" as const,
        packageId: attempt.planId,
      };
    }

    if (session.url) {
      return {
        state: "checkout" as const,
        url: session.url,
        sessionId: session.id,
      };
    }
  }

  throw new AppError(
    StatusCodes.CONFLICT,
    "The saved checkout is not available. Please try again.",
  );
};

const toDate = (unixSeconds: number | null | undefined) =>
  unixSeconds ? new Date(unixSeconds * 1000) : null;

const asCustomerId = (
  customer: Stripe.Subscription["customer"] | Stripe.Checkout.Session["customer"],
) => {
  if (!customer) return null;
  return typeof customer === "string" ? customer : customer.id;
};

const getSubscriptionUserId = async (
  subscription: Stripe.Subscription,
  sessionUserId?: string | null,
): Promise<string> => {
  // Use an existing subscription association first.
  // Do not reassign an already linked subscription.
  const existingSubscription = await Subscription.findOne({
    stripeSubscriptionId: subscription.id,
  })
    .select("userId")
    .lean();

  if (existingSubscription?.userId) {
    return String(existingSubscription.userId);
  }

  const metadataUserId =
    subscription.metadata?.userId ??
    subscription.metadata?.user_id ??
    null;

  // Prefer an existing Stripe customer association over
  // a Checkout client_reference_id.
  const customerId = asCustomerId(subscription.customer);

  if (customerId) {
    const linkedUser = await User.findOne({
      stripeCustomerId: customerId,
    })
      .select("_id")
      .lean();

    if (linkedUser) {
      return String(linkedUser._id);
    }
  }

  const candidateId = metadataUserId ?? sessionUserId;

  if (
    !candidateId ||
    !Types.ObjectId.isValid(candidateId)
  ) {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "Stripe subscription could not be linked to a Planeer user.",
    );
  }

  const userExists = await User.exists({
    _id: candidateId,
  });

  if (!userExists) {
    throw new AppError(
      StatusCodes.NOT_FOUND,
      "The user associated with this subscription was not found.",
    );
  }

  return candidateId;
};

const getPackageId = async (
  subscription: Stripe.Subscription,
): Promise<string> => {
  // This application expects one package per subscription.
  if (subscription.items.data.length !== 1) {
    throw new AppError(
      StatusCodes.CONFLICT,
      "Expected exactly one subscription item to resolve the package.",
    );
  }

  const stripePriceId = subscription.items.data[0]?.price?.id;

  if (!stripePriceId) {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "Stripe subscription is missing a Stripe Price ID.",
    );
  }

  const packageDoc = await Package.findOne({
    priceId: stripePriceId,
  })
    .select("_id")
    .lean();

  if (!packageDoc) {
    throw new AppError(
      StatusCodes.CONFLICT,
      `No Planeer package matches Stripe Price ID: ${stripePriceId}`,
    );
  }

  return String(packageDoc._id);
};

const getStripePriceId = (subscription: Stripe.Subscription) => {
  const item = subscription.items.data[0];

  if (!item?.price?.id) {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "Stripe subscription does not contain a price.",
    );
  }

  return item.price.id;
};

const getPriceAmount = (subscription: Stripe.Subscription) => {
  const item = subscription.items.data[0];
  return (item?.price?.unit_amount ?? 0) / 100;
};

const getCurrency = (subscription: Stripe.Subscription) => {
  const item = subscription.items.data[0];
  return item?.price?.currency?.toLowerCase() ?? "usd";
};


const mapStripeSubscriptionStatus = (
  stripeStatus: Stripe.Subscription.Status,
) => {
  switch (stripeStatus) {
    case "active":
    case "trialing":
      return "active";

    case "canceled":
      return "cancel";

    case "past_due":
    case "unpaid":
    case "incomplete":
    case "incomplete_expired":
    case "paused":
      return "deactivated";

    default:
      return "expired";
  }
};

export const syncSubscriptionById = async (
  subscriptionId: string,
) => {
  const currentSubscription =
    await stripe.subscriptions.retrieve(subscriptionId);

  return syncSubscriptionFromStripe(currentSubscription);
};


// Synchronize a Stripe subscription with the local database. 
export const syncSubscriptionFromStripe = async (
  stripeSubscription: Stripe.Subscription,
  sessionUserId?: string | null,
) => {
  const userId = await getSubscriptionUserId(stripeSubscription, sessionUserId,);
  const packageId = await getPackageId(stripeSubscription);
  const stripeCustomerId = asCustomerId(stripeSubscription.customer);

  if (!stripeCustomerId) {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "Stripe subscription is missing a customer ID.",
    );
  }

  const currentPeriodStart = toDate(
    stripeSubscription.items.data[0]?.current_period_start,
  );

  const currentPeriodEnd = toDate(
    stripeSubscription.items.data[0]?.current_period_end,
  );

  if (!currentPeriodStart || !currentPeriodEnd) {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "Stripe subscription is missing its current billing period.",
    );
  }

  const remaining = Math.max(
    0,
    Math.ceil(
      (currentPeriodEnd.getTime() - Date.now()) /
        (1000 * 60 * 60 * 24),
    ),
  );

  const subscriptionData = {
    customerId: stripeCustomerId,
    price: getPriceAmount(stripeSubscription),
    currency: getCurrency(stripeSubscription),

    userId: new Types.ObjectId(userId),
    package: new Types.ObjectId(packageId),

    currentPeriodStart,
    currentPeriodEnd,
    remaining,

    // Preserve existing local status for compatibility.
    status: mapStripeSubscriptionStatus(
      stripeSubscription.status
    ),

    // Preserve the actual Stripe lifecycle state.
    stripeStatus: stripeSubscription.status,
    cancelAtPeriodEnd: stripeSubscription.cancel_at_period_end,
    paymentCollectionPaused: Boolean(stripeSubscription.pause_collection),

    trialEnd: toDate(stripeSubscription.trial_end),
    canceledAt: toDate(stripeSubscription.canceled_at),
  };

  const dbSubscription = await Subscription.findOneAndUpdate(
    { stripeSubscriptionId: stripeSubscription.id },
    {
      $set: subscriptionData,
      $setOnInsert: {
        stripeSubscriptionId: stripeSubscription.id,
      },
    },
    {
      upsert: true,
      new: true,
      runValidators: true,
    },
  );

  const hasEntitledSubscription = await Subscription.exists({
    userId: new Types.ObjectId(userId),
    stripeStatus: {
      $in: [...OPEN_SUBSCRIPTION_STATUSES],
    },
    currentPeriodEnd: { $gt: new Date() },                         
  });

  const userUpdate: Record<string, unknown> = {
    stripeCustomerId,
    isSubscribed: Boolean(hasEntitledSubscription),
  };

  await User.findByIdAndUpdate(userId, {
    $set: userUpdate,
  });

  // Track scheduled cancellation from either Settings or the
  // billing portal without immediately deactivating the account.
  const isOngoingSubscription =
    stripeSubscription.status === "active" ||
    stripeSubscription.status === "trialing";

  if (isOngoingSubscription) {
    const eligibleUserFilter = {
      _id: userId,
      role: { $in: [Role.USER, Role.PROXY] },
      accountStatus: AccountStatus.ACTIVE,
      deactivatedAt: null,
    };

    if (stripeSubscription.cancel_at_period_end) {
      // Preserve the original request timestamp.
      await User.updateOne(
        {
          ...eligibleUserFilter,
          deactivationRequestedAt: null,
        },
        {
          $set: {
            deactivationRequestedAt: new Date(),
          },
        },
      );

      await User.updateOne(
        eligibleUserFilter,
        {
          $set: {
            deactivationScheduledFor: currentPeriodEnd,
          },
        },
      );
    } else {
      // Do not clear a pending request if another unresolved
      // subscription still has a scheduled cancellation.
      const anotherScheduledCancellation =
        await Subscription.exists({
          userId: new Types.ObjectId(userId),
          stripeStatus: {
            $nin: ["canceled", "incomplete_expired"],
          },
          cancelAtPeriodEnd: true,
        });

      if (!anotherScheduledCancellation) {
        await User.updateOne(
          eligibleUserFilter,
          {
            $set: {
              deactivationRequestedAt: null,
              deactivationScheduledFor: null,
            },
          },
        );
      }
    }
  }

  if (stripeSubscription.status === "trialing") {
    await User.updateOne(
      {
        _id: userId,
        hasUsedFreeTrial: { $ne: true },
      },
      {
        $set: {
          hasUsedFreeTrial: true,
          freeTrialUsedAt:
            toDate(stripeSubscription.trial_start) ??
            new Date(),
        },
      },
    );
  }

  // Finalize an explicitly requested account deactivation only
  // after Stripe confirms cancellation.
  //
  // Do not deactivate an account merely because one of several
  // subscriptions was cancelled.
  if (stripeSubscription.status === "canceled") {
    const hasUnresolvedSubscription = await Subscription.exists({
      userId: new Types.ObjectId(userId),
      stripeStatus: {
        $nin: ["canceled", "incomplete_expired"],
      },
    });

    if (!hasUnresolvedSubscription) {
      await User.updateOne(
        {
          _id: userId,

          // Never let a billing webhook overwrite a staff account
          // or an unrelated suspended/unverified account state.
          role: { $in: [Role.USER, Role.PROXY] },
          accountStatus: AccountStatus.ACTIVE,

          // Only finalize a deactivation explicitly requested
          // through the self-service workflow.
          deactivationRequestedAt: { $type: "date" },

          // Duplicate webhook deliveries should not change
          // the original deactivation timestamp.
          deactivatedAt: null,
        },
        {
          $set: {
            accountStatus: AccountStatus.DEACTIVATED,
            isSubscribed: false,
            deactivatedAt: new Date(),
            deactivationScheduledFor: null,
          },
        },
      );
    }
  }

  return dbSubscription;
};



// Start or resume checkout for a user.
export const startOrResumeCheckout = async (
  userId: string,
  packageId: string,
) => {
  if (!Types.ObjectId.isValid(userId) || !Types.ObjectId.isValid(packageId)) {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "Invalid user or package ID.",
    );
  }

  const [user, packageDoc] = await Promise.all([
    User.findById(userId).select(
      "+stripeCustomerId +hasUsedFreeTrial +freeTrialUsedAt",
    ),
    Package.findOne({ _id: packageId, status: "active" }),
  ]);

  if (!user) {
    throw new AppError(StatusCodes.NOT_FOUND, "User not found.");
  }

  await assertUserNotRestricted(String(user._id));

  if (!packageDoc?.priceId) {
    throw new AppError(
      StatusCodes.NOT_FOUND,
      "Active package not found or Stripe Price ID is missing.",
    );
  }

  const accountId = String(user._id);
  const selectedPackageId = String(packageDoc._id);

  const openSubscription = await Subscription.exists({
    userId: user._id,
    stripeStatus: { $in: [...OPEN_SUBSCRIPTION_STATUSES] },
  });

  if (openSubscription) {
    return { state: "already_subscribed" as const };
  }

  const unresolvedSubscription = await Subscription.exists({
    userId: user._id,
    stripeStatus: { $nin: ["canceled", "incomplete_expired"] },
  });

  if (unresolvedSubscription) {
    return { state: "billing_review" as const };
  }

  let attempt = await CheckoutAttempt.findOne({ userId: user._id });
  let needsReplacement = false;

  if (attempt?.stripeSessionId) {
    const session = await stripe.checkout.sessions.retrieve(
      attempt.stripeSessionId,
    );

    if (
      session.mode !== "subscription" ||
      session.client_reference_id !== accountId ||
      session.metadata?.packageId !== attempt.planId
    ) {
      return { state: "billing_review" as const };
    }

    if (session.status === "complete") {
      return { state: "sync_pending" as const };
    }

    if (session.status === "open") {
      if (attempt.planId !== selectedPackageId) {
        return {
          state: "different_package_open" as const,
          packageId: attempt.planId,
        };
      }

      if (!session.url) {
        return { state: "billing_review" as const };
      }

      return {
        state: "checkout" as const,
        url: session.url,
        sessionId: session.id,
      };
    }

    if (session.status !== "expired") {
      return { state: "billing_review" as const };
    }

    needsReplacement = true;
  }

  if (!attempt) {
    // Set this only after new accounts cannot use the old Payment Links.
    const cutover = Date.parse(process.env.CHECKOUT_V2_CUTOVER_AT ?? "");
    const signedUpAt = Date.parse(String(user.get("createdAt") ?? ""));

    if (
      !Number.isFinite(cutover) ||
      !Number.isFinite(signedUpAt) ||
      signedUpAt < cutover
    ) {
      return { state: "billing_review" as const };
    }

    try {
      attempt = await CheckoutAttempt.create({
        userId: user._id,
        planId: selectedPackageId,
        stripePriceId: String(packageDoc.priceId),
      });
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
      return { state: "creation_in_progress" as const };
    }
  } else if (needsReplacement) {
    const replacement = await CheckoutAttempt.findOneAndUpdate(
      {
        _id: attempt._id,
        attemptKey: attempt.attemptKey,
        stripeSessionId: attempt.stripeSessionId,
      },
      {
        $set: {
          attemptKey: new Types.ObjectId().toHexString(),
          reservedAt: new Date(),
          planId: selectedPackageId,
          stripePriceId: String(packageDoc.priceId),
          stripeSessionId: null,
          createParams: null,
        },
      },
      { new: true },
    );

    if (!replacement) {
      return { state: "creation_in_progress" as const };
    }

    attempt = replacement;
  }

  if (attempt.planId !== selectedPackageId) {
    return {
      state: "different_package_open" as const,
      packageId: attempt.planId,
    };
  }

  if (
    !attempt.attemptKey ||
    !attempt.reservedAt ||
    Date.now() - attempt.reservedAt.getTime() >= CHECKOUT_RETRY_WINDOW_MS
  ) {
    // Stripe might already have created a session whose ID we never saved.
    return { state: "billing_review" as const };
  }

  const pendingAttempt = {
    _id: attempt._id,
    attemptKey: attempt.attemptKey,
    stripeSessionId: null,
  };

  let createParams = attempt.createParams as
    | Stripe.Checkout.SessionCreateParams
    | null;

  if (!createParams) {
    const isActiveProxy = await Connection.exists({
      proxyUserId: user._id,
      status: "active",
    });

    const canStartTrial = !user.hasUsedFreeTrial && !isActiveProxy;

    // Use an existing customer when available. In subscription mode,
    // Checkout can create the customer if none is supplied.
    const params: Stripe.Checkout.SessionCreateParams = {
      mode: "subscription",
      ...(user.stripeCustomerId
        ? { customer: user.stripeCustomerId }
        : { customer_email: user.email }),
      client_reference_id: accountId,
      line_items: [{ price: attempt.stripePriceId, quantity: 1 }],
      metadata: {
        userId: accountId,
        packageId: selectedPackageId,
      },
      subscription_data: {
        metadata: {
          userId: accountId,
          packageId: selectedPackageId,
        },
        ...(canStartTrial ? { trial_period_days: TRIAL_DAYS } : {}),
      },
      success_url:
        `${config.frontend_url}/subscriptions-result` +
        "?session_id={CHECKOUT_SESSION_ID}",
      cancel_url: `${config.frontend_url}/plans`,
    };

    const saved = await CheckoutAttempt.findOneAndUpdate(
      { ...pendingAttempt, createParams: null },
      { $set: { createParams: params } },
      { new: true },
    );

    if (!saved) {
      return { state: "creation_in_progress" as const };
    }

    createParams = saved.createParams as Stripe.Checkout.SessionCreateParams;
  }

  const session = await stripe.checkout.sessions.create(createParams, {
    idempotencyKey: `planeer-checkout-${attempt.attemptKey}`,
  });

  const persisted = await CheckoutAttempt.updateOne(
    pendingAttempt,
    { $set: { stripeSessionId: session.id } },
  );

  if (!persisted.matchedCount) {
    return { state: "creation_in_progress" as const };
  }

  if (session.status === "complete") {
    return { state: "sync_pending" as const };
  }

  if (session.status !== "open" || !session.url) {
    return { state: "billing_review" as const };
  }

  return {
    state: "checkout" as const,
    url: session.url,
    sessionId: session.id,
  };
};



// Request self-service account deactivation.
export const requestSelfDeactivation = async (
    userId: string,
  ) => {
    const user = await User.findById(userId);

    if (!user) {
      throw new AppError(
        StatusCodes.NOT_FOUND,
        "Account not found.",
      );
    }

    if (
      user.role !== Role.USER &&
      user.role !== Role.PROXY
    ) {
      throw new AppError(
        StatusCodes.FORBIDDEN,
        "Self-service deactivation is not available for staff accounts.",
      );
    }

    if (user.accountStatus === AccountStatus.DEACTIVATED) {
      return {
        deactivated: true,
        effectiveAt: user.deactivatedAt ?? null,
      };
    }

    if (user.accountStatus !== AccountStatus.ACTIVE) {
      throw new AppError(
        StatusCodes.CONFLICT,
        "Please contact support to change this account's status.",
      );
    }

    // Check Stripe directly instead of relying only on local records.
    const openSubscriptions: Stripe.Subscription[] = [];

    if (user.stripeCustomerId) {
      for await (const subscription of stripe.subscriptions.list({
        customer: user.stripeCustomerId,
        status: "all",
        limit: 100,
      })) {
        if (
          subscription.status !== "canceled" &&
          subscription.status !== "incomplete_expired"
        ) {
          openSubscriptions.push(subscription);
        }
      }
    }

    // Avoid silently leaving another subscription billing.
    if (openSubscriptions.length > 1) {
      throw new AppError(
        StatusCodes.CONFLICT,
        "Multiple subscriptions were found. Please contact support so all billing can be reviewed before deactivation.",
      );
    }

    const currentSubscription = openSubscriptions[0];

    if (currentSubscription) {
      if (
        currentSubscription.status !== "active" &&
        currentSubscription.status !== "trialing"
      ) {
        throw new AppError(
          StatusCodes.CONFLICT,
          "Your subscription requires billing review before automatic deactivation. Please open Manage Billing or contact support.",
        );
      }

      // Your current sync function assumes a single subscription item.
      if (currentSubscription.items.data.length !== 1) {
        throw new AppError(
          StatusCodes.CONFLICT,
          "This subscription requires support assistance before deactivation.",
        );
      }

      const scheduledSubscription =
        currentSubscription.cancel_at_period_end
          ? currentSubscription
          : await stripe.subscriptions.update(
              currentSubscription.id,
              {
                cancel_at_period_end: true,
              },
            );

      const periodEndSeconds =
        scheduledSubscription.items.data[0]?.current_period_end;

      if (
        typeof periodEndSeconds !== "number" ||
        !Number.isFinite(periodEndSeconds)
      ) {
        throw new AppError(
          StatusCodes.CONFLICT,
          "Cancellation was requested, but the account end date could not be confirmed. Please retry or contact support.",
        );
      }

      const effectiveAt = new Date(periodEndSeconds * 1000);
      const requestedAt =
        user.deactivationRequestedAt ?? new Date();

      const trackedUser = await User.findOneAndUpdate(
        {
          _id: user._id,
          accountStatus: AccountStatus.ACTIVE,
          role: { $in: [Role.USER, Role.PROXY] },
        },
        {
          $set: {
            deactivationRequestedAt: requestedAt,
            deactivationScheduledFor: effectiveAt,
          },
        },
        { new: true },
      );

      if (!trackedUser) {
        throw new AppError(
          StatusCodes.CONFLICT,
          "Billing cancellation was scheduled, but your account status changed during processing. Please contact support.",
        );
      }

      // Re-read Stripe after recording the request.
      // This also handles cancellation completing during this request.
      await syncSubscriptionById(scheduledSubscription.id);

      const refreshedUser = await User.findById(userId)
        .select("accountStatus deactivatedAt deactivationScheduledFor")
        .lean();

      if (!refreshedUser) {
        throw new AppError(
          StatusCodes.NOT_FOUND,
          "Account not found after processing.",
        );
      }

      const deactivated =
        refreshedUser.accountStatus === AccountStatus.DEACTIVATED;

      return {
        deactivated,
        effectiveAt: deactivated
          ? refreshedUser.deactivatedAt ?? effectiveAt
          : refreshedUser.deactivationScheduledFor ?? effectiveAt,
      };
    }

    // No open subscription was found in Stripe.
    // Refuse immediate deactivation if local billing records disagree.
    const unresolvedLocalSubscription = await Subscription.exists({
      userId: user._id,
      stripeStatus: {
        $nin: ["canceled", "incomplete_expired"],
      },
    });

    if (unresolvedLocalSubscription) {
      throw new AppError(
        StatusCodes.CONFLICT,
        "Your billing records need to be synchronized before deactivation. Please contact support.",
      );
    }

    const now = new Date();

    const deactivatedUser = await User.findOneAndUpdate(
      {
        _id: user._id,
        accountStatus: AccountStatus.ACTIVE,
        role: { $in: [Role.USER, Role.PROXY] },
      },
      {
        $set: {
          accountStatus: AccountStatus.DEACTIVATED,
          isSubscribed: false,
          deactivationRequestedAt:
            user.deactivationRequestedAt ?? now,
          deactivationScheduledFor: null,
          deactivatedAt: now,
        },
      },
      { new: true },
    );

    if (!deactivatedUser) {
      throw new AppError(
        StatusCodes.CONFLICT,
        "Your account status changed during processing. Please refresh and try again.",
      );
    }

    return {
      deactivated: true,
      effectiveAt: deactivatedUser.deactivatedAt,
    };
  };



  // Change subscription checkout session
export const changeSubscriptionPlan = async (
    userId: string,
    packageId: string,
  ) => {
    if (
      !Types.ObjectId.isValid(userId) ||
      !Types.ObjectId.isValid(packageId)
    ) {
      throw new AppError(
        StatusCodes.BAD_REQUEST,
        "Invalid user or package ID.",
      );
    }

    await assertUserNotRestricted(userId);

    const [user, packageDoc, subscriptions] = await Promise.all([
      User.findById(userId).select("_id"),
      Package.findOne({
        _id: packageId,
        status: "active",
      }),
      Subscription.find({
        userId,
        stripeStatus: { $in: [...OPEN_SUBSCRIPTION_STATUSES] },
      })
        .select("stripeSubscriptionId customerId")
        .lean(),
    ]);

    if (!user) {
      throw new AppError(StatusCodes.NOT_FOUND, "User not found.");
    }

    if (!packageDoc?.priceId) {
      throw new AppError(
        StatusCodes.NOT_FOUND,
        "Active package not found or Stripe Price ID is missing.",
      );
    }

    if (subscriptions.length !== 1) {
      throw new AppError(
        StatusCodes.CONFLICT,
        subscriptions.length === 0
          ? "No existing subscription was found to change."
          : "Multiple subscriptions were found. Contact support before changing plans.",
      );
    }

    const localSubscription = subscriptions[0];

    const subscription = await stripe.subscriptions.retrieve(
      localSubscription.stripeSubscriptionId,
    );

    const customerId =
      typeof subscription.customer === "string"
        ? subscription.customer
        : subscription.customer.id;

    if (customerId !== localSubscription.customerId) {
      throw new AppError(
        StatusCodes.CONFLICT,
        "The subscription customer could not be verified.",
      );
    }

    if (subscription.status !== "active") {
      throw new AppError(
        StatusCodes.CONFLICT,
        "Plan changes are available for active subscriptions. Resolve billing issues or finish your trial first.",
      );
    }

    if (
      subscription.cancel_at_period_end ||
      subscription.pause_collection ||
      subscription.pending_update ||
      subscription.schedule
    ) {
      throw new AppError(
        StatusCodes.CONFLICT,
        "Your subscription has a pending change, cancellation, or pause. Review it in Billing before changing plans.",
      );
    }

    if (subscription.items.data.length !== 1) {
      throw new AppError(
        StatusCodes.CONFLICT,
        "This subscription requires support to change plans.",
      );
    }

    const item = subscription.items.data[0];
    const targetPriceId = String(packageDoc.priceId);

    if (item.price.id === targetPriceId) {
      throw new AppError(
        StatusCodes.CONFLICT,
        "You are already subscribed to this plan.",
      );
    }

    const targetPrice = await stripe.prices.retrieve(targetPriceId);

    if (
      !targetPrice.active ||
      targetPrice.type !== "recurring" ||
      targetPrice.currency !== item.price.currency
    ) {
      throw new AppError(
        StatusCodes.BAD_REQUEST,
        "This package is not available as a compatible recurring plan.",
      );
    }

    const session = await stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: `${config.frontend_url}/account`,
      flow_data: {
        type: "subscription_update_confirm",
        subscription_update_confirm: {
          subscription: subscription.id,
          items: [
            {
              id: item.id,
              price: targetPriceId,
              quantity: item.quantity ?? 1,
            },
          ],
        },
        after_completion: {
          type: "redirect",
          redirect: {
            return_url: `${config.frontend_url}/account`,
          },
        },
      },
    });

    return { url: session.url };
  };  



// Create a new subscription checkout session for the user.
// export const createSubscriptionCheckoutSession = async (
//   userId: string,
//   packageId: string,
// ) => {
//   if (!Types.ObjectId.isValid(userId)) {
//     throw new AppError(StatusCodes.BAD_REQUEST, "Invalid user ID");
//   }

//   if (!Types.ObjectId.isValid(packageId)) {
//     throw new AppError(StatusCodes.BAD_REQUEST, "Invalid package ID");
//   }

//   const [user, packageDoc] = await Promise.all([
//     User.findById(userId).select(
//       "+stripeCustomerId +hasUsedFreeTrial +freeTrialUsedAt",
//     ),
//     Package.findOne({
//       _id: packageId,
//       status: "active",
//     }),
//   ]);

//   if (!user) {
//     throw new AppError(StatusCodes.NOT_FOUND, "User not found");
//   }

//   if (!packageDoc?.priceId) {
//     throw new AppError(
//       StatusCodes.NOT_FOUND,
//       "Package not found or Stripe Price ID is missing",
//     );
//   }

//   const openSubscription = await Subscription.findOne({
//     userId: user._id,

//     stripeStatus: {
//       $in: [...OPEN_SUBSCRIPTION_STATUSES],
//     },
//   }).sort({ createdAt: -1 });

//   if (openSubscription) {
//     throw new AppError(
//       StatusCodes.CONFLICT,
//       "You already have an open subscription. Use Billing to manage it.",
//     );
//   }

//   const isActiveProxy = await Connection.exists({
//     proxyUserId: user._id,
//     status: "active",
//   });

//   const canStartTrial = !user.hasUsedFreeTrial && !isActiveProxy;

//   let stripeCustomerId = user.stripeCustomerId;

//   if (!stripeCustomerId) {
//     const customer = await stripe.customers.create({
//       email: user.email,
//       metadata: {
//         userId: String(user._id),
//       },
//     });

//     stripeCustomerId = customer.id;

//     await User.findByIdAndUpdate(user._id, {
//       $set: { stripeCustomerId },
//     });
//   }

//   const session = await stripe.checkout.sessions.create({
//     mode: "subscription",
//     customer: stripeCustomerId,
//     client_reference_id: String(user._id),
//     line_items: [
//       {
//         price: String(packageDoc.priceId),
//         quantity: 1,
//       },
//     ],
//     metadata: {
//       userId: String(user._id),
//       packageId: String(packageDoc._id),
//     },
//     subscription_data: {
//       metadata: {
//         userId: String(user._id),
//         packageId: String(packageDoc._id),
//       },
//       ...(canStartTrial ? { trial_period_days: TRIAL_DAYS } : {}),
//     },
//     success_url: `${config.frontend_url}/subscriptions/success?session_id={CHECKOUT_SESSION_ID}`,
//     cancel_url: `${config.frontend_url}/subscriptions/cancel`,
//   });

//   if (!session.url) {
//     throw new AppError(
//       StatusCodes.INTERNAL_SERVER_ERROR,
//       "Stripe did not return a checkout URL.",
//     );
//   }

//   return {
//     url: session.url,
//     sessionId: session.id,
//     trialApplied: canStartTrial,
//   };
// };


// Handle the event when an invoice is paid in Stripe. 
// This function synchronizes the subscription associated with the paid invoice.
export const handleInvoicePaid = async (
  invoice: Stripe.Invoice,
) => {
  const subscriptionReference =
    invoice.parent?.subscription_details?.subscription;

  if (!subscriptionReference) {
    return {
      success: true,
      message: "Invoice is not associated with a subscription.",
      data: null,
      statusCode: StatusCodes.OK,
    };
  }

  const subscriptionId =
    typeof subscriptionReference === "string"
      ? subscriptionReference
      : subscriptionReference.id;

  const stripeSubscription =
    await stripe.subscriptions.retrieve(subscriptionId);

  const subscription =
    await syncSubscriptionFromStripe(stripeSubscription);

  return {
    success: true,
    message: "Paid invoice subscription synchronized.",
    data: {
      subscriptionId: subscription.stripeSubscriptionId,
      userId: subscription.userId,
    },
    statusCode: StatusCodes.OK,
  };
};


// Save the subscription to the database after a successful checkout session.
export const saveSubscriptionToDB = async (sessionId: string) => {
  const session = await stripe.checkout.sessions.retrieve(sessionId);

  if (session.mode !== "subscription") {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "This Checkout Session is not a subscription session.",
    );
  }

  if (session.payment_status === "unpaid") {
    throw new AppError(StatusCodes.BAD_REQUEST, "Payment has not completed.");
  }

  if (!session.subscription) {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "Stripe has not created the subscription yet.",
    );
  }

  const stripeSubscription =
    typeof session.subscription === "string"
      ? await stripe.subscriptions.retrieve(session.subscription)
      : session.subscription;

  return syncSubscriptionFromStripe(
    stripeSubscription,
    session.client_reference_id,
  );
};


// Save the subscription to the database after a successful payment link session.
export const saveSubscriptionToDBFromPaymentLink = async (
  session: Stripe.Checkout.Session,
) => {
  if (session.mode !== "subscription" || !session.subscription) {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "The Checkout Session has no subscription.",
    );
  }

  if (session.payment_status === "unpaid") {
    throw new AppError(StatusCodes.BAD_REQUEST, "Payment has not completed.");
  }

  const stripeSubscription =
    typeof session.subscription === "string"
      ? await stripe.subscriptions.retrieve(session.subscription)
      : session.subscription;

  return syncSubscriptionFromStripe(
    stripeSubscription,
    session.client_reference_id,
  );
};


// Handle the event when a subscription is deleted in Stripe. 
// This function synchronizes the subscription cancellation.
export const handleSubscriptionDeleted = async (
  stripeSubscription: Stripe.Subscription,
) => {
  const subscription = await syncSubscriptionFromStripe(stripeSubscription);

  return {
    success: true,
    message: "Subscription cancellation synchronized.",
    data: {
      subscriptionId: subscription.stripeSubscriptionId,
      userId: subscription.userId,
    },
    statusCode: StatusCodes.OK,
  };
};

// Handle the event when a subscription payment fails in Stripe.
export const handlePaymentFailed = async (invoice: Stripe.Invoice) => {
  const subscriptionId =
    invoice.parent?.subscription_details?.subscription;

  if (!subscriptionId) {
    return {
      success: false,
      message: "Invoice does not belong to a subscription.",
      data: null,
      statusCode: StatusCodes.OK,
    };
  }

  const stripeSubscription =
    typeof subscriptionId === "string"
      ? await stripe.subscriptions.retrieve(subscriptionId)
      : subscriptionId;

  const subscription = await syncSubscriptionFromStripe(stripeSubscription);

  return {
    success: true,
    message: "Subscription payment status synchronized.",
    data: {
      subscriptionId: subscription.stripeSubscriptionId,
      userId: subscription.userId,
      status: subscription.status,
    },
    statusCode: StatusCodes.OK,
  };
};

// Create a billing portal session for the user to manage their subscription.
export const createBillingPortalSession = async (
  userId: string,
) => {
  const user = await User.findById(userId)
    .select("+stripeCustomerId");

  if (!user) {
    throw new AppError(
      StatusCodes.NOT_FOUND,
      "User not found",
    );
  }

  const restriction = await assertUserNotRestricted(userId);

  if (!restriction.allowed) {
    throw new AppError(
      StatusCodes.FORBIDDEN,
      restriction.message ||
        "Billing changes are unavailable for this account.",
    );
  }

  if (!user.stripeCustomerId) {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "No Stripe billing account was found for this user.",
    );
  }

  const portalSession =
    await stripe.billingPortal.sessions.create({
      customer: user.stripeCustomerId,
      return_url: `${config.frontend_url}/account`,
    });

  return {
    url: portalSession.url,
  };
};



// Admin stuff
const subscriptionsFromDB = async (
  query: Record<string, unknown>,
) => {
  const { searchTerm, limit, page, paymentType } = query;

  const conditions: Record<string, unknown>[] = [];

  if (typeof searchTerm === "string" && searchTerm.trim()) {
    const term = searchTerm.trim();

    const matchingPackageIds = await Package.find({
      $or: [
        { title: { $regex: term, $options: "i" } },
        { paymentType: { $regex: term, $options: "i" } },
      ],
    }).distinct("_id");

    const matchingUserIds = await User.find({
      $or: [
        { email: { $regex: term, $options: "i" } },
        { name: { $regex: term, $options: "i" } },
        { company: { $regex: term, $options: "i" } },
        { contact: { $regex: term, $options: "i" } },
      ],
    }).distinct("_id");

    const searchConditions: Record<string, unknown>[] = [];

    if (matchingPackageIds.length > 0) {
      searchConditions.push({ package: { $in: matchingPackageIds } });
    }

    if (matchingUserIds.length > 0) {
      searchConditions.push({ userId: { $in: matchingUserIds } });
    }

    if (searchConditions.length === 0) {
      return {
        data: [],
        meta: {
          page: Math.max(1, Number(page) || 1),
          limit: Math.min(100, Math.max(1, Number(limit) || 10)),
          total: 0,
          totalPages: 0,
        },
      };
    }

    conditions.push({ $or: searchConditions });
  }

  if (typeof paymentType === "string" && paymentType.trim()) {
    const packageIds = await Package.find({
      paymentType: paymentType.trim(),
    }).distinct("_id");

    if (packageIds.length === 0) {
      return {
        data: [],
        meta: {
          page: Math.max(1, Number(page) || 1),
          limit: Math.min(100, Math.max(1, Number(limit) || 10)),
          total: 0,
          totalPages: 0,
        },
      };
    }

    conditions.push({ package: { $in: packageIds } });
  }

  const currentPage = Math.max(1, Number(page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(limit) || 10));
  const filter = conditions.length ? { $and: conditions } : {};

  const [data, total] = await Promise.all([
    Subscription.find(filter)
      .populate([
        {
          path: "package",
          select: "title paymentType credit description",
        },
        {
          path: "userId",
          select: "email name linkedIn contact company website",
        },
      ])
      .select(
        "userId package price stripeSubscriptionId currentPeriodStart currentPeriodEnd status createdAt updatedAt",
      )
      .sort({ createdAt: -1 })
      .skip((currentPage - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    Subscription.countDocuments(filter),
  ]);

  return {
    data,
    meta: {
      page: currentPage,
      limit: pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};

// /**
//  * Create Stripe checkout session for a subscription package.
//  */
// export const createSubscriptionCheckoutSession = async (
//   userId: string,
//   packageId: string,
// ) => {
//   const packageDoc = await Package.findOne({
//     _id: packageId,
//     status: 'active',
//   });
//   if (!packageDoc) {
//     throw new AppError(StatusCodes.NOT_FOUND, 'Package not found');
//   }

//   const user = await User.findById(userId.toString()).select(
//     '+stripeCustomerId',
//   );
//   if (!user) {
//     throw new AppError(StatusCodes.NOT_FOUND, 'User not found');
//   }

//   if (!user.stripeCustomerId) {
//     const customer = await stripe.customers.create({
//       email: user.email,
//     });
//     user.stripeCustomerId = customer.id;
//     await user.save();
//   }

//   const session = await stripe.checkout.sessions.create({
//     mode: 'subscription',
//     customer: String(user.stripeCustomerId),
//     line_items: [{ price: String(packageDoc.priceId), quantity: 1 }],
//     metadata: {
//       userId: String(user._id),
//       subscriptionId: String(packageDoc._id),
//     },
//     success_url: `${config.backend_url}/success?session_id={CHECKOUT_SESSION_ID}`,
//     cancel_url: `${config.backend_url}/cancel?session_id={CHECKOUT_SESSION_ID}`,
//   });

//   return { url: session.url, sessionId: session.id };
// };

// /**
//  * Upgrade an existing active subscription to a new package.
//  */
// const upgradeSubscriptionToDB = async (
//   userId: string,
//   packageId: string,
// ) => {
//   const activeSubscription = await Subscription.findOne({
//     userId,
//     status: 'active',
//   });

//   if (!activeSubscription || !activeSubscription.subscriptionId) {
//     throw new AppError(
//       StatusCodes.BAD_REQUEST,
//       'No active subscription found to upgrade',
//     );
//   }

//   const packageDoc = await Package.findById(packageId);

//   if (!packageDoc || !packageDoc.priceId) {
//     throw new AppError(
//       StatusCodes.NOT_FOUND,
//       'Package not found or missing Stripe Price ID',
//     );
//   }

//   const user = await User.findById(userId).select('+stripeCustomerId');

//   if (!user || !user.stripeCustomerId) {
//     throw new AppError(
//       StatusCodes.NOT_FOUND,
//       'User or Stripe Customer ID not found',
//     );
//   }

//   const stripeSubscription = await stripe.subscriptions.retrieve(
//     activeSubscription.subscriptionId,
//   );

//   await stripe.subscriptions.update(activeSubscription.subscriptionId, {
//     items: [
//       {
//         id: stripeSubscription.items.data[0].id,
//         price: packageDoc.priceId,
//       },
//     ],
//     proration_behavior: 'create_prorations',
//     metadata: {
//       userId,
//       packageId: packageDoc._id.toString(),
//     },
//   });

//   const portalSession = await stripe.billingPortal.sessions.create({
//     customer: user.stripeCustomerId,
//     return_url: config.frontend_url,
//     flow_data: {
//       type: 'subscription_update',
//       subscription_update: {
//         subscription: activeSubscription.subscriptionId,
//       },
//     },
//   });

//   return {
//     url: portalSession.url,
//   };
// };

// /**
//  * Cancel an active subscription in Stripe and mark it canceled in DB.
//  */
// const cancelSubscriptionToDB = async (userId: string) => {
//   const activeSubscription = await Subscription.findOne({
//     userId,
//     status: 'active',
//   });

//   if (!activeSubscription || !activeSubscription.subscriptionId) {
//     throw new AppError(
//       StatusCodes.NOT_FOUND,
//       'No active subscription found to cancel',
//     );
//   }

//   await stripe.subscriptions.cancel(activeSubscription.subscriptionId);

//   await Subscription.findOneAndUpdate(
//     { userId, status: 'active' },
//     { status: 'canceled' },
//     { new: true },
//   );

//   return { success: true, message: 'Subscription canceled successfully' };
// };

// /**
//  * Save a subscription created via Stripe Checkout to MongoDB.
//  */
// export const saveSubscriptionToDB = async (sessionId: string) => {
//   const session = await stripe.checkout.sessions.retrieve(sessionId);

//   if (!session || session.payment_status !== 'paid') {
//     throw new AppError(
//       StatusCodes.BAD_REQUEST,
//       'Payment not completed',
//     );
//   }

//   if (!session.subscription) {
//     throw new AppError(
//       StatusCodes.BAD_REQUEST,
//       'Subscription not created yet',
//     );
//   }

//   if (!session.metadata?.userId) {
//     throw new AppError(
//       StatusCodes.BAD_REQUEST,
//       'Stripe metadata missing. Please retry payment.',
//     );
//   }

//   const userId = session.metadata?.userId;

//   if (!userId || !Types.ObjectId.isValid(userId)) {
//     throw new AppError(
//       StatusCodes.UNAUTHORIZED,
//       'User not found',
//     );
//   }

//   const user = await User.findById(userId.toString());
//   if (!user) {
//     throw new AppError(
//       StatusCodes.UNAUTHORIZED,
//       'User not found',
//     );
//   }

//   const stripeSubscriptionRaw =
//     typeof session.subscription === 'string'
//       ? await stripe.subscriptions.retrieve(session.subscription)
//       : session.subscription;

//   const stripeSubscription = stripeSubscriptionRaw as MyStripeSubscription;

//   if (!stripeSubscription.id) {
//     throw new AppError(
//       StatusCodes.BAD_REQUEST,
//       'Stripe subscription ID missing',
//     );
//   }

//   const existing = await Subscription.findOne({
//     stripeSubscriptionId: stripeSubscription.id,
//   });
//   if (existing) {
//     return existing;
//   }

//   const packageDoc = await Package.findById(
//     session.metadata?.subscriptionId,
//   );
//   if (!packageDoc) {
//     throw new AppError(
//       StatusCodes.NOT_FOUND,
//       'Package not found',
//     );
//   }

//   const durationMap: Record<string, number> = {
//     '1 month': 30,
//     '3 months': 90,
//     '6 months': 180,
//     '1 year': 365,
//   };
//   const remainingDays = durationMap[packageDoc.duration] || 30;

//   const currentPeriodStart = stripeSubscription.current_period_start
//     ? new Date(stripeSubscription.current_period_start * 1000)
//     : new Date();

//   const currentPeriodEnd = stripeSubscription.current_period_end
//     ? new Date(stripeSubscription.current_period_end * 1000)
//     : new Date(
//         currentPeriodStart.getTime() + remainingDays * 86400000,
//       );

//   return await Subscription.create({
//     stripeSubscriptionId: stripeSubscription.id,
//     userId: user._id,
//     package: packageDoc._id,
//     price: packageDoc.price,
//     currentPeriodStart,
//     currentPeriodEnd,
//     remaining: remainingDays,
//     status: 'active',
//     customerId: stripeSubscription.customer,
//   });
// };

// export const isSubscriptionActive = (sub: ISubscription) => {
//   return new Date() < new Date(sub.currentPeriodEnd);
// };

// /**
//  * Cron job for expiring subscriptions.
//  */
// export const startSubscriptionExpireCron = () => {
//   cron.schedule('0 0 * * *', async () => {
//     await Subscription.updateMany(
//       { status: 'active', currentPeriodEnd: { $lt: new Date() } },
//       { $set: { status: 'expired' } },
//     );
//   });
// };

// /**
//  * Check whether a given user currently has an active subscription.
//  */
export const checkActiveSubscription = async (userId: string) => {
  const subscription = await Subscription.findOne(
    { userId, status: 'active' },
    { currentPeriodEnd: 1 },
  ).sort({ currentPeriodEnd: -1 });

//   if (!subscription) {
//     return false;
//   }

//   if (!subscription.currentPeriodEnd || new Date() > subscription.currentPeriodEnd) {
//     return false;
//   }

  return true;
};

const getMonthlyEarningsStatsFromDB = async (year: number) => {
  const stats = await Subscription.aggregate([
    {
      $match: {
        status: { $in: ['active', 'expired'] },
        createdAt: {
          $gte: new Date(`${year}-01-01`),
          $lte: new Date(`${year}-12-31`),
        },
      },
    },
    {
      $group: {
        _id: { month: { $month: '$createdAt' } },
        totalEarnings: { $sum: '$price' },
        totalSubscriptions: { $sum: 1 },
      },
    },
    {
      $project: {
        _id: 0,
        month: '$_id.month',
        totalEarnings: 1,
        totalSubscriptions: 1,
      },
    },
    {
      $sort: { month: 1 },
    },
  ]);

  return stats;
};

interface MonthlyRevenue {
  month: string;
  revenue: number;
}


export const getStripeSalesSummary = async () => {
  let activeSubscriptions = 0;
  let pastDueSubscriptions = 0;
  let trialingSubscriptions = 0;

  for await (const subscription of stripe.subscriptions.list({
    status: "all",
    limit: 100,
  })) {
    if (subscription.status === "active") {
      activeSubscriptions += 1;
    }

    if (subscription.status === "past_due") {
      pastDueSubscriptions += 1;
    }

    if (subscription.status === "trialing") {
      trialingSubscriptions += 1;
    }
  }

  return {
    activeSubscriptions,
    pastDueSubscriptions,
    trialingSubscriptions,
  };
};



const getSalesSummary = async () => {
  const now = dayjs();

  const currentMonthStart = now.startOf("month").toDate();
  const nextMonthStart = now.add(1, "month").startOf("month").toDate();

  const previousMonthStart = now
    .subtract(1, "month")
    .startOf("month")
    .toDate();

  const billedStatuses = ["active", "past_due"];
  const liveStatuses = ["trialing", "active", "past_due", "unpaid"];

  const [
    activeSubscriptions,
    trialingSubscriptions,
    pastDueSubscriptions,
    newSubscriptions,
    canceledSubscriptions,
    currentMrrResult,
    previousMrrResult,
    monthly,
    planBreakdown,
  ] = await Promise.all([
    Subscription.countDocuments({ status: "active" }),

    Subscription.countDocuments({ status: "trialing" }),

    Subscription.countDocuments({ status: "past_due" }),

    Subscription.countDocuments({
      createdAt: {
        $gte: currentMonthStart,
        $lt: nextMonthStart,
      },
    }),

    Subscription.countDocuments({
      status: "canceled",
      canceledAt: {
        $gte: currentMonthStart,
        $lt: nextMonthStart,
      },
    }),

    // MRR excludes free trials. It includes active subscriptions and
    // past-due subscriptions because they are still contracted recurring revenue.
    Subscription.aggregate([
      {
        $match: {
          status: { $in: billedStatuses },
        },
      },
      {
        $group: {
          _id: "$currency",
          mrr: {
            $sum: {
              $ifNull: ["$priceAmount", 0],
            },
          },
        },
      },
    ]),

    // This is a historical snapshot approximation. Subscription documents store
    // their current state, so Stripe invoice data is more accurate for true
    // historical MRR and revenue accounting.
    Subscription.aggregate([
      {
        $match: {
          status: { $in: billedStatuses },
          createdAt: {
            $gte: previousMonthStart,
            $lt: currentMonthStart,
          },
        },
      },
      {
        $group: {
          _id: "$currency",
          mrr: {
            $sum: {
              $ifNull: ["$priceAmount", 0],
            },
          },
        },
      },
    ]),

    // New subscription value by subscription creation month—not cash collected.
    Subscription.aggregate([
      {
        $match: {
          createdAt: {
            $gte: now.subtract(11, "month").startOf("month").toDate(),
            $lt: nextMonthStart,
          },
          status: { $in: liveStatuses },
        },
      },
      {
        $group: {
          _id: {
            year: { $year: "$createdAt" },
            month: { $month: "$createdAt" },
            currency: "$currency",
          },
          newSubscriptionValue: {
            $sum: {
              $ifNull: ["$priceAmount", 0],
            },
          },
          newSubscriptions: { $sum: 1 },
        },
      },
      {
        $project: {
          _id: 0,
          year: "$_id.year",
          month: "$_id.month",
          currency: "$_id.currency",
          newSubscriptionValue: 1,
          newSubscriptions: 1,
        },
      },
      { $sort: { year: 1, month: 1, currency: 1 } },
    ]),

    Subscription.aggregate([
      {
        $match: {
          status: { $in: billedStatuses },
        },
      },
      {
        $lookup: {
          from: "packages",
          localField: "package",
          foreignField: "_id",
          as: "packageDetails",
        },
      },
      {
        $unwind: {
          path: "$packageDetails",
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $group: {
          _id: {
            packageId: "$package",
            planName: {
              $ifNull: ["$packageDetails.title", "Unknown plan"],
            },
            currency: "$currency",
          },
          activeSubscriptions: { $sum: 1 },
          mrr: {
            $sum: {
              $ifNull: ["$priceAmount", 0],
            },
          },
        },
      },
      {
        $project: {
          _id: 0,
          packageId: "$_id.packageId",
          planName: "$_id.planName",
          currency: "$_id.currency",
          activeSubscriptions: 1,
          mrr: 1,
        },
      },
      { $sort: { mrr: -1 } },
    ]),
  ]);

  const mrrByCurrency = currentMrrResult.map((row) => ({
    currency: row._id,
    amount: row.mrr ?? 0,
  }));

  const previousMrrByCurrency = new Map(
    previousMrrResult.map((row) => [row._id, row.mrr ?? 0]),
  );

  const mrrChangeByCurrency = mrrByCurrency.map(({ currency, amount }) => {
    const previous = previousMrrByCurrency.get(currency) ?? 0;

    return {
      currency,
      currentMrr: amount,
      previousMrr: previous,
      changePercent:
        previous > 0
          ? Number((((amount - previous) / previous) * 100).toFixed(1))
          : null,
    };
  });

  const totalCurrentMrr = mrrByCurrency.reduce(
    (total, item) => total + item.amount,
    0,
  );

  const subscriberChurnRate =
    activeSubscriptions + canceledSubscriptions > 0
      ? Number(
          (
            (canceledSubscriptions /
              (activeSubscriptions + canceledSubscriptions)) *
            100
          ).toFixed(1),
        )
      : 0;

  return {
    // Only use this total if your application bills in one currency.
    mrr: totalCurrentMrr,
    arr: totalCurrentMrr * 12,

    mrrByCurrency,
    mrrChangeByCurrency,

    activeSubscriptions,
    trialingSubscriptions,
    pastDueSubscriptions,
    newSubscriptions,
    canceledSubscriptions,
    subscriberChurnRate,

    monthly,
    planBreakdown,
  };
};

export const getMonthlyRevenueService = async () => {
  const now = dayjs();
  // const currentYear = now.year();
  const currentYearStart = now.startOf("year").toDate();
  const nextYearStart = now.add(1, "year").startOf("year").toDate();

  const monthlySubscriptionValue = await Subscription.aggregate([
    {
      $match: {
        createdAt: {
          $gte: currentYearStart,
          $lt: nextYearStart,
        },
        status: {
          $in: ["trialing", "active", "past_due", "unpaid"],
        },
      },
    },
    {
      $group: {
        _id: {
          month: { $month: "$createdAt" },
          currency: "$currency",
        },
        value: {
          $sum: {
            $ifNull: ["$priceAmount", 0],
          },
        },
      },
    },
    {
      $project: {
        _id: 0,
        month: "$_id.month",
        currency: "$_id.currency",
        value: 1,
      },
    },
    {
      $sort: {
        month: 1,
        currency: 1,
      },
    },
  ]);

  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];

  return months.map((month, index) => {
    const monthNumber = index + 1;

    const valuesByCurrency = monthlySubscriptionValue
      .filter((row) => row.month === monthNumber)
      .map((row) => ({
        currency: row.currency,
        value: row.value ?? 0,
      }));

    return {
      month,
      valuesByCurrency,
    };
  });
};


export const getStripeMonthlyRevenue = async () => {
  const monthlyRevenue = new Map<number, number>();

  for (let month = 1; month <= 12; month += 1) {
    monthlyRevenue.set(month, 0);
  }

  for await (const invoice of stripe.invoices.list({
    status: "paid",
    limit: 100,
  })) {
    const paidAt = invoice.status_transitions?.paid_at;

    if (!paidAt) continue;

    const month = new Date(paidAt * 1000).getUTCMonth() + 1;
    const revenue = (invoice.amount_paid ?? 0) / 100;

    monthlyRevenue.set(
      month,
      (monthlyRevenue.get(month) ?? 0) + revenue
    );
  }

  return Array.from(monthlyRevenue.entries()).map(
    ([month, revenue]) => ({
      month,
      revenue,
    })
  );
};


export const SubscriptionService = {
  getStripeMonthlyRevenue,
  getStripeSalesSummary,
  subscriptionsFromDB,
  getMonthlyRevenueService,
  getSalesSummary,
  getMonthlyEarningsStatsFromDB,

  // createSubscriptionCheckoutSession,
  saveSubscriptionToDB,
  saveSubscriptionToDBFromPaymentLink,

  syncSubscriptionFromStripe,
  handleSubscriptionDeleted,
  handlePaymentFailed,
  handleInvoicePaid,

  createBillingPortalSession,
  checkActiveSubscription,
  syncSubscriptionById,
  requestSelfDeactivation,
  startOrResumeCheckout,
};

