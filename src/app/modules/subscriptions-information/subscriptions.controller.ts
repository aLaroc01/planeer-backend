import catchAsync from "../../../shared/catchAsync";
import sendResponse from "../../../shared/sendResponse";
import type { Request, Response } from "express";

import { 
  getMonthlyRevenueService, 
  handlePaymentFailed, 
  handleSubscriptionDeleted, 
  saveSubscriptionToDB,
  saveSubscriptionToDBFromPaymentLink,
  SubscriptionService,
  syncSubscriptionById,
  requestSelfDeactivation,
  startOrResumeCheckout,
  changeSubscriptionPlan,
} from "./subscriptions.service";
import AppError from "../../../errors/AppError";
import { StatusCodes } from "http-status-codes";
import Stripe from "stripe";
import { Subscription } from "./subscriptions.model";

// import stripe from '../../config/stripe';



const subscriptions = catchAsync(async (req, res) => {
     sendResponse(res, {
          statusCode: StatusCodes.NOT_IMPLEMENTED,
          success: false,
          message: 'Subscription list retrieval is not implemented',
          data: null,
     });
});

// Get subscription details for the authenticated user
const subscriptionDetails = catchAsync(async (req, res) => {
  const authenticatedId = req.user?.id;

  const userId = Array.isArray(authenticatedId)
    ? authenticatedId[0]
    : authenticatedId;

  if (!userId) {
    throw new AppError(
      StatusCodes.UNAUTHORIZED,
      "Authentication is required.",
    );
  }

  const subscriptions = await Subscription.find({ userId })
    .select(
      [
        "status",
        "stripeStatus",
        "currentPeriodEnd",
        "trialEnd",
        "cancelAtPeriodEnd",
        "paymentCollectionPaused",
      ].join(" "),
    )
    .sort({ createdAt: -1 })
    .lean();

  console.log(
    "[subscriptionDetails]",
    subscriptions.map((s: any) => ({
      status: s.status,
      stripeStatus: s.stripeStatus,
      currentPeriodEnd: s.currentPeriodEnd,
      trialEnd: s.trialEnd,
    })),
  );  

  const now = Date.now();

  const isFutureDate = (value: unknown): boolean => {
    if (!value) return false;

    const timestamp = new Date(
      value as string | number | Date,
    ).getTime();

    return Number.isFinite(timestamp) && timestamp > now;
  };

  const hasActiveSubscription = subscriptions.some(
    (subscription: {
      status?: string;
      stripeStatus?: string | null;
      currentPeriodEnd?: unknown;
      trialEnd?: unknown;
    }) => {
      if (subscription.status !== "active") {
        return false;
      }

      if (subscription.stripeStatus === "trialing") {
        return isFutureDate(subscription.trialEnd);
      }

      if (subscription.stripeStatus === "active") {
        return isFutureDate(subscription.currentPeriodEnd);
      }

      return false;
    },
  );

  // Conservative checkout policy:
  // Only records confirmed terminal by Stripe allow a new purchase.
  // Missing/unknown Stripe status requires account review.
  const hasUnresolvedSubscription = subscriptions.some(
    (subscription: { stripeStatus?: string | null }) =>
      subscription.stripeStatus !== "canceled" &&
      subscription.stripeStatus !== "incomplete_expired",
  );

  const canStartCheckout =
    !hasActiveSubscription && !hasUnresolvedSubscription;

  sendResponse(res, {
    statusCode: StatusCodes.OK,
    success: true,
    message: "Subscription details retrieved successfully.",
    data: {
      hasActiveSubscription,
      canStartCheckout,
      requiresAccountReview:
        !hasActiveSubscription && !canStartCheckout,
    },
  });
});


// Start or resume checkout for the authenticated user
const startOrResumeCheckoutHandler = catchAsync(async (req, res) => {
  const authenticatedId = req.user?.id;
  const userId = Array.isArray(authenticatedId)
    ? authenticatedId[0]
    : authenticatedId;

  if (!userId) {
    throw new AppError(
      StatusCodes.UNAUTHORIZED,
      "Authentication is required.",
    );
  }

  const packageId = req.body?.packageId;

  if (typeof packageId !== "string" || !packageId.trim()) {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "A package ID is required.",
    );
  }

  const result = await startOrResumeCheckout(
    String(userId),
    packageId.trim(),
  );

  sendResponse(res, {
    statusCode: StatusCodes.OK,
    success: true,
    message: "Checkout status retrieved successfully.",
    data: result,
  });
});


