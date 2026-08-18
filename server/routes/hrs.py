import os
from flask import Blueprint, request
from utils import (
    allow,
    audit,
    authenticate,
    bad,
    get_conn,
    json_res,
)

hrs_bp = Blueprint("hrs", __name__)


@hrs_bp.get("/api/hrs")
@authenticate
@allow("admin")
def get_hrs():
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            """
            SELECT u.id, u.full_name, u.email, u.phone, u.identity_card, u.is_active, u.created_at,
                   COALESCE(
                     (SELECT string_agg(c.name, ', ')
                      FROM hr_assignments ha JOIN cafes c ON c.id = ha.cafe_id
                      WHERE ha.hr_user_id = u.id AND (ha.ends_on IS NULL OR ha.ends_on >= CURRENT_DATE)),
                     'Chưa nhận ca quán nào'
                   ) AS assigned_cafes,
                   (SELECT COUNT(*) FROM invoices WHERE created_by = u.id) AS submitted_invoices,
                   (SELECT COUNT(*) FROM candidates WHERE hr_user_id = u.id) AS total_candidates
            FROM users u
            WHERE u.role = 'hr'
            ORDER BY u.created_at DESC
            """
        )
        return json_res(cur.fetchall())


@hrs_bp.post("/api/hrs")
@authenticate
@allow("admin")
def create_hr():
    data = request.get_json(silent=True) or {}
    full_name = (data.get("fullName") or "").strip()
    email = (data.get("email") or "").strip().lower()
    phone = (data.get("phone") or "").strip()
    identity_card = (data.get("identityCard") or "").strip()

    if not full_name or not email:
        return bad("Họ tên và Email HR là bắt buộc")

    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT id FROM users WHERE email = %s", [email])
        if cur.fetchone():
            return bad("Email này đã được sử dụng")

        # Tạo HR với must_change_password = TRUE (Không cần nhập mật khẩu ban đầu)
        cur.execute(
            """
            INSERT INTO users(full_name, email, phone, identity_card, role, is_active, must_change_password)
            VALUES(%s, %s, %s, %s, 'hr', TRUE, TRUE)
            RETURNING id, full_name, email, phone, identity_card, role
            """,
            [full_name, email, phone, identity_card],
        )
        user = cur.fetchone()
        audit(cur, request.user["sub"], "create_hr", "user", user["id"], {"email": email, "phone": phone})
        conn.commit()

    return json_res({
        "user": user,
        "message": "Tạo tài khoản HR thành công! Mật khẩu sẽ được tạo khi HR đăng nhập lần đầu."
    }, 201)


@hrs_bp.post("/api/hrs/assign")
@authenticate
@allow("admin")
def assign_hr():
    data = request.get_json(silent=True) or {}
    hr_id, cafe_id = data.get("hrUserId"), data.get("cafeId")
    if not hr_id or not cafe_id:
        return bad("Vui lòng chọn HR và quán cần phân công")

    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT 1 FROM hr_assignments WHERE hr_user_id = %s AND cafe_id = %s AND (ends_on IS NULL OR ends_on >= CURRENT_DATE)",
            [hr_id, cafe_id],
        )
        if cur.fetchone():
            return bad("HR đã được phân công cho quán này trước đó")

        cur.execute("INSERT INTO hr_assignments(hr_user_id, cafe_id) VALUES(%s, %s) RETURNING *", [hr_id, cafe_id])
        assign = cur.fetchone()
        audit(cur, request.user["sub"], "assign_hr", "hr_assignment", assign["id"])
        conn.commit()
    return json_res(assign, 201)

@hrs_bp.patch("/api/hrs/<hr_id>/status")
@authenticate
@allow("admin")
def toggle_hr_status(hr_id):
    data = request.get_json(silent=True) or {}
    new_status = data.get("isActive")
    if new_status is None:
        return bad("Trạng thái mới là bắt buộc")

    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            "UPDATE users SET is_active = %s WHERE id = %s AND role = 'hr' RETURNING id, full_name, is_active",
            [new_status, hr_id],
        )
        user = cur.fetchone()
        if not user:
            return bad("Không tìm thấy nhân sự HR này", 404)
        
        audit(cur, request.user["sub"], "toggle_hr_status", "user", hr_id, {"is_active": new_status})
        conn.commit()

    status_text = "Đang làm việc" if new_status else "Đã nghỉ việc"
    return json_res({"ok": True, "user": user, "message": f"Đã chuyển trạng thái nhân sự thành: {status_text}"})