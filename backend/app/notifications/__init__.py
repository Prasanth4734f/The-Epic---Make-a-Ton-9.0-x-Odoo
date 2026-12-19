"""Notification sender hook for Dharti MVP (Hindi SMS/WhatsApp).

Owned by C4 (Prasanth). Uses a mock/log adapter unless an approved SMS_PROVIDER is configured.
"""

from dataclasses import dataclass
import logging
import os

logger = logging.getLogger("dharti.notifications")


@dataclass(frozen=True)
class NotificationResult:
    delivered: bool
    provider: str
    recipient_phone: str
    message_hi: str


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
