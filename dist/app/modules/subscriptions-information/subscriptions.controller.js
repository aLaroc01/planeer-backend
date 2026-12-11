"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SubscriptionController = exports.requestDeactivation = exports.stripeWebhookHandler = exports.getStripeSalesSummaryController = exports.getSalesSummaryController = exports.getMonthlyRevenueController = exports.getStripeMonthlyRevenueController = exports.checkoutSuccessController = void 0;
const catchAsync_1 = __importDefault(require("../../../shared/catchAsync"));
const sendResponse_1 = __importDefault(require("../../../shared/sendResponse"));
const subscriptions_service_1 = require("./subscriptions.service");
const AppError_1 = __importDefault(require("../../../errors/AppError"));
const http_status_codes_1 = require("http-status-codes");
const stripe_1 = __importDefault(require("stripe"));
const subscriptions_model_1 = require("./subscriptions.model");
// import stripe from '../../config/stripe';
const subscriptions = (0, catchAsync_1.default)(async (req, res) => {
    (0, sendResponse_1.default)(res, {
        statusCode: http_status_codes_1.StatusCodes.NOT_IMPLEMENTED,
        success: false,
        message: 'Subscription list retrieval is not implemented',
        data: null,
    });
});
// Get subscription details for the authenticated user
const subscriptionDetails = (0, catchAsync_1.default)(async (req, res) => {
    const authenticatedId = req.user?.id;
    const userId = Array.isArray(authenticatedId)
        ? authenticatedId[0]
        : authenticatedId;
    if (!userId) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.UNAUTHORIZED, "Authentication is required.");
    }
    const subscriptions = await subscriptions_model_1.Subscription.find({ userId })
        .select([
        "status",
        "stripeStatus",
        "currentPeriodEnd",
        "trialEnd",
        "cancelAtPeriodEnd",
        "paymentCollectionPaused",
    ].join(" "))
        .sort({ createdAt: -1 })
        .lean();
    console.log("[subscriptionDetails]", subscriptions.map((s) => ({
        status: s.status,
        stripeStatus: s.stripeStatus,
        currentPeriodEnd: s.currentPeriodEnd,
        trialEnd: s.trialEnd,
    })));
    const now = Date.now();
    const isFutureDate = (value) => {
        if (!value)
            return false;
        const timestamp = new Date(value).getTime();
        return Number.isFinite(timestamp) && timestamp > now;
    };
    const hasActiveSubscription = subscriptions.some((subscription) => {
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
    });
    // Conservative checkout policy:
    // Only records confirmed terminal by Stripe allow a new purchase.
    // Missing/unknown Stripe status requires account review.
    const hasUnresolvedSubscription = subscriptions.some((subscription) => subscription.stripeStatus !== "canceled" &&
        subscription.stripeStatus !== "incomplete_expired");
    const canStartCheckout = !hasActiveSubscription && !hasUnresolvedSubscription;
    (0, sendResponse_1.default)(res, {
        statusCode: http_status_codes_1.StatusCodes.OK,
        success: true,
        message: "Subscription details retrieved successfully.",
        data: {
            hasActiveSubscription,
            canStartCheckout,
            requiresAccountReview: !hasActiveSubscription && !canStartCheckout,
        },
    });
});
// Start or resume checkout for the authenticated user
const startOrResumeCheckoutHandler = (0, catchAsync_1.default)(async (req, res) => {
    const authenticatedId = req.user?.id;
    const userId = Array.isArray(authenticatedId)
        ? authenticatedId[0]
        : authenticatedId;
    if (!userId) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.UNAUTHORIZED, "Authentication is required.");
    }
    const packageId = req.body?.packageId;
    if (typeof packageId !== "string" || !packageId.trim()) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.BAD_REQUEST, "A package ID is required.");
    }
    const result = await (0, subscriptions_service_1.startOrResumeCheckout)(String(userId), packageId.trim());
    (0, sendResponse_1.default)(res, {
        statusCode: http_status_codes_1.StatusCodes.OK,
        success: true,
        message: "Checkout status retrieved successfully.",
        data: result,
    });
});
// Cancel subscription for the authenticated user
const cancelSubscription = (0, catchAsync_1.default)(async (req, res) => {
    (0, sendResponse_1.default)(res, {
        statusCode: http_status_codes_1.StatusCodes.NOT_IMPLEMENTED,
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
const updateSubscription = (0, catchAsync_1.default)(async (req, res) => {
    const authenticatedId = req.user?.id;
    const userId = Array.isArray(authenticatedId)
        ? authenticatedId[0]
        : authenticatedId;
    if (!userId) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.UNAUTHORIZED, "Authentication is required.");
    }
    const packageId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;
    if (!packageId) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.BAD_REQUEST, "A package ID is required.");
    }
    const result = await (0, subscriptions_service_1.changeSubscriptionPlan)(String(userId), packageId);
    (0, sendResponse_1.default)(res, {
        statusCode: http_status_codes_1.StatusCodes.OK,
        success: true,
        message: "Plan-change confirmation ready.",
        data: result,
    });
});
const orderCancel = (0, catchAsync_1.default)(async (req, res) => {
    const sessionId = req.query.session_id || 'N/A';
    res.render('cancel', { sessionId }); // ✅ sessionId pass করো
});
// Controller for Stripe checkout success
exports.checkoutSuccessController = (0, catchAsync_1.default)(async (req, res) => {
    const sessionId = req.query.session_id;
    //     const userId = req.user?.id;
    if (!sessionId) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.BAD_REQUEST, 'Session ID is required');
    }
    // Save subscription in DB   userId
    const subscription = await (0, subscriptions_service_1.saveSubscriptionToDB)(sessionId);
    res.status(http_status_codes_1.StatusCodes.OK).json({
        success: true,
        message: "Subscription verified successfully.",
        data: subscription,
    });
});
const monthlyEarningsStats = (0, catchAsync_1.default)(async (req, res) => {
    const year = Number(req.query.year) || new Date().getFullYear();
    const result = await subscriptions_service_1.SubscriptionService.getMonthlyEarningsStatsFromDB(year);
    (0, sendResponse_1.default)(res, {
        statusCode: http_status_codes_1.StatusCodes.OK,
        success: true,
        message: 'Monthly earnings stats retrieved successfully',
        data: result,
    });
});
exports.getStripeMonthlyRevenueController = (0, catchAsync_1.default)(async (_req, res) => {
    const result = await subscriptions_service_1.SubscriptionService.getStripeMonthlyRevenue();
    (0, sendResponse_1.default)(res, {
        statusCode: http_status_codes_1.StatusCodes.OK,
        success: true,
        message: "Stripe monthly revenue retrieved successfully",
        data: result,
    });
});
exports.getMonthlyRevenueController = (0, catchAsync_1.default)(async (_req, res) => {
    const revenueData = await (0, subscriptions_service_1.getMonthlyRevenueService)();
    (0, sendResponse_1.default)(res, {
        statusCode: http_status_codes_1.StatusCodes.OK,
        success: true,
        message: "Monthly revenue fetched successfully",
        data: revenueData,
    });
});
const createBillingPortalSession = (0, catchAsync_1.default)(async (req, res) => {
    const userId = Array.isArray(req.user?.id)
        ? req.user.id[0]
        : req.user?.id;
    if (!userId) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.UNAUTHORIZED, "User not found");
    }
    const result = await subscriptions_service_1.SubscriptionService.createBillingPortalSession(String(userId));
    (0, sendResponse_1.default)(res, {
        statusCode: http_status_codes_1.StatusCodes.OK,
        success: true,
        message: "Billing portal session created successfully",
        data: {
            url: result.url,
        },
    });
});
exports.getSalesSummaryController = (0, catchAsync_1.default)(async (req, res) => {
    const result = await subscriptions_service_1.SubscriptionService.getSalesSummary();
    (0, sendResponse_1.default)(res, {
        statusCode: http_status_codes_1.StatusCodes.OK,
        success: true,
        message: "Sales summary retrieved successfully",
        data: result,
    });
});
exports.getStripeSalesSummaryController = (0, catchAsync_1.default)(async (_req, res) => {
    const result = await subscriptions_service_1.SubscriptionService.getStripeSalesSummary();
    (0, sendResponse_1.default)(res, {
        statusCode: http_status_codes_1.StatusCodes.OK,
        success: true,
        message: "Stripe sales summary retrieved successfully",
        data: result,
    });
});
exports.stripeWebhookHandler = (0, catchAsync_1.default)(async (req, res) => {
    const sig = req.headers["stripe-signature"];
    if (!sig) {
        return (0, sendResponse_1.default)(res, {
            statusCode: http_status_codes_1.StatusCodes.BAD_REQUEST,
            success: false,
            message: "Missing Stripe signature",
            data: null,
        });
    }
    let event;
    try {
        event = stripe_1.default.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET);
    }
    catch (err) {
        console.error("Webhook signature verification failed:", err);
        return (0, sendResponse_1.default)(res, {
            statusCode: http_status_codes_1.StatusCodes.BAD_REQUEST,
            success: false,
            message: "Webhook signature verification failed",
            data: null,
        });
    }
    try {
        let responseData;
        switch (event.type) {
            case "checkout.session.completed": {
                const session = event.data.object;
                if (session.mode !== "subscription") {
                    responseData = {
                        statusCode: http_status_codes_1.StatusCodes.OK,
                        success: true,
                        message: "Non-subscription Checkout Session ignored",
                        data: null,
                    };
                    break;
                }
                const subscription = await subscriptions_service_1.SubscriptionService.saveSubscriptionToDBFromPaymentLink(session);
                responseData = {
                    statusCode: http_status_codes_1.StatusCodes.OK,
                    success: true,
                    message: "Checkout session completed and subscription synchronized",
                    data: subscription,
                };
                break;
            }
            case "invoice.paid": {
                responseData = await subscriptions_service_1.SubscriptionService.handleInvoicePaid(event.data.object);
                break;
            }
            case "customer.subscription.created":
            case "customer.subscription.updated":
            case "customer.subscription.deleted": {
                const eventSubscription = event.data.object;
                const subscription = await subscriptions_service_1.SubscriptionService.syncSubscriptionById(eventSubscription.id);
                responseData = {
                    statusCode: http_status_codes_1.StatusCodes.OK,
                    success: true,
                    message: "Subscription state synchronized",
                    data: subscription,
                };
                break;
            }
            case "invoice.payment_failed": {
                responseData = await subscriptions_service_1.SubscriptionService.handlePaymentFailed(event.data.object);
                break;
            }
            default: {
                responseData = {
                    statusCode: http_status_codes_1.StatusCodes.OK,
                    success: true,
                    message: `Unhandled event type ${event.type}`,
                    data: null,
                };
            }
        }
        // Webhook events return different payload shapes (subscription documents,
        // payment-failure summaries, or null), so do not let one event narrow the
        // response data type for all webhook branches.
        return (0, sendResponse_1.default)(res, responseData);
    }
    catch (err) {
        console.error("Webhook handler error:", err);
        return (0, sendResponse_1.default)(res, {
            statusCode: http_status_codes_1.StatusCodes.INTERNAL_SERVER_ERROR,
            success: false,
            message: err.message || "Internal Server Error",
            data: null,
        });
    }
});
exports.requestDeactivation = (0, catchAsync_1.default)(async (req, res) => {
    const authenticatedId = req.user?.id;
    const userId = Array.isArray(authenticatedId)
        ? authenticatedId[0]
        : authenticatedId;
    if (!userId) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.UNAUTHORIZED, "Authentication is required.");
    }
    const result = await (0, subscriptions_service_1.requestSelfDeactivation)(userId);
    return (0, sendResponse_1.default)(res, {
        statusCode: http_status_codes_1.StatusCodes.OK,
        success: true,
        message: result.deactivated
            ? "Your account has been deactivated."
            : "Subscription renewal has been cancelled. Your account will be deactivated at the end of your current billing period.",
        data: result,
    });
});
exports.SubscriptionController = {
    subscriptions,
    subscriptionDetails,
    //  createCheckoutSession,
    updateSubscription,
    cancelSubscription,
    getMonthlyRevenueController: exports.getMonthlyRevenueController,
    getSalesSummaryController: exports.getSalesSummaryController,
    // orderSuccess,
    orderCancel,
    monthlyEarningsStats,
    getStripeSalesSummaryController: exports.getStripeSalesSummaryController,
    createBillingPortalSession,
    stripeWebhookHandler: exports.stripeWebhookHandler,
    checkoutSuccessController: exports.checkoutSuccessController,
    requestDeactivation: exports.requestDeactivation,
    startOrResumeCheckoutHandler,
};
