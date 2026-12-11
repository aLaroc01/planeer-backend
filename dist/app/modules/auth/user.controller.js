"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminUpdateUser = exports.getSystemPerformance = exports.adminLoginController = exports.getUsersWhoSetMyProxy = exports.getUsersWhoAddedMeAsProxyController = exports.getAllUserDataController = exports.getAllOwnUserDataController = exports.UserAnalysisController = exports.getCounts = exports.adminSendPasswordReset = exports.getNewUsersLast10Days = exports.UserList = exports.forgetPassword = exports.codeverify = exports.AdminEmail = exports.getDeactivations = exports.getAllProxysetController = exports.ProxysetController = exports.searchUsersController = exports.GetAllProfile = exports.adminDeleteUser = exports.userSelfUpdate = exports.GetProfileData = exports.getAccountStatus = exports.forgotPasswordController = exports.loginUser = exports.registerUser = void 0;
const user_service_1 = require("./user.service");
const user_interface_1 = require("./user.interface");
const subscriptions_service_1 = require("../subscriptions-information/subscriptions.service");
const user_model_1 = require("./user.model");
const profile_model_1 = require("../Profile-Information/profile.model");
const successLogger_1 = require("../../../helpers/successLogger");
const logger_1 = __importDefault(require("../../../helpers/logger"));
const errorCounter_1 = require("../../../helpers/errorCounter");
const http_status_codes_1 = require("http-status-codes");
const catchAsync_1 = __importDefault(require("../../../shared/catchAsync"));
// User registration controller
const registerUser = async (req, res, next) => {
    try {
        const user = await (0, user_service_1.existingUser)(req.body);
        let verificationEmailSent = true;
        try {
            await (0, user_service_1.sendVerificationEmail)(user);
        }
        catch (error) {
            verificationEmailSent = false;
            console.error("Verification email failed", { userId: user._id.toString() });
        }
        (0, successLogger_1.logSuccess)(req, "User registered successfully", { userId: user._id.toString() });
        return res.status(201).json({
            success: true,
            message: "Account created. Check your email to confirm your address.",
            statusCode: 201,
            data: {
                _id: user._id.toString(),
                email: user.email,
                accountStatus: user.accountStatus,
                verificationEmailSent,
            },
            meta: null,
        });
    }
    catch (error) {
        next(error);
    }
};
exports.registerUser = registerUser;
// User login controller
const loginUser = async (req, res, next) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({ message: "Email and password are required" });
        }
        const { user, token } = await (0, user_service_1.LoginInUser)(email, password);
        // 🔹 Success log
        (0, successLogger_1.logSuccess)(req, "User logged in successful", { userId: user._id.toString(), email: user.email });
        return res.status(200).json({ success: true, message: "User logged in successfully", statusCode: 200, data: { _id: user._id.toString(), phoneNumber: user.phoneNumber, email: user.email, role: user.role, token: token },
            meta: null
        });
    }
    catch (error) {
        next(error);
    }
};
exports.loginUser = loginUser;
// send forgot password controller
const forgotPasswordController = async (req, res, next) => {
    const email = req.body?.email;
    if (typeof email !== "string" || !email.trim()) {
        return res.status(400).json({
            success: false,
            message: "Email is required",
        });
    }
    const normalizedEmail = email.trim().toLowerCase();
    try {
        const result = await (0, user_service_1.sendForgotPasswordEmail)(normalizedEmail);
        return res.status(200).json({
            success: true,
            message: result.message,
        });
    }
    catch (error) {
        // Pass service/database/email errors to the existing error handler.
        return next(error);
    }
};
exports.forgotPasswordController = forgotPasswordController;
// Get the account status of the currently logged-in user
const getAccountStatus = async (req, res, next) => {
    try {
        const userId = req.user?._id;
        if (!userId) {
            res.status(401).json({
                success: false,
                message: "Unauthorized",
            });
            return;
        }
        const user = await user_model_1.User.findById(userId)
            .select("role accountStatus planStatus " +
            "planStatusChangedAt archiveExpiresAt")
            .lean();
        if (!user) {
            res.status(404).json({
                success: false,
                message: "User not found",
            });
            return;
        }
        const planStatus = user.planStatus ?? user_interface_1.PlanStatus.ACTIVE;
        const subscriptionActive = await (0, subscriptions_service_1.checkActiveSubscription)(userId);
        const planRestricted = planStatus === user_interface_1.PlanStatus.FROZEN ||
            planStatus === user_interface_1.PlanStatus.ARCHIVED;
        res.status(200).json({
            success: true,
            message: "Account status retrieved.",
            data: {
                role: user.role,
                // Administrative/verification status:
                accountStatus: user.accountStatus,
                // Grantor plan lifecycle:
                planStatus,
                planRestricted,
                planStatusChangedAt: user.planStatusChangedAt ?? null,
                archiveExpiresAt: user.archiveExpiresAt ?? null,
                // Eligibility, not yet a role-based restriction:
                subscriptionActive,
            },
        });
    }
    catch (error) {
        return next(error);
    }
};
exports.getAccountStatus = getAccountStatus;
// Get the profile data of the currently logged-in user
const GetProfileData = async (req, res, next) => {
    let result = await (0, user_service_1.getprofileService)(req);
    // 🔹 Success log
    (0, successLogger_1.logSuccess)(req, "Fetched user profile");
    res.json(result);
};
exports.GetProfileData = GetProfileData;
// User updates their own profile
const userSelfUpdate = async (req, res) => {
    const result = await (0, user_service_1.userSelfUpdateService)(req);
    if (result?.status === "success") {
        (0, successLogger_1.logSuccess)(req, "User updated own profile", {
            userId: req.user?.id,
        });
    }
    res.json(result);
};
exports.userSelfUpdate = userSelfUpdate;
// Admin deletes a user by ID
const adminDeleteUser = async (req, res) => {
    const result = await (0, user_service_1.adminDeleteUserService)(req);
    if (result.status === "success") {
        (0, successLogger_1.logSuccess)(req, "Admin deleted a user", {
            adminId: req.user?.id,
            deletedUserId: req.params.id,
        });
    }
    res.json(result);
};
exports.adminDeleteUser = adminDeleteUser;
// Get the profile data of all users
const GetAllProfile = async (req, res) => {
    let result = await (0, user_service_1.getallUsers)();
    res.json(result);
};
exports.GetAllProfile = GetAllProfile;
// Admin updates a user's profile
const searchUsersController = async (req, res, next) => {
    const searchTerm = req.query.searchTerm;
    if (!searchTerm || typeof searchTerm !== "string") {
        return res.status(400).json({ message: "Search term is required and must be a string" });
    }
    try {
        const users = await (0, user_service_1.searchUsersService)(searchTerm);
        if (!users || users.length === 0) {
            return res.status(404).json({ message: "No users found" });
        }
        // 🔹 Success log
        (0, successLogger_1.logSuccess)(req, "Search users successfully", { searchTerm, count: users.length });
        return res.status(200).json({
            status: "success",
            message: "Search results successfully fetched",
            data: users,
        });
    }
    catch (error) {
        return res.status(500).json({ status: "failed", data: error });
    }
};
exports.searchUsersController = searchUsersController;
// Admin sets a proxy for a user
const ProxysetController = async (req, res) => {
    const result = await (0, user_service_1.ProxysetService)(req);
    (0, successLogger_1.logSuccess)(req, "Proxy set fetched successfully");
    return res.json(result);
};
exports.ProxysetController = ProxysetController;
// export const getAllProxysetController = async (req: Request, res: Response) => {
//   const { id } = req.params; 
//   const result = await getProxysetData(id);
//   logSuccess(req, "User updated successfully", { userId: req.user?.id || req.params.id });
//   return res.json(result);
// };
// Admin retrieves all proxy settings for a user
const getAllProxysetController = async (req, res) => {
    // ✅ Convert id safely
    const idStr = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const result = await (0, user_service_1.getProxysetData)(idStr);
    (0, successLogger_1.logSuccess)(req, "User updated successfully", { userId: req.user?.id ?? idStr });
    return res.json(result);
};
exports.getAllProxysetController = getAllProxysetController;
// Controller to get deactivations with filtering and pagination
exports.getDeactivations = (0, catchAsync_1.default)(async (req, res) => {
    const result = await (0, user_service_1.getDeactivationsService)({
        state: req.query.state,
        pageNo: Number(req.query.pageNo),
        perPage: Number(req.query.perPage),
        search: req.query.search,
    });
    res.status(http_status_codes_1.StatusCodes.OK).json({
        success: true,
        message: "Deactivations retrieved successfully",
        data: result,
    });
});
// export const alldatapercentage = async (req: Request, res: Response) => {
//   try {
//     const { userId } = req.params;
//     const userProfile = await getUserFullProfileService(userId);
//     // 🔹 Success log
//     logSuccess(req, "Fetched full user profile", { userId });
//     if (!userProfile) {
//       return res.status(404).json({
//         success: false,
//         message: "User not found",
//       });
//     }
//     return res.status(200).json({
//       success: true,
//       data: userProfile,
//     });
//   } catch (error) {
//     console.error("Error fetching user profile:", error);
//     return res.status(500).json({
//       success: false,
//       message: "Internal Server Error",
//     });
//   }
// };
// export const alldatapercentage = async (req: Request, res: Response) => {
//   try {
//     // ✅ Handle string | string[] safely
//     const userId: string = Array.isArray(req.params.userId)
//       ? req.params.userId[0]
//       : req.params.userId;
//     const userProfile = await getUserFullProfileService(userId);
//     // 🔹 Success log
//     logSuccess(req, "Fetched full user profile", { userId });
//     if (!userProfile) {
//       return res.status(404).json({
//         success: false,
//         message: "User not found",
//       });
//     }
//     return res.status(200).json({
//       success: true,
//       data: userProfile,
//     });
//   } catch (error) {
//     console.error("Error fetching user profile:", error);
//     return res.status(500).json({
//       success: false,
//       message: "Internal Server Error",
//     });
//   }
// };
// Example: Admin Email
const AdminEmail = async (req, res, next) => {
    try {
        const result = await (0, user_service_1.adminEmailService)(req);
        (0, successLogger_1.logSuccess)(req, "Admin email fetched");
        res.json(result);
    }
    catch (error) {
        next(error);
    }
};
exports.AdminEmail = AdminEmail;
// User verifies an OTP code
const codeverify = async (req, res, next) => {
    try {
        const { email, otp } = req.body ?? {};
        if (typeof email !== "string" || !email.trim()) {
            return res.status(400).json({
                status: "failed",
                success: false,
                message: "Email is required",
            });
        }
        if (typeof otp !== "string" && typeof otp !== "number") {
            return res.status(400).json({
                status: "failed",
                success: false,
                message: "A 6-digit verification code is required",
            });
        }
        const normalizedEmail = email.trim().toLowerCase();
        const normalizedOtp = String(otp).trim();
        if (!/^\d{6}$/.test(normalizedOtp)) {
            return res.status(400).json({
                status: "failed",
                success: false,
                message: "Please enter a valid 6-digit verification code",
            });
        }
        const result = await (0, user_service_1.codeVerification)(normalizedEmail, normalizedOtp);
        (0, successLogger_1.logSuccess)(req, "OTP code verified", {
            email: normalizedEmail,
        });
        return res.status(200).json({
            status: "success",
            success: true,
            message: result.message,
        });
    }
    catch (error) {
        next(error);
    }
};
exports.codeverify = codeverify;
// User resets their password
const forgetPassword = async (req, res, next) => {
    try {
        const { email, otp, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({ message: "Email and new password are required" });
        }
        // If OTP is "0" or not provided, skip verification
        if (otp !== "0" && otp) {
            const result = await (0, user_service_1.codeVerification)(email, otp);
            if (result.message !== "Code verified successfully") {
                return res.status(400).json({ message: result.message });
            }
        }
        await (0, user_service_1.updatePassword)(email, password);
        (0, successLogger_1.logSuccess)(req, "User password updated", { email });
        return res.json({ status: "success", message: "Password updated successfully" });
    }
    catch (error) {
        next(error);
    }
};
exports.forgetPassword = forgetPassword;
// Admin retrieves a list of users with pagination and search functionality
const UserList = async (req, res) => {
    try {
        const pageNo = Number(req.query.pageNo) || 1;
        const perPage = Number(req.query.perPage) || 10;
        const searchKeyword = req.query.searchKeyword || "";
        const matchStage = req.user?.role === user_interface_1.Role.ADMIN
            ? { role: { $ne: user_interface_1.Role.SUPER_ADMIN } }
            : {};
        let addFieldsStage = {};
        if (searchKeyword && searchKeyword !== "0") {
            const regex = new RegExp(searchKeyword, "i");
            addFieldsStage = {
                isMatched: {
                    $cond: [
                        {
                            $or: [
                                { $regexMatch: { input: "$firstName", regex } },
                                { $regexMatch: { input: "$lastName", regex } },
                                { $regexMatch: { input: "$email", regex } },
                                { $regexMatch: { input: "$phoneNumber", regex } },
                                { $regexMatch: { input: "$company", regex } },
                            ],
                        },
                        1,
                        0,
                    ],
                },
            };
        }
        else {
            addFieldsStage = { isMatched: 0 };
        }
        const total = await user_model_1.User.countDocuments(matchStage);
        const users = await user_model_1.User.aggregate([
            { $match: matchStage },
            { $addFields: addFieldsStage },
            { $sort: { isMatched: -1, createdAt: -1 } },
            { $skip: (pageNo - 1) * perPage },
            { $limit: perPage },
            // Retrieve the profile linked to this user.
            {
                $lookup: {
                    from: profile_model_1.ProfileModel.collection.name,
                    localField: "_id",
                    foreignField: "userID",
                    as: "profile",
                },
            },
            // Preserve users who do not have a profile yet.
            {
                $unwind: {
                    path: "$profile",
                    preserveNullAndEmptyArrays: true,
                },
            },
            // Return only the fields needed by the dashboard.
            {
                $project: {
                    _id: 1,
                    firstName: {
                        $ifNull: ["$profile.firstName", ""],
                    },
                    lastName: {
                        $ifNull: ["$profile.lastName", ""],
                    },
                    email: 1,
                    phoneNumber: 1,
                    role: 1,
                    accountStatus: 1,
                    planStatus: 1,
                    createdAt: 1,
                },
            },
        ]);
        res.status(200).json({
            status: "success",
            data: {
                total,
                rows: users,
                currentPage: pageNo,
                perPage,
                totalPages: Math.ceil(total / perPage),
            },
        });
    }
    catch (err) {
        res.status(500).json({
            status: "error",
            message: err.message,
        });
    }
};
exports.UserList = UserList;
// Get the count of new users in the last 10 days
const getNewUsersLast10Days = async (req, res) => {
    try {
        const newUserCount = await (0, user_service_1.getNewUsersLast10DaysService)();
        return res.status(200).json({
            success: true,
            message: "Last 10 days new user count fetched successfully",
            count: newUserCount,
        });
    }
    catch (error) {
        console.error("Error counting last 10 days users:", error);
        return res.status(500).json({
            success: false,
            message: "Server error while counting last 10 days users",
        });
    }
};
exports.getNewUsersLast10Days = getNewUsersLast10Days;
// // Admin updates a user's profile
const adminSendPasswordReset = async (req, res, next) => {
    try {
        const result = await (0, user_service_1.adminSendPasswordResetService)(req);
        res.status(result.statusCode).json(result);
    }
    catch (error) {
        next(error);
    }
};
exports.adminSendPasswordReset = adminSendPasswordReset;
// Get various counts related to users and other entities
const getCounts = async (req, res) => {
    try {
        const result = await (0, user_service_1.getCountsService)(req);
        if (result.status) {
            res.status(200).json({ status: "success", data: result.data });
        }
        else {
            res.status(500).json({ status: "error", message: "Failed to fetch counts", error: result.data });
        }
    }
    catch (err) {
        res.status(500).json({ status: "error", message: err.message });
    }
};
exports.getCounts = getCounts;
// User analysis controller
class UserAnalysisController {
    static async getAnalysis(req, res) {
        try {
            const daily = await user_service_1.UserAnalysisService.getDailyAnalysis();
            const monthly = await user_service_1.UserAnalysisService.getMonthlyAnalysis();
            const yearly = await user_service_1.UserAnalysisService.getYearlyAnalysis();
            res.json({
                success: true,
                daily,
                monthly,
                yearly
            });
        }
        catch (error) {
            console.error(error);
            res.status(500).json({ success: false, message: "Server error" });
        }
    }
}
exports.UserAnalysisController = UserAnalysisController;
//proxysetId  data 
// export const getAllOwnUserDataController = async (req: Request, res: Response) => {
//   try {
//     const loggedInUserId = req.user?.id;
//     const data = await getAllOwnUserDataService(loggedInUserId);
//     res.status(200).json({
//       success: true,
//       data
//     });
//   } catch (error: any) {
//     if (error.message === "USER_NOT_FOUND") {
//       return res.status(404).json({ success: false, message: "User not found" });
//     }
//     res.status(500).json({ success: false, message: "Server error" });
//   }
// };
// Get all data for the logged-in user
const getAllOwnUserDataController = async (req, res) => {
    try {
        // ✅ Handle string | string[] safely
        const loggedInUserId = Array.isArray(req.user?.id)
            ? req.user?.id[0]
            : req.user?.id || "";
        if (!loggedInUserId) {
            return res.status(400).json({ success: false, message: "Invalid user ID" });
        }
        const data = await (0, user_service_1.getAllOwnUserDataService)(loggedInUserId);
        res.status(200).json({
            success: true,
            data
        });
    }
    catch (error) {
        if (error.message === "USER_NOT_FOUND") {
            return res.status(404).json({ success: false, message: "User not found" });
        }
        res.status(500).json({ success: false, message: "Server error" });
    }
};
exports.getAllOwnUserDataController = getAllOwnUserDataController;
// Get all data for a specific user by admin
const getAllUserDataController = async (req, res) => {
    try {
        const { userId } = req.params;
        const loggedInUserId = req.user?.id;
        // 🔒 userId validation
        if (!userId || Array.isArray(userId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid user id"
            });
        }
        // 🔒 logged in user check
        if (!loggedInUserId) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized"
            });
        }
        const data = await (0, user_service_1.getAllUserDataService)(userId, loggedInUserId);
        return res.status(200).json({
            success: true,
            data
        });
    }
    catch (error) {
        if (error.message === "ACCESS_DENIED") {
            return res.status(403).json({
                success: false,
                message: "Access denied"
            });
        }
        if (error.message === "USER_NOT_FOUND") {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }
        return res.status(500).json({
            success: false,
            message: "Server error"
        });
    }
};
exports.getAllUserDataController = getAllUserDataController;
// export const getAllUserDataController = async (req: Request, res: Response) => {
//   try {
//     const requestedUserId = req.params.userId;
//     const loggedInUserId = req.user?.id; 
//     const data = await getAllUserDataService(requestedUserId, loggedInUserId);
//     res.status(200).json({
//       success: true,
//       data
//     });
//   } catch (error: any) {
//     if (error.message === "ACCESS_DENIED") {
//       return res.status(403).json({ success: false, message: "Access denied" });
//     }
//     if (error.message === "USER_NOT_FOUND") {
//       return res.status(404).json({ success: false, message: "User not found" });
//     }
//     res.status(500).json({ success: false, message: "Server error" });
//   }
// };
// Get users who added the logged-in user as a proxy
const getUsersWhoAddedMeAsProxyController = async (req, res) => {
    try {
        const myUserId = req.user?.id;
        if (!myUserId) {
            res.status(401).json({
                success: false,
                message: "Unauthorized"
            });
            return;
        }
        const users = await (0, user_service_1.getUsersWhoAddedMeAsProxyService)(myUserId);
        res.status(200).json({
            success: true,
            count: users.length,
            data: users
        });
    }
    catch (error) {
        res.status(500).json({
            success: false,
            message: "Server error"
        });
    }
};
exports.getUsersWhoAddedMeAsProxyController = getUsersWhoAddedMeAsProxyController;
// Get users for whom the logged-in user has set as a proxy
const getUsersWhoSetMyProxy = async (req, res) => {
    try {
        const myUserId = req.user?.id;
        if (!myUserId) {
            res.status(401).json({
                status: "error",
                message: "Unauthorized"
            });
            return;
        }
        const result = await (0, user_service_1.getUsersWhoSetMyProxyService)(myUserId);
        if (!result.status) {
            res.status(500).json({
                status: "error",
                message: "Failed to fetch users"
            });
            return;
        }
        res.status(200).json({
            status: "success",
            total: result.data.length,
            data: result.data
        });
        // এখানে আর return করা হয়নি → void safe
    }
    catch (err) {
        res.status(500).json({
            status: "error",
            message: err.message
        });
    }
};
exports.getUsersWhoSetMyProxy = getUsersWhoSetMyProxy;
// Admin login controller
const adminLoginController = async (req, res, next) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required",
            });
        }
        const { user, token } = await (0, user_service_1.adminLoginService)(email, password);
        (0, successLogger_1.logSuccess)(req, "Admin logged in successfully", { userId: user._id, email });
        return res.status(200).json({
            success: true,
            message: "Admin logged in successfully",
            statusCode: 200,
            data: {
                _id: user._id,
                email: user.email,
                phoneNumber: user.phoneNumber,
                role: user.role,
                token,
            },
            meta: null,
        });
    }
    catch (error) {
        next(error);
    }
};
exports.adminLoginController = adminLoginController;
// Get system performance metrics
const getSystemPerformance = async (req, res, next) => {
    try {
        const memoryUsage = process.memoryUsage(); // memory info
        const uptime = process.uptime(); // seconds
        const cpuUsage = process.cpuUsage(); // microseconds
        const performanceData = {
            memory: {
                rss: memoryUsage.rss,
                heapTotal: memoryUsage.heapTotal,
                heapUsed: memoryUsage.heapUsed,
                external: memoryUsage.external,
            },
            cpu: {
                user: cpuUsage.user,
                system: cpuUsage.system,
            },
            uptime: `${Math.floor(uptime)}s`,
            timestamp: new Date(),
        };
        // 🔹 Success log
        (0, successLogger_1.logSuccess)(req, "System performance fetched successfully", performanceData);
        res.status(200).json({
            status: "success",
            message: "System performance fetched successfully",
            data: performanceData,
            meta: {
                totalErrors: (0, errorCounter_1.getErrorCount)(), // এখন পর্যন্ত কতবার error হয়েছে
                timestamp: new Date(),
            },
        });
    }
    catch (error) {
        (0, errorCounter_1.incrementErrorCount)(); // 🔹 error count বৃদ্ধি
        logger_1.default.error("Error fetching system performance", {
            error: error.message,
            stack: error.stack,
            route: req.originalUrl,
            method: req.method,
        });
        res.status(500).json({
            status: "error",
            message: "Internal Server Error",
            meta: {
                timestamp: new Date(),
                errorStack: process.env.NODE_ENV === "production" ? undefined : error.stack,
            },
        });
    }
};
exports.getSystemPerformance = getSystemPerformance;
// Admin updates a user's profile
const adminUpdateUser = async (req, res) => {
    const result = await (0, user_service_1.adminUpdateUserService)(req);
    if (result?.status === "success") {
        (0, successLogger_1.logSuccess)(req, "Admin updated user data", {
            adminId: req.user?.id,
            updatedUserId: req.params.id,
        });
    }
    res.json(result);
};
exports.adminUpdateUser = adminUpdateUser;
