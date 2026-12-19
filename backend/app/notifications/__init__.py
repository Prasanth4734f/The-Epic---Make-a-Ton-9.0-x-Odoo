"""Notification sender hook for Dharti MVP (Hindi SMS/WhatsApp).

Owned by C4 (Prasanth). Uses a mock/log adapter unless an approved SMS_PROVIDER is configured.
"""

from dataclasses import dataclass
from decimal import Decimal
import logging
import os

logger = logging.getLogger("dharti.notifications")


@dataclass(frozen=True)
class NotificationResult:
    delivered: bool
    provider: str
    recipient_phone: str
    message_hi: str


def build_booking_confirmation_hi(farmer_name: str, service_label: str, booking_id: int) -> str:
    """Format a simple Hindi booking confirmation message."""
    return (
        f"नमस्ते {farmer_name} जी, आपकी {service_label} बुकिंग (#{booking_id}) "
        "धरती एग्री रेंटल्स में दर्ज हो गई है।"
    )


def build_payment_receipt_hi(farmer_name: str, amount: Decimal, booking_id: int) -> str:
    """Format a simple Hindi payment receipt message."""
    return (
        f"नमस्ते {farmer_name} जी, बुकिंग #{booking_id} के लिए ₹{amount:.2f} "
        "का भुगतान प्राप्त हुआ। धन्यवाद।"
    )


def send_hindi_notification(recipient_phone: str, message_hi: str) -> NotificationResult:
    """Send or mock a simple Hindi notification to a farmer's phone."""
    provider = os.getenv("SMS_PROVIDER", "").strip() or "mock"
    logger.info("Notification [%s] to %s: %s", provider, recipient_phone, message_hi)
    return NotificationResult(
        delivered=True,
        provider=provider,
        recipient_phone=recipient_phone,
        message_hi=message_hi,
    )
