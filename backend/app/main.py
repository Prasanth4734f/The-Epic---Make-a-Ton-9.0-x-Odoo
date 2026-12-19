"""FastAPI application entrypoint for Dharti MVP.

Coordinates shared middleware, exception envelopes, and module routers (C1-C4).
"""

from contextlib import asynccontextmanager
import os

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.auth import router as auth_router
from app.db import Base, SessionLocal, engine
from app.routers.finance import router as finance_router
from app.seed import seed_baseline

load_dotenv()

API_V1_PREFIX = os.getenv("API_V1_PREFIX", "/api/v1")


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Ensure schema tables exist in dev and seed baseline data idempotently."""
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_baseline(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title=os.getenv("APP_NAME", "Dharti"),
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(HTTPException)
async def http_exception_handler(_: Request, exc: HTTPException) -> JSONResponse:
    """Format HTTPException using the canonical API_CONTRACTS.md error envelope."""
    if isinstance(exc.detail, dict) and "code" in exc.detail and "message" in exc.detail:
        error_body = exc.detail
    else:
        error_body = {"code": "HTTP_ERROR", "message": str(exc.detail)}
    return JSONResponse(
        status_code=exc.status_code,
        content={"success": False, "error": error_body},
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_: Request, exc: RequestValidationError) -> JSONResponse:
    """Format Pydantic/FastAPI validation errors using the canonical error envelope."""
    first_err = exc.errors()[0] if exc.errors() else {}
    loc = ".".join(str(x) for x in first_err.get("loc", []))
    msg = first_err.get("msg", "Invalid input")
    return JSONResponse(
        status_code=422,
        content={
            "success": False,
            "error": {
                "code": "VALIDATION_ERROR",
                "message": f"{loc}: {msg}" if loc else msg,
            },
        },
    )


@app.get("/health")
def health_check():
    """Public health check endpoint."""
    return {"success": True, "data": {"status": "ok"}, "message": "Dharti API healthy"}


# C4 Routers (Authentication & Finance)
app.include_router(auth_router, prefix=API_V1_PREFIX)
app.include_router(finance_router, prefix=API_V1_PREFIX)
