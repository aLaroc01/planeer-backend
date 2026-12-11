"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminLoginService = exports.getUsersWhoSetMyProxyService = exports.UserAnalysisService = exports.getCountsService = exports.getDeactivationsService = exports.adminUpdateUserService = exports.listAccountStatusRequestsService = exports.changeAccountStatusService = exports.reviewAccountStatusRequestService = exports.getNewUsersLast10DaysService = exports.getUserList = exports.updatePassword = exports.codeVerification = exports.verifyProxyOtp = exports.adminSendPasswordResetService = exports.resetPasswordService = exports.verifyOtpService = exports.sendForgotPasswordEmail = exports.adminEmailService = exports.getUsersWhoAddedMeAsProxyService = exports.getAllUserDataService = exports.getAllOwnUserDataService = exports.getUserFullProfileService = exports.getProxysetData = exports.ProxysetService = exports.searchUsersService = exports.getallUsers = exports.createEmptyProfileForSignedInUser = exports.userSelfUpdateService = exports.adminDeleteUserService = exports.getprofileService = exports.LoginInUser = exports.resendVerificationEmail = exports.verifyEmail = exports.sendVerificationEmail = exports.existingUser = exports.createAccountStatusRequestService = exports.AccountStatusWorkflowError = void 0;
// // "use strict";
const user_model_1 = require("./user.model");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const node_crypto_1 = require("node:crypto");
const index_1 = require("../../config/index");
const mongoose_1 = __importStar(require("mongoose"));
const emailHelper_1 = require("../../../helpers/emailHelper");
const report_model_1 = require("../report-Information/report.model");
const financial_model_1 = require("../financial-Information/financial.model");
const medical_model_1 = require("../../modules/medical-Information/medical.model");
const homeauto_model_1 = require("../homeAuto-Information/homeauto.model");
const personal_model_1 = require("../../modules/personal-Information/personal.model");
const profile_model_1 = require("../Profile-Information/profile.model");
const digital_model_1 = require("../digital-Information/digital.model");
const user_interface_1 = require("./user.interface");
const auditLog_model_1 = require("../audit-log/auditLog.model");
const auditLog_interface_1 = require("../audit-log/auditLog.interface");
const mongoose_2 = require("mongoose");
const accountStatusRequest_model_1 = require("../account-status-request/accountStatusRequest.model");
const AppError_1 = __importDefault(require("../../../errors/AppError"));
const http_status_codes_1 = require("http-status-codes");
const accountStatusRequest_interface_1 = require("../account-status-request/accountStatusRequest.interface");
const emailVerification_helper_1 = require("../../../helpers/emailVerification.helper");
class AccountStatusWorkflowError extends Error {
    statusCode;
    constructor(statusCode, message) {
        super(message);
        this.statusCode = statusCode;
        this.name = "AccountStatusWorkflowError";
    }
}
exports.AccountStatusWorkflowError = AccountStatusWorkflowError;
const createAccountStatusRequestService = async (req) => {
    try {
        const actorId = req.user?.id;
        const targetUserId = req.params.id;
        if (!actorId) {
            throw new AccountStatusWorkflowError(401, "Authentication is required.");
        }
        if (typeof targetUserId !== "string" ||
            !(0, mongoose_2.isValidObjectId)(targetUserId)) {
            throw new AccountStatusWorkflowError(400, "A valid user id is required.");
        }
        const requestedStatus = req.body?.requestedStatus;
        const requestableStatuses = [
            user_interface_1.AccountStatus.ACTIVE,
            user_interface_1.AccountStatus.SUSPENDED,
            user_interface_1.AccountStatus.DEACTIVATED,
        ];
        if (typeof requestedStatus !== "string" ||
            !requestableStatuses.includes(requestedStatus)) {
            throw new AccountStatusWorkflowError(400, "Requested status must be ACTIVE, SUSPENDED, or DEACTIVATED.");
        }
        const internalNote = typeof req.body?.internalNote === "string"
            ? req.body.internalNote.trim()
            : "";
        if (internalNote.length < 10 || internalNote.length > 2000) {
            throw new AccountStatusWorkflowError(400, "An internal note between 10 and 2,000 characters is required.");
        }
        const createdRequest = await user_model_1.User.db.transaction(async (session) => {
            // Re-read the actor rather than trusting submitted identity/role.
            const actor = await user_model_1.User.findById(actorId)
                .select("_id role accountStatus")
                .session(session);
            if (!actor ||
                actor.role !== user_interface_1.Role.ADMIN ||
                actor.accountStatus !== user_interface_1.AccountStatus.ACTIVE) {
                throw new AccountStatusWorkflowError(403, "An active admin account is required to submit a request.");
            }
            // Staff accounts are outside this customer-status workflow.
            const target = await user_model_1.User.findOne({
                _id: targetUserId,
                role: { $in: [user_interface_1.Role.USER, user_interface_1.Role.PROXY] },
            })
                .select("_id accountStatus")
                .session(session);
            if (!target) {
                throw new AccountStatusWorkflowError(404, "An eligible user account was not found.");
            }
            if (target.accountStatus === requestedStatus) {
                throw new AccountStatusWorkflowError(409, "The account already has the requested status.");
            }
            const pendingRequest = await accountStatusRequest_model_1.AccountStatusRequest.findOne({
                targetUserId: target._id,
                status: accountStatusRequest_interface_1.AccountStatusRequestStatus.PENDING,
            })
                .select("_id")
                .session(session);
            if (pendingRequest) {
                throw new AccountStatusWorkflowError(409, "This account already has a pending status-change request.");
            }
            const [request] = await accountStatusRequest_model_1.AccountStatusRequest.create([
                {
                    targetUserId: target._id,
                    requestedBy: actor._id,
                    fromStatus: target.accountStatus,
                    requestedStatus,
                    internalNote,
                    status: accountStatusRequest_interface_1.AccountStatusRequestStatus.PENDING,
                },
            ], { session });
            await auditLog_model_1.AuditLog.create([
                {
                    actorId: actor._id,
                    targetUserId: target._id,
                    action: auditLog_interface_1.AuditAction.USER_STATUS_CHANGE_REQUESTED,
                    // No user fields have changed at submission time.
                    changedFields: [],
                    before: {
                        accountStatus: target.accountStatus,
                    },
                    after: {
                        accountStatus: target.accountStatus,
                    },
                    reason: internalNote,
                    statusChangeRequestId: request._id,
                },
            ], { session });
            return request.toObject();
        });
        return {
            status: "success",
            statusCode: 201,
            message: "Account-status request submitted for review.",
            data: createdRequest,
        };
    }
    catch (error) {
        if (error instanceof AccountStatusWorkflowError) {
            return {
                status: "failed",
                statusCode: error.statusCode,
                message: error.message,
            };
        }
        if (typeof error === "object" &&
            error !== null &&
            "code" in error &&
            error.code === 11000) {
            return {
                status: "failed",
                statusCode: 409,
                message: "This account already has a pending status-change request.",
            };
        }
        console.error("Account-status request submission failed:", error);
        return {
            status: "failed",
            statusCode: 500,
            message: "Could not submit the account-status request.",
        };
    }
};
exports.createAccountStatusRequestService = createAccountStatusRequestService;
// Service to handle existing user creation and validation
const existingUser = async (body) => {
    const { phoneNumber, email, password } = body;
    // Check if user already exists
    const user = await user_model_1.User.findOne({ $or: [{ phoneNumber }, { email }] });
    if (user) {
        throw new Error("User already exists");
    }
    const hashedPassword = await bcryptjs_1.default.hash(password, 10);
    // 🔹 Inline percentage calculation
    const FIELDS = [
        "firstName",
        "lastName",
        "dateOfBirth",
        "city",
        "state",
        "company",
        "yearStarted",
        "phoneNumber",
        "imgUrl"
    ];
    const newUser = new user_model_1.User({
        email: body.email,
        phoneNumber: body.phoneNumber,
        yearStarted: body.yearStarted,
        imgUrl: body.imgUrl,
        password: hashedPassword,
        // Clients may choose USER or PROXY only; never admin or staff roles.
        role: body.role === user_interface_1.Role.PROXY ? user_interface_1.Role.PROXY : user_interface_1.Role.USER,
        accountStatus: user_interface_1.AccountStatus.PENDING_VERIFICATION,
    });
    await newUser.save();
    return newUser;
};
exports.existingUser = existingUser;
// Service to handle sending verification emails to users
const sendVerificationEmail = async (user) => {
    const { token, tokenHash, expiresAt } = (0, emailVerification_helper_1.createVerificationToken)();
    await user_model_1.User.updateOne({ _id: user._id }, {
        $set: {
            emailVerificationTokenHash: tokenHash,
            emailVerificationExpiresAt: expiresAt,
            emailVerificationSentAt: new Date(),
        },
    });
    const link = `${index_1.config.frontend_url}/verify-email?token=${token}`;
    await (0, emailHelper_1.SendEmail)(user.email, "Confirm your Planeer email address", `Confirm your email to activate your account: ${link}\n\nThis link expires in 24 hours. If you didn't create an account, ignore this email.`, `<p>Confirm your email to activate your Planeer account.</p>
     <p><a href="${link}">Confirm my email</a></p>
     <p>This link expires in 24 hours. If you didn't create an account, you can ignore this email.</p>`);
};
exports.sendVerificationEmail = sendVerificationEmail;
const verifyEmail = async (token) => {
    if (!/^[a-f0-9]{64}$/.test(token)) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.BAD_REQUEST, "Invalid or expired verification link.");
    }
    // One atomic update: single-use, unexpired, and only for pending accounts.
    const user = await user_model_1.User.findOneAndUpdate({
        emailVerificationTokenHash: (0, emailVerification_helper_1.hashToken)(token),
        emailVerificationExpiresAt: { $gt: new Date() },
        accountStatus: user_interface_1.AccountStatus.PENDING_VERIFICATION,
    }, {
        $set: { accountStatus: user_interface_1.AccountStatus.ACTIVE, emailVerifiedAt: new Date() },
        $unset: {
            emailVerificationTokenHash: "",
            emailVerificationExpiresAt: "",
            emailVerificationSentAt: "",
        },
    }, { new: true });
    if (!user) {
        throw new AppError_1.default(http_status_codes_1.StatusCodes.BAD_REQUEST, "Invalid or expired verification link.");
    }
    return { email: user.email };
};
exports.verifyEmail = verifyEmail;
const resendVerificationEmail = async (email) => {
    const user = await user_model_1.User.findOne({
        email: String(email).trim(),
        accountStatus: user_interface_1.AccountStatus.PENDING_VERIFICATION,
    }).select("+emailVerificationSentAt");
    const sentAt = user?.emailVerificationSentAt?.getTime() ?? 0;
    if (user && Date.now() - sentAt > emailVerification_helper_1.RESEND_COOLDOWN_MS) {
        await (0, exports.sendVerificationEmail)(user);
    }
    // The caller always returns the same generic response.
};
exports.resendVerificationEmail = resendVerificationEmail;
const LoginInUser = async (email, password) => {
    const user = await user_model_1.User.findOne({ email });
    if (!user) {
        throw new Error("Invalid email or password");
    }
    const isMatch = await bcryptjs_1.default.compare(password, user.password);
    if (!isMatch) {
        throw new Error("Invalid email or password");
    }
    const isRestricted = user.accountStatus === user_interface_1.AccountStatus.DEACTIVATED ||
        user.accountStatus === user_interface_1.AccountStatus.SUSPENDED;
    if (!isRestricted) {
        await user_model_1.User.findByIdAndUpdate(user._id, {
            $set: { lastLoginAt: new Date() },
        });
    }
    const jwtSecret = index_1.config.jwt_secret;
    if (typeof jwtSecret !== "string" ||
        !jwtSecret.trim()) {
        throw new Error("JWT signing secret is not configured");
    }
    const token = jsonwebtoken_1.default.sign({
        userId: user._id.toString(),
        role: user.role,
    }, jwtSecret, {
        expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || "15m",
    });
    return {
        user: {
            _id: user._id,
            email: user.email,
            phoneNumber: user.phoneNumber,
            role: user.role,
            accountStatus: user.accountStatus,
            imgUrl: user.imgUrl,
        },
        token,
    };
};
exports.LoginInUser = LoginInUser;
const getprofileService = async (req) => {
    try {
        const authenticatedId = req.user?.id;
        const userId = Array.isArray(authenticatedId)
            ? authenticatedId[0]
            : authenticatedId;
        if (!userId) {
            return {
                status: "failed",
                message: "Authentication is required.",
                data: null,
            };
        }
        const user = await user_model_1.User.findById(userId).select("-password -otp -otpExpiresAt");
        if (!user) {
            return {
                status: "failed",
                message: "User not found.",
                data: null,
            };
        }
        return {
            status: "success",
            message: "User profile retrieved successfully.",
            data: user,
        };
    }
    catch (error) {
        console.error("Profile retrieval failed:", error);
        return {
            status: "failed",
            message: "Could not retrieve your profile.",
            data: null,
        };
    }
};
exports.getprofileService = getprofileService;
const adminDeleteUserService = async (req) => {
    try {
        const adminId = req.user?.id;
        const adminRole = req.user?.role;
        const deleteUserId = req.params.id;
        // 🔐 Auth check
        if (!adminId) {
            return { status: "failed", message: "Unauthorized" };
        }
        // 🔐 Role check
        if (adminRole !== user_interface_1.Role.ADMIN) {
            return {
                status: "failed",
                message: "Only admin can delete users",
            };
        }
        if (!deleteUserId) {
            return {
                status: "failed",
                message: "User id is required",
            };
        }
        // ❌ Admin cannot delete himself
        if (adminId === deleteUserId) {
            return {
                status: "failed",
                message: "Admin cannot delete himself",
            };
        }
        const user = await user_model_1.User.findById(deleteUserId);
        if (!user) {
            return {
                status: "failed",
                message: "User not found",
            };
        }
        await user_model_1.User.deleteOne({ _id: deleteUserId });
        return {
            status: "success",
            message: "User deleted successfully",
        };
    }
    catch (error) {
        return {
            status: "failed",
            message: error.message,
        };
    }
};
exports.adminDeleteUserService = adminDeleteUserService;
const userSelfUpdateService = async (req) => {
    try {
        const userId = req.user?.id;
        if (!userId)
            return { status: "failed", message: "Unauthorized" };
        const updateData = {};
        if (req.body.firstName !== undefined)
            updateData.firstName = req.body.firstName;
        if (req.body.lastName !== undefined)
            updateData.lastName = req.body.lastName;
        if (req.body.dateOfBirth !== undefined)
            updateData.dateOfBirth = req.body.dateOfBirth;
        if (req.body.address !== undefined)
            updateData.address = req.body.address;
        if (req.body.city !== undefined)
            updateData.city = req.body.city;
        if (req.body.state !== undefined)
            updateData.state = req.body.state;
        if (req.body.company !== undefined)
            updateData.company = req.body.company;
        if (req.body.yearStarted !== undefined)
            updateData.yearStarted = req.body.yearStarted;
        if (req.body.email !== undefined)
            updateData.email = req.body.email.toLowerCase();
        if (req.body.phoneNumber !== undefined)
            updateData.phoneNumber = req.body.phoneNumber;
        if (req.body.imgUrl !== undefined)
            updateData.imgUrl = req.body.imgUrl;
        // const uploadedFile = (req as any).file;
        // if (uploadedFile?.path) {
        //   updateData.imgUrl = uploadedFile.path;
        // }
        if (req.body.role !== undefined) {
            delete req.body.role;
        }
        const fields = [
            updateData.firstName,
            updateData.lastName,
            updateData.dateOfBirth,
            updateData.address,
            updateData.city,
            updateData.state,
            updateData.company,
            updateData.yearStarted,
            updateData.phoneNumber,
            updateData.imgUrl,
        ];
        const updatedUser = await user_model_1.User.findByIdAndUpdate(userId, { $set: updateData }, { new: true }).select("-password");
        if (!updatedUser) {
            return { status: "failed", message: "User not found" };
        }
        return {
            status: "success",
            message: "Profile updated successfully",
            data: updatedUser,
        };
    }
    catch (error) {
        return { status: "failed", message: error.message };
    }
};
exports.userSelfUpdateService = userSelfUpdateService;
const createEmptyProfileForSignedInUser = async (req) => {
    try {
        const userId = req.user?.id;
        if (!userId) {
            return { status: "failed", message: "Unauthorized" };
        }
        const user = await user_model_1.User.findById(userId);
        if (!user) {
            return { status: "failed", message: "User not found" };
        }
        const [medicalExists, financialExists, homeAutoExists, digitalExists, personalExists, profileExists] = await Promise.all([
            medical_model_1.MedicalInfoModel.exists({ userID: userId }),
            financial_model_1.FinancialModel.exists({ userID: userId }),
            homeauto_model_1.HomeAutoModel.exists({ userID: userId }),
            digital_model_1.DigitalInfoModel.exists({ userID: userId }),
            personal_model_1.PersonalModel.exists({ userID: userId }),
            profile_model_1.ProfileModel.exists({ userID: userId }),
        ]);
        const createTasks = [];
        if (!medicalExists)
            createTasks.push(medical_model_1.MedicalInfoModel.create({ userID: userId }));
        if (!financialExists)
            createTasks.push(financial_model_1.FinancialModel.create({ userID: userId }));
        if (!homeAutoExists)
            createTasks.push(homeauto_model_1.HomeAutoModel.create({ userID: userId }));
        if (!digitalExists)
            createTasks.push(digital_model_1.DigitalInfoModel.create({ userID: userId }));
        if (!personalExists)
            createTasks.push(personal_model_1.PersonalModel.create({ userID: userId }));
        if (!profileExists)
            createTasks.push(profile_model_1.ProfileModel.create({ userID: userId }));
        await Promise.all(createTasks);
        return {
            status: "success",
            message: "Missing profile sections created successfully",
        };
    }
    catch (error) {
        const message = error instanceof Error ? error.message : "Something went wrong";
        return {
            status: "failed",
            message,
        };
    }
};
exports.createEmptyProfileForSignedInUser = createEmptyProfileForSignedInUser;
const getallUsers = async () => {
    try {
        const users = await user_model_1.User.find();
        return ({ status: "success", Message: "Get All User Data successfully", data: users });
    }
    catch (error) {
        return { status: 'failed', data: error };
    }
};
exports.getallUsers = getallUsers;
const searchUsersService = async (searchTerm) => {
    const users = await user_model_1.User.find({
        $or: [
            { email: { $regex: searchTerm, $options: "i" } },
            { phoneNumber: { $regex: searchTerm, $options: "i" } },
        ],
    }, { _id: 1, firstName: 1, lastName: 1, email: 1, phoneNumber: 1 });
    return users;
};
exports.searchUsersService = searchUsersService;
const ProxysetService = async (req) => {
    try {
        const userId = req.user?.id;
        const ProxysetUserIdStr = Array.isArray(req.params.proxysetId)
            ? req.params.proxysetId[0]
            : req.params.proxysetId;
        if (!userId || !ProxysetUserIdStr || !mongoose_1.default.Types.ObjectId.isValid(userId) || !mongoose_1.default.Types.ObjectId.isValid(ProxysetUserIdStr)) {
            return { status: 'failed', message: 'Invalid user or followed user ID' };
        }
        if (userId === ProxysetUserIdStr) {
            return { status: 'failed', message: "You cannot follow yourself" };
        }
        const ProxysetUserIdObjectId = new mongoose_1.default.Types.ObjectId(ProxysetUserIdStr);
        const user = await user_model_1.User.findById(userId);
        if (!user)
            return { status: 'failed', message: 'User not found' };
        const followedUser = await user_model_1.User.findById(ProxysetUserIdObjectId);
        if (!followedUser)
            return { status: 'failed', message: "Followed user not found" };
        if (user.proxysetId.length >= 2) {
            user.proxysetId[0] = ProxysetUserIdObjectId;
            await user.save();
            return { status: 'success', message: 'User followed successfully, updated first ProxySet', data: user };
        }
        if (user.proxysetId.includes(ProxysetUserIdObjectId)) {
            return { status: 'failed', message: "You are already following this user" };
        }
        user.proxysetId.push(ProxysetUserIdObjectId);
        await user.save();
        return { status: 'success', message: 'User followed successfully', data: user };
    }
    catch (error) {
        return { status: 'failed', data: error };
    }
};
exports.ProxysetService = ProxysetService;
const getProxysetData = async (userId) => {
    try {
        const user = await user_model_1.User.aggregate([
            {
                $match: {
                    _id: new mongoose_1.default.Types.ObjectId(userId),
                },
            },
            {
                $lookup: {
                    from: "users",
                    localField: "proxysetId",
                    foreignField: "_id",
                    as: "proxysetDetails",
                },
            },
            {
                $project: {
                    _id: 0,
                    proxysetDetails: {
                        email: 1,
                        phoneNumber: 1,
                        imgUrl: 1,
                        role: 1,
                    },
                },
            },
        ]);
        if (user.length === 0) {
            return { status: "failed", message: "User not found" };
        }
        return { status: "success", data: user[0] };
    }
    catch (error) {
        return { status: 'failed', data: error };
    }
};
exports.getProxysetData = getProxysetData;
const getUserFullProfileService = async (userId) => {
    const result = await user_model_1.User.aggregate([
        {
            $match: { _id: new mongoose_1.Types.ObjectId(userId) },
        },
        {
            $lookup: {
                from: "financials",
                localField: "_id",
                foreignField: "userID",
                as: "financialInfo",
            },
        },
        {
            $lookup: {
                from: "digitalinfos",
                localField: "_id",
                foreignField: "userID",
                as: "digitalInfo",
            },
        },
        {
            $lookup: {
                from: "homeautos",
                localField: "_id",
                foreignField: "userID",
                as: "homeAutoInfo",
            },
        },
        {
            $lookup: {
                from: "medicals",
                localField: "_id",
                foreignField: "userID",
                as: "medicalInfo",
            },
        },
        {
            $lookup: {
                from: "personals",
                localField: "_id",
                foreignField: "userID",
                as: "personalInfo",
            },
        },
        {
            $project: {
                _id: 0,
                name: 1,
                email: 1,
            },
        },
    ]);
    return result[0] || null;
};
exports.getUserFullProfileService = getUserFullProfileService;
const getAllOwnUserDataService = async (loggedInUserId) => {
    const user = await user_model_1.User.findById(loggedInUserId);
    if (!user)
        throw new Error("USER_NOT_FOUND");
    const [homeauto, medical, financial, digitalInfo, personalInfo] = await Promise.all([
        homeauto_model_1.HomeAutoModel.find({ userID: loggedInUserId }),
        medical_model_1.MedicalInfoModel.find({ userID: loggedInUserId }),
        financial_model_1.FinancialModel.find({ userID: loggedInUserId }),
        digital_model_1.DigitalInfoModel.find({ userID: loggedInUserId }),
        personal_model_1.PersonalModel.find({ userID: loggedInUserId }),
        // User.find({ userID: loggedInUserId }),
    ]);
};
exports.getAllOwnUserDataService = getAllOwnUserDataService;
const getAllUserDataService = async (requestedUserId, loggedInUserId) => {
    const user = await user_model_1.User.findById(requestedUserId);
    if (!user)
        throw new Error("USER_NOT_FOUND");
    const isOwnData = requestedUserId.toString() === loggedInUserId.toString();
    const isProxyUser = user.proxysetId.some((id) => id.toString() === loggedInUserId.toString());
    if (!isOwnData && !isProxyUser)
        throw new Error("ACCESS_DENIED");
    const [homeauto, medical, financial, digitalInfo, personalInfo] = await Promise.all([
        homeauto_model_1.HomeAutoModel.find({ userID: user._id }),
        medical_model_1.MedicalInfoModel.find({ userID: user._id }),
        financial_model_1.FinancialModel.find({ userID: user._id }),
        digital_model_1.DigitalInfoModel.find({ userID: user._id }),
        personal_model_1.PersonalModel.find({ userID: user._id })
    ]);
    return {
        user,
        homeauto,
        medical,
        financial,
        digitalInfo,
        personalInfo,
    };
};
exports.getAllUserDataService = getAllUserDataService;
const getUsersWhoAddedMeAsProxyService = async (myUserId) => {
    const users = await user_model_1.User.find({
        proxysetId: myUserId
    })
        .select("_id firstName lastName email imgUrl role");
    return users;
};
exports.getUsersWhoAddedMeAsProxyService = getUsersWhoAddedMeAsProxyService;
//admin routes
const adminEmailService = async (req) => {
    try {
        let { email } = req.body;
        let code = Math.floor(100000 + Math.random() * 900000);
        let EmailTo = email;
        let EmailText = `Your code is= ${code}`;
        let EmailSubject = `Planeer Admin email verification Code `;
        await (0, emailHelper_1.SendEmail)(EmailTo, EmailSubject, EmailText);
        await user_model_1.User.updateOne({ email: email }, { otp: code }, { upsert: true });
        return { status: "success", message: "6 digit code sent successfully" };
    }
    catch (error) {
        return { status: 'failed', data: error };
    }
};
exports.adminEmailService = adminEmailService;
// 1. SEND FORGOT PASSWORD EMAIL (sends OTP)
// Ensure this import exists at the top of the service file:
// import { randomInt } from "node:crypto";
const sendForgotPasswordEmail = async (email) => {
    const normalizedEmail = email.trim().toLowerCase();
    let stage = "find-user";
    try {
        const user = await user_model_1.User.findOne({
            email: normalizedEmail,
        });
        if (!user) {
            throw new Error("User not found");
        }
        stage = "save-reset-code";
        const code = (0, node_crypto_1.randomInt)(100000, 1000000).toString();
        const expiresInMinutes = 10;
        user.otp = code;
        user.otpExpiresAt = new Date(Date.now() + expiresInMinutes * 60 * 1000);
        user.otpVerified = false;
        await user.save();
        stage = "build-email";
        const frontendUrl = process.env.FRONTEND_URL?.trim();
        if (!frontendUrl) {
            throw new Error("FRONTEND_URL is required for password reset emails.");
        }
        const verificationUrl = new URL("/verify-otp", frontendUrl);
        if (process.env.NODE_ENV === "production" &&
            verificationUrl.protocol !== "https:") {
            throw new Error("Password recovery requires an HTTPS frontend URL.");
        }
        const verificationLink = verificationUrl.toString();
        const subject = "Your Planeer password reset code";
        const text = [
            "Reset your Planeer password",
            "",
            "We received a request to reset your Planeer password.",
            "",
            `Your verification code is: ${code}`,
            "",
            `This code expires in ${expiresInMinutes} minutes.`,
            "Open the password recovery page:",
            verificationLink,
            "",
            "Enter your account email and the verification code to continue.",
            "",
            "If you didn't request this, you can ignore this email.",
            "Never share this code with anyone.",
            "",
            "The Planeer Team",
        ].join("\n");
        const escapeHtml = (value) => value.replace(/[&<>"']/g, (character) => {
            const entities = {
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#39;",
            };
            return entities[character] ?? character;
        });
        const logoUrl = process.env.EMAIL_LOGO_URL?.trim();
        const brand = logoUrl
            ? `
        <img
          src="${escapeHtml(logoUrl)}"
          alt="Planeer"
          width="148"
          style="
            display: block;
            width: 148px;
            max-width: 100%;
            height: auto;
            margin: 0 auto;
            border: 0;
          "
        />
      `
            : `
        <span
          style="
            font-size: 28px;
            line-height: 36px;
            font-weight: 700;
            letter-spacing: -1px;
            color: #111827;
          "
        >
          Planeer
        </span>
      `;
        const html = `
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta
      name="viewport"
      content="width=device-width, initial-scale=1.0"
    />
    <title>Reset your Planeer password</title>
  </head>

  <body
    style="
      margin: 0;
      padding: 0;
      background-color: #f3f5f9;
      font-family: Arial, Helvetica, sans-serif;
      color: #111827;
      -webkit-text-size-adjust: 100%;
    "
  >
    <div
      style="
        display: none;
        font-size: 1px;
        line-height: 1px;
        max-height: 0;
        max-width: 0;
        opacity: 0;
        overflow: hidden;
        mso-hide: all;
      "
    >
      Your Planeer password reset code expires in
      ${expiresInMinutes} minutes.
    </div>

    <table
      role="presentation"
      width="100%"
      cellpadding="0"
      cellspacing="0"
      border="0"
      style="background-color: #f3f5f9;"
    >
      <tr>
        <td align="center" style="padding: 40px 16px;">
          <table
            role="presentation"
            width="100%"
            cellpadding="0"
            cellspacing="0"
            border="0"
            style="width: 100%; max-width: 560px;"
          >
            <tr>
              <td align="center" style="padding: 0 0 28px;">
                ${brand}
              </td>
            </tr>

            <tr>
              <td
                style="
                  padding: 36px 24px;
                  background-color: #ffffff;
                  border: 1px solid #e5e7eb;
                  border-top: 4px solid #4f46e5;
                  border-radius: 16px;
                "
              >
                <h1
                  style="
                    margin: 0 0 16px;
                    font-size: 26px;
                    line-height: 34px;
                    letter-spacing: -0.5px;
                    color: #111827;
                    text-align: center;
                  "
                >
                  Reset your password
                </h1>

                <p
                  style="
                    margin: 0;
                    font-size: 15px;
                    line-height: 24px;
                    color: #6b7280;
                    text-align: center;
                  "
                >
                  We received a request to reset the password
                  for your Planeer account. Enter the verification
                  code below to continue.
                </p>

                <table
                  role="presentation"
                  width="100%"
                  cellpadding="0"
                  cellspacing="0"
                  border="0"
                >
                  <tr>
                    <td style="padding: 28px 0 20px;">
                      <table
                        role="presentation"
                        width="100%"
                        cellpadding="0"
                        cellspacing="0"
                        border="0"
                        style="
                          background-color: #eef2ff;
                          border: 1px solid #e0e7ff;
                          border-radius: 12px;
                        "
                      >
                        <tr>
                          <td
                            align="center"
                            style="padding: 22px 12px;"
                          >
                            <p
                              style="
                                margin: 0 0 10px;
                                font-size: 11px;
                                line-height: 16px;
                                font-weight: 700;
                                letter-spacing: 1.5px;
                                color: #6366f1;
                              "
                            >
                              YOUR VERIFICATION CODE
                            </p>

                            <p
                              style="
                                margin: 0;
                                font-family: 'Courier New', Courier, monospace;
                                font-size: 36px;
                                line-height: 44px;
                                font-weight: 700;
                                letter-spacing: 6px;
                                color: #312e81;
                              "
                            >${code}</p>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>

                <p
                  style="
                    margin: 0;
                    font-size: 14px;
                    line-height: 22px;
                    color: #6b7280;
                    text-align: center;
                  "
                >
                  <p style="margin: 0 0 20px; text-align: center;">
                    <a
                      href="${escapeHtml(verificationLink)}"
                      style="
                        display: inline-block;
                        padding: 14px 24px;
                        background-color: #4f46e5;
                        border-radius: 8px;
                        color: #ffffff;
                        font-size: 15px;
                        font-weight: 700;
                        text-decoration: none;
                      "
                    >
                      Continue password reset
                    </a>
                  </p>

                  <p
                    style="
                      margin: 0 0 20px;
                      font-size: 13px;
                      line-height: 21px;
                      color: #6b7280;
                      text-align: center;
                    "
                  >
                    Open the recovery page, then enter your account email
                    and the verification code above.
                  </p>

                  This code expires in
                  <strong style="color: #374151;">
                    ${expiresInMinutes} minutes
                  </strong>.
                  <br />
                  Never share this code with anyone.
                </p>

                <table
                  role="presentation"
                  width="100%"
                  cellpadding="0"
                  cellspacing="0"
                  border="0"
                >
                  <tr>
                    <td
                      style="
                        height: 28px;
                        border-bottom: 1px solid #e5e7eb;
                      "
                    >
                      &nbsp;
                    </td>
                  </tr>
                </table>

                <p
                  style="
                    margin: 22px 0 0;
                    font-size: 13px;
                    line-height: 21px;
                    color: #6b7280;
                  "
                >
                  Didn't request a password reset?
                  You can ignore this email. Your password
                  won't change unless the reset process
                  is completed.
                </p>

                <p
                  style="
                    margin: 22px 0 0;
                    font-size: 14px;
                    line-height: 22px;
                    color: #374151;
                  "
                >
                  Thanks,<br />
                  <strong>The Planeer Team</strong>
                </p>
              </td>
            </tr>

            <tr>
              <td
                align="center"
                style="
                  padding: 24px 12px 0;
                  font-size: 12px;
                  line-height: 20px;
                  color: #9ca3af;
                "
              >
                &copy; ${new Date().getFullYear()} Planeer.
                All rights reserved.
                <br />
                This is an automated account-security message.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>
    `;
        stage = "send-email";
        await (0, emailHelper_1.SendEmail)(normalizedEmail, subject, text, html);
        console.info("[Password reset email] completed");
        return {
            message: "6 digit code sent successfully",
        };
    }
    catch (error) {
        const err = error;
        console.error("[Password reset email] failed", {
            stage,
            name: err?.name,
            message: err?.message,
            code: err?.code,
            statusCode: err?.statusCode ?? err?.status,
        });
        throw error;
    }
};
exports.sendForgotPasswordEmail = sendForgotPasswordEmail;
// 2. VERIFY OTP
const verifyOtpService = async (email, otp) => {
    const user = await user_model_1.User.findOne({
        email: email.toLowerCase(),
        otp,
        otpExpiresAt: { $gt: new Date() }
    });
    if (!user)
        throw new Error("Invalid or expired code");
    user.otpVerified = true;
    await user.save();
    return { message: "Code verified successfully" };
};
exports.verifyOtpService = verifyOtpService;
// 3. RESET PASSWORD (actual password change)
const resetPasswordService = async (email, password) => {
    const user = await user_model_1.User.findOne({ email: email.toLowerCase() });
    if (!user)
        throw new Error("User not found");
    if (!user.otpVerified)
        throw new Error("OTP not verified first");
    const hashedPassword = await bcryptjs_1.default.hash(password, 10);
    user.password = hashedPassword;
    user.otp = null;
    user.otpExpiresAt = null;
    user.otpVerified = false;
    await user.save();
    return { message: "Password updated successfully" };
};
exports.resetPasswordService = resetPasswordService;
// Admin send password reset
const adminSendPasswordResetService = async (req) => {
    const actorId = req.user?.id;
    const userId = req.params.id;
    if (!actorId) {
        return {
            status: "failed",
            statusCode: 401,
            message: "Authentication is required.",
        };
    }
    // Recheck permissions against the database.
    const actor = await user_model_1.User.findById(actorId)
        .select("_id role accountStatus")
        .lean();
    if (!actor ||
        actor.accountStatus !== user_interface_1.AccountStatus.ACTIVE ||
        (actor.role !== user_interface_1.Role.ADMIN &&
            actor.role !== user_interface_1.Role.SUPER_ADMIN)) {
        return {
            status: "failed",
            statusCode: 403,
            message: "An active admin or super-admin account is required.",
        };
    }
    if (typeof userId !== "string" ||
        !(0, mongoose_2.isValidObjectId)(userId)) {
        return {
            status: "failed",
            statusCode: 400,
            message: "A valid user id is required.",
        };
    }
    const target = await user_model_1.User.findOne({
        _id: userId,
        role: { $in: [user_interface_1.Role.USER, user_interface_1.Role.PROXY] },
    })
        .select("_id email")
        .lean();
    if (!target?.email) {
        return {
            status: "failed",
            statusCode: 404,
            message: "An eligible customer account was not found.",
        };
    }
    // Use the stored email, never an address supplied by the caller.
    await (0, exports.sendForgotPasswordEmail)(target.email);
    return {
        status: "success",
        statusCode: 200,
        message: "Password reset email sent.",
    };
};
exports.adminSendPasswordResetService = adminSendPasswordResetService;
// export const sendProxyInviteService = async (req: Request) => {
//   try {
//     const inviterId = req.user?.id;
//     const linky ="http://localhost:5173"; // replace with your frontend URL
//     const email = String(req.body.email || "").trim().toLowerCase();
//     const verifyLink = `${linky}/proxy-signup?email=${encodeURIComponent(email)}`;
//     const grantorName = req.body.grantorFullname || "Someone";
//     if (!inviterId) {
//       return { status: "failed", message: "Unauthorized" };
//     }
//     if (!email) {
//       return { status: "failed", message: "Email is required" };
//     }
//     const existingUser = await User.findOne({ email });
//     if (existingUser) {
//       return { status: "failed", message: "User already exists" };
//     }
//     const otp = Math.floor(100000 + Math.random() * 900000).toString();
//     const otpExpiresAt = new Date(Date.now() + 10 * 60 * 6000);
//     await User.updateOne(
//       { email },
//       {
//         $set: {
//           email,
//           otp,
//           otpExpiresAt,
//           otpPurpose: "proxy-verification",
//           password: "",
//         },
//       },
//       { upsert: true }
//     );
//       const subject = "Planeer Proxy Invitation";
//       const text = `This code expires in 10 minutes.`;
//       const htmlContent = `        
//            <p>You've been invited to be a proxy by ${grantorName}. Your verification code is: ${otp}. This code expires in 10 minutes.
//            Click or copy this link: <a href=" ${verifyLink} ">Click here</a> to Complete Proxy Signup</p>
//           `;    
//     await SendEmail(email, subject, text, htmlContent);
//     return {
//       status: "success",
//       message: "Invite email sent successfully",
//     };
//   } catch (error: any) {
//     return {
//       status: "failed",
//       message: error.message || "Something went wrong",
//     };
//   }
// };
const verifyProxyOtp = async (email, otp, password) => {
    try {
        const normalizedEmail = email.trim().toLowerCase();
        const normalizedCode = otp.trim();
        const user = await user_model_1.User.findOne({
            email: normalizedEmail,
            otp: normalizedCode,
        });
        if (!user) {
            return {
                status: "failed",
                message: "Invalid or expired code ",
            };
        }
        const hashedPassword = await bcryptjs_1.default.hash(password, 10);
        const updatedUser = await user_model_1.User.findOneAndUpdate({ _id: user._id }, {
            $set: {
                password: hashedPassword,
                otpVerified: true,
                role: "PROXY",
            },
            $unset: {
                otp: 1,
                otpExpiresAt: 1,
            },
        });
        if (!updatedUser) {
            return {
                status: "failed",
                message: "Failed to update users1",
            };
        }
        const token = jsonwebtoken_1.default.sign({
            userId: updatedUser._id,
            email: updatedUser.email,
            role: "proxy",
        }, process.env.JWT_SECRET, { expiresIn: "1d" });
        return {
            status: "success",
            message: "Code verified successfully",
            data: {
                _id: updatedUser._id,
                email: updatedUser.email,
                role: "proxy",
                token,
            },
        };
    }
    catch (error) {
        return {
            status: "failed",
            message: error.message || "Proxy verification failed",
        };
    }
};
exports.verifyProxyOtp = verifyProxyOtp;
const codeVerification = async (email, code) => {
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedCode = code.trim();
    const user = await user_model_1.User.findOneAndUpdate({
        email: normalizedEmail,
        otp: normalizedCode,
        otpExpiresAt: { $gt: new Date() },
        otpVerified: false,
    }, {
        $set: {
            otpVerified: true,
        },
    }, {
        new: true,
        runValidators: true,
    });
    if (!user) {
        const error = Object.assign(new Error("Invalid, expired, or already verified code. Please request a new code."), {
            statusCode: 400,
            status: "failed",
        });
        throw error;
    }
    return {
        message: "Code verified successfully",
    };
};
exports.codeVerification = codeVerification;
const updatePassword = async (email, password) => {
    const hashedPassword = await bcryptjs_1.default.hash(password, 10);
    const user = await user_model_1.User.findOneAndUpdate({ email }, { password: hashedPassword }, { new: true });
    if (!user) {
        throw new Error("User not found");
    }
    return { message: "Password updated successfully" };
};
exports.updatePassword = updatePassword;
const getUserList = async (pageNo, perPage, searchKeyword) => {
    const skipRow = (pageNo - 1) * perPage;
    let data;
    if (searchKeyword !== "0") {
        const searchRegex = { $regex: searchKeyword, $options: "i" };
        const searchQuery = {
            $or: [
                { "profile.firstName": searchRegex },
                { "profile.lastName": searchRegex },
                { email: searchRegex },
                { phoneNumber: searchRegex },
            ],
        };
        const pipeline = [
            {
                $facet: {
                    Total: [{ $match: searchQuery }, { $count: "count" }],
                    Rows: [{ $match: searchQuery }, { $skip: skipRow }, { $limit: perPage }],
                },
            },
        ];
        data = await user_model_1.User.aggregate(pipeline);
    }
    else {
        const pipeline = [
            {
                $facet: {
                    Total: [{ $count: "count" }],
                    Rows: [{ $skip: skipRow }, { $limit: perPage }],
                },
            },
        ];
        data = await user_model_1.User.aggregate(pipeline);
    }
    return data;
};
exports.getUserList = getUserList;
// "use Strict";
const getNewUsersLast10DaysService = async () => {
    const tenDaysAgo = new Date();
    tenDaysAgo.setDate(tenDaysAgo.getDate() - 10);
    const count = await user_model_1.User.countDocuments({
        createdAt: { $gte: tenDaysAgo },
    });
    return count;
};
exports.getNewUsersLast10DaysService = getNewUsersLast10DaysService;
// Review account status request service
const reviewAccountStatusRequestService = async (req) => {
    try {
        const actorId = req.user?.id;
        const requestId = req.params.requestId;
        if (!actorId) {
            throw new AccountStatusWorkflowError(401, "Authentication is required.");
        }
        if (typeof requestId !== "string" ||
            !(0, mongoose_2.isValidObjectId)(requestId)) {
            throw new AccountStatusWorkflowError(400, "A valid request id is required.");
        }
        const decision = req.body?.decision;
        if (decision !== accountStatusRequest_interface_1.AccountStatusRequestStatus.APPROVED &&
            decision !== accountStatusRequest_interface_1.AccountStatusRequestStatus.REJECTED) {
            throw new AccountStatusWorkflowError(400, "Decision must be APPROVED or REJECTED.");
        }
        const reviewNote = typeof req.body?.reviewNote === "string"
            ? req.body.reviewNote.trim()
            : "";
        if (reviewNote.length < 10 || reviewNote.length > 2000) {
            throw new AccountStatusWorkflowError(400, "A review note between 10 and 2,000 characters is required.");
        }
        const isApproval = decision === accountStatusRequest_interface_1.AccountStatusRequestStatus.APPROVED;
        const reviewedRequest = await user_model_1.User.db.transaction(async (session) => {
            const reviewer = await user_model_1.User.findById(actorId)
                .select("_id role accountStatus")
                .session(session);
            if (!reviewer ||
                reviewer.role !== user_interface_1.Role.SUPER_ADMIN ||
                reviewer.accountStatus !== user_interface_1.AccountStatus.ACTIVE) {
                throw new AccountStatusWorkflowError(403, "An active super-admin account is required.");
            }
            const request = await accountStatusRequest_model_1.AccountStatusRequest.findById(requestId).session(session);
            if (!request) {
                throw new AccountStatusWorkflowError(404, "Account-status request not found.");
            }
            if (request.status !== accountStatusRequest_interface_1.AccountStatusRequestStatus.PENDING) {
                throw new AccountStatusWorkflowError(409, "This request has already been reviewed.");
            }
            // Approval requires independent review.
            // Rejection can also withdraw the reviewer's earlier request.
            if (isApproval &&
                request.requestedBy.toString() ===
                    reviewer._id.toString()) {
                throw new AccountStatusWorkflowError(403, "You cannot approve your own request. You may reject it to close it.");
            }
            // Load the target without filtering its role:
            // rejection must work even if it became a staff account.
            const target = await user_model_1.User.findById(request.targetUserId)
                .select("_id role accountStatus")
                .session(session);
            const beforeStatus = target?.accountStatus;
            let afterStatus = beforeStatus;
            if (isApproval) {
                if (!target) {
                    throw new AccountStatusWorkflowError(409, "The target account no longer exists. Reject this request to close it.");
                }
                if (target.role !== user_interface_1.Role.USER &&
                    target.role !== user_interface_1.Role.PROXY) {
                    throw new AccountStatusWorkflowError(409, "The target is no longer an eligible customer account. Reject this request to close it.");
                }
                if (target.accountStatus !== request.fromStatus) {
                    throw new AccountStatusWorkflowError(409, "The account status changed after submission. Reject this request and submit a fresh request if needed.");
                }
                if (target.accountStatus === request.requestedStatus) {
                    throw new AccountStatusWorkflowError(409, "The account already has the requested status. Reject this request to close it.");
                }
                const updatedUser = await user_model_1.User.findOneAndUpdate({
                    _id: request.targetUserId,
                    role: { $in: [user_interface_1.Role.USER, user_interface_1.Role.PROXY] },
                    accountStatus: request.fromStatus,
                }, {
                    $set: {
                        accountStatus: request.requestedStatus,
                    },
                }, {
                    new: true,
                    runValidators: true,
                    session,
                }).select("_id accountStatus");
                if (!updatedUser) {
                    throw new AccountStatusWorkflowError(409, "The account changed during review. Refresh and review it again.");
                }
                afterStatus = updatedUser.accountStatus;
            }
            // Rejection reaches this point even if the target is
            // deleted, is now staff, or has a different status.
            const updatedRequest = await accountStatusRequest_model_1.AccountStatusRequest.findOneAndUpdate({
                _id: request._id,
                status: accountStatusRequest_interface_1.AccountStatusRequestStatus.PENDING,
            }, {
                $set: {
                    status: decision,
                    reviewedBy: reviewer._id,
                    reviewNote,
                    reviewedAt: new Date(),
                },
            }, {
                new: true,
                runValidators: true,
                session,
            });
            if (!updatedRequest) {
                throw new AccountStatusWorkflowError(409, "This request has already been reviewed.");
            }
            await auditLog_model_1.AuditLog.create([
                {
                    actorId: reviewer._id,
                    // Preserve the original target ID even when
                    // its user document no longer exists.
                    targetUserId: request.targetUserId,
                    action: isApproval
                        ? auditLog_interface_1.AuditAction.USER_STATUS_REQUEST_APPROVED
                        : auditLog_interface_1.AuditAction.USER_STATUS_REQUEST_REJECTED,
                    changedFields: [],
                    // Do not invent a current status for a deleted user.
                    before: beforeStatus === undefined
                        ? {}
                        : { accountStatus: beforeStatus },
                    after: afterStatus === undefined
                        ? {}
                        : { accountStatus: afterStatus },
                    reason: reviewNote,
                    statusChangeRequestId: request._id,
                },
            ], { session });
            if (isApproval) {
                await auditLog_model_1.AuditLog.create([
                    {
                        actorId: reviewer._id,
                        targetUserId: request.targetUserId,
                        action: auditLog_interface_1.AuditAction.USER_STATUS_CHANGED,
                        changedFields: ["accountStatus"],
                        before: {
                            accountStatus: beforeStatus,
                        },
                        after: {
                            accountStatus: afterStatus,
                        },
                        reason: reviewNote,
                        statusChangeRequestId: request._id,
                    },
                ], { session });
            }
            return updatedRequest.toObject();
        });
        return {
            status: "success",
            statusCode: 200,
            message: isApproval
                ? "Request approved and account status updated."
                : "Request rejected and closed. No account was changed.",
            data: reviewedRequest,
        };
    }
    catch (error) {
        if (error instanceof AccountStatusWorkflowError) {
            return {
                status: "failed",
                statusCode: error.statusCode,
                message: error.message,
            };
        }
        console.error("Account-status request review failed:", error);
        return {
            status: "failed",
            statusCode: 500,
            message: "Could not review the account-status request.",
        };
    }
};
exports.reviewAccountStatusRequestService = reviewAccountStatusRequestService;
// Service to change the account status of a user by a super-admin.
const changeAccountStatusService = async (req) => {
    try {
        const actorId = req.user?.id;
        const targetUserId = req.params.id;
        if (!actorId) {
            throw new AccountStatusWorkflowError(401, "Authentication is required.");
        }
        if (typeof targetUserId !== "string" ||
            !(0, mongoose_2.isValidObjectId)(targetUserId)) {
            throw new AccountStatusWorkflowError(400, "A valid user id is required.");
        }
        const accountStatus = req.body?.accountStatus;
        const expectedStatus = req.body?.expectedStatus;
        const destinations = [
            user_interface_1.AccountStatus.ACTIVE,
            user_interface_1.AccountStatus.SUSPENDED,
            user_interface_1.AccountStatus.DEACTIVATED,
        ];
        if (typeof accountStatus !== "string" ||
            !destinations.includes(accountStatus)) {
            throw new AccountStatusWorkflowError(400, "Status must be ACTIVE, SUSPENDED, or DEACTIVATED.");
        }
        if (typeof expectedStatus !== "string" ||
            !Object.values(user_interface_1.AccountStatus).includes(expectedStatus)) {
            throw new AccountStatusWorkflowError(400, "The account's displayed status is required.");
        }
        const reason = typeof req.body?.reason === "string"
            ? req.body.reason.trim()
            : "";
        if (reason.length < 10 || reason.length > 2000) {
            throw new AccountStatusWorkflowError(400, "A reason between 10 and 2,000 characters is required.");
        }
        const updatedUser = await user_model_1.User.db.transaction(async (session) => {
            const actor = await user_model_1.User.findById(actorId)
                .select("_id role accountStatus")
                .session(session);
            if (!actor ||
                actor.role !== user_interface_1.Role.SUPER_ADMIN ||
                actor.accountStatus !== user_interface_1.AccountStatus.ACTIVE) {
                throw new AccountStatusWorkflowError(403, "An active super-admin account is required.");
            }
            const target = await user_model_1.User.findOne({
                _id: targetUserId,
                role: { $in: [user_interface_1.Role.USER, user_interface_1.Role.PROXY] },
            })
                .select("_id accountStatus")
                .session(session);
            if (!target) {
                throw new AccountStatusWorkflowError(404, "An eligible user account was not found.");
            }
            if (target.accountStatus !== expectedStatus) {
                throw new AccountStatusWorkflowError(409, "The account status changed. Refresh before trying again.");
            }
            if (target.accountStatus === accountStatus) {
                throw new AccountStatusWorkflowError(409, "The account already has this status.");
            }
            const pendingRequest = await accountStatusRequest_model_1.AccountStatusRequest.findOne({
                targetUserId: target._id,
                status: accountStatusRequest_interface_1.AccountStatusRequestStatus.PENDING,
            })
                .select("_id")
                .session(session);
            if (pendingRequest) {
                throw new AccountStatusWorkflowError(409, "This account has a pending request. Review that request first.");
            }
            const updated = await user_model_1.User.findOneAndUpdate({
                _id: target._id,
                role: { $in: [user_interface_1.Role.USER, user_interface_1.Role.PROXY] },
                accountStatus: expectedStatus,
            }, {
                $set: { accountStatus },
            }, {
                new: true,
                runValidators: true,
                session,
            }).select("_id email phoneNumber role accountStatus planStatus createdAt updatedAt");
            if (!updated) {
                throw new AccountStatusWorkflowError(409, "The account changed. Refresh before trying again.");
            }
            await auditLog_model_1.AuditLog.create([
                {
                    actorId: actor._id,
                    targetUserId: target._id,
                    action: auditLog_interface_1.AuditAction.USER_STATUS_CHANGED,
                    changedFields: ["accountStatus"],
                    before: {
                        accountStatus: target.accountStatus,
                    },
                    after: {
                        accountStatus: updated.accountStatus,
                    },
                    reason,
                    statusChangeRequestId: null,
                },
            ], { session });
            return updated.toObject();
        });
        return {
            status: "success",
            statusCode: 200,
            message: "Account status updated.",
            data: updatedUser,
        };
    }
    catch (error) {
        if (error instanceof AccountStatusWorkflowError) {
            return {
                status: "failed",
                statusCode: error.statusCode,
                message: error.message,
            };
        }
        console.error("Direct account-status change failed:", error);
        return {
            status: "failed",
            statusCode: 500,
            message: "Could not change the account status.",
        };
    }
};
exports.changeAccountStatusService = changeAccountStatusService;
// List account status requests for an admin or super admin
const listAccountStatusRequestsService = async (req) => {
    try {
        const actorId = req.user?.id;
        if (!actorId) {
            throw new AccountStatusWorkflowError(401, "Authentication is required.");
        }
        const actor = await user_model_1.User.findById(actorId)
            .select("_id role accountStatus")
            .lean();
        if (!actor ||
            actor.accountStatus !== user_interface_1.AccountStatus.ACTIVE ||
            (actor.role !== user_interface_1.Role.ADMIN &&
                actor.role !== user_interface_1.Role.SUPER_ADMIN)) {
            throw new AccountStatusWorkflowError(403, "An active staff account is required.");
        }
        const page = Number(req.query.pageNo ?? 1);
        const perPage = Number(req.query.perPage ?? 15);
        if (!Number.isSafeInteger(page) ||
            page < 1 ||
            !Number.isSafeInteger(perPage) ||
            perPage < 1 ||
            perPage > 100 ||
            !Number.isSafeInteger((page - 1) * perPage)) {
            throw new AccountStatusWorkflowError(400, "Use a valid page number and a page size between 1 and 100.");
        }
        const status = req.query.status;
        if (status !== undefined &&
            (typeof status !== "string" ||
                !Object.values(accountStatusRequest_interface_1.AccountStatusRequestStatus).includes(status))) {
            throw new AccountStatusWorkflowError(400, "Invalid request-status filter.");
        }
        const isSuperAdmin = actor.role === user_interface_1.Role.SUPER_ADMIN;
        const match = {};
        if (!isSuperAdmin) {
            // Aggregate pipelines require an actual ObjectId.
            match.requestedBy = new mongoose_1.Types.ObjectId(actor._id.toString());
        }
        if (status !== undefined) {
            match.status = status;
        }
        const [result] = await accountStatusRequest_model_1.AccountStatusRequest.aggregate([
            { $match: match },
            {
                $lookup: {
                    from: user_model_1.User.collection.name,
                    let: { targetId: "$targetUserId" },
                    pipeline: [
                        {
                            $match: {
                                $expr: { $eq: ["$_id", "$$targetId"] },
                            },
                        },
                        {
                            $project: {
                                _id: 1,
                                email: 1,
                                role: 1,
                                accountStatus: 1,
                            },
                        },
                    ],
                    as: "targetUser",
                },
            },
            {
                $unwind: {
                    path: "$targetUser",
                    preserveNullAndEmptyArrays: isSuperAdmin,
                },
            },
            ...(!isSuperAdmin
                ? [
                    {
                        $match: {
                            "targetUser.role": {
                                $in: [user_interface_1.Role.USER, user_interface_1.Role.PROXY],
                            },
                        },
                    },
                ]
                : []),
            {
                $lookup: {
                    from: user_model_1.User.collection.name,
                    let: { requesterId: "$requestedBy" },
                    pipeline: [
                        {
                            $match: {
                                $expr: {
                                    $eq: ["$_id", "$$requesterId"],
                                },
                            },
                        },
                        {
                            $project: {
                                _id: 1,
                                email: 1,
                            },
                        },
                    ],
                    as: "requester",
                },
            },
            {
                $unwind: {
                    path: "$requester",
                    preserveNullAndEmptyArrays: true,
                },
            },
            {
                $project: {
                    _id: 1,
                    targetUserId: 1,
                    targetUser: 1,
                    requester: 1,
                    fromStatus: 1,
                    requestedStatus: 1,
                    internalNote: 1,
                    status: 1,
                    reviewNote: 1,
                    reviewedAt: 1,
                    createdAt: 1,
                    updatedAt: 1,
                },
            },
            {
                $facet: {
                    rows: [
                        { $sort: { createdAt: -1, _id: -1 } },
                        { $skip: (page - 1) * perPage },
                        { $limit: perPage },
                    ],
                    metadata: [{ $count: "total" }],
                },
            },
        ]);
        const total = result?.metadata?.[0]?.total ?? 0;
        return {
            status: "success",
            statusCode: 200,
            message: "Account-status requests retrieved.",
            data: {
                rows: result?.rows ?? [],
                currentPage: page,
                totalPages: Math.max(1, Math.ceil(total / perPage)),
                total,
                perPage,
            },
        };
    }
    catch (error) {
        if (error instanceof AccountStatusWorkflowError) {
            return {
                status: "failed",
                statusCode: error.statusCode,
                message: error.message,
            };
        }
        console.error("Account-status request listing failed:", error);
        return {
            status: "failed",
            statusCode: 500,
            message: "Could not retrieve account-status requests.",
        };
    }
};
exports.listAccountStatusRequestsService = listAccountStatusRequestsService;
// Admin updates a user's details (phone number, account status, role)
const adminUpdateUserService = async (req) => {
    try {
        const adminId = req.user?.id;
        const userId = req.params.id;
        if (!adminId) {
            throw new AccountStatusWorkflowError(401, "Authentication is required.");
        }
        if (typeof userId !== "string" ||
            !(0, mongoose_2.isValidObjectId)(userId)) {
            throw new AccountStatusWorkflowError(400, "A valid user id is required.");
        }
        const body = req.body;
        if (!body ||
            typeof body !== "object" ||
            Array.isArray(body)) {
            throw new AccountStatusWorkflowError(400, "A valid update body is required.");
        }
        // This endpoint accepts profile fields only.
        const unsupportedFields = Object.keys(body).filter((field) => field !== "phoneNumber");
        if (unsupportedFields.length > 0) {
            throw new AccountStatusWorkflowError(400, "Only phoneNumber can be updated here. Use the dedicated workflow for account-status changes. Role changes are not supported by this endpoint.");
        }
        if (typeof body.phoneNumber !== "string") {
            throw new AccountStatusWorkflowError(400, "Phone number must be provided as a string.");
        }
        // An empty string intentionally clears the optional phone number.
        const phoneNumber = body.phoneNumber.trim();
        if (phoneNumber.length > 50) {
            throw new AccountStatusWorkflowError(400, "Phone number must not exceed 50 characters.");
        }
        const result = await user_model_1.User.db.transaction(async (session) => {
            const admin = await user_model_1.User.findById(adminId)
                .select("_id role accountStatus")
                .session(session);
            if (!admin ||
                admin.role !== user_interface_1.Role.SUPER_ADMIN ||
                admin.accountStatus !== user_interface_1.AccountStatus.ACTIVE) {
                throw new AccountStatusWorkflowError(403, "An active super-admin account is required.");
            }
            // Customer profile management does not modify staff accounts.
            const user = await user_model_1.User.findOne({
                _id: userId,
                role: { $in: [user_interface_1.Role.USER, user_interface_1.Role.PROXY] },
            })
                .select("_id email phoneNumber role accountStatus planStatus lastLoginAt mfa.enabled createdAt updatedAt")
                .session(session);
            if (!user) {
                throw new AccountStatusWorkflowError(404, "An eligible user account was not found.");
            }
            if ((user.phoneNumber ?? "") === phoneNumber) {
                return {
                    changed: false,
                    user: user.toObject(),
                };
            }
            const before = {
                role: user.role,
                accountStatus: user.accountStatus,
                phoneNumber: user.phoneNumber ?? "",
            };
            const updatedUser = await user_model_1.User.findOneAndUpdate({
                _id: user._id,
                role: { $in: [user_interface_1.Role.USER, user_interface_1.Role.PROXY] },
            }, {
                $set: { phoneNumber },
            }, {
                new: true,
                runValidators: true,
                session,
            }).select("_id email phoneNumber role accountStatus planStatus lastLoginAt mfa.enabled createdAt updatedAt");
            if (!updatedUser) {
                throw new AccountStatusWorkflowError(409, "The account changed during the update. Refresh and try again.");
            }
            await auditLog_model_1.AuditLog.create([
                {
                    actorId: admin._id,
                    targetUserId: user._id,
                    action: auditLog_interface_1.AuditAction.USER_UPDATED,
                    changedFields: ["phoneNumber"],
                    before,
                    after: {
                        role: updatedUser.role,
                        accountStatus: updatedUser.accountStatus,
                        phoneNumber: updatedUser.phoneNumber ?? "",
                    },
                },
            ], { session });
            return {
                changed: true,
                user: updatedUser.toObject(),
            };
        });
        return {
            status: "success",
            statusCode: 200,
            message: result.changed
                ? "User profile updated successfully."
                : "No changes were needed.",
            data: result.user,
        };
    }
    catch (error) {
        if (error instanceof AccountStatusWorkflowError) {
            return {
                status: "failed",
                statusCode: error.statusCode,
                message: error.message,
            };
        }
        console.error("Admin user-profile update failed:", error);
        return {
            status: "failed",
            statusCode: 500,
            message: "Could not update the user profile.",
        };
    }
};
exports.adminUpdateUserService = adminUpdateUserService;
// Service to get deactivations with filtering and pagination
const getDeactivationsService = async (query) => {
    const state = query.state ?? "all";
    const pageNo = Math.max(Number(query.pageNo) || 1, 1);
    const perPage = Math.min(Math.max(Number(query.perPage) || 10, 1), 100);
    const match = {
        role: { $in: [user_interface_1.Role.USER, user_interface_1.Role.PROXY] },
    };
    if (state === "scheduled") {
        match.accountStatus = user_interface_1.AccountStatus.ACTIVE;
        match.deactivationRequestedAt = { $ne: null };
    }
    else if (state === "deactivated") {
        match.accountStatus = user_interface_1.AccountStatus.DEACTIVATED;
    }
    else {
        match.$or = [
            { accountStatus: user_interface_1.AccountStatus.ACTIVE, deactivationRequestedAt: { $ne: null } },
            { accountStatus: user_interface_1.AccountStatus.DEACTIVATED },
        ];
    }
    if (query.search?.trim()) {
        const rx = new RegExp(query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
        match.email = rx;
    }
    const [rows, total] = await Promise.all([
        user_model_1.User.find(match)
            .select("email role accountStatus deactivationSource deactivationRequestedAt deactivationScheduledFor deactivatedAt deletionScheduledFor")
            .sort({ deactivationRequestedAt: -1, deactivatedAt: -1 })
            .skip((pageNo - 1) * perPage)
            .limit(perPage)
            .lean(),
        user_model_1.User.countDocuments(match),
    ]);
    return {
        rows,
        total,
        currentPage: pageNo,
        totalPages: Math.max(Math.ceil(total / perPage), 1),
    };
};
exports.getDeactivationsService = getDeactivationsService;
const getCountsService = async (req) => {
    try {
        const now = new Date();
        const startOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
        const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
        const endOfLastMonth = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
        const [totalUsers, activeUsers, newUsersThisMonth, newUsersLastMonth, activeUsersLastMonth, inactiveUsersLastMonth, totalReports,] = await Promise.all([
            user_model_1.User.countDocuments(),
            user_model_1.User.countDocuments({ accountStatus: "ACTIVE" }),
            user_model_1.User.countDocuments({
                createdAt: {
                    $gte: startOfThisMonth,
                    $lte: now,
                },
            }),
            user_model_1.User.countDocuments({
                createdAt: {
                    $gte: startOfLastMonth,
                    $lte: endOfLastMonth,
                },
            }),
            user_model_1.User.countDocuments({
                accountStatus: "ACTIVE",
                createdAt: {
                    $gte: startOfLastMonth,
                    $lte: endOfLastMonth,
                },
            }),
            user_model_1.User.countDocuments({
                accountStatus: { $ne: "ACTIVE" },
                createdAt: {
                    $gte: startOfLastMonth,
                    $lte: endOfLastMonth,
                },
            }),
            report_model_1.ReportModel.countDocuments(),
        ]);
        const inactiveUsers = totalUsers - activeUsers;
        const calculatePercentage = (current, previous) => {
            if (previous === 0) {
                return current > 0 ? 100 : 0;
            }
            return Number((((current - previous) / previous) * 100).toFixed(2));
        };
        const newUsersPercent = calculatePercentage(newUsersThisMonth, newUsersLastMonth);
        const activeUsersPercent = calculatePercentage(activeUsers, activeUsersLastMonth);
        const inactiveUsersPercent = calculatePercentage(inactiveUsers, inactiveUsersLastMonth);
        return {
            status: true,
            data: {
                totalUsers,
                activeUsers,
                inactiveUsers,
                newUsers: newUsersThisMonth,
                newUsersPercent,
                activeUsersPercent,
                inactiveUsersPercent,
                totalReports,
            },
        };
    }
    catch (error) {
        return {
            status: false,
            data: error,
        };
    }
};
exports.getCountsService = getCountsService;
class UserAnalysisService {
    // Daily analysis (last 7 days)
    static async getDailyAnalysis() {
        const today = new Date();
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(today.getDate() - 6);
        const data = await user_model_1.User.aggregate([
            {
                $match: {
                    createdAt: { $gte: sevenDaysAgo, $lte: today }
                }
            },
            {
                $group: {
                    _id: { $dayOfWeek: "$createdAt" }, // 1 = Sunday, 2 = Monday...
                    users: { $sum: 1 }
                }
            }
        ]);
        // Map numbers to weekday names
        const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
        const result = weekdays.map((day, index) => {
            const found = data.find(d => d._id === index + 1);
            return { name: day, users: found ? found.users : 0 };
        });
        return result;
    }
    // Monthly analysis (last 12 months)
    static async getMonthlyAnalysis() {
        const today = new Date();
        const lastYear = new Date();
        lastYear.setFullYear(today.getFullYear() - 1);
        const data = await user_model_1.User.aggregate([
            {
                $match: {
                    createdAt: { $gte: lastYear, $lte: today }
                }
            },
            {
                $group: {
                    _id: { $month: "$createdAt" },
                    users: { $sum: 1 }
                }
            }
        ]);
        const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const result = months.map((month, index) => {
            const found = data.find(d => d._id === index + 1);
            return { name: month, users: found ? found.users : 0 };
        });
        return result;
    }
    // Yearly analysis (last 5 years)
    static async getYearlyAnalysis() {
        const currentYear = new Date().getFullYear();
        const startYear = currentYear - 4; // last 5 years
        const data = await user_model_1.User.aggregate([
            {
                $match: {
                    createdAt: { $gte: new Date(`${startYear}-01-01`), $lte: new Date() }
                }
            },
            {
                $group: {
                    _id: { $year: "$createdAt" },
                    users: { $sum: 1 }
                }
            }
        ]);
        const result = [];
        for (let year = startYear; year <= currentYear; year++) {
            const found = data.find(d => d._id === year);
            result.push({ name: year.toString(), users: found ? found.users : 0 });
        }
        return result;
    }
}
exports.UserAnalysisService = UserAnalysisService;
// 
const getUsersWhoSetMyProxyService = async (myUserId) => {
    try {
        const objectId = new mongoose_1.Types.ObjectId(myUserId);
        const users = await user_model_1.User.find({ proxysetId: objectId }, { _id: 1, email: 1, phoneNumber: 1, firstName: 1, lastName: 1 }).sort({ createdAt: -1 });
        const proxyUsers = users.map(user => ({
            _id: user._id.toString(),
            email: user.email,
            phoneNumber: user.phoneNumber,
        }));
        return {
            status: true,
            data: proxyUsers
        };
    }
    catch (error) {
        return {
            status: false,
            data: []
        };
    }
};
exports.getUsersWhoSetMyProxyService = getUsersWhoSetMyProxyService;
//end admin login 
const adminLoginService = async (email, password) => {
    const user = await user_model_1.User.findOne({ email });
    if (!user) {
        throw new Error("Invalid email or password");
    }
    const isPasswordMatch = await bcryptjs_1.default.compare(password, user.password);
    if (!isPasswordMatch) {
        throw new Error("Invalid email or password");
    }
    if (user.role !== user_interface_1.Role.ADMIN &&
        user.role !== user_interface_1.Role.SUPER_ADMIN) {
        throw new Error("Access denied. Admin privileges are required.");
    }
    const token = jsonwebtoken_1.default.sign({
        userId: user._id,
        role: user.role,
    }, index_1.config.jwt_secret, { expiresIn: "30d" });
    return { user, token };
};
exports.adminLoginService = adminLoginService;
