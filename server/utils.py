import os
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from functools import wraps
from uuid import UUID

from dotenv import load_dotenv

# Luôn nạp file .env ngay lập tức
load_dotenv()

import jwt
import psycopg
from flask import jsonify, request
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb


def get_db_url():
    url = os.getenv("DATABASE_URL")
    if not url:
        raise RuntimeError("Chưa cấu hình DATABASE_URL trong file .env!")
    return url


def get_jwt_secret():
    return os.getenv("JWT_SECRET", "cafelink-local-development-secret-2026")


def get_conn():
    return psycopg.connect(get_db_url(), row_factory=dict_row)


def to_jsonable(v):
    if isinstance(v, (Decimal, float)):
        return float(v)
    if isinstance(v, (datetime, date)):
        return v.isoformat()
    if isinstance(v, UUID):
        return str(v)
    if isinstance(v, list):
        return [to_jsonable(x) for x in v]
    if isinstance(v, dict):
        return {k: to_jsonable(val) for k, val in v.items()}
    return v


def json_res(payload, status=200):
    return jsonify(to_jsonable(payload)), status


def bad(msg, status=400):
    return json_res({"error": msg}, status)


def audit(cur, actor_id, action, entity_type, entity_id, payload=None):
    cur.execute(
        "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, payload) VALUES (%s, %s, %s, %s, %s)",
        [actor_id, action, entity_type, entity_id, Jsonb(payload or {})],
    )


def make_token(user):
    payload = {
        "sub": str(user["id"]),
        "role": user["role"],
        "cafeId": str(user["cafe_id"]) if user.get("cafe_id") else None,
        "name": user["full_name"],
        "exp": datetime.now(timezone.utc) + timedelta(hours=8),
    }
    return jwt.encode(payload, get_jwt_secret(), algorithm="HS256")


def authenticate(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        auth = request.headers.get("Authorization", "")
        token = auth[7:] if auth.lower().startswith("bearer ") else None
        if not token:
            return json_res({"error": "Thiếu access token"}, 401)
        try:
            request.user = jwt.decode(token, get_jwt_secret(), algorithms=["HS256"])
        except jwt.PyJWTError:
            return json_res({"error": "Token không hợp lệ hoặc đã hết hạn"}, 401)
        return fn(*args, **kwargs)

    return wrapper


def allow(*roles):
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            if request.user.get("role") not in roles:
                return json_res({"error": "Không có quyền thực hiện"}, 403)
            return fn(*args, **kwargs)

        return wrapper

    return decorator


def scoped_cafe_id(requested_id=None):
    return request.user.get("cafeId") if request.user.get("role") == "partner" else requested_id