// Cancel subscription for the authenticated user
const cancelSubscription = catchAsync(async (req, res) => {
     sendResponse(res, {
          statusCode: StatusCodes.NOT_IMPLEMENTED,
          success: false,
          message: 'Cancel subscription is not implemented',
          data: null,
     });
});
// create checkout session
// const createCheckoutSession = catchAsync(async (req, res) => {
//      const { id }: any = req.user;
//      const packageId = req.params.id;
//      const result = await SubscriptionService.createSubscriptionCheckoutSession(id, packageId);

//      sendResponse(res, {
//           statusCode: StatusCodes.OK,
//           success: true,
//           message: 'Create checkout session successfully',
//           data: {
//                sessionId: result.sessionId,
//                url: result.url,
//           },
//      });
// });


// const createCheckoutSession = catchAsync(async (req, res) => {
//   const { id }: any = req.user;
//   const { packageId } = req.body;

//   if (!packageId) {
//     throw new AppError(StatusCodes.BAD_REQUEST, "Package ID is required");
//   }

//   const result = await SubscriptionService.createSubscriptionCheckoutSession(
//     String(id),
//     String(packageId)
//   );

//   sendResponse(res, {
//     statusCode: StatusCodes.OK,
//     success: true,
//     message: "Create checkout session successfully",
//     data: {
//       sessionId: result.sessionId,
//       url: result.url,
//     },
//   });
// });





// update subscriptions
const updateSubscription = catchAsync(async (req, res) => {
  const authenticatedId = req.user?.id;

  const userId = Array.isArray(authenticatedId)
    ? authenticatedId[0]
    : authenticatedId;

  if (!userId) {
    throw new AppError(
      StatusCodes.UNAUTHORIZED,
      "Authentication is required.",
    );
  }

  const packageId = Array.isArray(req.params.id)
    ? req.params.id[0]
    : req.params.id;

  if (!packageId) {
    throw new AppError(
      StatusCodes.BAD_REQUEST,
      "A package ID is required.",
    );
  }

  const result = await changeSubscriptionPlan(
    String(userId),
    packageId,
  );

  sendResponse(res, {
    statusCode: StatusCodes.OK,
    success: true,
    message: "Plan-change confirmation ready.",
    data: result,
  });
});




const orderCancel = catchAsync(async (req, res) => {
    const sessionId = req.query.session_id as string || 'N/A';
    res.render('cancel', { sessionId });  // ✅ sessionId pass করো
});



// Controller for Stripe checkout success
export const checkoutSuccessController = catchAsync(async (req, res ) => {
    const sessionId = req.query.session_id as string;
//     const userId = req.user?.id;

    if (!sessionId) {
        throw new AppError(StatusCodes.BAD_REQUEST, 'Session ID is required');
    }

    // Save subscription in DB   userId
    const subscription = await saveSubscriptionToDB(sessionId);
  
     res.status(StatusCodes.OK).json({
      success: true,
      message: "Subscription verified successfully.",
      data: subscription,
    });
});






 const monthlyEarningsStats = catchAsync(async (req, res) => {
          const year = Number(req.query.year) || new Date().getFullYear();

          const result =
               await SubscriptionService.getMonthlyEarningsStatsFromDB(year);

          sendResponse(res, {
               statusCode: StatusCodes.OK,
               success: true,
               message: 'Monthly earnings stats retrieved successfully',
               data: result,
          });
     }
);


export const getStripeMonthlyRevenueController = catchAsync(
  async (_req: Request, res: Response) => {
    const result = await SubscriptionService.getStripeMonthlyRevenue();

    sendResponse(res, {
      statusCode: StatusCodes.OK,
      success: true,
      message: "Stripe monthly revenue retrieved successfully",
      data: result,
    });
  }
);



export const getMonthlyRevenueController = catchAsync(async (_req, res) => {
  const revenueData = await getMonthlyRevenueService();

  sendResponse(res, {
    statusCode: StatusCodes.OK,
    success: true,
    message: "Monthly revenue fetched successfully",
    data: revenueData,
  });
});


const createBillingPortalSession = catchAsync(async (req, res) => {
  const userId = Array.isArray(req.user?.id)
    ? req.user.id[0]
    : req.user?.id;

  if (!userId) {
    throw new AppError(StatusCodes.UNAUTHORIZED, "User not found");
  }

  const result = await SubscriptionService.createBillingPortalSession(
    String(userId)
  );

  sendResponse(res, {
    statusCode: StatusCodes.OK,
    success: true,
    message: "Billing portal session created successfully",
    data: {
      url: result.url,
    },
  });
});


