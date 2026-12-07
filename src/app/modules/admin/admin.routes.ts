import { Router } from "express";
import { auth, isAdmin, isAdminOrSuperAdmin, isSuperAdmin, verificationLimiter } from '../../middleware/auth.middleware';
import {
  changeAccountStatus,
  createAccountStatusRequest,
  listAccountStatusRequests,
  reviewAccountStatusRequest,
} from "./accountStatus.controller";
import { inviteAdminController, acceptInviteController, revokeAdminInviteController, listPendingAdminInvitesController } from "./adminInvite.controller";
import { getDeactivations } from "../auth/user.controller";


const router = Router();


// account status request routes
router.post("/users/:id/account-status-requests", auth, isAdmin, createAccountStatusRequest);

// GET all account status requests
router.get("/account-status-requests", auth, isAdminOrSuperAdmin, listAccountStatusRequests);

// PATCH update account status for a user
router.patch("/users/:id/account-status", auth, isSuperAdmin, changeAccountStatus);

// PATCH review an account status request
router.patch("/account-status-requests/:requestId/review", auth, isSuperAdmin, reviewAccountStatusRequest);

// admin revoke invite route
router.delete("/admin/invite/:id", auth, isSuperAdmin, revokeAdminInviteController);

// admin list pending invites route
router.get("/admin/invites", auth, isSuperAdmin, listPendingAdminInvitesController);

// admin invite routes
router.post("/admin/invite", auth, isSuperAdmin, inviteAdminController);

// admin accept invite route
router.post("/admin/accept-invite", verificationLimiter, acceptInviteController);

// Get deactivations with filtering and pagination
router.get("/admin/deactivations", auth, isAdminOrSuperAdmin, getDeactivations);


export const AdminRouter = router;