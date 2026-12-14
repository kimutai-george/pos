from enum import StrEnum


class UserRole(StrEnum):
    """Who a staff member is, and therefore what they may do.

    OWNER   - everything, including billing/tenant settings and staff management
    MANAGER - everything operational: catalog, stock, refunds, reports
    CASHIER - sell, and see their own shift; cannot refund or edit the catalog
    """

    OWNER = "owner"
    MANAGER = "manager"
    CASHIER = "cashier"


class PaymentMethod(StrEnum):
    CASH = "cash"
    CARD = "card"
    MOBILE = "mobile"
    OTHER = "other"


class SaleStatus(StrEnum):
    COMPLETED = "completed"
    REFUNDED = "refunded"
    VOIDED = "voided"


class ShiftStatus(StrEnum):
    OPEN = "open"
    CLOSED = "closed"


class DiscountType(StrEnum):
    PERCENTAGE = "percentage"
    FIXED = "fixed"


class MovementType(StrEnum):
    SALE = "sale"
    RETURN = "return"
    RESTOCK = "restock"
    ADJUSTMENT = "adjustment"
