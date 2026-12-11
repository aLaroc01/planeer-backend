"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuditAction = void 0;
var AuditAction;
(function (AuditAction) {
    AuditAction["USER_UPDATED"] = "USER_UPDATED";
    AuditAction["USER_DELETED"] = "USER_DELETED";
    AuditAction["USER_STATUS_CHANGED"] = "USER_STATUS_CHANGED";
    AuditAction["USER_ROLE_CHANGED"] = "USER_ROLE_CHANGED";
    AuditAction["ADMIN_INVITED"] = "ADMIN_INVITED";
    AuditAction["ADMIN_REINVITED"] = "ADMIN_REINVITED";
    AuditAction["ADMIN_REVOKED"] = "ADMIN_REVOKED";
    AuditAction["ADMIN_INVITE_ACCEPTED"] = "ADMIN_INVITE_ACCEPTED";
    AuditAction["USER_STATUS_CHANGE_REQUESTED"] = "USER_STATUS_CHANGE_REQUESTED";
    AuditAction["USER_STATUS_REQUEST_APPROVED"] = "USER_STATUS_REQUEST_APPROVED";
    AuditAction["USER_STATUS_REQUEST_REJECTED"] = "USER_STATUS_REQUEST_REJECTED";
})(AuditAction || (exports.AuditAction = AuditAction = {}));