export const getSalesSummaryController = catchAsync(
  async (req: Request, res: Response) => {
    const result = await SubscriptionService.getSalesSummary();

    sendResponse(res, {
      statusCode: StatusCodes.OK,
      success: true,
      message: "Sales summary retrieved successfully",
      data: result,
    });
  }
);


export const getStripeSalesSummaryController = catchAsync(
  async (_req: Request, res: Response) => {
    const result = await SubscriptionService.getStripeSalesSummary();

    sendResponse(res, {
      statusCode: StatusCodes.OK,
      success: true,
      message: "Stripe sales summary retrieved successfully",
      data: result,
    });
  }
);


export const stripeWebhookHandler = catchAsync( async (req, res) => {
  const sig = req.headers["stripe-signature"] as string | undefined;


  if (!sig) {
    return sendResponse(res, {
      statusCode: StatusCodes.BAD_REQUEST,
      success: false,
      message: "Missing Stripe signature",
      data: null,
    });
  }

  let event: Stripe.Event;

  try {
    event = Stripe.webhooks.constructEvent(
      req.body,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET!
    );
  } catch (err) {
    console.error("Webhook signature verification failed:", err);
    return sendResponse(res, {
      statusCode: StatusCodes.BAD_REQUEST,
      success: false,
      message: "Webhook signature verification failed",
      data: null,
    });
  }

  try {
    let responseData;

    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;

        if (session.mode !== "subscription") {
          responseData = {
            statusCode: StatusCodes.OK,
            success: true,
            message: "Non-subscription Checkout Session ignored",
            data: null,
          };
          break;
        }

        const subscription =
          await SubscriptionService.saveSubscriptionToDBFromPaymentLink(session);

        responseData = {
          statusCode: StatusCodes.OK,
          success: true,
          message: "Checkout session completed and subscription synchronized",
          data: subscription,
        };
        break;
      }
      case "invoice.paid": {
        responseData = await SubscriptionService.handleInvoicePaid(
          event.data.object as Stripe.Invoice,
        );
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const eventSubscription =
          event.data.object as Stripe.Subscription;

        const subscription =
          await SubscriptionService.syncSubscriptionById(
            eventSubscription.id,
          );

        responseData = {
          statusCode: StatusCodes.OK,
          success: true,
          message: "Subscription state synchronized",
          data: subscription,
        };

        break;
      }
      case "invoice.payment_failed": {
        responseData = await SubscriptionService.handlePaymentFailed(
          event.data.object as Stripe.Invoice,
        );
        break;
      }

      default: {
        responseData = {
          statusCode: StatusCodes.OK,
          success: true,
          message: `Unhandled event type ${event.type}`,
          data: null,
        };
      }
    }

    // Webhook events return different payload shapes (subscription documents,
    // payment-failure summaries, or null), so do not let one event narrow the
    // response data type for all webhook branches.
    return sendResponse(res, responseData as any);
  } catch (err: any) {
    console.error("Webhook handler error:", err);
    return sendResponse(res, {
      statusCode: StatusCodes.INTERNAL_SERVER_ERROR,
      success: false,
      message: err.message || "Internal Server Error",
      data: null,
    });
  }
});




export const requestDeactivation = catchAsync(async (req, res) => {
  const authenticatedId = req.user?.id;

  const userId = Array.isArray(authenticatedId)
    ? authenticatedId[0]
    : authenticatedId;

  if (!userId) {
    throw new AppError(
      StatusCodes.UNAUTHORIZED,
      "Authentication is required.",
    );
  }

  const result =
    await requestSelfDeactivation(userId);

  return sendResponse(res, {
    statusCode: StatusCodes.OK,
    success: true,
    message: result.deactivated
      ? "Your account has been deactivated."
      : "Subscription renewal has been cancelled. Your account will be deactivated at the end of your current billing period.",
    data: result,
  });
});




export const SubscriptionController = {
     subscriptions,
     subscriptionDetails,
    //  createCheckoutSession,
     updateSubscription,
     cancelSubscription,
     getMonthlyRevenueController,
     getSalesSummaryController,
     // orderSuccess,
     orderCancel,
    monthlyEarningsStats,
    getStripeSalesSummaryController,
    createBillingPortalSession,
    stripeWebhookHandler,
    checkoutSuccessController,
    requestDeactivation,
    startOrResumeCheckoutHandler,
  
};
