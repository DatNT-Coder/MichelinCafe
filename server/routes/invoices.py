from flask import Blueprint, request
from utils import get_conn, json_res, bad, authenticate, allow, audit, scoped_cafe_id

invoices_bp = Blueprint("invoices", __name__)


@invoices_bp.get("/api/dashboard")
@authenticate
def dashboard():
    params, cafe_filter = [], ""
    if request.user.get("role") == "partner":
        params.append(request.user.get("cafeId"))
        cafe_filter = "i.cafe_id = %s AND "

    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT COALESCE(SUM(i.amount),0) AS revenue,
                   COALESCE(SUM(i.commission_amount),0) AS commission,
                   COUNT(DISTINCT i.candidate_id) AS candidates,
                   COUNT(DISTINCT i.cafe_id) AS cafes
            FROM invoices i WHERE {cafe_filter}i.status = 'approved'
            """,
            params,
        )
        stats = cur.fetchone()

        p_sql = "SELECT COUNT(*)::int AS pending FROM invoices WHERE status = 'pending'"
        if request.user.get("role") == "partner":
            p_sql += " AND cafe_id = %s"
        cur.execute(p_sql, params)
        pending = cur.fetchone()["pending"]

    return json_res({**stats, "pendingInvoices": pending})


@invoices_bp.get("/api/invoices")
@authenticate
def get_invoices():
    params, filters = [], []
    cafe_id = scoped_cafe_id(request.args.get("cafeId"))
    if cafe_id:
        params.append(cafe_id)
        filters.append("i.cafe_id = %s")
    if request.user.get("role") == "hr":
        params.append(request.user["sub"])
        filters.append("i.created_by = %s")

    where = ("WHERE " + " AND ".join(filters)) if filters else ""
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT i.*, c.name AS cafe_name, ca.full_name AS candidate_name, u.full_name AS created_by_name
            FROM invoices i
            JOIN cafes c ON c.id = i.cafe_id
            JOIN candidates ca ON ca.id = i.candidate_id
            JOIN users u ON u.id = i.created_by
            {where} ORDER BY i.created_at DESC LIMIT 100
            """,
            params,
        )
        return json_res(cur.fetchall())


@invoices_bp.post("/api/invoices")
@authenticate
@allow("admin", "hr")
def create_invoice():
    data = request.get_json(silent=True) or {}
    amount = float(data.get("amount") or 0)
    if not data.get("cafeId") or not data.get("candidateName") or amount <= 0:
        return bad("Quán, ứng viên và giá trị hóa đơn là bắt buộc")

    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT commission_rate FROM cafes WHERE id = %s AND status = 'active'", [data["cafeId"]])
        cafe = cur.fetchone()
        if not cafe:
            return bad("Quán không tồn tại hoặc đang tạm dừng")

        cur.execute(
            "INSERT INTO candidates(full_name, position, result, hr_user_id, cafe_id) VALUES(%s, %s, %s, %s, %s) RETURNING id",
            [data["candidateName"], data.get("position"), data.get("result", "passed"), request.user["sub"], data["cafeId"]],
        )
        candidate = cur.fetchone()
        rate = float(cafe["commission_rate"])
        commission = round(amount * rate) / 100

        cur.execute(
            """
            INSERT INTO invoices(candidate_id, cafe_id, amount, commission_rate, commission_amount, image_url, created_by)
            VALUES(%s, %s, %s, %s, %s, %s, %s) RETURNING *
            """,
            [candidate["id"], data["cafeId"], amount, rate, commission, data.get("imageUrl"), request.user["sub"]],
        )
        inv = cur.fetchone()
        conn.commit()
    return json_res(inv, 201)


@invoices_bp.patch("/api/invoices/<invoice_id>/status")
@authenticate
@allow("admin")
def update_status(invoice_id):
    status = (request.get_json(silent=True) or {}).get("status")
    if status not in ["approved", "rejected"]:
        return bad("Trạng thái không hợp lệ")

    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT * FROM invoices WHERE id = %s FOR UPDATE", [invoice_id])
        inv = cur.fetchone()
        if not inv or inv["status"] != "pending":
            return bad("Hóa đơn không tồn tại hoặc đã được xử lý")

        if status == "approved":
            cur.execute("SELECT * FROM wallets WHERE cafe_id = %s FOR UPDATE", [inv["cafe_id"]])
            w = cur.fetchone()
            if not w or float(w["coin_balance"]) < float(inv["commission_amount"]):
                return json_res({"error": "Số dư Coin của quán không đủ. Cần nạp thêm Coin trước khi duyệt!"}, 409)
            balance = float(w["coin_balance"]) - float(inv["commission_amount"])
            cur.execute("UPDATE wallets SET coin_balance = %s, updated_at = now() WHERE id = %s", [balance, w["id"]])
            cur.execute(
                "INSERT INTO wallet_transactions(wallet_id, kind, coin_amount, balance_after, invoice_id, note) VALUES(%s, 'commission', %s, %s, %s, 'Trừ hoa hồng')",
                [w["id"], -float(inv["commission_amount"]), balance, inv["id"]],
            )

        cur.execute(
            "UPDATE invoices SET status = %s, approved_at = CASE WHEN %s = 'approved' THEN now() ELSE NULL END WHERE id = %s RETURNING *",
            [status, status, invoice_id],
        )
        updated = cur.fetchone()
        conn.commit()
    return json_res(updated)


@invoices_bp.get("/api/reconciliations")
@authenticate
def get_reconciles():
    cafe_id = scoped_cafe_id(request.args.get("cafeId"))
    params = [cafe_id] if cafe_id else []
    where = "WHERE r.cafe_id = %s" if cafe_id else ""
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            f"SELECT r.*, c.name AS cafe_name FROM reconciliations r JOIN cafes c ON c.id = r.cafe_id {where} ORDER BY r.created_at DESC",
            params,
        )
        return json_res(cur.fetchall())


@invoices_bp.post("/api/reconciliations")
@authenticate
@allow("admin")
def create_reconcile():
    data = request.get_json(silent=True) or {}
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            "SELECT COALESCE(SUM(amount),0) AS rev, COALESCE(SUM(commission_amount),0) AS comm FROM invoices WHERE cafe_id = %s AND status = 'approved' AND created_at::date BETWEEN %s AND %s",
            [data["cafeId"], data["periodStart"], data["periodEnd"]],
        )
        t = cur.fetchone()
        cur.execute(
            "INSERT INTO reconciliations(cafe_id, period_start, period_end, total_revenue, total_commission, status, created_by) VALUES(%s, %s, %s, %s, %s, 'pending_confirmation', %s) RETURNING *",
            [data["cafeId"], data["periodStart"], data["periodEnd"], t["rev"], t["comm"], request.user["sub"]],
        )
        row = cur.fetchone()
        conn.commit()
    return json_res(row, 201)