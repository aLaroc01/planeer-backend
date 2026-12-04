import { Request, Response } from "express";
import { AccountStatusWorkflowError } from "../auth/user.service";
import {
  changeAccountStatusService,
  createAccountStatusRequestService,
  listAccountStatusRequestsService,
  reviewAccountStatusRequestService,
} from "./accountStatus.service";

type ServiceResult = {
  statusCode: number;
  message: string;
  data: unknown;
};

const handle =
  (service: (req: Request) => Promise<ServiceResult>) =>
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { statusCode, message, data } = await service(req);

      res.status(statusCode).json({
        success: true,
        status: "success",
        statusCode,
        message,
        data,
      });
    } catch (error: unknown) {
      if (error instanceof AccountStatusWorkflowError) {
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

export const listAccountStatusRequests = handle(listAccountStatusRequestsService);
export const createAccountStatusRequest = handle(createAccountStatusRequestService);
export const changeAccountStatus = handle(changeAccountStatusService);
export const reviewAccountStatusRequest = handle(reviewAccountStatusRequestService);