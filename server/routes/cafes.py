import bcrypt
from flask import Blueprint, request
from utils import get_conn, json_res, bad, authenticate, allow, audit

cafes_bp = Blueprint("cafes", __name__)


@cafes_bp.get("/api/partner-tiers")
@authenticate
def get_tiers():
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT * FROM partner_tiers ORDER BY min_monthly_revenue ASC")
        return json_res(cur.fetchall())


@cafes_bp.get("/api/cafes")
@authenticate
def get_cafes():
    params, where = [], ""
    if request.user.get("role") == "partner":
        params.append(request.user.get("cafeId"))
        where = "WHERE c.id = %s"

    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT c.*, t.name AS tier_name, w.coin_balance, w.point_balance,
                   COALESCE(
                     (SELECT string_agg(u.full_name, ', ')
                      FROM hr_assignments ha JOIN users u ON u.id = ha.hr_user_id
                      WHERE ha.cafe_id = c.id AND (ha.ends_on IS NULL OR ha.ends_on >= CURRENT_DATE)),
                     'Chưa phân công'
                   ) AS assigned_hrs,
                   (SELECT email FROM users WHERE cafe_id = c.id AND role = 'partner' LIMIT 1) AS partner_email
            FROM cafes c
            LEFT JOIN partner_tiers t ON t.id = c.tier_id
            LEFT JOIN wallets w ON w.cafe_id = c.id
            {where}
            ORDER BY c.created_at DESC
            """,
            params,
        )
        return json_res(cur.fetchall())


@cafes_bp.post("/api/cafes")
@authenticate
@allow("admin")
def create_cafe():
    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    address = (data.get("address") or "").strip()
    account_email = (data.get("accountEmail") or "").strip().lower()
    account_password = data.get("accountPassword") or "CafeLink@2026"
    representative_name = (data.get("representativeName") or "").strip()

    if not name or not address:
        return bad("Tên quán và địa chỉ là bắt buộc")
    if not account_email:
        return bad("Email tài khoản đối tác là bắt buộc")

    with get_conn() as conn, conn.cursor() as cur:
        # Kiểm tra trùng email
        cur.execute("SELECT id FROM users WHERE email = %s", [account_email])
        if cur.fetchone():
            return bad(f"Email '{account_email}' đã được sử dụng cho tài khoản khác")

        # 1. Tạo Quán cafe
        cur.execute(
            """
            INSERT INTO cafes(name, address, phone, representative_name, bank_account, commission_rate, tier_id, status)
            VALUES(%s, %s, %s, %s, %s, %s, %s, %s) RETURNING *
            """,
            [
                name,
                address,
                data.get("phone"),
                representative_name or None,
                data.get("bankAccount"),
                float(data.get("commissionRate") or 20),
                data.get("tierId") or None,
                data.get("status") or "active",
            ],
        )
        cafe = cur.fetchone()

        # 2. Tạo Ví Coin cho quán
        cur.execute("INSERT INTO wallets(cafe_id, coin_balance, point_balance) VALUES(%s, 0, 0)", [cafe["id"]])

        # 3. Tạo Tài khoản đăng nhập đối tác (Role: partner, gắn cafe_id)
        hashed_pwd = bcrypt.hashpw(account_password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
        partner_name = representative_name or f"Chủ quán {name}"
        cur.execute(
            """
            INSERT INTO users(full_name, email, password_hash, role, cafe_id)
            VALUES(%s, %s, %s, 'partner', %s) RETURNING id, email, full_name, role
            """,
            [partner_name, account_email, hashed_pwd, cafe["id"]],
        )
        user = cur.fetchone()

        # Ghi log lịch sử
        audit(cur, request.user["sub"], "create_cafe_and_partner", "cafe", cafe["id"], {
            "cafe_name": cafe["name"],
            "partner_email": account_email
        })
        conn.commit()

    return json_res({"cafe": cafe, "partnerUser": user}, 201)


@cafes_bp.patch("/api/cafes/<cafe_id>/status")
@authenticate
@allow("admin")
def toggle_status(cafe_id):
    data = request.get_json(silent=True) or {}
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("UPDATE cafes SET status = %s WHERE id = %s RETURNING *", [data.get("status", "active"), cafe_id])
        cafe = cur.fetchone()
        conn.commit()
    return json_res(cafe) if cafe else bad("Không tìm thấy quán")


    data = request.get_json(silent=True) or {}
    amount = float(data.get("amount") or 0)
    if amount <= 0:
        return bad("Số Coin phải lớn hơn 0")

    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT * FROM wallets WHERE cafe_id = %s FOR UPDATE", [cafe_id])
        w = cur.fetchone()
        if not w:
            return bad("Không tìm thấy ví của quán")
        balance = float(w["coin_balance"]) + amount
        cur.execute("UPDATE wallets SET coin_balance = %s, updated_at = now() WHERE id = %s", [balance, w["id"]])
        cur.execute(
            "INSERT INTO wallet_transactions(wallet_id, kind, coin_amount, balance_after, note) VALUES(%s, 'top_up', %s, %s, %s)",
            [w["id"], amount, balance, data.get("note") or "Nạp Coin"],
        )
        audit(cur, request.user["sub"], "top_up", "wallet", w["id"], {"amount": amount})
        conn.commit()
    return json_res({"coinBalance": balance})