import express from "express";
import { adminDeleteUser, AdminEmail, adminLoginController, adminUpdateUser, 
    codeverify, forgetPassword,  getAllOwnUserDataController,  GetAllProfile, 
    getAllProxysetController, getAllUserDataController, getCounts, getNewUsersLast10Days, 
    GetProfileData, getSystemPerformance, getUsersWhoAddedMeAsProxyController, getUsersWhoSetMyProxy, 
    loginUser,  ProxysetController, registerUser, searchUsersController, 
    UserAnalysisController, UserList, userSelfUpdate, getAccountStatus, adminSendPasswordReset, 
    forgotPasswordController,
    getDeactivations, } from "./user.controller";
import { auth, isAdmin, isAdminOrSuperAdmin, isSuperAdmin } from '../../middleware/auth.middleware';





const router = express.Router();

// User Registration 
router.post("/registerUser",registerUser)

// User  Login
router.post("/login",loginUser)

// User ProfileDetails
router.get("/ProfileDetails",auth,GetProfileData)

// User Profile Update
router.put("/ProfileUpdate",auth,userSelfUpdate)

// Get All User Profile
router.get("/GetAllProfile",auth,GetAllProfile)

// GET request route for search
router.get("/search", auth, searchUsersController);

// get account status
router.get("/account-status", auth, getAccountStatus);

// forgot password route
// router.post("/auth/forgot-password", auth, );

// codeverify  routes
router.post("/codeverify",codeverify);

// codeverify  routes
router.post("/auth/forgot-password", forgotPasswordController);

// Account deactivation request
router.post("/account-deactivation-request", auth, adminUpdateUser);

// router.get("/alldata-percentage/:userId",auth, alldatapercentage);








// proxyset user
router.post("/proxyset/:proxysetId",auth,ProxysetController);

router.get("/getAllProxyset/:id",auth,getAllProxysetController);

// GET all user data (HomeAuto + Medical + Financial)
router.get("/proxyset-call-api/:userId", auth, getAllUserDataController);

router.get("/alluser-data", auth, getAllOwnUserDataController);

//all proxyset set user
router.get("/alluser-set-data",auth, getUsersWhoAddedMeAsProxyController);

// GET /api/users/my-proxy-users?userId=...
router.get("/my-proxy-users",auth, getUsersWhoSetMyProxy);







// ADMIN ROUTES
// admin Registration 
router.post("/adminregister",registerUser);

// admin  routes
router.post("/adminlogin",adminLoginController);

// admin  routes
router.post("/AdminEmail",AdminEmail);

// User List with Pagination
// router.get("/pagenationlist/:pageNo/:perPage/:searchKeyword",auth,isAdmin, UserList);

router.get("/pagenationlist", auth, isAdminOrSuperAdmin, UserList);

// New Users in Last 10 Days
router.get("/new-user-last", auth, isAdminOrSuperAdmin, getNewUsersLast10Days);

// send Password Reset Email by Admin
router.post( "/users/admin/:id/send-password-reset", auth, isAdminOrSuperAdmin, adminSendPasswordReset,);

// User Analysis
router.get("/users/analysis", auth, isAdminOrSuperAdmin, UserAnalysisController.getAnalysis);

//count
router.get("/counts-user-report", auth, isAdminOrSuperAdmin, getCounts);

router.delete("/deleteUser/:id", auth, isAdminOrSuperAdmin, adminDeleteUser);

// User Profile Update
router.put("/adminUpdateUser/:id", auth, isAdminOrSuperAdmin,adminUpdateUser)

// system performance api 
router.get("/performance",auth, isAdminOrSuperAdmin, getSystemPerformance);

// Get deactivations with filtering and pagination
router.get("admin/deactivations", auth, isAdminOrSuperAdmin, getDeactivations);







export const userRoutes = router;