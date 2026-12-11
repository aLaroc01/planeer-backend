"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AdminRouter = void 0;
const express_1 = require("express");
const auth_middleware_1 = require("../../middleware/auth.middleware");
const accountStatus_controller_1 = require("./accountStatus.controller");
const adminInvite_controller_1 = require("./adminInvite.controller");
const user_controller_1 = require("../auth/user.controller");
const router = (0, express_1.Router)();
// account status request routes
router.post("/users/:id/account-status-requests", auth_middleware_1.auth, auth_middleware_1.isAdmin, accountStatus_controller_1.createAccountStatusRequest);
// GET all account status requests
router.get("/account-status-requests", auth_middleware_1.auth, auth_middleware_1.isAdminOrSuperAdmin, accountStatus_controller_1.listAccountStatusRequests);
// PATCH update account status for a user
router.patch("/users/:id/account-status", auth_middleware_1.auth, auth_middleware_1.isSuperAdmin, accountStatus_controller_1.changeAccountStatus);
// PATCH review an account status request
router.patch("/account-status-requests/:requestId/review", auth_middleware_1.auth, auth_middleware_1.isSuperAdmin, accountStatus_controller_1.reviewAccountStatusRequest);
// admin revoke invite route
router.delete("/admin/invite/:id", auth_middleware_1.auth, auth_middleware_1.isSuperAdmin, adminInvite_controller_1.revokeAdminInviteController);
// admin list pending invites route
router.get("/admin/invites", auth_middleware_1.auth, auth_middleware_1.isSuperAdmin, adminInvite_controller_1.listPendingAdminInvitesController);
// admin invite routes
router.post("/admin/invite", auth_middleware_1.auth, auth_middleware_1.isSuperAdmin, adminInvite_controller_1.inviteAdminController);
// admin accept invite route
router.post("/admin/accept-invite", auth_middleware_1.verificationLimiter, adminInvite_controller_1.acceptInviteController);
// Get deactivations with filtering and pagination
router.get("/admin/deactivations", auth_middleware_1.auth, auth_middleware_1.isAdminOrSuperAdmin, user_controller_1.getDeactivations);
exports.AdminRouter = router;
