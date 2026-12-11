"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.reviewAccountStatusRequest = exports.changeAccountStatus = exports.createAccountStatusRequest = exports.listAccountStatusRequests = void 0;
const user_service_1 = require("../auth/user.service");
const accountStatus_service_1 = require("./accountStatus.service");
const handle = (service) => async (req, res) => {
    try {
        const { statusCode, message, data } = await service(req);
        res.status(statusCode).json({
            success: true,
            status: "success",
            statusCode,
            message,
            data,
        });
    }
    catch (error) {
        if (error instanceof user_service_1.AccountStatusWorkflowError) {
            res.status(error.statusCode).json({
                success: false,
                status: "failed",
                statusCode: error.statusCode,
                message: error.message,
            });
            return;
        }
        console.error("Account-status workflow failed:", error);
        res.status(500).json({
            success: false,
            status: "failed",
            statusCode: 500,
            message: "Request failed.",
        });
    }
};
exports.listAccountStatusRequests = handle(accountStatus_service_1.listAccountStatusRequestsService);
exports.createAccountStatusRequest = handle(accountStatus_service_1.createAccountStatusRequestService);
exports.changeAccountStatus = handle(accountStatus_service_1.changeAccountStatusService);
exports.reviewAccountStatusRequest = handle(accountStatus_service_1.reviewAccountStatusRequestService);
