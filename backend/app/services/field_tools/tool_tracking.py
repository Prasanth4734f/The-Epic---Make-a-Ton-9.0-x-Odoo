"""Small-tool inventory, checkout, return, and condition tracking service for C3."""

from __future__ import annotations

from typing import Optional

from .exceptions import ConflictError, ForbiddenError, NotFoundError
from .repository import FieldToolsRepository
from .schemas import (
    ActorContext,
    EquipmentCondition,
    MachineCatalogRecord,
    ToolActionResponse,
    ToolCheckoutRequest,
    ToolRecord,
    ToolReturnRequest,
    ToolStatus,
    ToolTransactionRecord,
    ToolTransactionStatus,
)
from .validators import (
    TOOL_CHECKOUT_ROLES,
    TOOL_VIEW_ROLES,
    get_authorized_job,
    utc_now,
)


class ToolTrackingService:
    """Manages small-tool inventory visibility and atomic checkout/return lifecycle."""

    def __init__(self, repo: FieldToolsRepository) -> None:
        self._repo = repo

    def list_machines(
        self,
        actor: ActorContext,
        *,
        category: Optional[str] = None,
        status: Optional[str] = None,
    ) -> list[MachineCatalogRecord]:
        if actor.role not in TOOL_VIEW_ROLES:
            raise ForbiddenError("Role is not permitted to view machines")
        return self._repo.list_machines(category=category, status=status)

    def get_machine(self, machine_id: str, actor: ActorContext) -> MachineCatalogRecord:
        if actor.role not in TOOL_VIEW_ROLES:
            raise ForbiddenError("Role is not permitted to view machines")
        machine = self._repo.get_machine(machine_id)
        if machine is None:
            raise NotFoundError(f"Machine '{machine_id}' not found", code="MACHINE_NOT_FOUND")
        return machine

    def list_tools(
        self,
        actor: ActorContext,
        *,
        status: Optional[ToolStatus] = None,
        category: Optional[str] = None,
    ) -> list[ToolRecord]:
        if actor.role not in TOOL_VIEW_ROLES:
            raise ForbiddenError("Role is not permitted to view tools")
        return self._repo.list_tools(status=status, category=category)

    def get_tool(self, tool_id: str, actor: ActorContext) -> ToolRecord:
        if actor.role not in TOOL_VIEW_ROLES:
            raise ForbiddenError("Role is not permitted to view tools")
        tool = self._repo.get_tool(tool_id)
        if tool is None:
            raise NotFoundError(f"Tool '{tool_id}' not found", code="TOOL_NOT_FOUND")
        return tool

    def checkout_tool(
        self,
        tool_id: str,
        payload: ToolCheckoutRequest,
        actor: ActorContext,
    ) -> ToolActionResponse:
        if actor.role not in TOOL_CHECKOUT_ROLES:
            raise ForbiddenError("Role is not permitted to check out tools")
        if actor.role == "operator" and not actor.operator_id:
            raise ForbiddenError("Operator identity is missing from auth context")

        operator_id = actor.operator_id or actor.user_id

        with self._repo.atomic():
            tool = self._repo.get_tool(tool_id)
            if tool is None:
                raise NotFoundError(f"Tool '{tool_id}' not found", code="TOOL_NOT_FOUND")

            if tool.status == ToolStatus.MAINTENANCE:
                raise ConflictError("Tool is in maintenance and cannot be checked out", code="TOOL_IN_MAINTENANCE")
            if tool.status != ToolStatus.AVAILABLE or self._repo.get_open_tool_transaction(tool_id) is not None:
                raise ConflictError("Tool is already checked out", code="TOOL_NOT_AVAILABLE")

            if payload.job_id is not None:
                get_authorized_job(self._repo, payload.job_id, actor)

            now = utc_now()
            tx = ToolTransactionRecord(
                id=self._repo.new_id("tx"),
                tool_id=tool.id,
                operator_id=operator_id,
                job_id=payload.job_id,
                status=ToolTransactionStatus.OPEN,
                checked_out_at=now,
                condition_on_checkout=payload.condition_on_checkout,
                checkout_notes=payload.notes,
            )

            tool.status = ToolStatus.CHECKED_OUT
            tool.current_condition = payload.condition_on_checkout
            tool.checked_out_by_operator_id = operator_id
            tool.checked_out_at = now
            tool.active_job_id = payload.job_id

            saved_tx = self._repo.create_tool_transaction(tx)
            saved_tool = self._repo.save_tool(tool)
            return ToolActionResponse(tool=saved_tool, transaction=saved_tx)

    def return_tool(
        self,
        tool_id: str,
        payload: ToolReturnRequest,
        actor: ActorContext,
    ) -> ToolActionResponse:
        if actor.role not in TOOL_CHECKOUT_ROLES:
            raise ForbiddenError("Role is not permitted to return tools")

        with self._repo.atomic():
            tool = self._repo.get_tool(tool_id)
            if tool is None:
                raise NotFoundError(f"Tool '{tool_id}' not found", code="TOOL_NOT_FOUND")

            if tool.status != ToolStatus.CHECKED_OUT:
                raise ConflictError("Tool is not currently checked out", code="TOOL_NOT_CHECKED_OUT")

            open_tx = self._repo.get_open_tool_transaction(tool_id)
            if open_tx is None:
                raise ConflictError("No open checkout transaction found for tool", code="TOOL_NOT_CHECKED_OUT")

            if actor.role == "operator":
                if not actor.operator_id or open_tx.operator_id != actor.operator_id:
                    raise ForbiddenError(
                        "Tool was checked out by another operator",
                        code="TOOL_CHECKED_OUT_BY_OTHER",
                    )

            now = utc_now()
            open_tx.status = ToolTransactionStatus.RETURNED
            open_tx.returned_at = now
            open_tx.condition_on_return = payload.condition_on_return
            open_tx.return_notes = payload.notes

            tool.current_condition = payload.condition_on_return
            tool.status = (
                ToolStatus.MAINTENANCE
                if payload.condition_on_return == EquipmentCondition.DAMAGED
                else ToolStatus.AVAILABLE
            )
            tool.checked_out_by_operator_id = None
            tool.checked_out_at = None
            tool.active_job_id = None
            if payload.notes:
                tool.notes = payload.notes

            saved_tx = self._repo.save_tool_transaction(open_tx)
            saved_tool = self._repo.save_tool(tool)
            return ToolActionResponse(tool=saved_tool, transaction=saved_tx)
